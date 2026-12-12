/* Tested aloud: a voice asks about the ticked words and marks each one.
 *
 * The voice itself — OpenAI's Realtime model over WebRTC — cannot run here: there is no
 * account, no key and no microphone. What is pinned is everything this page decides, which
 * is most of it: who is offered the test, which words go, what the reader is told first, that
 * a mark lands on the word on screen, that the next word waits for the pause and can be held,
 * and that only the words the reader got are ticked, and only when asked.
 *
 * The page lends itself a transport through testAloud, as testSession lends a session to the
 * voice tests. The examiner is played by aloudEvent() calls with the events Realtime sends.
 */
import { test, expect } from '@playwright/test';

const PHONE = { width: 375, height: 812 };

async function stock(page) {
  await page.goto('/index.local.html');
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await page.locator('.card').first().waitFor();
}

/* A transport that records what the page sends and whether it hung up. */
async function lend(page, { seen = true, pause = 60000 } = {}) {
  await page.evaluate(({ seen, pause }) => {
    window.__sent = []; window.__closed = 0; window.__words = null;
    testAloud = async (words) => {
      window.__words = words.map(x => x.w);
      return { send: ev => window.__sent.push(ev), close: () => { window.__closed++; } };
    };
    aloudPause = pause;
    if (seen) localStorage.setItem('vocab-aloud-ok', '1'); else localStorage.removeItem('vocab-aloud-ok');
  }, { seen, pause });
}

async function begin(page) {
  await page.locator('.dest[data-dest="study"]').click();
  await page.locator('#fc .seg button[data-front="aloud"]').click();
  await page.locator('#fc-all').click();
  await page.locator('#fc-go').click();
}

/* The examiner's verdict, as Realtime delivers it: a function call inside response.done. A word
   missed, or got with a hint, has had its hint first and the reader has answered after it, as
   the booklet now insists (aloudNotYet): give_hint, then a turn of the reader's. */
const mark = (page, word, result, reason = 'because') => page.evaluate(({ word, result, reason }) => {
  if (result !== 'got' && A && A.hintAt === null && !A.call) {
    aloudEvent({ type: 'response.done', response: { output: [{ type: 'function_call', name: 'give_hint', call_id: 'h' + Math.random(), arguments: '{}' }] } });
    aloudEvent({ type: 'input_audio_buffer.committed' });
  }
  aloudEvent({ type: 'response.done', response: { output: [{ type: 'function_call', name: 'mark_word',
    call_id: 'c' + Math.random(), arguments: JSON.stringify({ word, result, reason }) }] } });
}, { word, result, reason });

/* What the booklet answered the examiner's calls with. `outputs` is the moves only — the next
   word, or the end — as the tests of pacing count them; `answers` is every answer, hints and
   refusals included. */
const answers = page => page.evaluate(() => window.__sent
  .filter(e => e.type === 'conversation.item.create' && e.item.type === 'function_call_output').map(e => JSON.parse(e.item.output)));
const outputs = async page => (await answers(page)).filter(o => 'next_word' in o || 'done' in o);

/* The examiner's last words after the test is over, and its voice stopping: what opens the
   summary now (aloudLast). */
const closing = page => page.evaluate(() => {
  aloudEvent({ type: 'response.created' });
  aloudEvent({ type: 'response.output_audio_transcript.delta', item_id: 'bye', delta: "That's the end of the test. Here's your summary." });
  aloudEvent({ type: 'response.done', response: { output: [] } });
  aloudEvent({ type: 'output_audio_buffer.stopped' });
});

test.describe('tested aloud', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize(PHONE); });

  /* Fault: a button offered where it cannot work. The local build has no account, so without
     the seam there must be no Aloud to choose — the same rule as the voice list. */
  test('without the voice and a gateway that can talk, it is not offered', async ({ page }) => {
    await stock(page);
    await page.locator('.dest[data-dest="study"]').click();
    await expect(page.locator('#fc [data-front="aloud"]')).toHaveCount(0);
  });

  /* Fault: a whole field sent to the examiner. A session is paid by the minute and the pass
     names its words; the round is capped, and Start says so before it is pressed. */
  test('at most eight words go, and Start says how many', async ({ page }) => {
    await stock(page);
    await lend(page);
    await page.locator('.dest[data-dest="study"]').click();
    await page.locator('#fc .seg button[data-front="aloud"]').click();
    await page.locator('#fc-all').click();
    await expect(page.locator('#fc-go')).toHaveText(/^Start · 8 of \d+ words$/);
    await page.locator('#fc-go').click();
    await expect.poll(() => page.evaluate(() => window.__words && window.__words.length)).toBe(8);
  });

  /* Fault: the microphone asked for, and the voice sent away, before the reader is told.
     The notice comes first, once; Not now sends nothing anywhere. */
  test('the first time, the reader is told before anything is sent', async ({ page }) => {
    await stock(page);
    await lend(page, { seen: false });
    await begin(page);
    await expect(page.locator('.al-notice')).toContainText('sent to OpenAI');
    expect(await page.evaluate(() => window.__words), 'connected before the notice was answered').toBeNull();
    await page.locator('[data-al="back"]').click();
    await expect(page.locator('#fc-go')).toBeVisible();
    expect(await page.evaluate(() => window.__words)).toBeNull();

    await page.locator('#fc-go').click();
    await page.locator('[data-al="begin"]').click();
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    /* and only once */
    await page.locator('[data-al="finish"]').click();
    await page.locator('[data-al="back"]').click();
    await page.locator('#fc-go').click();
    await expect(page.locator('.al-notice')).toHaveCount(0);
  });

  /* Fault: the model names a word other than the one asked — or one not in the round at
     all — and the mark goes there. The page owns the order: a mark is the screen's word's. */
  test('a mark lands on the word on screen, whatever word the voice named', async ({ page }) => {
    await stock(page);
    await lend(page);
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    const first = await page.evaluate(() => window.__words[0]);
    await mark(page, 'not-a-word-in-this-round', 'got');
    await expect(page.locator('.al-card .fc-w')).toHaveText(first);
    await expect(page.locator('.al-card .fc-stamp')).toHaveText('Got it');
  });

  /* Fault: the next word sent the instant the verdict arrives, so the card flashes past; or
     never sent, so the examiner waits for ever. It goes after the pause, names the next
     word, and asks the voice to carry on. */
  test('the next word follows the pause on its own', async ({ page }) => {
    await stock(page);
    await lend(page, { pause: 1200 });
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    await mark(page, '', 'hint');
    /* checked a while into the pause, not straight away: asked at once, a move with no
       pause at all had not happened yet either, and this passed against it */
    await page.waitForTimeout(400);
    expect(await outputs(page), 'moved on before the reader saw the card').toEqual([]);
    await expect.poll(() => outputs(page)).toHaveLength(1);
    const [words, out, last] = await page.evaluate(() =>
      [window.__words, window.__sent.at(-2), window.__sent.at(-1)]);
    expect(JSON.parse(out.item.output)).toEqual({ next_word: words[1], number: 2, of: words.length, ask: expect.any(String) });
    expect(last.type).toBe('response.create');
    await expect(page.locator('#fc-count')).toHaveText(`2 / ${words.length}`);
  });

  /* Fault: Stay on this card that only hides the countdown while the timer still fires. */
  test('Stay on this card holds until Next word', async ({ page }) => {
    await stock(page);
    await lend(page, { pause: 300 });
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    await mark(page, '', 'missed');
    await page.locator('[data-al="hold"]').click();
    await page.waitForTimeout(900);
    expect(await outputs(page), 'held, and moved on anyway').toEqual([]);
    await expect(page.locator('.al-card .fc-stamp')).toHaveText('Missed');
    await page.locator('[data-al="next"]').click();
    await expect.poll(() => outputs(page)).toHaveLength(1);
  });

  /* Fault: a ✓ for a word the reader needed a hint for, or a ✓ nobody asked for. Only "got"
     counts, and nothing is ticked until the reader says so. */
  test('only the words got first time are ticked, and only when asked', async ({ page }) => {
    await stock(page);
    await lend(page, { pause: 0 });
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    const words = await page.evaluate(() => window.__words);
    const plan = words.map((_, i) => ['got', 'hint', 'missed'][i % 3]);
    for (let i = 0; i < plan.length; i++) {
      await mark(page, '', plan[i]);
      await expect.poll(() => outputs(page)).toHaveLength(i + 1);
    }
    expect((await outputs(page)).at(-1)).toEqual({ done: true });
    await closing(page);
    await expect(page.locator('.al-res li')).toHaveCount(words.length);
    /* Fault: the mark was class "hint", which the booklet already uses for a line it hides,
       so every "With a hint" vanished from this list. Each mark must be seen. */
    for (const [i, w] of words.entries())
      await expect(page.locator('.al-res li').nth(i).locator('.al-m'), w)
        .toBeVisible();
    const got = words.filter((_, i) => plan[i] === 'got');
    expect(await page.evaluate(ws => ws.filter(w => done.has(w)), words), 'ticked before asked').toEqual([]);
    await page.locator('[data-al="tick"]').click();
    expect(await page.evaluate(ws => ws.filter(w => done.has(w)), words)).toEqual(got);
  });

  /* Fault: one word, "Connecting", for the whole wait — including the phone's question about
     the microphone, the one part that waits on the reader. Each step is named as it comes, the
     ring fills with them, and "your phone is asking" appears only once that step has taken
     long enough to be the phone asking. */
  test('the wait names each step as it comes', async ({ page }) => {
    await stock(page);
    await page.evaluate(() => {
      localStorage.setItem('vocab-aloud-ok', '1');
      testAloud = (words, step) => new Promise(ok => {
        window.__step = step;
        window.__connect = () => ok({ send() {}, close() {} });
      });
    });
    await begin(page);
    const line = page.locator('.al-wake .al-step');
    const ring = () => page.evaluate(() => parseFloat(document.querySelector('.al-arc').style.strokeDashoffset));
    await page.evaluate(() => __step(0));
    await expect(line).toHaveText('Getting your words ready');
    const r0 = await ring();
    await page.evaluate(() => __step(1));
    await expect(line).toHaveText('Opening the microphone');
    expect(await ring(), 'the ring did not move on').toBeLessThan(r0);
    await expect(line).toContainText('Your phone is asking to use it');   // after a moment
    await page.evaluate(() => __step(2));
    await expect(line).toHaveText('Calling the voice');
    await page.evaluate(() => { __connect(); });
    await page.evaluate(() => aloudEvent({ type: 'response.created' }));
    await expect(page.locator('.al-wake')).toHaveCount(0);
    await expect(page.locator('.al-state')).toHaveText(/Speaking/);
    /* Fault: the flying copy of the circle left behind over the conversation */
    await expect(page.locator('.al-ghost')).toHaveCount(0);
  });

  /* Fault: a phone that already allowed the microphone was still told it was being asked. */
  test('a quick microphone is never said to be asking', async ({ page }) => {
    await stock(page);
    await page.evaluate(() => {
      localStorage.setItem('vocab-aloud-ok', '1');
      testAloud = (words, step) => new Promise(() => { step(0); step(1); setTimeout(() => step(2), 100); });
    });
    /* watched the whole time, not looked at once at the end: a note that flashed up for a
       moment and went again passed a single look */
    await page.evaluate(() => {
      window.__asked = false;
      new MutationObserver(() => {
        if (/asking/.test(document.querySelector('.al-step')?.textContent || '')) window.__asked = true;
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    await begin(page);
    await expect(page.locator('.al-step')).toHaveText('Calling the voice');
    await page.waitForTimeout(900);
    expect(await page.evaluate(() => window.__asked), 'told the phone was asking').toBe(false);
  });

  /* Fault: the microphone level left running — its own AudioContext open, a frame loop going —
     after the test that started it has gone. Played here with a silent stream of the page's
     own making, as the harness has no microphone. */
  test('the circle stops listening when the test is closed', async ({ page }) => {
    await stock(page);
    await page.evaluate(() => {
      localStorage.setItem('vocab-aloud-ok', '1');
      window.__ctx = [];
      const AC = window.AudioContext;
      window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__ctx.push(this); } };
      testAloud = (words, step) => new Promise(() => {
        const src = new AC(); const dest = src.createMediaStreamDestination();
        step(0); step(1); step(2, dest.stream);
      });
    });
    await begin(page);
    await expect(page.locator('.al-wake')).toHaveClass(/hearing/);
    await page.locator('#fc-x').click();
    await expect.poll(() => page.evaluate(() => window.__ctx.map(c => c.state))).toEqual(['closed']);
  });

  /* Fault: closing the deck mid-test leaves the line open and the microphone live. */
  test('closing the deck hangs up', async ({ page }) => {
    await stock(page);
    await lend(page);
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    await page.locator('#fc-x').click();
    expect(await page.evaluate(() => window.__closed)).toBe(1);
  });

  /* Fault: the reader's own words and the examiner's shown as the same thing, or not at all. */
  test('what the voice says and what was heard are shown apart', async ({ page }) => {
    await stock(page);
    await lend(page);
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    await page.evaluate(() => {
      aloudEvent({ type: 'response.created' });
      aloudEvent({ type: 'response.output_audio_transcript.delta', delta: 'What does it ' });
      aloudEvent({ type: 'response.output_audio_transcript.delta', delta: 'mean?' });
      aloudEvent({ type: 'conversation.item.input_audio_transcription.completed', transcript: ' loyalty ' });
    });
    await expect(page.locator('.al-said')).toHaveText('What does it mean?');
    await expect(page.locator('.al-you')).toHaveText(/loyalty$/);
  });

  /* ---- Hold to answer (the console's switch) ----
     The transport says whether the session was minted for answering by button, as the real
     one does from the pass. It records what is sent and whether the call's microphone is on. */
  async function lendButton(page, byButton = true) {
    await page.evaluate((byButton) => {
      window.__sent = []; window.__talk = [];
      localStorage.setItem('vocab-aloud-ok', '1');
      testAloud = async () => ({ byButton, send: ev => __sent.push(ev.type), close() {},
                                 talk: on => __talk.push(on) });
    }, byButton);
  }
  const yourTurn = page => page.evaluate(() => {
    aloudEvent({ type: 'response.created' });
    aloudEvent({ type: 'response.output_audio_transcript.delta', delta: 'What does blunt mean?' });
    aloudEvent({ type: 'response.done', response: { output: [] } });
  });
  async function hold(page, ms) {
    const b = await page.locator('.al-mic').boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(ms);
    await page.mouse.up();
  }

  /* Fault: the switch off, and the reader's test changed anyway. Off is how it has always
     worked: no button, the microphone open, the voice deciding when they have finished. */
  test('with Hold to answer off, the test works as it always did', async ({ page }) => {
    await stock(page);
    await lendButton(page, false);
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!(A && A.t))).toBe(true);
    await yourTurn(page);
    await expect(page.locator('.al-state')).toHaveText(/Listening/);
    await expect(page.locator('.al-mic')).toHaveCount(0);
  });

  /* Fault: the button live while the examiner is still asking, so a press cuts in on a
     question the reader has not heard the end of. It waits for the reader's turn. */
  test('the button waits for the reader\'s turn', async ({ page }) => {
    await stock(page);
    await lendButton(page);
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!(A && A.t))).toBe(true);
    await page.evaluate(() => aloudEvent({ type: 'response.created' }));
    await expect(page.locator('.al-mic')).toBeDisabled();
    await page.keyboard.down('Space'); await page.keyboard.up('Space');
    expect(await page.evaluate(() => __talk), 'the microphone came on mid-question').toEqual([]);
    await page.evaluate(() => aloudEvent({ type: 'response.done', response: { output: [] } }));
    await expect(page.locator('.al-mic')).toBeEnabled();
    await expect(page.locator('.al-hint2')).toHaveText(/^Hold to answer/);
    /* Fault: the turn said three times over — a line over the captions, the lit button, and
       the line under it. The reader asked for less; the button and one line say it. */
    await expect(page.locator('.al-state')).toHaveCount(0);
  });

  /* Fault: the point of the switch — the call's microphone on when nobody is holding the
     button. On only while held, and what was said is handed over and answered on release,
     in that order: a reply asked for before the answer is handed over answers nothing. */
  test('held, the microphone is on; let go, the answer is sent', async ({ page }) => {
    await stock(page);
    await lendButton(page);
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!(A && A.t))).toBe(true);
    expect(await page.evaluate(() => __talk), 'on before anyone pressed').toEqual([]);
    await yourTurn(page);
    const b = await page.locator('.al-mic').boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await expect(page.locator('.al-hint2')).toHaveText('Let go to send');
    expect(await page.evaluate(() => __talk)).toEqual([true]);
    /* the first two are the booklet opening the test: word 1, then the examiner's turn */
    const open = ['conversation.item.create', 'response.create'];
    expect(await page.evaluate(() => __sent)).toEqual([...open, 'input_audio_buffer.clear']);
    await page.waitForTimeout(600);
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => __sent))
      .toEqual([...open, 'input_audio_buffer.clear', 'input_audio_buffer.commit', 'response.create']);
    expect(await page.evaluate(() => __talk)).toEqual([true, false]);
    await expect(page.locator('.al-mic')).toBeDisabled();
  });

  /* Fault: a brush of the thumb sent as an answer — the examiner then judges a silence. */
  test('a press too short to be an answer is not sent', async ({ page }) => {
    await stock(page);
    await lendButton(page);
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!(A && A.t))).toBe(true);
    await yourTurn(page);
    await hold(page, 100);
    await expect(page.locator('.al-hint2')).toHaveText('Hold while you speak');
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => __sent)).not.toContain('input_audio_buffer.commit');
    expect(await page.evaluate(() => __talk)).toEqual([true, false]);
    await expect(page.locator('.al-mic')).toBeEnabled();
  });

  /* Fault: no way to answer from a keyboard. The space bar is the button. */
  test('the space bar holds the button', async ({ page }) => {
    await stock(page);
    await lendButton(page);
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!(A && A.t))).toBe(true);
    await yourTurn(page);
    await page.keyboard.down('Space');
    await expect(page.locator('.al-mic')).toHaveClass(/on/);
    await page.waitForTimeout(600);
    await page.keyboard.up('Space');
    await expect.poll(() => page.evaluate(() => __sent)).toContain('input_audio_buffer.commit');
  });

  /* Fault: the reader switches app or tab with the button held, the release never arrives,
     and the microphone stays on with nobody holding it — the very thing the switch is for. */
  test('leaving mid-hold lets go', async ({ page }) => {
    await stock(page);
    await lendButton(page);
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!(A && A.t))).toBe(true);
    await yourTurn(page);
    await page.keyboard.down('Space');
    await page.waitForTimeout(600);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect.poll(() => page.evaluate(() => __talk)).toEqual([true, false]);
  });

  /* Fault: the button over the marked card, where the card's own buttons are. */
  test('no button while a marked card is up', async ({ page }) => {
    await stock(page);
    await lendButton(page);
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!(A && A.t))).toBe(true);
    await yourTurn(page);
    await expect(page.locator('.al-mic')).toHaveCount(1);
    await mark(page, '', 'got');
    await expect(page.locator('.al-card')).toBeVisible();
    await expect(page.locator('.al-mic')).toHaveCount(0);
  });

  /* Fault: the call's own microphone on from the start, so the session hears the room
     whatever the button says. The tests above lend a stand-in transport and never reach the
     real one; this drives the real call set-up (aloudDial) with the browser's call machinery
     stubbed, and looks at the very track handed to the call. Off until held, on while held —
     and with the switch off, the microphone itself, on, as before. */
  for (const hold of [true, false]) {
    test(`the call's microphone ${hold ? 'starts off and follows the button' : 'is untouched when the switch is off'}`, async ({ page }) => {
      await page.route('**/functions/v1/speak/aloud', route => route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ pass: 'ek_test', calls: 'http://127.0.0.1:8123/fake-calls', hold }) }));
      await page.route('**/fake-calls', route => route.fulfill({ status: 200, body: 'v=0' }));
      await stock(page);
      const r = await page.evaluate(async () => {
        testSession = async () => ({ access_token: 'test' });
        const ac = new AudioContext(), dest = ac.createMediaStreamDestination();
        navigator.mediaDevices.getUserMedia = async () => dest.stream;
        const added = [];
        window.RTCPeerConnection = class {
          addTrack(tr) { added.push(tr); }
          createDataChannel() { return { readyState: 'open', send() {}, close() {} }; }
          async createOffer() { return { type: 'offer', sdp: 'v=0' }; }
          async setLocalDescription() {} async setRemoteDescription() {} close() {}
        };
        const t = await aloudDial([{ w: 'fealty', d: 'loyalty' }], () => {});
        const mic = dest.stream.getAudioTracks()[0];
        const out = { byButton: t.byButton, n: added.length, same: added[0] === mic, start: added[0].enabled };
        if (t.byButton) { t.talk(true); out.held = added[0].enabled; t.talk(false); out.let = added[0].enabled; out.meterMic = mic.enabled; }
        t.close();
        return out;
      });
      if (hold) {
        expect(r.byButton).toBe(true);
        expect(r.start, 'the call heard the room before the button was held').toBe(false);
        expect(r.held).toBe(true);
        expect(r.let).toBe(false);
        expect(r.same, 'the call got the microphone itself, so silencing it silences the ring too').toBe(false);
        expect(r.meterMic).toBe(true);
      } else {
        expect(r.byButton).toBe(false);
        expect(r.same).toBe(true);
        expect(r.start).toBe(true);
      }
    });
  }
});

/* Fault: the booklet offered a spoken test only when the natural voice was on (it started from
   cloudOn(), the voice's switch), so turning the voice off to let the device read the cards took
   the tests away even with the console's tests switch on. The gateway's tts.aloud is that
   switch; the voice's own flag must not matter. */
test('a spoken test is offered on the tests switch alone, whatever the voice is set to', async ({ page }) => {
  await stock(page);
  const r = await page.evaluate(() => ({
    voiceOff: aloudAllowed({ tts: { enabled: false, aloud: true } }),
    testsOff: aloudAllowed({ tts: { enabled: true, aloud: false } }),
    noGateway: aloudAllowed({ enabled: false }),
  }));
  expect(r).toEqual({ voiceOff: true, testsOff: false, noGateway: false });
});

/* Still slipping: each test's results kept per word, and the words that keep going wrong
   offered at the end of a test, to test just those. */
test.describe('still slipping', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize(PHONE); });

  const history = page => page.evaluate(() => JSON.parse(localStorage.getItem('vocab-aloud-history') || '{}'));

  /* Faults: results not kept, so the list can never fill; a word never asked kept as a miss,
     so finishing early fills the list with words nobody was tested on; and a word's history
     growing without end, when the rule only ever looks at three. */
  test('each test adds what it gave each word asked, and only the last three are kept', async ({ page }) => {
    await stock(page);
    await lend(page);
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    const [w0, w1, w2] = await page.evaluate(() => window.__words);
    await mark(page, w0, 'missed');
    await page.evaluate(() => aloudNext());
    await mark(page, w1, 'hint');
    await page.locator('[data-al="finish"]').click();
    expect(await history(page)).toEqual({ [w0]: ['missed'], [w1]: ['hint'] });
    expect((await history(page))[w2], 'a word never asked was kept as a result').toBeUndefined();

    /* three more tests of w0 alone: the oldest falls off */
    for (const r of ['got', 'hint', 'missed']) {
      await page.evaluate((w) => { aloudStop(); aloudStart([W.find(x => x.w === w)]); }, w0);
      await expect.poll(() => page.evaluate(() => window.__words && window.__words.join())).toBe(w0);
      await mark(page, w0, r);         // its only word, so marking it ends the test
      await closing(page);
      await expect(page.locator('.al-res')).toBeVisible();
    }
    expect((await history(page))[w0]).toEqual(['got', 'hint', 'missed']);
  });

  /* Faults: one bad test called slipping, which would offer half the booklet after a bad day;
     a word deleted from the booklet still offered, with nothing to test it on; the worst words
     not first, so a long list loses them past the cap of eight; and Test again starting with
     the old test still on the line, so its goodbye is heard as the new test's first words. */
  test('two bad results in three make a word slipping, worst first, and test them again', async ({ page }) => {
    await stock(page);
    await lend(page);
    const [a, b, c] = await page.evaluate(() => W.filter(x => x.d).slice(0, 3).map(x => x.w));
    await page.evaluate(({ a, b, c }) => localStorage.setItem('vocab-aloud-history', JSON.stringify({
      [c]: ['hint', 'got', 'hint'],            // two bad: slipping, after a
      [a]: ['missed', 'hint', 'missed'],       // three bad: slipping, first
      [b]: ['got', 'got', 'missed'],           // one bad: a bad day, not slipping
      'no-longer-in-the-booklet': ['missed', 'missed'],
    })), { a, b, c });
    expect(await page.evaluate(() => aloudSlipping().map(x => x.w))).toEqual([a, c]);
    /* a one-word test run to its end, so its goodbye is still on the line when the button shows */
    await page.locator('.dest[data-dest="study"]').click();
    const d = await page.evaluate(() => W.filter(x => x.d)[3].w);
    await page.evaluate((w) => aloudStart([W.find(x => x.w === w)]), d);
    await expect.poll(() => page.evaluate(() => window.__words && window.__words.join())).toBe(d);
    await mark(page, d, 'got');
    await page.evaluate(() => aloudNext());
    await expect(page.locator('.al-res')).toBeVisible();
    await expect(page.locator('[data-al="again"]')).toHaveText('Test the 2 still slipping again');

    const closedBefore = await page.evaluate(() => window.__closed);
    await page.evaluate(() => { window.__words = null; });
    await page.locator('[data-al="again"]').click();
    await expect.poll(() => page.evaluate(() => window.__words && [...window.__words].sort().join())).toBe([a, c].sort().join());
    expect(await page.evaluate(() => window.__closed), 'the finished test was still on the line').toBeGreaterThan(closedBefore);
  });

  /* Fault: a reader's first test told about a "last time" there never was, or every word
     labelled "first time" when there is nothing for the label to be different from. */
  test('a first test shows no comparison, no labels and nothing slipping', async ({ page }) => {
    await stock(page);
    await lend(page);
    await page.evaluate(() => localStorage.removeItem('vocab-aloud-history'));
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    const w = await page.evaluate(() => window.__words[0]);
    await mark(page, w, 'missed');
    await page.locator('[data-al="finish"]').click();
    await expect(page.locator('.al-res')).toBeVisible();
    await expect(page.locator('.al-cmp')).toHaveCount(0);
    await expect(page.locator('.al-ch')).toHaveCount(0);
    await expect(page.locator('.al-slip')).toHaveCount(0);
    await expect(page.locator('.al-res li').first().locator('.al-trail i')).toHaveCount(1);
  });
});

/* Against last time: the end of a test compares with the last time these words were asked,
   and each word shows its last three results, this test's outlined. */
test.describe('against last time', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize(PHONE); });

  /* Runs a test of exactly these words, marks each with its result, and lets it end. */
  async function run(page, words, results) {
    await page.locator('.dest[data-dest="study"]').click();
    await page.evaluate((ws) => { aloudStop(); aloudStart(ws.map(w => W.find(x => x.w === w))); }, words);
    await expect.poll(() => page.evaluate(() => window.__words && window.__words.join())).toBe(words.join());
    for (let i = 0; i < words.length; i++) {
      await mark(page, words[i], results[i]);
      await page.evaluate(() => aloudNext());
    }
    await expect(page.locator('.al-res')).toBeVisible();
  }
  const rows = page => page.locator('.al-res ol li');

  /* Faults: compared with this test rather than the one before it (it is recorded first, so
     "last time" read afterwards is this time, and every test reads "the same as"); the count
     taken from the wrong end of the history; the squares in the wrong order or without this
     test's outlined; learned and slipped swapped; and on a phone, the squares pushed off the
     word's line. */
  test('says how this test compares, and shows each word moving', async ({ page }) => {
    await stock(page);
    await lend(page);
    const [a, b, c] = await page.evaluate(() => W.filter(x => x.d).slice(0, 3).map(x => x.w));
    await page.evaluate(({ a, b, c }) => localStorage.setItem('vocab-aloud-history', JSON.stringify({
      [a]: ['missed', 'hint'],      // last time wrong, now right: learned
      [b]: ['hint', 'got'],         // last time right, now wrong: slipped
      [c]: ['missed', 'missed'],    // last time wrong, now right: learned; and its oldest is
                                    // wrong too, so counting from the wrong end gives 0, not 1
    })), { a, b, c });
    await run(page, [a, b, c], ['got', 'hint', 'got']);

    /* last time 1 of 3 right (b); this time 2 (a and c) */
    await expect(page.locator('.al-cmp')).toHaveText('2 of 3 right first time, up from 1 when you last tested these.');
    await expect(page.locator('.al-cmp b')).toHaveText('up from 1');
    const r = rows(page);
    await expect(r.nth(0).locator('.al-ch')).toHaveText('learned');
    await expect(r.nth(1).locator('.al-ch')).toHaveText('slipped');
    await expect(r.nth(0).locator('.al-trail i')).toHaveCount(3);
    expect(await r.nth(0).locator('.al-trail i').evaluateAll(is => is.map(i => i.className)))
      .toEqual(['t-missed', 't-hint', 't-got now']);
    expect(await r.nth(1).locator('.al-trail i').evaluateAll(is => is.map(i => i.className)))
      .toEqual(['t-hint', 't-got', 't-hint now']);
    for (let i = 0; i < 3; i++) {
      const box = await r.nth(i).evaluate(li => {
        const top = s => Math.round(li.querySelector(s).getBoundingClientRect().top + li.querySelector(s).getBoundingClientRect().height / 2);
        return [Math.abs(top('.al-trail') - top('.al-m')), li.scrollWidth - li.clientWidth];
      });
      expect(box[0], 'the squares are not on the word\'s line').toBeLessThan(4);
      expect(box[1], 'the row runs off the side').toBe(0);
    }
    /* and the history now ends with this test, three kept */
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('vocab-aloud-history')))[a]).toEqual(['missed', 'hint', 'got']);
  });

  /* Faults: words with no last time counted as last time wrong, so a test of new words reads
     as a great improvement; and the headline claiming every word was compared. */
  test('compares only the words that had a last time, and says so', async ({ page }) => {
    await stock(page);
    await lend(page);
    const [a, b, c] = await page.evaluate(() => W.filter(x => x.d).slice(0, 3).map(x => x.w));
    await page.evaluate(({ a }) => localStorage.setItem('vocab-aloud-history', JSON.stringify({ [a]: ['got'] })), { a });
    await run(page, [a, b, c], ['got', 'got', 'missed']);
    await expect(page.locator('.al-cmp')).toHaveText('2 of 3 right first time. Of the 1 you had tested before, 1 right, the same as last time.');
    await expect(rows(page).nth(1).locator('.al-ch')).toHaveText('first time');
    await expect(rows(page).nth(0).locator('.al-ch')).toHaveCount(0);
  });

  /* Faults: signed in, still kept on the device, so a phone and a laptop compare with
     different last times; what this device kept before the move thrown away, or adopted for a
     word no longer in the booklet; the device copy dropped before the account has the results,
     so a failed save loses them; and the column used before aloud-results.sql has made it. */
  test('signed in, the results go to the account, carrying what the device had', async ({ page }) => {
    await stock(page);
    await lend(page);
    const [a, b, c] = await page.evaluate(() => W.filter(x => x.d).slice(0, 3).map(x => x.w));
    const key = 'vocab-aloud-history';
    /* the account's rows: a has two results there; c only on this device, from before */
    await page.evaluate(({ a, b, c, key }) => {
      cloudStore.takeTested([{ w: a, tested: ['missed', 'missed'] }, { w: b, tested: [] }]);
      store = cloudStore;
      localStorage.setItem(key, JSON.stringify({ [a]: ['got'], [c]: ['hint'], gone: ['missed'] }));
      window.__saved = []; window.__realSave = cloudStore.saveTested;
      cloudStore.saveTested = async (t) => { window.__saved.push(JSON.parse(JSON.stringify(t))); Object.assign(cloudStore.tested, t); return true; };
    }, { a, b, c, key });
    await run(page, [a, b], ['got', 'hint']);
    /* compared with the account's last time for a, not the device's */
    await expect(page.locator('.al-cmp')).toHaveText('1 of 2 right first time. Of the 1 you had tested before, 1 right, up from 0.');
    expect(await page.evaluate(() => window.__saved)).toEqual([{ [a]: ['missed', 'missed', 'got'], [b]: ['hint'], [c]: ['hint'] }]);
    await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), key)).toBeNull();

    /* a save that fails keeps the device copy, and says so */
    await page.evaluate(({ c, key }) => {
      localStorage.setItem(key, JSON.stringify({ [c]: ['hint'] }));
      cloudStore.saveTested = window.__realSave;   // the real one: no database here, so it fails
    }, { c, key });
    await run(page, [a], ['got']);
    await expect.poll(() => page.evaluate(() => document.getElementById('sync').textContent)).toContain('did not reach your account');
    expect(await page.evaluate((k) => localStorage.getItem(k), key)).not.toBeNull();

    /* before the column exists, the device is where results go, signed in or not */
    await page.evaluate(({ key }) => { cloudStore.takeTested([{ w: 'x' }]); localStorage.removeItem(key); }, { key });
    expect(await page.evaluate(() => cloudStore.testedCol)).toBe(false);
    await run(page, [b], ['got']);
    expect(JSON.parse(await page.evaluate((k) => localStorage.getItem(k), key))).toEqual({ [b]: ['got'] });
  });
});

/* Two faults from a real test (December 2026): the summary came up four seconds after the last
   word was marked, the pause meant for a next card there was none of; and the examiner, left to
   choose its own kind of question, said "Final word: sycophantic. Which word means flattering
   the powerful excessively to gain something?" — the word and its meaning in one breath. */
test.describe('asking and ending', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize(PHONE); });

  /* Faults, all from real tests (December 2026): the last word waiting out the card's pause
     before the results, the reader in front of a finished test; then, going straight there,
     the summary taking the screen while the examiner was still talking about the last answer;
     the examiner never told the test is over; and a summary that waits for ever on a voice
     that never says so. */
  test('the last card stays until the examiner has said the test is over, then the summary opens', async ({ page }) => {
    await stock(page);
    await lend(page, { pause: 60000 });
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    const words = await page.evaluate(() => window.__words);
    for (const w of words.slice(0, -1)) { await mark(page, w, 'got'); await page.evaluate(() => aloudNext()); }
    /* its comment is still playing when the mark arrives */
    await page.evaluate(() => aloudEvent({ type: 'output_audio_buffer.started' }));
    await mark(page, words.at(-1), 'got');
    expect((await outputs(page)).at(-1), 'the examiner was not told the test is over').toEqual({ done: true });
    await page.waitForTimeout(300);
    await expect(page.locator('.al-res'), 'the summary came while the examiner was speaking').toHaveCount(0);
    await expect(page.locator('.al-card .fc-stamp')).toHaveText('Got it');
    await expect(page.locator('.al-movenote')).toHaveText('That was the last word');
    await expect(page.locator('[data-al="next"]'), 'a button to press, which the reader turned down').toHaveCount(0);

    /* the closing words arrive; the voice is still saying them */
    await page.evaluate(() => {
      aloudEvent({ type: 'response.created' });
      aloudEvent({ type: 'response.output_audio_transcript.delta', item_id: 'bye', delta: "That's the end of the test. Here's your summary." });
      aloudEvent({ type: 'response.done', response: { output: [] } });
    });
    await expect(page.locator('.al-said')).toHaveText("That's the end of the test. Here's your summary.");
    await page.waitForTimeout(300);
    await expect(page.locator('.al-res'), 'the summary came before the voice had stopped').toHaveCount(0);
    await page.evaluate(() => aloudEvent({ type: 'output_audio_buffer.stopped' }));
    await expect(page.locator('.al-res')).toBeVisible({ timeout: 1000 });
    expect(await page.evaluate(() => window.__closed), 'the call was left open').toBe(1);
  });

  test('the summary does not wait for ever: not for a voice that never stops, nor for words that never come', async ({ page }) => {
    await stock(page);
    await lend(page, { pause: 60000 });
    await page.evaluate(() => { aloudCloseWait = 400; });
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    const words = await page.evaluate(() => window.__words);
    for (const w of words.slice(0, -1)) { await mark(page, w, 'got'); await page.evaluate(() => aloudNext()); }
    await mark(page, words.at(-1), 'got');
    await page.evaluate(() => aloudEvent({ type: 'response.done', response: { output: [] } }));
    await expect(page.locator('.al-res')).toHaveCount(0);
    await expect(page.locator('.al-res'), 'waited for a stop that never came').toBeVisible({ timeout: 1500 });

    /* again, and this time the examiner says nothing at all */
    await page.evaluate((w) => { aloudStop(); aloudStart([W.find(x => x.w === w)]); }, words[0]);
    await expect.poll(() => page.evaluate(() => window.__words && window.__words.join())).toBe(words[0]);
    await mark(page, words[0], 'got');
    await page.waitForTimeout(300);
    await expect(page.locator('.al-res')).toHaveCount(0);
    await expect(page.locator('.al-res'), 'waited for words that never came').toBeVisible({ timeout: 1500 });
  });

  /* Fault: a voice that had already stopped when its last words were all in, and a summary that
     then waited out the whole limit for a stop that had happened. */
  test('a voice already quiet when the closing words are in opens the summary at once', async ({ page }) => {
    await stock(page);
    await lend(page, { pause: 60000 });
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    const words = await page.evaluate(() => window.__words);
    await page.evaluate((w) => { aloudStop(); aloudStart([W.find(x => x.w === w)]); }, words[0]);
    await expect.poll(() => page.evaluate(() => window.__words && window.__words.join())).toBe(words[0]);
    await mark(page, words[0], 'got');
    await page.evaluate(() => {
      aloudEvent({ type: 'output_audio_buffer.started' });
      aloudEvent({ type: 'output_audio_buffer.stopped' });
      aloudEvent({ type: 'response.done', response: { output: [] } });
    });
    await expect(page.locator('.al-res')).toBeVisible({ timeout: 500 });
  });

  /* Faults: the first word sent with no kind of question, which is where the examiner chose its
     own; a later word sent with none; the describing kind without the rule against saying the
     word; and every word given the same kind. */
  test('each word goes to the examiner with its kind of question and that kind\'s rule', async ({ page }) => {
    await stock(page);
    await lend(page, { pause: 60000 });
    await begin(page);
    await expect.poll(() => page.evaluate(() => !!window.__words)).toBe(true);
    const words = await page.evaluate(() => window.__words);
    const [opening, first] = await page.evaluate(() => window.__sent.slice(0, 2));
    expect(opening.item.role).toBe('system');
    expect(opening.item.content[0].text).toMatch(new RegExp(`^Word 1 of ${words.length}: ${words[0]}\\. Say "${words[0]}" and ask what it means`));
    expect(first.type, 'the examiner spoke before it had the first word').toBe('response.create');
    await mark(page, words[0], 'got');
    await page.evaluate(() => aloudNext());
    const [out] = await outputs(page);
    expect(out.ask).toContain(`Describe the meaning of "${words[1]}"`);
    expect(out.ask).toContain(`Do not say "${words[1]}" or any form of it`);
  });

  /* Faults: a word asked for a sentence of the reader's own, which the reader asked to be rid of
     (a reader who does not know the meaning has no honest sentence to give); a word with a note
     not asked against its near word, in the place the sentence had; one without a note asked
     about a near word it has none of; and a word sent without the rule for its hint. */
  test('a word is asked what it means or which word it is, never for a sentence, and each carries the hint rule', async ({ page }) => {
    await stock(page);
    const asks = await page.evaluate(() => {
      const ws = Array.from({ length: 8 }, (_, i) => ({ w: 'w' + i }));
      const noted = ws.map(x => ({ ...x, n: 'not to be confused with v' }));
      return { plain: ws.map((_, i) => aloudAsk(ws, i)), noted: noted.map((_, i) => aloudAsk(noted, i)) };
    });
    for (const a of [...asks.plain, ...asks.noted]) {
      expect(a).not.toContain('sentence of their own');
      expect(a).toContain('call give_hint');
      expect(a).toContain('Never make up a hint of your own');
    }
    expect(asks.plain[0]).toContain('ask what it means');
    expect(asks.plain[1]).toContain('Describe the meaning of "w1"');
    expect(asks.plain[2], 'no note, no near word').toContain('ask what it means');
    expect(asks.plain.filter(a => a.includes('the near word'))).toHaveLength(0);
    expect(asks.noted[2]).toContain('the near word in its note');
    expect(asks.noted[5]).toContain('the near word in its note');
  });
});

/* The hint (December 2026). The examiner wrote its own and gave the meaning in other words —
   for stipulation, "a condition someone insists on before agreeing to something". Run 108
   times against the model it did so 39 times; with the hint the booklet's, handed over through
   give_hint, none. And it promised a hint and marked the word in the same breath, so the
   reader moved on without it: the booklet holds such a mark back. */
test.describe('the hint', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize(PHONE); });

  const PHOTO = { src: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/Loom.jpg/500px-Loom.jpg', by: 'A', lic: 'CC BY 4.0', page: 'https://commons.wikimedia.org/wiki/File:Loom.jpg' };
  const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAADklEQVR4nGNoQAIMODkAXzYSAY5zHKsAAAAASUVORK5CYII=', 'base64');

  /* Two cards of the reader's own, as a test is started with them: the first is asked what it
     means, the second which word it is. */
  async function two(page, first = {}, second = {}, again = false) {
    if (!again) {
      await page.route(/https:\/\/(upload|thumb)\.wikimedia\.org\/.*/, r => r.fulfill({ body: PIXEL, contentType: 'image/png' }));
      await stock(page);
      await lend(page, { pause: 60000 });
      await page.locator('.dest[data-dest="study"]').click();
    }
    await page.evaluate(({ first, second, photo }) => {
      const base = { p: 'noun', a: 'عربي', i: JSON.stringify(photo) };
      const a = { ...base, w: 'stipulation', d: 'A specific condition attached to an agreement.', e: 'She accepted the job with one *stipulation*: she would never work weekends.', ...first };
      const b = { ...base, w: 'persevere', p: 'verb', d: 'To keep going despite difficulty.', e: 'He *persevered* through three rejections before the paper was accepted.', ...second };
      aloudStop(); aloudStart([a, b]);
    }, { first, second, photo: PHOTO });
    await expect.poll(() => page.evaluate(() => !!(A && A.t))).toBe(true);
  }
  const askHint = page => page.evaluate(() => aloudEvent({ type: 'response.done', response: { output: [
    { type: 'function_call', name: 'give_hint', call_id: 'h' + Math.random(), arguments: '{}' }] } }));
  const say = (page, text) => page.evaluate((text) => {
    aloudEvent({ type: 'response.created' });
    aloudEvent({ type: 'response.output_audio_transcript.delta', item_id: 'x', delta: text });
  }, text);

  /* Faults: the hint the examiner's own; the asterisks that mark the word read out; no picture
     with it; and the picture left up once the word is marked. */
  test('asked what a word means, the hint is its example sentence, with its picture', async ({ page }) => {
    await two(page);
    await askHint(page);
    const [hint] = (await answers(page)).filter(o => 'hint' in o);
    expect(hint.hint).toBe('Here it is in a sentence: "She accepted the job with one stipulation: she would never work weekends."');
    expect(await page.evaluate(() => window.__sent.at(-1).type), 'the examiner was not asked to say it').toBe('response.create');
    await say(page, hint.hint);
    const img = page.locator('.al-pic img');
    await expect(img).toBeVisible();
    await expect(img).toHaveAttribute('src', PHOTO.src);
    /* below the examiner's words, as wide as they are */
    const [said, pic] = await Promise.all([page.locator('.al-said').boundingBox(), img.boundingBox()]);
    expect(pic.y).toBeGreaterThanOrEqual(said.y + said.height);
    expect(Math.abs(pic.width - said.width)).toBeLessThan(2);
    /* and on a laptop, where the words widen to 620px: the picture was left at 560 */
    await page.setViewportSize({ width: 1280, height: 800 });
    const [said2, pic2] = await Promise.all([page.locator('.al-said').boundingBox(), img.boundingBox()]);
    expect(Math.abs(pic2.width - said2.width)).toBeLessThan(2);
    expect(Math.abs(pic2.x - said2.x)).toBeLessThan(2);
    await page.setViewportSize(PHONE);
    await page.evaluate(() => aloudEvent({ type: 'input_audio_buffer.committed' }));
    await mark(page, 'stipulation', 'hint');
    await expect(page.locator('.al-card .fc-stamp')).toHaveText('With a hint');
    await expect(page.locator('.al-pic')).toHaveCount(0);
  });

  /* Faults: the word left in the sentence when the reader is looking for it — in any form, as
     "persevered" is of persevere; and the picture's name, read out by a screen reader, being
     the very word. */
  test('asked which word it is, the hint leaves the word out, and the picture does not name it', async ({ page }) => {
    await two(page);
    await mark(page, 'stipulation', 'got');
    await page.evaluate(() => aloudNext());
    await askHint(page);
    const [hint] = (await answers(page)).filter(o => 'hint' in o);
    expect(hint.hint).toBe('Here is a sentence with the word left out: "He blank through three rejections before the paper was accepted."');
    expect(hint.hint.toLowerCase()).not.toContain('persever');
    await expect(page.locator('.al-pic img')).toHaveAttribute('alt', 'The picture for this word');
  });

  /* Faults: a two-meaning card's picture shown beside a sentence that uses the other meaning
     (loom: a weaving loom, and "Dark clouds loomed"); and a picture with pictures switched off. */
  test('no picture on a card with two meanings, nor with pictures off; the sentence still comes', async ({ page }) => {
    await two(page, { d: 'A machine for weaving cloth. As a verb: to appear large and threatening.' });
    await askHint(page);
    await expect.poll(async () => (await answers(page)).filter(o => 'hint' in o).length).toBe(1);
    await expect(page.locator('.al-pic')).toHaveCount(0);

    await two(page, {}, {}, true);
    await page.evaluate(() => document.body.classList.add('nopics'));
    await askHint(page);
    await expect.poll(async () => (await answers(page)).filter(o => 'hint' in o).length).toBeGreaterThan(0);
    await expect(page.locator('.al-pic')).toHaveCount(0);

    /* the test for two meanings, against the ways enrichment writes them, and plain cards */
    const seen = await page.evaluate(() => [
      'A machine for weaving cloth. As a verb: to appear large and threatening.',
      'Fragrant smoke burned in worship. As a verb (stress the second syllable): to enrage.',
      'A place of refuge and safety; also the holiest part of a temple or church.',
      'A permanent fund given to support an institution. Also, a natural gift a person is born with.',
      'A specific condition attached to an agreement.',
      'Hard to believe; not convincing.',
      'Also-ran: a loser in a race.',
    ].map(d => twoMeanings({ d })));
    expect(seen).toEqual([true, true, true, true, false, false, false]);
  });

  /* Faults: a word marked missed with no hint ever given; a hint promised and the word marked in
     the same breath, before the reader said anything; and an examiner that will not give the
     hint holding the test still for ever. */
  test('a mark before the hint, or before the reader has answered it, is not taken', async ({ page }) => {
    await two(page);
    const markNow = (result) => page.evaluate((result) => aloudEvent({ type: 'response.done', response: { output: [
      { type: 'function_call', name: 'mark_word', call_id: 'm' + Math.random(), arguments: JSON.stringify({ word: 'stipulation', result, reason: 'r' }) }] } }), result);
    await markNow('missed');
    expect((await answers(page)).at(-1)).toEqual({ accepted: false, why: expect.stringContaining('they have not had the hint') });
    await expect(page.locator('.al-card'), 'marked before any hint').toHaveCount(0);

    /* the hint and the mark in one breath */
    await page.evaluate(() => aloudEvent({ type: 'response.done', response: { output: [
      { type: 'function_call', name: 'give_hint', call_id: 'h1', arguments: '{}' },
      { type: 'function_call', name: 'mark_word', call_id: 'm1', arguments: JSON.stringify({ word: 'stipulation', result: 'missed', reason: 'r' }) }] } }));
    const a = await answers(page);
    expect(a.at(-2)).toHaveProperty('hint');
    expect(a.at(-1)).toEqual({ accepted: false, why: expect.any(String) });
    await expect(page.locator('.al-card')).toHaveCount(0);
    await expect(page.locator('.al-pic img')).toBeVisible();

    /* after it, and before the reader has said anything */
    await markNow('missed');
    expect((await answers(page)).at(-1)).toEqual({ accepted: false, why: expect.stringContaining('not answered since the hint') });
    await expect(page.locator('.al-card')).toHaveCount(0);

    /* the reader answers: now it is taken */
    await page.evaluate(() => aloudEvent({ type: 'input_audio_buffer.committed' }));
    await markNow('missed');
    await expect(page.locator('.al-card .fc-stamp')).toHaveText('Missed');

    /* and an examiner that will not give a hint is let through after twice */
    await page.evaluate(() => aloudNext());
    for (let i = 0; i < 2; i++) await page.evaluate(() => aloudEvent({ type: 'response.done', response: { output: [
      { type: 'function_call', name: 'mark_word', call_id: 'n' + Math.random(), arguments: JSON.stringify({ word: 'persevere', result: 'missed', reason: 'r' }) }] } }));
    await expect(page.locator('.al-card')).toHaveCount(0);
    await page.evaluate(() => aloudEvent({ type: 'response.done', response: { output: [
      { type: 'function_call', name: 'mark_word', call_id: 'n3', arguments: JSON.stringify({ word: 'persevere', result: 'missed', reason: 'r' }) }] } }));
    await expect(page.locator('.al-card .fc-stamp')).toHaveText('Missed');
  });

  /* Fault: a second hint when the rules give one; asked again, the examiner is told to give the
     answer, and it is not handed a second hint to say. */
  test('a second hint is not given', async ({ page }) => {
    await two(page);
    await askHint(page);
    await askHint(page);
    const a = (await answers(page)).filter(o => 'hint' in o || 'why' in o);
    expect(a).toHaveLength(2);
    expect(a[1]).toEqual({ why: expect.stringContaining('say the Arabic') });
  });

  /* Fault: a turn that came in two parts shown joined, "a quick hint from the example.Hint: it's
     a condition", as the reader saw it. */
  test('two parts of one turn are shown with a space between them', async ({ page }) => {
    await two(page);
    await page.evaluate(() => {
      aloudEvent({ type: 'response.created' });
      aloudEvent({ type: 'response.output_audio_transcript.delta', item_id: 'p1', delta: 'Here is a quick hint from the example.' });
      aloudEvent({ type: 'response.output_audio_transcript.delta', item_id: 'p2', delta: 'Hint: think of a job offer.' });
      aloudEvent({ type: 'response.output_audio_transcript.delta', item_id: 'p2', delta: ' Try again.' });
    });
    await expect(page.locator('.al-said')).toHaveText('Here is a quick hint from the example. Hint: think of a job offer. Try again.');
  });

  /* Fault: the examiner's words, the marked card and now the picture taller than a phone, and
     centred past the height they had, so their top climbed up under the count and Close. */
  test('a tall screen scrolls from the top instead of running under the count and Close', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 600 });
    await two(page);
    await askHint(page);
    await say(page, 'Here it is in a sentence: "She accepted the job with one stipulation: she would never work weekends." ' + 'Take your time, and try once more when you are ready. '.repeat(4));
    const [top, talk] = await Promise.all([page.locator('.fc-top').boundingBox(), page.locator('.al-talk').boundingBox()]);
    expect(talk.y, 'the words ran up under the count').toBeGreaterThanOrEqual(top.y + top.height);
    await page.locator('.al-pic img').scrollIntoViewIfNeeded();
    await expect(page.locator('.al-pic img')).toBeInViewport();
  });
});
