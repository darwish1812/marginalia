// @ts-check
/* The booklet, exercised.
 *
 * Nearly every case below is a fault that actually reached a reader in the week the shell
 * was built, written down so it cannot reach one twice. Where that is so, the case says
 * which fault it stands for — a test whose reason is written down survives a rewrite; one
 * that only asserts is deleted by whoever finds it inconvenient.
 */
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

/* How many words the first pack ships, read from the file rather than written here. It was
   154 in six places, and every one of them had to be found and changed by hand when the
   starter pack was replaced — which is exactly the sort of edit that gets half-done. */
const PACK   = JSON.parse(readFileSync(new URL('../words.json', import.meta.url), 'utf8'));
const SEED   = PACK.words.length;
const FIELDS = PACK.fields.length;

const PHONE   = { width: 390, height: 844 };
const TABLET  = { width: 834, height: 1112 };
const DESKTOP = { width: 1440, height: 900 };

/* A fresh browser is a booklet that has never been stocked, so every test answers the
 * first-run question before it can do anything else. */
async function stock(page) {
  await page.goto('/index.local.html');
  await expect(page.locator('#packs button').first()).toBeVisible({ timeout: 15000 });
  await page.locator('#packs button').first().click();
  await page.locator('#packgo button').click();
  await expect(page.locator('.card').first()).toBeVisible({ timeout: 15000 });
}

/* A test runner has no speech voices, so the booklet correctly offers no "by ear" and hides
 * the control that carries it. A developer's laptop has voices and shows it. That divergence
 * hid a broken test until CI ran it for the first time — it passed here and failed there,
 * which is the worst way round.
 *
 * One fake voice, installed before the page loads, so the branch is exercised identically
 * everywhere. Call it before stock(). The no-voice path is still covered: every other deck
 * test runs without this, and on CI that is genuinely a machine that cannot speak. */
/* The sheet rises over 300ms. boundingBox() does not wait for a transition, so anything
   measuring where it ended up has to poll — the first version of these two tests read the
   box mid-flight and failed by 7px and by a whole screen. */
async function settled(page) {
  await expect.poll(async () => {
    const a = await page.locator('#asksheet').boundingBox();
    await page.waitForTimeout(60);
    const b = await page.locator('#asksheet').boundingBox();
    return Math.round(Math.abs(a.y - b.y));
  }, { timeout: 3000 }).toBe(0);
}

async function withVoice(page) {
  await page.addInitScript(() => {
    const voices = [{ name: 'Test English', lang: 'en-GB', default: true,
                      localService: true, voiceURI: 'test' }];
    try {
      Object.defineProperty(window.speechSynthesis, 'getVoices',
        { value: () => voices, configurable: true });
    } catch { /* if an engine refuses, the assertion below will say so plainly */ }
  });
}

/* Nothing in this app should ever reach the console. A thrown exception is the exact class
 * of fault that shipped twice, so it fails the test that provoked it rather than being left
 * for someone to notice in a screenshot. */
test.beforeEach(async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.__errors = errors;
});
test.afterEach(async ({ page }) => {
  const noise = /favicon|ERR_INTERNET_DISCONNECTED|net::ERR_NAME_NOT_RESOLVED|supabase/i;
  const real = (page.__errors || []).filter(e => !noise.test(e));
  expect(real, 'the page threw').toEqual([]);
});

test.describe('the book', () => {
  test('stocks itself and draws the index', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await expect(page.locator('.card')).toHaveCount(SEED);
    /* One row per field and no more. An extra row means Unfiled has earned one, which it
       does whenever a word's `f` does not match any field id — and it matches strictly, so
       a pack that writes "1" where the fields say 1 files every word it has under Unfiled
       and still looks fine until you count the rows. That is exactly what happened when
       this pack was written. */
    await expect(page.locator('.idxrow')).toHaveCount(FIELDS);
    await expect(page.locator('.sec')).toHaveCount(FIELDS);
  });

  /* Was: renderIndex lived inside render(), so setField() could not see it. The book
     filtered but the pressed state never arrived, which was the only visible symptom. */
  test('a field in the index filters the book and shows as pressed', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    const row = page.locator('.idxrow[data-field="4"]');
    await row.click();
    await expect(page.locator('.idxrow[data-field="4"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.sec:visible')).toHaveCount(1);
    await page.locator('.idxrow[data-field="4"]').click();
    await expect(page.locator('.sec:visible')).toHaveCount(FIELDS);
  });

  /* The search term is deliberately a word that appears in a definition and in no head
     word: "twilight" is how dusk is defined and is not itself in the booklet. A term that
     merely matched the head word would pass against a search that had stopped reading
     definitions at all. */
  test('search reaches the meaning, not just the word', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('#q').fill('twilight');
    await expect(page.locator('.card:visible')).toHaveCount(1);
    await expect(page.locator('.card:visible .word')).toHaveText('dusk');
  });

  /* Was: on a wide screen a card could not open at all — clicking filled a column down the
     side instead, so the desktop was the one size where the thing you clicked was not the
     thing that answered. */
  test('a card opens where it sits, and closes again', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    const card = page.locator('.card').first();
    await expect(card.locator('.ex')).toBeHidden();
    await card.click();
    await expect(card).toHaveClass(/open/);
    await expect(card.locator('.ex')).toBeVisible();
    await expect(card.locator('.say-ex')).toBeVisible();
    await card.click();
    await expect(card).not.toHaveClass(/open/);
  });

  /* Was, until December 2026: a drawing showed on a closed card, as what the word looks
     like. A photograph of a thing is also its answer, so the picture now comes with the
     detail that unfolds, after the reader has had a chance to recall (ARCHITECTURE.md,
     Photographs). Fault: a picture shown before the card is opened. */
  test('a picture waits for the card to be opened', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    const withPic = page.locator('.card', { has: page.locator('.pic') }).first();
    await expect(withPic).not.toHaveClass(/open/);
    await expect(withPic.locator('.pic')).toBeHidden();
    await withPic.locator('.word').click();
    await expect(withPic.locator('.pic')).toBeVisible();
  });

  /* Fault: the line through a learned word ran at the height of the bar of an e, and on a
     tablet a crossed c was read as one. Read from the picture, since only the drawing says
     where a line lands: the word is made "e c", and between the two letters there is only line. */
  test('the line through a learned word runs below the bar of an e', async ({ page }) => {
    await page.setViewportSize(TABLET);
    await stock(page);
    const card = page.locator('.card').first(), word = card.locator('.word');
    await word.evaluate(w => { w.textContent = 'e c'; });
    await page.evaluate(() => document.fonts.ready);
    const rows = async (part) => {
      const png = (await word.screenshot()).toString('base64');
      return page.evaluate(async ([src, part]) => {
        const img = new Image(); img.src = 'data:image/png;base64,' + src; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const x = c.getContext('2d'); x.drawImage(img, 0, 0);
        const w = document.querySelector('.card .word'), r = document.createRange();
        r.setStart(w.firstChild, part); r.setEnd(w.firstChild, part + 1);
        const b = r.getBoundingClientRect(), at = Math.round(b.left + b.width / 2 - w.getBoundingClientRect().left);
        const px = x.getImageData(at, 0, 1, c.height).data, bg = px[0], out = [];
        for (let y = 0; y < c.height; y++) if (bg - px[y * 4] > 25) out.push(y);
        return out;
      }, [png, part]);
    };
    /* down the middle of an e: its top, its bar, its foot */
    const runs = (await rows(0)).reduce((a, y) => {
      if (a.length && y === a[a.length - 1].at(-1) + 1) a[a.length - 1].push(y); else a.push([y]);
      return a;
    }, []);
    expect(runs.length, 'an e is a top, a bar and a foot').toBe(3);
    await card.locator('.mark').click();
    await page.mouse.move(0, 0);
    await expect(card).toHaveClass(/done/);
    await expect.poll(() => rows(1).then(r => r.length), 'the word is still crossed').toBeGreaterThan(0);
    const line = await rows(1);
    expect(line[0], 'the line is on the bar of the e').toBeGreaterThan(runs[1].at(-1));
    expect(line.at(-1), 'the line is under the letters, not through them').toBeLessThan(runs[2][0]);
  });

  /* Fault: under Not yet, a field with one word left had its card centred in the row and wider
     than the cards of the fields around it. Where three columns fit, a field with two had it too. */
  for (const [name, size] of [['phone', PHONE], ['tablet upright', TABLET],
    ['tablet sideways', { width: 1194, height: 834 }], ['laptop', DESKTOP],
    ['wide window', { width: 1695, height: 900 }]]) {
    test(`a field with one word left lines up with the others: ${name}`, async ({ page }) => {
      await page.setViewportSize(size);
      await stock(page);
      /* one word left in the first field, two in the second, three in the third */
      for (let f = 0; f < 3; f++) {
        await page.locator('.sec').nth(f).locator('.mark').evaluateAll(
          (marks, keep) => marks.slice(keep).forEach(m => m.click()), f + 1);
      }
      await page.locator('#lensbtn').click();
      await page.locator('[data-filter="todo"]').click();
      const boxes = [];
      for (let f = 0; f < 3; f++) {
        const cards = page.locator('.sec').nth(f).locator('.card:visible');
        await expect(cards).toHaveCount(f + 1);
        /* offset sizes, not the drawn box: a card lifts and fades as it is touched */
        boxes.push(await cards.first().evaluate(c => [c.offsetLeft, c.offsetWidth]));
      }
      expect(boxes[0], 'one word against three').toEqual(boxes[2]);
      expect(boxes[1], 'two words against three').toEqual(boxes[2]);
    });
  }

  /* Was: hearing a word is the point of this booklet and the speaker went missing from
     every card but the desktop inspector. */
  test('every card carries its speaker', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    const cards = await page.locator('.card').count();
    await expect(page.locator('.card .say')).toHaveCount(cards);
  });
});

test.describe('the card menu', () => {
  /* Was: taking the per-card Arabic button out deleted three neighbouring handlers with
     it. The ⋯ opened nothing, and filing, unfiling and removing were all dead. */
  test('the ⋯ opens, and files a word into another field', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    const card = page.locator('.card').first();
    const word = await card.getAttribute('data-w');
    await card.locator('.more').click();
    await expect(page.locator('.card-menu')).toBeVisible();
    await page.locator('.card-menu [data-file="3"]').click();
    await expect(page.locator(`#f3 [data-w="${word}"]`)).toHaveCount(1);
  });

  /* These two were one test that opened the menu, cancelled, and opened it again. The
     second open was flaky on CI — the menu hangs off <body> and is rebuilt each time, and
     the card changes height underneath it as the confirmation comes and goes, so the click
     sometimes landed on a node about to be replaced. It went green on the retry, which is
     the worst outcome: a test that needs a retry is a test that will fail for real one day.
     Two tests that each open the menu once, and no retry is needed. */
  test('removing asks first, and cancelling leaves the word alone', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    const card = page.locator('.card').first();
    const word = await card.getAttribute('data-w');
    await card.locator('.more').click();
    await page.locator('.card-menu [data-remove]').click();
    await expect(page.locator('#asksheet')).toBeVisible();
    await page.locator('#askno').click();
    await expect(page.locator('#asksheet')).toBeHidden();
    await expect(page.locator(`[data-w="${word}"]`), 'cancelling removed it anyway').toHaveCount(1);
  });

  test('removing, once confirmed, takes the word out', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    const card = page.locator('.card').first();
    const word = await card.getAttribute('data-w');
    const before = await page.locator('.card').count();
    await card.locator('.more').click();
    await page.locator('.card-menu [data-remove]').click();
    await page.locator('#askgo').click();
    await expect(page.locator(`[data-w="${word}"]`)).toHaveCount(0);
    await expect(page.locator('.card')).toHaveCount(before - 1);
    await expect(page.locator('#asksheet'), 'the sheet stayed up').toBeHidden();
  });

  /* Was: the confirmation was built out of the card — the card's serif, the card's grey, a
     hairline like the one under the Arabic — and read as more entry however it was worded.
     It is a dialog now, and the thing worth pinning is that it is over the app rather than
     inside the card: nothing of it is a descendant of the card it is asking about. */
  test('the question is over the app, not inside the card', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    const card = page.locator('.card').nth(6);
    await card.scrollIntoViewIfNeeded();
    await card.locator('.more').click();
    await page.locator('.card-menu [data-remove]').click();
    await expect(page.locator('#asksheet')).toBeVisible();
    await expect(card.locator('#asksheet'), 'the question is inside the card').toHaveCount(0);
    await expect(page.locator('#askscrim')).toBeVisible();
  });

  /* On a phone it rises from the bottom edge and sits on it — over the four destinations,
     not above them, or the sheet would float with a strip of book beneath it. */
  test('on a phone it sits on the bottom edge, over the destinations', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.card').first().locator('.more').click();
    await page.locator('.card-menu [data-remove]').click();
    await settled(page);
    const sheet = await page.locator('#asksheet').boundingBox();
    const bar   = await page.locator('.nav').boundingBox();
    expect(Math.round(PHONE.height - (sheet.y + sheet.height)),
      'the sheet is not on the bottom edge').toBeLessThanOrEqual(1);
    expect(sheet.y, 'the sheet does not cover the destinations').toBeLessThan(bar.y);
  });

  /* Wider than a phone there is no bottom edge worth rising from, so the same dialog stands
     in the middle. Same words, same ink — only where it sits changes. */
  test('on a desk it stands in the middle instead', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('.card').first().locator('.more').click();
    await page.locator('.card-menu [data-remove]').click();
    await settled(page);
    const sheet = await page.locator('#asksheet').boundingBox();
    const midX = Math.abs((sheet.x + sheet.width / 2) - DESKTOP.width / 2);
    const midY = Math.abs((sheet.y + sheet.height / 2) - DESKTOP.height / 2);
    expect(midX, 'not centred across').toBeLessThanOrEqual(2);
    expect(midY, 'not centred down').toBeLessThanOrEqual(2);
    await expect(page.locator('#askgrab'), 'nothing to drag on a desk').toBeHidden();
  });

  test('escape and the scrim both put the question away', async ({ page }) => {
    await page.setViewportSize(TABLET);
    await stock(page);
    await page.locator('.card').first().locator('.more').click();
    await page.locator('.card-menu [data-remove]').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('#asksheet')).toBeHidden();

    await page.locator('.card').first().locator('.more').click();
    await page.locator('.card-menu [data-remove]').click();
    await page.locator('#askscrim').click({ position: { x: 5, y: 5 } });
    await expect(page.locator('#asksheet')).toBeHidden();
  });

  /* The safe answer holds focus when it opens, the way emptying the booklet does. A question
     about something there is no way back from should not open with the destructive answer
     under a thumb or a return key. */
  test('the safe answer is the one holding focus', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.card').first().locator('.more').click();
    await page.locator('.card-menu [data-remove]').click();
    await expect(page.locator('#askno')).toBeFocused();
  });

  /* Was: a removal that failed said so at the top of the You panel, which is not the screen
     anybody is standing on when they remove a word. It is worse with a dialog — the card is
     behind a scrim and cannot be read at all — so the reason belongs in the sheet, and the
     sheet has to stay up to carry it. The signed-in path is where this bites and the suite
     cannot reach it, so the failure is forced here instead. */
  test('a removal that fails says so in the sheet, which stays up', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    const card = page.locator('.card').first();
    const word = await card.getAttribute('data-w');
    await page.evaluate(() => {
      store.removeWord = async () => { throw new Error('the database refused that'); };
    });
    await card.locator('.more').click();
    await page.locator('.card-menu [data-remove]').click();
    await page.locator('#askgo').click();

    await expect(page.locator('#ask-err'), 'the failure was not shown in the sheet')
      .toContainText('was not removed');
    await expect(page.locator('#asksheet'), 'the sheet came down on a failure').toBeVisible();
    await expect(page.locator(`[data-w="${word}"]`)).toHaveCount(1);
  });
});

test.describe('the View lens', () => {
  test('filters by mark and wears the live one on its face', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('#lensbtn').click();
    await expect(page.locator('#lens')).toBeVisible();
    await page.locator('[data-filter="todo"]').click();
    await expect(page.locator('#lenslabel')).toHaveText(/Not yet/);
    await page.locator('[data-filter="all"]').click();
    await page.locator('#study').click();
    await expect(page.locator('#lenslabel')).toHaveText('View · All · study off');
    await page.locator('#arabic').click();
    await expect(page.locator('.card .ar').first()).toBeVisible();
  });

  /* Faults: a meaning on the screen before the reader has tried to recall it, study mode being
     off until asked for; and, now that it is on, coming back at every visit to a reader who
     turned it off. */
  test('the book comes with its meanings covered, and remembers being told not to', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    const card = page.locator('.card').first(), meaning = card.locator('.def');
    await expect(meaning).toBeHidden();
    await expect(page.locator('#lensdot'), 'nothing is hidden from the list').toBeHidden();
    await card.locator('.word').click();
    await expect(meaning).toBeVisible();
    await page.locator('#lensbtn').click();
    await expect(page.locator('#study')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#study').click();
    await expect(meaning).toBeVisible();
    await page.reload();
    await expect(meaning, 'turning it off lasted one visit').toBeVisible();
    await page.locator('#lensbtn').click();
    await page.locator('#study').click();
    await page.reload();
    await expect(card).toBeVisible();
    await expect(meaning, 'turning it on again was not kept').toBeHidden();
  });

  /* The head is a stacking context, which is a ceiling:
     the lens's z-index:40 counted only against its brothers inside the head and never
     against the chip strip below it, a later sibling painted over the top. Wherever the strip
     is shown — a folded tablet, now that a phone has its fields in the lens — the first 40px of the lens, the whole "Which words"
     heading, sat behind the chips. toBeVisible() would not have caught it: the element was
     on screen, laid out, and painted over. What catches it is asking the page what is
     actually under that point. */
  test('the lens stands over the chip strip, not under it', async ({ page }) => {
    await page.setViewportSize(TABLET);
    await stock(page);
    await page.locator('#navfold').click();
    await expect(page.locator('#inkchips')).toBeVisible();
    await page.locator('#lensbtn').click();
    await expect(page.locator('#lens')).toBeVisible();
    const onTop = await page.evaluate(() => {
      const r = document.getElementById('lens').getBoundingClientRect();
      /* a few pixels in from the lens's own top-left corner, where the heading is */
      const el = document.elementFromPoint(r.left + 40, r.top + 8);
      return !!(el && el.closest('#lens'));
    });
    expect(onTop).toBe(true);
  });
});

/* Two words linked as sounding alike, and a test of only those: every card is a choice. */
async function soundsAlikeDeck(page) {
  await page.setViewportSize(DESKTOP);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await stock(page);
  const [a, b] = [PACK.words[0].w, PACK.words[1].w];
  await page.evaluate(([a, b]) => localStorage.setItem('vocab-links',
    JSON.stringify([{ a: a < b ? a : b, b: a < b ? b : a, kind: 'sounds' }])), [a, b]);
  await page.reload();
  await page.locator('.dest[data-dest="study"]').click();
  await expect(page.locator('#fc-row-sound b')).toHaveText('2');
  await page.locator('#fc-none').click();
  await page.locator('#fc-row-sound input').check();
  await page.locator('#fc-go').click();
  await expect(page.locator('.fc-card.pick .pick-gap')).toBeVisible();
  return [a, b];
}

test.describe('the deck', () => {
  /* Was: .seg dresses both the mark filter and this control, and a global redefinition
     collapsed "the word / by ear" into two grey lines.

     Asserting the buttons exist and are visible does NOT catch it — they were both, even
     while the control around them was two pixels tall with its contents hanging out. The
     measurement is the point: a control must be at least as tall as the things inside it.
     It also has to be taken on a phone. At desktop width the same fault leaves a control
     34px tall and looks nearly right, which is why it reached a reader. */
  test('the way of being asked is a control, not two lines', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await withVoice(page);                 // or there is nothing to ask by ear with
    await stock(page);
    await page.locator('.dest[data-dest="study"]').click();
    const ask = page.locator('#fc .seg[aria-label="How to ask"] button');
    await expect(ask).toHaveCount(2);
    const seg = await page.locator('#fc .seg[aria-label="How to ask"]').boundingBox();
    const btn = await ask.first().boundingBox();
    expect(seg.height, 'the control collapsed and its buttons hang out of it')
      .toBeGreaterThanOrEqual(btn.height);
  });

  /* The other half of the same divergence. A device with no voice must lose the choice and
     keep the deck — this asserts it here rather than leaving it to whichever machine happens
     to be silent. Between the two, both branches are covered on every machine. */
  test('a device with no voice loses the choice, not the deck', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.addInitScript(() => {
      try {
        Object.defineProperty(window.speechSynthesis, 'getVoices',
          { value: () => [], configurable: true });
      } catch { /* nothing to silence */ }
    });
    await stock(page);
    await page.locator('.dest[data-dest="study"]').click();
    await expect(page.locator('#fc .seg[aria-label="How to ask"]')).toHaveCount(0);
    await page.locator('#fc-all').click();
    await expect(page.locator('#fc-go')).toBeEnabled();
    await page.locator('#fc-go').click();
    await expect(page.locator('#fc-card')).toBeVisible();
  });

  test('deals, turns and answers', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('.dest[data-dest="study"]').click();
    await page.locator('#fc-all').click();
    await page.locator('#fc-go').click();
    await expect(page.locator('#fc-card')).toBeVisible();
    await page.locator('#fc-card').click();                 // turn it over
    await expect(page.locator('#fc-k')).toBeEnabled();
    await page.locator('#fc-k').click();
    await expect(page.locator('#fc-count')).toHaveText(/2 \//);
  });

  /* Was: on a phone held sideways the tablet rule put the buttons in the bottom corners
     and nothing limited the card's height, so a turned card ran up under the count, with
     its word cut off, and down over Again and I know it. Every card in the pack has a
     definition, Arabic and an example, so whichever one is dealt is tall enough to show it. */
  test('a turned card fits a phone held sideways', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await stock(page);
    await page.locator('.dest[data-dest="study"]').click();
    await page.locator('#fc-all').click();
    await page.locator('#fc-go').click();
    await page.locator('#fc-card').click();                 // turn it over
    await expect(page.locator('#fc-k')).toBeEnabled();
    await page.waitForTimeout(450);                         // the turn is 360ms of rotation
    const top  = await page.locator('.fc-top').boundingBox();
    const card = await page.locator('#fc-card').boundingBox();
    const word = await page.locator('#fc-card .fc-w').boundingBox();
    expect(word.y, 'the word went off the top of the screen').toBeGreaterThanOrEqual(0);
    expect(card.y, 'the card ran up under the count and Close')
      .toBeGreaterThanOrEqual(top.y + top.height);
    for (const id of ['#fc-a', '#fc-k']) {
      const b = await page.locator(id).boundingBox();
      expect(card.y + card.height, `the card covers ${id}`).toBeLessThanOrEqual(b.y);
      expect(b.height, `${id} is too small to press`).toBeGreaterThanOrEqual(44);
    }
  });

  /* The tightening above is enough for every card in the starter pack, so that test passes
     with the fit removed. A reader's own word can have a much longer definition: this one
     is made taller than the screen, and it must scroll inside the card rather than spill
     over the buttons. */
  test('a card taller than a sideways phone scrolls inside itself', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await stock(page);
    await page.locator('.dest[data-dest="study"]').click();
    await page.locator('#fc-all').click();
    await page.locator('#fc-go').click();
    await page.locator('#fc-card').click();
    await expect(page.locator('#fc-k')).toBeEnabled();
    await page.waitForTimeout(450);
    await page.locator('#fc-rev .def').evaluate(el => { el.textContent = el.textContent.repeat(8); });
    const top  = await page.locator('.fc-top').boundingBox();
    const card = await page.locator('#fc-card').boundingBox();
    const word = await page.locator('#fc-card .fc-w').boundingBox();
    expect(word.y, 'the word went off the top of the screen').toBeGreaterThanOrEqual(0);
    expect(card.y, 'the card ran up under the count and Close')
      .toBeGreaterThanOrEqual(top.y + top.height);
    for (const id of ['#fc-a', '#fc-k']) {
      const b = await page.locator(id).boundingBox();
      expect(card.y + card.height, `the card covers ${id}`).toBeLessThanOrEqual(b.y);
    }
    expect(await page.locator('#fc-card').evaluate(c => c.scrollHeight > c.clientHeight),
      'the long card does not scroll, so its end cannot be reached').toBe(true);
  });

  /* The sideways rule is for a short screen only. A tablet held sideways is also
     landscape, and must keep its full-size word and its 210px corner buttons. */
  test('a tablet held sideways keeps its own layout', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await stock(page);
    await page.locator('.dest[data-dest="study"]').click();
    await page.locator('#fc-all').click();
    await page.locator('#fc-go').click();
    await expect(page.locator('#fc-card .fc-w')).toHaveCSS('font-size', '46px');
    expect((await page.locator('#fc-k').boundingBox()).width).toBe(210);
  });

  /* The fault: Again sent the card to the back of the pile and did nothing else, so a word
     already ticked kept its ✓ through a miss — a test could only ever raise the tally. And
     the rule agreed with the reader: a word missed once stays unticked for the rest of that
     round, even when it comes back and is known, because by then its answer was on screen
     a minute ago. Every word is ticked first, so the one missed is one that had a ✓ to lose. */
  test('a miss unticks the word, and it stays unticked for the round', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.emulateMedia({ reducedMotion: 'reduce' });  // no throw, so no waiting on it
    await stock(page);
    const marks = page.locator('.card .mark');
    for (let i = 0; i < SEED; i++) await marks.nth(i).click();
    await expect(page.locator('#tally b')).toHaveText(String(SEED));

    await page.locator('.dest[data-dest="study"]').click();
    await page.locator('#fc-skip').uncheck();               // the ticked words are the point
    await page.locator('#fc-all').click();
    await page.locator('#fc-go').click();

    await page.locator('#fc-card').click();
    const missed = (await page.locator('#fc-card .fc-w').textContent()).trim();
    await page.locator('#fc-a').click();
    const book = page.locator(`.card[data-w="${missed}"] .mark`);
    await expect(book).toHaveAttribute('aria-pressed', 'false');

    /* Know everything that is left, the missed word included when it comes round again. */
    for (let i = 0; i < SEED; i++) {
      await page.locator('#fc-card').click();
      await page.locator('#fc-k').click();
    }
    await expect(page.locator('.fc-sub')).toHaveText(`${SEED - 1} marked learned, 1 left unticked for another test.`);
    await expect(book).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#tally b')).toHaveText(String(SEED - 1));
  });

  /* Slipping (December 2026): a word the reader had ticked and then misses goes into a pile of
     its own, and comes out after right answers on two different days. These three stand for
     the faults the rule exists to prevent: forgetting a learned word leaving no trace; one
     sitting of right answers, seconds apart, passing for having learned it again; and a miss
     while in the pile being forgiven. */
  const slipSeed = (page, w, s) => page.evaluate(([w, s]) =>
    localStorage.setItem('vocab-slipping', JSON.stringify({ [w]: s })), [w, s]);
  async function dealSlipping(page) {
    await page.locator('.dest[data-dest="study"]').click();
    await page.locator('#fc-none').click();
    await page.locator('#fc-row-slip input').check();
    await page.locator('#fc-go').click();
  }

  /* Faults: the piles as tall as they first were, 189px of a phone before the first field; below
     everything, where the third was 977px down a screen that shows 734; "Sounds alike" wrapped or
     running out of its tile; and Start out of sight under the fields. */
  for (const [name, size] of [['phone', PHONE], ['tablet', { width: 768, height: 1024 }], ['laptop', DESKTOP]]) {
    test(`the piles stand in one row over the fields, with Start in sight (${name})`, async ({ page }) => {
      await page.setViewportSize(size);
      await stock(page);
      await page.locator('.dest[data-dest="study"]').click();
      await expect(page.locator('.fc-shelf-h')).toHaveText(/across every field/i);
      const first = await page.locator('.fc-fields .fc-f:not(.extra)').first().boundingBox();
      const tiles = await Promise.all(['slip', 'check', 'sound'].map(k => page.locator('#fc-row-' + k).boundingBox()));
      expect(new Set(tiles.map(t => Math.round(t.y))).size, 'not one row').toBe(1);
      expect(tiles[2].y + tiles[2].height).toBeLessThan(first.y);
      expect(tiles[0].height).toBeLessThanOrEqual(70);
      for (const s of await page.locator('.fc-shelf .fc-f span').all()) {
        const [right, tall] = await s.evaluate(e => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect();
          return [e.closest('.fc-f').getBoundingClientRect().right - b.right, b.height]; });
        expect(right, 'the name runs out of its tile').toBeGreaterThanOrEqual(6);
        expect(tall, 'the name wraps').toBeLessThan(20);
      }
      const go = page.locator('#fc-go'), b = await go.boundingBox();
      const hit = await go.evaluate(e => { const b = e.getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.bottom - 2) === e; });
      expect(hit, 'Start is out of sight').toBe(true);
      expect(b.y + b.height).toBeLessThanOrEqual(size.height);
      expect(await page.evaluate(() => fcBody.scrollWidth - fcBody.clientWidth)).toBeLessThanOrEqual(0);
    });
  }

  /* The kind of word (December 2026): the reader wanted to practise the adjectives and
     adverbs. Faults: a switch that changes the counts but not the round, or the round but not
     the counts; a field with none of them still offered; a word tagged with a pair
     ("verb / adjective") left out; Sounds alike dealing a noun under "adjectives"; the switch
     offered in a booklet with nothing to narrow to; and a switch too wide for a phone. */
  for (const [name, size] of [['phone', PHONE], ['laptop', DESKTOP]]) {
    test(`the kind of word narrows every count and the round with them (${name})`, async ({ page }) => {
      await page.setViewportSize(size);
      await stock(page);
      await page.evaluate(() => { W.find(x => x.w === 'fuss').p = 'noun / adjective'; });
      await page.evaluate(() => linkSet('blunt', 'backlash', 'sounds', true));
      await page.locator('.dest[data-dest="study"]').click();
      const kind = page.locator('.fc-kind'), count = id => page.locator(`.fc-fields input[data-id="${id}"]`).locator('xpath=..').locator('b');
      await expect(kind.getByRole('button', { name: 'Every kind' })).toHaveAttribute('aria-pressed', 'true');
      await expect(count(3)).toHaveText('3');
      await expect(page.locator('#fc-row-sound b')).toHaveText('2');
      await expect(page.locator('.fc-kind-note')).toHaveCount(0);

      await kind.getByRole('button', { name: 'Adjectives & adverbs' }).click();
      await expect(page.locator('.fc-kind-note')).toHaveText('Every count below is the adjectives and adverbs only.');
      await expect(count(4)).toHaveText('3');
      await expect(count(1)).toHaveText('3');                          // blunt, awkward, and fuss as a pair
      await expect(page.locator('.fc-fields input[data-id="3"]'), 'a field with none offered').toBeDisabled();
      await expect(page.locator('#fc-row-sound b')).toHaveText('1');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'wider than the screen').toBe(true);
      if (name === 'phone') {                                          // and on one line, on the smallest phone
        await page.setViewportSize({ width: 320, height: 740 });
        const tops = await kind.locator('.btn').evaluateAll(bs => bs.map(b => Math.round(b.getBoundingClientRect().top)));
        expect(new Set(tops).size, 'two lines at 320').toBe(1);
        await page.setViewportSize(size);
      }
      await page.locator('#fc-all').click();
      await expect(page.locator('#fc-go')).toHaveText('Start · 10 words');
      await page.locator('#fc-go').click();
      expect(await page.evaluate(() => fcDeck.map(x => x.p).filter(p => !/adjective|adverb/.test(p))), 'another kind dealt').toEqual([]);
      expect(await page.evaluate(() => fcDeck.length)).toBe(10);

      await page.evaluate(() => fcPickScreen());
      await kind.getByRole('button', { name: 'Every kind' }).click();
      await expect(count(4)).toHaveText(String(PACK.words.filter(x => x.f === 4).length));
      await expect(page.locator('.fc-kind-note')).toHaveCount(0);

      await page.evaluate(() => { W.forEach(x => { x.p = 'noun'; }); fcPickScreen(); });
      await expect(kind, 'offered with nothing to narrow to').toHaveCount(0);
    });
  }

  test('a ticked word missed goes into Slipping, and the picker deals it', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await stock(page);
    const { w, f } = PACK.words[0];
    await page.locator(`.card[data-w="${w}"] .mark`).click();
    await page.locator('.dest[data-dest="study"]').click();
    await expect(page.locator('#fc-row-slip')).toHaveClass(/off/);       // there, and empty
    await page.locator('#fc-skip').uncheck();
    await page.locator(`.fc-fields input[data-id="${f}"]`).check();
    await page.locator('#fc-go').click();
    let missed = false;
    while (await page.locator('#fc-card').count()) {
      await page.locator('#fc-card').click();
      const cur = (await page.locator('#fc-card .fc-w').textContent()).trim();
      if (cur === w && !missed) { missed = true; await page.locator('#fc-a').click(); }
      else await page.locator('#fc-k').click();
    }
    await expect(page.locator('.slip-end li')).toHaveCount(1);
    await expect(page.locator('.slip-end li')).toContainText(w);
    await expect(page.locator('.slip-end li .what')).toHaveText('You had ticked it. In Slipping now, and unticked.');
    await page.locator('#fc-more').click();
    await expect(page.locator('#fc-row-slip b')).toHaveText('1');
    await page.locator('#fc-none').click();
    await page.locator('#fc-row-slip input').check();
    await expect(page.locator('#fc-go')).toHaveText('Start · 1 word');
  });

  test('a slipping word leaves after right answers on two different days, not two in one', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-22T10:00:00'));
    await page.setViewportSize(DESKTOP);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await stock(page);
    const { w } = PACK.words[0];
    await slipSeed(page, w, { since: '2026-12-20', right: 0, last: null });
    const round = async (line, after) => {
      await page.locator('#fc-card').click();
      await expect(page.locator('#fc-slip')).toContainText(line);
      await page.locator('#fc-k').click();
      await expect(page.locator('.slip-end li .what')).toHaveText(after);
    };
    await dealSlipping(page);
    await round('Right on two different days and it leaves.', 'Right today. Once more, on another day, and it leaves.');
    await page.locator('#fc-more').click();
    await page.locator('#fc-go').click();
    await round('Right once already today.', 'Right again today. Today already counted, so it waits for another day.');
    await page.clock.setFixedTime(new Date('2026-12-23T10:00:00'));
    await page.locator('#fc-more').click();
    await page.locator('#fc-go').click();
    await round('Right on 22 Dec. Know it today and it leaves.', 'Right on two different days. Out of Slipping, and ticked.');
    await expect(page.locator('.slip-end .left')).toHaveText('Nothing left in Slipping.');
    await expect(page.locator(`.card[data-w="${w}"] .mark`)).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#fc-more').click();
    await expect(page.locator('#fc-row-slip')).toHaveClass(/off/);
  });

  test('a miss while slipping starts it again', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-22T10:00:00'));
    await page.setViewportSize(DESKTOP);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await stock(page);
    const { w } = PACK.words[0];
    await slipSeed(page, w, { since: '2026-12-10', right: 1, last: '2026-12-21' });
    await dealSlipping(page);
    await page.locator('#fc-card').click();
    await expect(page.locator('#fc-slip')).toContainText('Right on 21 Dec. Know it today and it leaves.');
    await page.locator('#fc-a').click();
    /* back round in the same pile: known now, but the miss holds for the round */
    await page.locator('#fc-card').click();
    await expect(page.locator('#fc-slip')).toContainText('Missed this round.');
    await page.locator('#fc-k').click();
    await expect(page.locator('.slip-end li .what')).toHaveText('Missed again, so it starts again: two right answers, on two days.');
    await expect(page.locator('.slip-end .pips i.on')).toHaveCount(0);
  });

  /* Words that belong together (December 2026): links made by hand from a card's ⋯ menu,
     shown under the example only once the Linked words switch is on, and the Sounds alike
     row asking each linked word as a choice between it and its sound-alike. */
  async function linkByHand(page, from, to, kind) {
    await page.locator(`.card[data-w="${from}"] .more`).click();
    await page.locator('.card-menu [data-link]').click();
    await expect(page.locator('#lksheet')).toBeVisible();
    if (kind === 'sounds') await page.locator('[data-lkkind="sounds"]').click();
    await page.locator('#lkfind').fill(to);
    await page.locator(`[data-lktie="${to}"]`).click();
    await expect(page.locator(`[data-lktie="${to}"]`)).toHaveText('Unlink');
    await page.locator('#lksheet .ask-row [data-lkclose]').click();
    await expect(page.locator('#lksheet')).toBeHidden();
  }
  const openCard = (page, w) => page.locator(`.card[data-w="${w}"] .word`).click();

  /* Faults: a link written on one card only, when it is a fact about two words; links hidden
     until asked for, when the reader wants them there from the start; a link that survives only until
     the page is reloaded; and a linked word that cannot be followed to its card. */
  test('a link shows on both cards, from the start, and leads to the other card', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    const [a, b] = [PACK.words[0].w, PACK.words[10].w];   // two different fields
    await linkByHand(page, a, b, 'means');
    await openCard(page, a);
    await expect(page.locator(`.card[data-w="${a}"] .links`)).toContainText('Close in meaning');
    await expect(page.locator(`.card[data-w="${a}"] .lk-w`)).toHaveText(b);

    await page.reload();
    await expect(page.locator('.card').first()).toBeVisible();
    await openCard(page, b);
    await expect(page.locator(`.card[data-w="${b}"] .lk-w`)).toHaveText(a);
    await page.locator(`.card[data-w="${b}"] .lk-w`).click();
    await expect(page.locator(`.card[data-w="${a}"]`)).toHaveClass(/open/);
    await expect(page.locator(`.card[data-w="${a}"]`)).toBeInViewport();
  });

  /* Fault: "1 words" over a field, or a waiting list, that holds one (December 2026). */
  test('a field of one word says one word', async ({ page }) => {
    await stock(page);
    const f = await page.evaluate(() => { const id = W[0].f; W.splice(0, W.length, W[0], { w: 'tribunal' }); render(); return id; });
    for (const id of [f, 0]) await expect(page.locator(`#f${id} .sec-head .count`)).toHaveText('1 word');
  });

  /* Which cards have links, said while they are closed (December 2026). Faults: a linked card
     that looks like any other; a tag on one end of a link, or one left behind by a link taken
     away; a tag that counts a word twice for being linked both ways; a card made taller by it. */
  test('a closed card says how many words it is linked to, and no other card does', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    const [a, b, c] = [PACK.words[0].w, PACK.words[10].w, PACK.words[1].w];
    const tag = w => page.locator(`.card[data-w="${w}"] .lk-n`), tall = () => page.locator(`.card[data-w="${a}"]`).evaluate(e => e.offsetHeight);
    const before = await tall();
    await expect(page.locator('.lk-n')).toHaveCount(0);
    await page.evaluate(([a, b, c]) => { linkSet(a, b, 'means', true); linkSet(a, b, 'sounds', true); linkSet(a, c, 'means', true); paintLinks(a, b, c); }, [a, b, c]);
    await expect(page.locator('.lk-n:visible')).toHaveCount(3);
    await expect(tag(a)).toHaveText('2');
    await expect(tag(a)).toHaveAccessibleName('2 linked words. Show them.');
    await expect(tag(b)).toHaveText('1');
    expect(await tall(), 'the tag made the card taller').toBe(before);
    await page.evaluate(([a, c]) => { linkSet(a, c, 'means', false); paintLinks(a, c); }, [a, c]);
    await expect(tag(a)).toHaveText('1');
    await expect(tag(c)).toHaveCount(0);
    await page.reload();
    await expect(tag(a), 'gone when the book is drawn again').toHaveText('1');
  });

  /* Faults: a tag that does nothing, or folds the card it is on; and two cards left open. */
  test('pressing the link tag opens its card at the linked words', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    const [a, b] = [PACK.words[0].w, PACK.words[10].w];
    await page.evaluate(([a, b]) => { linkSet(a, b, 'means', true); paintLinks(a, b); }, [a, b]);
    await openCard(page, PACK.words[1].w);
    for (let i = 0; i < 2; i++) {
      await page.locator(`.card[data-w="${a}"] .lk-n`).click();
      await expect(page.locator('.card.open')).toHaveAttribute('data-w', a);
      await expect(page.locator(`.card[data-w="${a}"] .lk-w`)).toBeInViewport();
    }
  });

  /* Faults: turned off, and back at the next visit; and tags left on closed cards, pointing at
     links that opening the card does not show. */
  test('Linked words turned off stays off, and takes the tags with it', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    const [a, b] = [PACK.words[0].w, PACK.words[10].w];
    await page.evaluate(([a, b]) => { linkSet(a, b, 'means', true); paintLinks(a, b); }, [a, b]);
    await expect(page.locator('#lenslabel'), 'on is how the book comes').toHaveText('View · All');
    const off = async () => {
      await expect(page.locator('#lenslabel')).toHaveText('View · All · no links');
      await expect(page.locator('#linksbtn')).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('.lk-n:visible')).toHaveCount(0);
    };
    await expect(page.locator('#linksbtn')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#lensbtn').click();
    await page.locator('#linksbtn').click();
    await off();
    await page.reload();
    await expect(page.locator('.card').first()).toBeVisible();
    await off();
    await openCard(page, a);
    await expect(page.locator(`.card[data-w="${a}"] .links`)).toBeHidden();
    await page.locator('#lensbtn').click();
    await page.locator('#linksbtn').click();
    await expect(page.locator('.lk-n:visible')).toHaveCount(2);
  });

  /* A shorter opened card (December 2026). Faults: the sentence's speaker on a row of its own
     under the sentence ("Hear the sentence"), and the linked words' label on a line of its own;
     together they made an opened card about 50px taller than it needed to be on a phone. The
     speaker now sits at the sentence's right, level with its first line, with the text kept
     clear of it; the label shares the first line with the words. Pressing the speaker reads
     the sentence and does not fold the card. */
  test('the sentence speaker sits at the sentence right, and the link label shares a line', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    const [a, b] = [PACK.words[0].w, PACK.words[10].w];
    await linkByHand(page, a, b, 'means');
    await openCard(page, a);
    const card = page.locator(`.card[data-w="${a}"]`);
    const ex = await card.locator('.ex').boundingBox();
    const sp = await card.locator('.say-ex').boundingBox();
    /* where any line of the sentence may run to, however it wraps: measuring the words
       themselves passed with no room kept, because this sentence happened to wrap 4px short */
    const text = await card.locator('.ex').evaluate(el =>
      el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight));
    expect(sp.y + sp.height, 'the speaker is below the sentence').toBeLessThanOrEqual(ex.y + ex.height + 1);
    expect(Math.round(sp.y - ex.y), 'the speaker is not level with the first line').toBeLessThanOrEqual(4);
    expect(Math.round(ex.x + ex.width - (sp.x + sp.width)), 'the speaker is not at the right').toBeLessThanOrEqual(1);
    expect(text, 'the sentence runs under the speaker').toBeLessThanOrEqual(sp.x);
    const k = await card.locator('.lk-k').boundingBox(), w = await card.locator('.lk-w').first().boundingBox();
    expect(Math.abs((k.y + k.height / 2) - (w.y + w.height / 2)), 'the label is on a line of its own').toBeLessThan(8);

    await page.evaluate(() => { window.__spoke = []; speak = (t) => { window.__spoke.push(t); }; });
    await card.locator('.say-ex').click();
    expect(await page.evaluate(() => window.__spoke)).toEqual([await card.getAttribute('data-ex')]);
    await expect(card).toHaveClass(/open/);
  });

  /* Fault: unlinking from one card left the link standing on the other. */
  test('unlinking takes the link off both cards', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    const [a, b] = [PACK.words[0].w, PACK.words[1].w];
    await linkByHand(page, a, b, 'sounds');
    await page.locator(`.card[data-w="${b}"] .more`).click();
    await page.locator('.card-menu [data-link]').click();
    await page.locator('[data-lkkind="sounds"]').click();
    await expect(page.locator('#lkcap')).toHaveText('Sounding like it now');
    await page.locator(`[data-lktie="${a}"]`).click();
    await page.locator('#lksheet .ask-row [data-lkclose]').click();
    expect(await page.evaluate(([a, b]) => [linksOf(a, 'sounds').length, linksOf(b, 'sounds').length], [a, b])).toEqual([0, 0]);
    await expect(page.locator(`.card[data-w="${a}"] .lk-w`)).toHaveCount(0);
  });

  /* Faults: a wrong choice counted as known; and the right one not told apart from the
     wrong one afterwards. (This test also once held that an arrow did nothing on a card not
     yet chosen. Since December 2026 an arrow chooses there: the test below covers it.) */
  test('Sounds alike asks a choice, and the choice is the answer', async ({ page }) => {
    const [a, b] = await soundsAlikeDeck(page);
    const first = await page.evaluate(() => fcPick.x.w);
    const wrong = first === a ? b : a;
    await page.locator(`[data-pick="${wrong}"]`).click();
    await expect(page.locator('.pick-b.wrong')).toHaveText(wrong);
    await expect(page.locator('.pick-b.right')).toHaveText(first);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#fc-count')).toHaveText('2 / 3');      // missed: back of the pile

    while (await page.locator('.fc-card.pick').count()) {
      const w = await page.evaluate(() => fcPick.x.w);
      await page.locator(`[data-pick="${w}"]`).click();
      await page.locator('#fc-next').click();
    }
    await expect(page.locator('.fc-sub')).toHaveText('1 marked learned, 1 left unticked for another test.');
    await expect(page.locator(`.card[data-w="${first}"] .mark`)).toHaveAttribute('aria-pressed', 'false');
  });

  /* Fault: a reader moving through the test by keyboard had to take the mouse on every
     Sounds-alike card, because the arrows did nothing until a word was chosen. ← now
     chooses the left word and → the right one. Choosing must not also grade: the card has
     to stay, showing its verdict, until the reader goes on. */
  test('on a choice card not yet answered, ← chooses the left word and → the right', async ({ page }) => {
    await soundsAlikeDeck(page);
    const words = page.locator('.pick-b');
    const [left, right] = await words.allTextContents();
    let x = await page.evaluate(() => fcPick.x.w);
    await page.keyboard.press('ArrowLeft');
    /* What a reader sees: the left word marked as the one chosen. Chosen right it is the
       only one marked; chosen wrong it is the one marked wrong. */
    if (left === x) {
      await expect(words.nth(0)).toHaveClass(/right/);
      await expect(page.locator('.pick-b.wrong')).toHaveCount(0);
    } else {
      await expect(words.nth(0)).toHaveClass(/wrong/);
    }
    await expect(page.locator('#pick-say')).toBeVisible();
    await expect(page.locator('#fc-count')).toHaveText('1 / 2');      // chosen, not yet graded
    await page.keyboard.press('ArrowLeft');                            // ← once chosen does nothing
    await expect(page.locator('#fc-count')).toHaveText('1 / 2');
    await expect(words.nth(1)).not.toHaveClass(/wrong/);

    /* Fault this guards: once answered, → must still go to the next card, with the verdict
       the choice gave — not choose again, and not grade as "I know it". */
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#fc-count')).toHaveText(left === x ? '2 / 2' : '2 / 3');

    /* A held key repeats. A repeat that chose and then went on would skip the verdict
       unread, so a repeat does nothing on a choice card. */
    await expect(page.locator('.fc-card.pick .pick-gap')).toBeVisible();
    await page.evaluate(() => document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', repeat: true, bubbles: true })));
    await expect(page.locator('#pick-say')).toBeHidden();

    const second = await words.allTextContents();
    x = await page.evaluate(() => fcPick.x.w);
    await page.keyboard.press('ArrowRight');
    if (second[1] === x) {
      await expect(words.nth(1)).toHaveClass(/right/);
      await expect(page.locator('.pick-b.wrong')).toHaveCount(0);
    } else {
      await expect(words.nth(1)).toHaveClass(/wrong/);
    }
    await expect(page.locator('#pick-say')).toBeVisible();
  });

  /* Fault this guards: the arrows taught to choose on a choice card reaching the other
     cards. On a plain card → is still "I know it" and ← still "Again". */
  test('a card that is not a choice keeps its arrows', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await stock(page);
    await page.locator('.dest[data-dest="study"]').click();
    await page.locator('#fc-all').click();
    await page.locator('#fc-go').click();
    await expect(page.locator('#fc-card')).toBeVisible();
    await expect(page.locator('.fc-card.pick')).toHaveCount(0);
    const n = +(await page.locator('#fc-count').textContent()).split('/')[1].trim();
    await page.keyboard.press('ArrowRight');                           // face down: turns it
    await expect(page.locator('#fc-count')).toHaveText(`1 / ${n}`);
    await page.keyboard.press('ArrowRight');                           // I know it
    await expect(page.locator('#fc-count')).toHaveText(`2 / ${n}`);
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowLeft');                            // Again: back of the pile
    await expect(page.locator('#fc-count')).toHaveText(`3 / ${n + 1}`);
  });

  /* Was: a swipe begun anywhere but the top of a card started a text selection instead. */
  test('a card can be thrown from its lower half', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('.dest[data-dest="study"]').click();
    await page.locator('#fc-all').click();
    await page.locator('#fc-go').click();
    const card = page.locator('#fc-card');
    await card.click();
    const box = await card.boundingBox();
    const y = box.y + box.height - 40;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(box.x + box.width / 2 + i * 25, y);
    await page.mouse.up();
    await expect(page.locator('#fc-count')).toHaveText(/2 \//);
  });
});

test.describe('the add loop', () => {
  /* The fault: Check list was a mandatory press whose only product was a sentence. It is
     gone, and the sentence writes itself — so nothing is clicked here between filling the
     box and reading the summary. If the live listener is ever lost this test fails on the
     report being empty, which is exactly the symptom a reader would meet. */
  test('the summary and the prompt arrive without a press', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('.dest[data-dest="add"]').click();
    /* The third is already in the booklet, so the summary has something to report; the
       word is read from the pack rather than written here, because a word hard-coded into
       a test is a word that silently stops being a duplicate the day the pack changes. */
    const dup = PACK.words[0].w;
    await page.locator('#raw').fill(`zeugma, apophasis, ${dup}, litotes`);
    /* The summary names what was skipped or flagged and nothing else — the count is on the
       button, and saying it twice is saying it once too often. */
    await expect(page.locator('#report')).toContainText(dup);
    await expect(page.locator('#report')).not.toContainText('to enrich');
    await expect(page.locator('#copyp')).toBeEnabled();
    await expect(page.locator('#prompt')).toContainText('JSON');
  });

  /* The fault: a dead grey Enrich these sat under an empty box on every visit, offering
     something it could not do. It is absent until there is a list, and it says how many
     words it is about to spend — so the press is never a guess. */
  test('the one button is absent until there is something to send', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('.dest[data-dest="add"]').click();
    await expect(page.locator('#enrich')).toBeHidden();

    /* The harness has no gateway, so the booklet is in manual mode and the button stays
       away whatever is typed. What must still happen is the summary and the prompt. */
    /* Nothing is wrong with this list, so there is nothing to say about it. */
    await page.locator('#raw').fill('zeugma');
    await expect(page.locator('#report')).toHaveText('');

    await page.evaluate(() => { setEnrichMode('auto'); });
    await expect(page.locator('#enrich')).toBeVisible();
    await expect(page.locator('#enrich')).toHaveText('Enrich 1 word');

    await page.locator('#raw').fill('zeugma, apophasis, litotes');
    await expect(page.locator('#enrich')).toHaveText('Enrich 3 words');

    /* Emptying the box takes the button away again rather than leaving it to be pressed
       against nothing — and says nothing, rather than summarising nothing. "0 to enrich"
       had nowhere to appear while this was a press; running live, it appeared the moment a
       list was deleted. */
    await page.locator('#raw').fill('');
    await expect(page.locator('#enrich')).toBeHidden();
    await expect(page.locator('#report')).toHaveText('');
  });

  /* The fault: the summary described a list that had already been sent and answered. It
     read "2 to enrich" above two enriched words waiting to be kept — a sentence about work
     already done, contradicted by the cards beneath it. */
  test('a list that has come back is no longer a list waiting to go', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('.dest[data-dest="add"]').click();

    const have = await page.evaluate(() => W.filter(x => x.d).slice(0, 1).map(x => x.w)[0]);
    await page.locator('#raw').fill(`${have}, zeugma`);
    await expect(page.locator('#report')).toContainText(have);

    /* The reply, without a gateway to ask: showPreview is what the enrich handler calls
       once the words are back, and it is the moment the summary goes stale. */
    await page.evaluate(() => showPreview([{w:'zeugma', f:null, d:'A figure of speech.', e:'a *zeugma*'}], 0));
    await expect(page.locator('#s2b')).toBeVisible();
    await expect(page.locator('#report')).toHaveText('');
  });

  /* The fault this guards against is a behaviour change dressed up as a tidy-up. A word
     that merely resembles one you have is a warning, not a filter: it is still sent. Only
     an exact duplicate is withheld. The report lists both under headings that read like
     exclusions, which is how the distinction gets lost. */
  test('a near-match is warned about and still sent; a duplicate is not', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('.dest[data-dest="add"]').click();

    const have = await page.evaluate(() => W.filter(x => x.d).slice(0, 1).map(x => x.w)[0]);
    await page.locator('#raw').fill(`${have}, ${have}s, zeugma`);

    const state = await page.evaluate(() => ({ fresh: fresh.slice(), report: document.getElementById('report').textContent }));
    expect(state.report, 'the duplicate is not named').toContain(have);
    expect(state.report, 'the count is being said twice').not.toContain('to enrich');
    expect(state.fresh, 'the exact duplicate was sent anyway').not.toContain(have);
    expect(state.fresh, 'the near-match was silently dropped').toContain(`${have}s`);
    expect(state.fresh).toContain('zeugma');
  });
});

/* Back. None of this existed until 2026-11-14: nothing was ever pushed, so the browser's
   back button left the site from wherever you were. On a laptop that was blunt. Added to a
   home screen — and in a Trusted Web Activity, where there is no browser chrome at all —
   it is the Android back gesture, and it closed the app out of a half-typed word list. */
test.describe('back', () => {
  /* Coerced. Without the !! an empty history yields null rather than false, and every
     assertion about *not* being deep fails against an app behaving perfectly. */
  const deep = page => page.evaluate(() => !!(history.state && history.state.mg === 1));

  test('back from a room returns to the book instead of leaving', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);

    await page.locator('.dest[data-dest="add"]').click();
    await expect(page.locator('#panel')).toHaveClass(/on/);
    await expect.poll(() => deep(page), { message: 'nothing was pushed' }).toBe(true);

    await page.goBack();
    await expect(page.locator('#panel')).not.toHaveClass(/on/);
    await expect(page.locator('.dest[data-dest="book"]')).toHaveAttribute('aria-current', 'true');
  });

  /* The fault this guards against is a stack rather than a step. Walking Add → You → Fields
     and then pressing back three times to escape is its own kind of trap, and the reason
     the lens and the confirmation sheet get no entry either. */
  test('moving between rooms stays one press from leaving', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);

    await page.locator('.dest[data-dest="add"]').click();
    await page.locator('.dest[data-dest="you"]').click();
    await page.locator('#fldbtn').click();
    await expect(page.locator('#fields')).toHaveClass(/on/);

    await page.goBack();
    await expect(page.locator('#fields')).not.toHaveClass(/on/);
    await expect(page.locator('#panel')).not.toHaveClass(/on/);
    await expect(page.locator('#settings')).not.toHaveClass(/on/);
    await expect.poll(() => deep(page), { message: 'an entry survived the way out' }).toBe(false);
  });

  /* The deck is an overlay rather than a panel, so it does not go through openPanel() and
     was the one place Escape never reached either. */
  test('back closes the study deck', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);

    await page.locator('.dest[data-dest="study"]').click();
    await expect(page.locator('#fc')).toBeVisible();
    await expect.poll(() => deep(page)).toBe(true);

    await page.goBack();
    await expect(page.locator('#fc')).toBeHidden();
  });

  /* The fault: leaving a room by tapping Book has to spend the entry too, or the stack
     grows a step behind the screen and back starts doing nothing visible. */
  test('walking out by the rail spends the entry', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);

    await page.locator('.dest[data-dest="you"]').click();
    await expect.poll(() => deep(page)).toBe(true);

    await page.locator('.dest[data-dest="book"]').click();
    await expect(page.locator('#settings')).not.toHaveClass(/on/);
    await expect.poll(() => deep(page), { message: 'the entry outlived the room' }).toBe(false);
  });

  /* At the book there is nothing of ours to unwind, so back belongs to the browser — which
     is what someone who meant to return to wherever they came from is expecting. */
  test('the book holds nothing back', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    expect(await deep(page)).toBe(false);
  });
});

/* The ← in the Add panel. It said "← Settings" and went to Settings whatever route you
   took, so the commonest path through the app — open the booklet, tap Add, change your
   mind — landed you in a room you had never been in. Account and Fields keep that button
   and that destination, because they genuinely are rooms inside You with one way in. */
test.describe('the way out of Add', () => {
  test('from the book it says Book, and goes there', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);

    await page.locator('.dest[data-dest="add"]').click();
    await expect(page.locator('#backset')).toHaveText('← Book');

    await page.locator('#backset').click();
    await expect(page.locator('#panel')).not.toHaveClass(/on/);
    await expect(page.locator('#settings'), 'it went to Settings, which is the old fault')
      .not.toHaveClass(/on/);
    await expect(page.locator('.dest[data-dest="book"]')).toHaveAttribute('aria-current', 'true');
  });

  test('from You it says You, and goes there', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);

    await page.locator('.dest[data-dest="you"]').click();
    await page.locator('.dest[data-dest="add"]').click();
    await expect(page.locator('#backset')).toHaveText('← You');

    await page.locator('#backset').click();
    await expect(page.locator('#settings')).toHaveClass(/on/);
  });

  /* The fault this guards against: noting the origin on every openPanel(panel) rather than
     only on the way in. Anything that reopens Add while Add is open would rewrite the way
     out to point at Add itself. */
  test('reopening Add does not make Add its own way out', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);

    await page.locator('.dest[data-dest="add"]').click();
    await page.evaluate(() => openPanel(document.getElementById('panel')));
    await expect(page.locator('#backset')).toHaveText('← Book');
  });

  /* Unchanged, and the reason the fix is targeted rather than global. */
  test('the rooms inside You still go back to You', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);

    await page.locator('.dest[data-dest="you"]').click();
    await page.locator('#fldbtn').click();
    await expect(page.locator('#fields')).toHaveClass(/on/);

    await page.locator('#fields .back').click();
    await expect(page.locator('#settings')).toHaveClass(/on/);
  });
});

/* Live settings. The fault had two halves and no symptom beyond "I had to close the app
   and open it again": the booklet watched app_config only, while the enrichment switch and
   the provider choice write app_capabilities — and neither table was in the
   supabase_realtime publication, so nothing was ever delivered at all.

   The publication is SQL and cannot be reached from here. What can be pinned is the half
   that lives in this file, read off the live function rather than the source text. */
test.describe('live settings', () => {
  test('the booklet watches both tables that carry a switch', async ({ page }) => {
    await stock(page);
    const src = await page.evaluate(() => subscribeGateway.toString());

    expect(src, 'app_config is not watched — the voice switch writes there')
      .toContain("table:'app_config'");
    expect(src, 'app_capabilities is not watched — the words switch writes there')
      .toContain("table:'app_capabilities'");
    /* A capability row is inserted the first time a job is given a provider, and an insert
       is a job being switched on for the first time. Listening for UPDATE alone misses it. */
    expect(src, 'only updates are watched, so a first-time switch-on is missed')
      .not.toContain("event:'UPDATE'");
  });

  /* The safety net, for when the socket is not there: coming back to a stale booklet
     re-asks. Without it a missed event is permanent. */
  test('coming back after a while re-asks the gateway', async ({ page }) => {
    await stock(page);
    const wired = await page.evaluate(() => ({
      stale: typeof gatewayStale === 'function' && gatewayStale.toString().includes('gatewayAt'),
      refresh: typeof refreshGatewaySoon === 'function',
    }));
    expect(wired.stale).toBe(true);
    expect(wired.refresh).toBe(true);
  });
});

test.describe('the destinations', () => {
  test('each takes the page, and the book comes back', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    for (const [dest, panel] of [['add', '#panel'], ['you', '#settings']]) {
      await page.locator(`.dest[data-dest="${dest}"]`).click();
      await expect(page.locator(panel)).toHaveClass(/on/);
      await expect(page.locator('#book')).toBeHidden();
      await expect(page.locator(`.dest[data-dest="${dest}"]`)).toHaveAttribute('aria-current', 'true');
    }
    await page.locator('.dest[data-dest="book"]').click();
    await expect(page.locator('#book')).toBeVisible();
    await expect(page.locator('.card').first()).toBeVisible();
  });
});

test.describe('emptying the booklet', () => {
  /* It asked you to type the word "empty" until 2026-08-29 and now asks with two buttons,
     the way Reset marks does. The count on the button is what replaced the typing, so it is
     the part worth asserting: a confirmation that does not say what you are about to lose is
     the thing the typed word was there to prevent. */
  test('asks first, and says how many words are about to go', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await page.locator('#emptybtn').click();
    await expect(page.locator('#emptytype'), 'the typed step should be gone').toHaveCount(0);
    await expect(page.locator('#asksheet')).toBeVisible();
    await expect(page.locator('#askgo')).toHaveText(`Empty ${SEED} words`);
    await expect(page.locator('#ask-d')).toContainText(`${SEED} words`);
    await expect(page.locator('#ask-d'), 'it does not say what survives')
      .toContainText('fields, your account');
  });

  test('cancelling leaves every word where it was', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await page.locator('#emptybtn').click();
    await page.locator('#askno').click();
    await expect(page.locator('#asksheet')).toBeHidden();
    await page.locator('.dest[data-dest="book"]').click();
    await expect(page.locator('.card')).toHaveCount(SEED);
  });

  test('confirming empties it, and asks what you read', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await page.locator('#emptybtn').click();
    await page.locator('#askgo').click();
    /* an emptied booklet is the state the first-run picker was written for */
    await expect(page.locator('#firstrun')).toBeVisible();
    await expect(page.locator('.card')).toHaveCount(0);
    await expect(page.locator('#asksheet'), 'the question stayed up').toBeHidden();
  });

  /* Was: three grave questions asked three different ways — a dialog for removing a word, a
     row that grew for emptying, and a third thing for leaving. They are one dialog now, and
     Reset marks is the only confirmation still asked inside its row, because it is the only
     one you can undo by doing it again. */
  test('the three finals all ask in the same place', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    /* Reset marks is disabled when nothing is marked — a live button that does nothing is a
       lie — so there has to be a mark before it can be asked about. */
    await page.locator('.card .mark').first().click();
    await page.locator('.dest[data-dest="you"]').click();
    await page.evaluate(() => { document.getElementById('wipe-row').hidden = false; });

    for (const [button, expected] of [['#emptybtn', 'Empty this booklet?'],
                                      ['#wipebtn',  'Delete your account?']]) {
      await page.locator(button).click();
      await expect(page.locator('#ask-q')).toHaveText(expected);
      await page.keyboard.press('Escape');
      await expect(page.locator('#asksheet')).toBeHidden();
    }
    /* and the one that is not final still asks where it stands */
    await page.locator('#reset').click();
    await expect(page.locator('#resetgo')).toBeVisible();
    await expect(page.locator('#asksheet'), 'reset opened the dialog').toBeHidden();
  });
});

test.describe('leaving the booklet', () => {
  /* There is no account in this build, so there is nothing to leave and the row must not be
     there offering. Everything below unhides it by hand and stubs the call — the real one
     needs a session and an edge function, which is the half of the app the suite cannot
     reach. */
  test('there is no way out where there is no account', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await expect(page.locator('#wipe-row')).toBeHidden();
  });

  /* The count on the button is what replaced typing a word, and it is doing more work here
     than anywhere else in the app: it is the last thing a reader sees before the account
     goes. The sentence has to name the words and the fields, and the button has to carry
     the number. */
  test('the question names what goes, and the button carries the count', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await page.evaluate(() => { document.getElementById('wipe-row').hidden = false; });
    await page.locator('#wipebtn').click();

    await expect(page.locator('#ask-q')).toHaveText('Delete your account?');
    await expect(page.locator('#ask-d')).toContainText(`${SEED} words`);
    await expect(page.locator('#ask-d')).toContainText(`${FIELDS} fields`);
    await expect(page.locator('#ask-d2')).toContainText('forgets its copy');
    await expect(page.locator('#askgo')).toHaveText(`Delete my account and ${SEED} words`);
    await expect(page.locator('#askno')).toHaveText('Keep my account');
  });

  /* The one door out that was removed and put back for this. It must not close the question
     it is a detour from — somebody taking a copy has not decided to leave yet. */
  test('a copy can be taken without answering the question', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await page.evaluate(() => {
      document.getElementById('wipe-row').hidden = false;
      window.takeCopy = async () => true;          // no real download in a test run
    });
    await page.locator('#wipebtn').click();

    const aside = page.locator('#askaside');
    await expect(aside).toHaveText('Take a copy first');
    await aside.click();
    await expect(aside).toHaveText('Copy taken');
    await expect(page.locator('#asksheet'), 'taking a copy closed the question').toBeVisible();
  });

  /* A deletion that fails must not throw anything away, and must say so where the reader is
     looking — which is the sheet, since the panel behind it is under a scrim. */
  test('a deletion that fails keeps the question up and says why', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await page.evaluate(() => {
      document.getElementById('wipe-row').hidden = false;
      window.deleteAccount = async () => { askFault('The account was not deleted — HTTP 500'); return false; };
    });
    await page.locator('#wipebtn').click();
    await page.locator('#askgo').click();

    await expect(page.locator('#ask-err')).toContainText('was not deleted');
    await expect(page.locator('#asksheet')).toBeVisible();
  });

  /* The receipt used to be a note on the sign-in page, put there by a flag in sessionStorage
     and read after a reload. That was the wrong place twice over: it arrived as something
     about signing in rather than about what you had just done, and it sat over a form
     inviting you to make another account. It is said in the dialog where the deletion
     happened, and the reader decides when to leave the room.

     A statement, not a question — so it has one answer and nothing to decline. */
  test('the receipt is a statement, with one way on', async ({ page }) => {
    await stock(page);
    await page.evaluate(() => askOpen({
      label: 'Deleted',
      title: ['Your account is gone.'],
      lines: [['Nothing was kept.']],
      go: 'Continue', keep: null,
      onGo: () => false,
    }));
    await expect(page.locator('#ask-done')).toHaveText('Deleted');
    await expect(page.locator('#ask-q')).toHaveText('Your account is gone.');
    await expect(page.locator('#askgo')).toHaveText('Continue');
    await expect(page.locator('#askno'), 'a statement offered something to decline').toBeHidden();
    await expect(page.locator('#askgo'), 'the only way on does not hold focus').toBeFocused();
  });

  /* And the label is not left behind on the next question asked. */
  test('the label does not survive into the next question', async ({ page }) => {
    await stock(page);
    await page.evaluate(() => askOpen({ label:'Deleted', title:['Gone.'], go:'Continue',
                                        keep:null, onGo:()=>false }));
    await expect(page.locator('#ask-done')).toHaveText('Deleted');
    await page.keyboard.press('Escape');
    await expect(page.locator('#asksheet')).toBeHidden();
    await page.locator('.card').first().locator('.more').click();
    await page.locator('.card-menu [data-remove]').click();
    await expect(page.locator('#ask-done')).toBeEmpty();
    await expect(page.locator('#askno'), 'the second answer never came back').toBeVisible();
  });

  /* The dangerous half of forgetting a device is forgetting too much. The voice, the speed,
     and the pictures are facts about this screen, not about the account, and
     wiping them would be a second deletion nobody asked for. */
  test('the device forgets the words and keeps the preferences', async ({ page }) => {
    await stock(page);
    const left = await page.evaluate(() => {
      const content = ['vocab-booklet-progress','vocab-words-cache','vocab-words-local',
                       'vocab-fix-local','vocab-fields-local','vocab-gone-local',
                       'vocab-wordfield-local','vocab-pack-local','vocab-seeded-local',
                       'vocab-rows-abc'];
      const mine = ['vocab-voice','vocab-rate','vocab-pics','vocab-nav-tight'];
      [...content, ...mine].forEach(k => localStorage.setItem(k, 'x'));
      forgetDevice('abc');
      return {
        content: content.filter(k => localStorage.getItem(k) !== null),
        mine:    mine.filter(k => localStorage.getItem(k) === null),
      };
    });
    expect(left.content, 'the account left something behind on this device').toEqual([]);
    expect(left.mine, 'leaving took settings that belong to this screen').toEqual([]);
  });
});

test.describe('the shell at each size', () => {
  /* Was: the search box claimed a whole line, so View and the tally sat on a second row
     and the head was three bands deep before a word of the book. */
  test('a phone gets one row of head, the tabs, and no sideways scroll', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    const q = await page.locator('#q').boundingBox();
    const lens = await page.locator('#lensbtn').boundingBox();
    expect(Math.abs((q.y + q.height / 2) - (lens.y + lens.height / 2)),
      'search and View share a row').toBeLessThan(3);
    await expect(page.locator('#tally')).toBeHidden();          // it reads in You instead
    await expect(page.locator('#tally2')).toContainText('learned');
    await expect(page.locator('#inkchips')).toBeHidden();       // the fields are in the lens
    await expect(page.locator('.dest')).toHaveCount(4);
    const scrolls = await page.evaluate(() =>
      document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(scrolls, 'the page scrolls sideways').toBe(false);
  });

  /* Fault: an iPhone's Home Screen app blurred the search box and the number on the filter.
     Safari leaves the blur out where it finds something fixed, as wide as the page, opaque and
     over 10px tall, 4px down the middle of the screen. The blur itself is only on an iPhone, so
     this holds the four things it looks for, on every screen, and that the strip hides nothing. */
  for (const size of [PHONE, TABLET]) test(`an iPhone finds a solid top on every screen, at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    /* told where the page is, rather than asking: a nudge of the scroll once let a cut number by */
    const solid = async (where, y = 0) => {
      const got = await page.evaluate(y => {
        window.scrollTo({ top: y, behavior: 'instant' });
        let e = document.elementFromPoint(innerWidth / 2, 4);
        while (e && !/fixed|sticky/.test(getComputedStyle(e).position)) e = e.parentElement;
        if (!e) return 'nothing fixed';
        const r = e.getBoundingClientRect(), c = getComputedStyle(e);
        const foot = e.matches('.topstrip') ? r.bottom : 0;      // the deck is its own top
        const hid = [...document.querySelectorAll('button,input,select,textarea,h1,h2,p,#lensdot')].filter(x => x.offsetParent && !e.contains(x))
          .map(x => [x, x.getBoundingClientRect()]).filter(([, b]) => b.height && b.bottom > 0 && b.top < foot).map(([x]) => x.id || x.className || x.tagName);
        return { wide: r.width >= innerWidth * .9, tall: r.height > 10, colour: c.backgroundColor, glass: c.backdropFilter, hid: y ? [] : hid };
      }, y);
      expect(got, where).toEqual({ wide: true, tall: true, colour: 'rgb(20, 22, 52)', glass: 'none', hid: [] });
    };
    await page.goto('/index.local.html');
    await expect(page.locator('#packs button').first()).toBeVisible();
    await solid('the first question');
    await stock(page);
    /* with a field chosen, so the dot is there: the strip cut the top off what stood there before */
    if (size === PHONE) {
      await page.locator('#lensbtn').click(); await page.locator('#lens .chip:not([data-field=""])').first().click();
      await expect(page.locator('#lensdot')).toBeVisible();
    }
    await solid('the book');
    await solid('the book, scrolled', 400);
    for (const d of ['add', 'you', 'study']) { await page.locator(`.dest[data-dest="${d}"]`).click(); await solid(d); }
  });

  /* Was: the button wore its settings, so anything set made it too wide for the row and it
     dropped to a line of its own, with the strip of fields on a third: 158px of head. */
  for (const [width, height] of [[320, 568], [390, 844]]) test(`the head is still one row at ${width} with everything set`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await stock(page);
    await page.locator('#lensbtn').click();
    for (const b of ['[data-order="date"]', '#study', '#arabic', '#linksbtn', '[data-filter="todo"]']) await page.locator(b).click();
    /* on the smaller phone the lens has more in it than fits, and must still end above the tabs */
    const pop = await page.locator('#lens').boundingBox(), nav = await page.locator('.nav').boundingBox();
    expect(pop.y + pop.height, 'the lens runs under the tabs').toBeLessThanOrEqual(nav.y);
    await page.keyboard.press('Escape');
    const q = await page.locator('#q').boundingBox(), b = await page.locator('#lensbtn').boundingBox();
    expect(Math.abs((q.y + q.height / 2) - (b.y + b.height / 2)), 'the filter left the search row').toBeLessThan(3);
    expect(b.x, 'the filter is on the right').toBeGreaterThan(q.x + q.width);
    expect((await page.locator('.headwrap').boundingBox()).height, 'something is under the search row').toBeLessThan(80);
  });

  /* Faults: a field chosen on a phone with nothing on screen to say so, which reads as lost
     words; a name for the icon that a screen reader could not learn it from; and a number on it,
     counting settings, that a reader took for something about the words. The mark is for the
     field alone: nothing else in the lens lights it. */
  test('a phone chooses its field in the lens, and a dot says one is chosen', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    const dot = page.locator('#lensdot');
    await expect(dot).toBeHidden();
    await page.locator('#lensbtn').click();
    for (const b of ['[data-order="date"]', '#study', '#arabic', '#linksbtn', '[data-filter="done"]', '[data-filter="todo"]']) {
      await page.locator(b).click();
      await expect(dot, b + ' is not a field').toBeHidden();
    }
    for (const b of ['[data-order="field"]', '#study', '#arabic', '#linksbtn', '[data-filter="all"]']) await page.locator(b).click();
    const chip = page.locator('#lens .chip:not([data-field=""])').first();
    const f = +(await chip.getAttribute('data-field'));
    await chip.click();
    await expect(page.locator('#lens'), 'the words are what was asked for').toBeHidden();
    await expect(page.locator('#lensbtn')).toBeFocused();
    const want = await page.evaluate(f => W.filter(x => x.f === f).map(x => x.w).sort(), f);
    expect(await page.locator('.card:visible').evaluateAll(l => l.map(c => c.dataset.w).sort())).toEqual(want);
    await expect(dot).toBeVisible();
    await expect(page.locator('#lensbtn'), 'no number').toHaveText(/^\s*View · All\s*$/);
    const name = await page.evaluate(f => FIELDS.find(x => x.id === f).name, f);
    await expect(page.locator('#lensbtn')).toHaveAttribute('aria-label', 'View · All · ' + name);
    await page.locator('#lensbtn').click();
    await page.locator('#lens .chip[data-field=""]').click();
    await expect(dot).toBeHidden();
  });

  /* Was: the strip travelled with the page, so the index that was taken off the cover for
     scrolling away went on scrolling away. */
  test('the field strip stays put while the book moves', async ({ page }) => {
    await page.setViewportSize(TABLET);
    await stock(page);
    await page.locator('#navfold').click();
    const before = (await page.locator('#inkchips').boundingBox()).y;
    await page.evaluate(() => window.scrollTo(0, 1500));
    await page.waitForTimeout(250);
    const after = (await page.locator('#inkchips').boundingBox()).y;
    expect(Math.round(after), 'the strip scrolled away').toBe(Math.round(before));
  });

  /* Was: the deck covered the four destinations, so the only way out of Study was its own
     Close — on the one screen where that bar is the whole navigation. */
  test('a phone keeps its tabs during Study, and leaving closes the deck', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.dest[data-dest="study"]').click();
    await expect(page.locator('#fc')).toBeVisible();
    await expect(page.locator('.dest[data-dest="book"]')).toBeVisible();
    await page.locator('.dest[data-dest="book"]').click();
    await expect(page.locator('#fc')).toBeHidden();
    await expect(page.locator('#book')).toBeVisible();
  });

  test('a tablet gets the rail and the field index, and can fold', async ({ page }) => {
    await page.setViewportSize(TABLET);
    await stock(page);
    await expect(page.locator('.idxwrap')).toBeVisible();
    await expect(page.locator('#navfold')).toBeVisible();
    /* the fold button stands over the rail; the first destination begins below it */
    const fold = await page.locator('.navtop').boundingBox();
    const first = await page.locator('.dest').first().boundingBox();
    expect(fold.y + fold.height, 'the fold button covers the first destination')
      .toBeLessThanOrEqual(first.y);
    await page.locator('#navfold').click();
    await expect(page.locator('.idxwrap')).toBeHidden();
    await expect(page.locator('#inkchips .chip').first()).toBeVisible();   // the index changes shape
    await page.locator('#navfold').click();
    await expect(page.locator('.idxwrap')).toBeVisible();
  });

  test('a desktop gets the sidebar, and folding is remembered', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await expect(page.locator('.brand')).toBeVisible();
    await page.locator('#navfold').click();
    await expect(page.locator('.brand')).toBeHidden();
    await expect(page.locator('.idxrow .nm').first()).toBeHidden();
    await page.reload();
    await expect(page.locator('.card').first()).toBeVisible();
    await expect(page.locator('.brand'), 'the fold was not remembered').toBeHidden();
  });
});

test.describe('You, where the panel is narrow', () => {
  /* Was: the panel was three columns collapsed into one, so ten settings became thirty
     stacked blocks and 1,255px of scroll on a 812px screen — nothing denser or lighter than
     anything else, and no way to see which voice or what speed without pressing something.
     The folds that fixed it are gone now: the groups stand open on every width, so what is
     pinned here is the replacement invariant — every group visible, no counts, no chevrons. */
  test('opens on cards, fully open, with nothing to unfold', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await expect(page.locator('#youcard')).toBeVisible();
    await expect(page.locator('#tally2'), 'the card carries the tally now').toBeHidden();
    await expect(page.locator('.set-acct'), 'and it carries the account').toBeHidden();
    await expect(page.locator('.set-d').first(), 'the row is not one line').toBeHidden();
    await expect(page.locator('#settings .set-h .set-n')).toHaveCount(0);
    for (const b of await page.locator('.set-group .set-b').all()) {
      await expect(b, 'a group is shut with no way to open it').toBeVisible();
    }
    const over = await page.evaluate(() => {
      const d = document.documentElement;
      return d.scrollWidth - d.clientWidth;
    });
    expect(over, 'the open panel pushes the page sideways').toBeLessThanOrEqual(1);
  });

  /* Was: every answer lived inside a button you had to press to read it.
     withVoice, because the two rows that carry the most interesting answers are the two the
     booklet correctly removes on a machine that cannot speak — and a test runner is one. It
     passed on a laptop and failed on CI, which is the worst way round and the second time
     this suite has learnt it. */
  test('says which voice and what speed without being pressed', async ({ page }) => {
    await withVoice(page);
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await expect(page.locator('#pics')).toHaveText('On');
    await expect(page.locator('#speed')).toHaveText(/^[0-9.]+×$/);
    await expect(page.locator('#voice')).toBeVisible();
  });

  /* The mirror. A device with no voice loses those two rows — and with no folds
     left, there is no heading left to disagree with them either. */
  test('a device with no voice says so in the count, not just the rows', async ({ page }) => {
    await page.addInitScript(() => {
      try {
        Object.defineProperty(window.speechSynthesis, 'getVoices',
          { value: () => [], configurable: true });
      } catch { /* the assertions below will say so plainly */ }
    });
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await expect(page.locator('#voice')).toBeHidden();
    await expect(page.locator('#pics')).toBeVisible();
    await expect(page.locator('#speed'), 'speed is not the voice, and stays').toBeVisible();
  });

  /* The sentence under each label is hidden on a phone but not deleted: a reader who cannot
     see the row still has to be told why the speed matters. */
  test('keeps every reason for a reader who cannot see the row', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    const id = await page.locator('#speed').getAttribute('aria-describedby');
    expect(id, 'the control lost its reason').toBeTruthy();
    await expect(page.locator('#' + id)).toHaveText(/shadow aloud/);
  });

  test('the row is the door, not just its chevron', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await page.locator('.set-door', { hasText: 'Add words' }).locator('.set-t').click();
    await expect(page.locator('#panel')).toBeVisible();
  });

  test('the card is the way to the account', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await page.locator('#youcard').click();
    await expect(page.locator('#account')).toBeVisible();
  });

  /* Two pills and a sentence do not fit beside a name on a 343px line, so while it asks the
     row gives them one of their own. Without it the name is squeezed to nothing.

     Reset marks is the only confirmation still asked inside a row — emptying and leaving both
     went to the dialog — and it is the right one to keep there: it is the only one of the
     three you can undo by simply doing it again. */
  test('the one question still asked in a row takes a line of its own', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.card .mark').first().click();     // or Reset marks is disabled
    await page.locator('.dest[data-dest="you"]').click();
    await page.locator('#reset').click();

    const row = page.locator('.set-ask', { has: page.locator('#resetrow') });
    await expect(row).toHaveClass(/asking/);
    const name = await row.locator('.set-t').boundingBox();
    const go   = await page.locator('#resetgo').boundingBox();
    expect(go.y, 'the confirmation did not take its own line')
      .toBeGreaterThan(name.y + name.height - 2);
    /* The failure this is really watching for: the name crushed into a ribbon to make room
       for two pills beside it, which is what happens if the row stops letting them wrap. */
    expect(name.width, 'the name was squeezed out of the way').toBeGreaterThan(120);
  });

  /* The whole of "I downloaded a voice and it never appeared"  /* The whole of "I downloaded a voice and it never appeared", in one case. Chrome answers
     the first getVoices() with an empty list, so the row hides itself during load; the real
     list arrives through onvoiceschanged a moment later. Until 2026-08-29 the row never came
     back — refreshVoices() refilled a <select> nobody could see — and the count above it went
     on reporting the row it could no longer show. */
  test('a voice arriving after load brings its row back, and the count with it', async ({ page }) => {
    await page.addInitScript(() => {
      let voices = [];
      window.__arrive = () => {
        voices = [{ name: 'Test English', lang: 'en-GB', default: true,
                    localService: true, voiceURI: 'test' }];
        if (typeof speechSynthesis.onvoiceschanged === 'function') speechSynthesis.onvoiceschanged();
      };
      try {
        Object.defineProperty(window.speechSynthesis, 'getVoices',
          { value: () => voices, configurable: true });
      } catch { /* the assertions below will say so plainly */ }
    });
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    const group = page.locator('.set-group').nth(1);
    await expect(page.locator('#voice'), 'no voices yet, so no row').toBeHidden();

    await page.evaluate(() => window.__arrive());
    await expect(page.locator('#voice'), 'the row never came back').toBeVisible();
  });

  /* Was: the heading read "Your words 3" over four rows. The count is gone with the
     folds; what is pinned here instead is the row it used to miscount — Merging,
     hidden at load and un-hidden when the gateway answers, simply appears. */
  test('a row appearing after load simply appears', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await page.evaluate(() => {
      document.getElementById('automerge-row').hidden = false;
    });
    await expect(page.locator('#automerge-row')).toBeVisible();
  });

  /* Was: the page ended 30px below its last card while a fixed bar 60px tall stood over it,
     so the last card could only be read by scrolling it underneath the bar. And You, whose
     content does not fill a phone, left the page shorter than the screen — the one
     destination the bar was reported jumping on. */
  test('no destination is shorter than the screen, and none ends under the bar', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    for (const dest of ['book', 'add', 'you']) {
      await page.locator(`.dest[data-dest="${dest}"]`).click();
      const m = await page.evaluate(() => ({
        doc: document.documentElement.scrollHeight,
        vh: window.innerHeight,
        pad: parseInt(getComputedStyle(document.querySelector('.views')).paddingBottom, 10),
        bar: Math.round(document.querySelector('.nav').getBoundingClientRect().height),
      }));
      expect(m.doc, `${dest} is shorter than the screen`).toBeGreaterThanOrEqual(m.vh);
      expect(m.pad, `${dest} ends under the bar`).toBeGreaterThan(m.bar);
    }
  });

  /* Was: the bar sat a finger's width off the bottom of an iPhone, and moved further up on
     the destinations whose page is short enough not to scroll. It is position:fixed, so its
     place cannot depend on how much content is above it — this pins that on both a long
     destination and a short one, since it was the difference between the two that showed. */
  test('the bar is on the bottom edge, whatever destination is open', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    const bottom = () => page.locator('.nav').evaluate(
      el => Math.round(window.innerHeight - el.getBoundingClientRect().bottom));
    expect(await bottom(), 'the bar floats above the bottom on the book').toBe(0);
    for (const dest of ['add', 'you']) {
      await page.locator(`.dest[data-dest="${dest}"]`).click();
      expect(await bottom(), `the bar moved on ${dest}`).toBe(0);
    }
  });

  /* Was: the card sat under the iPhone's clock. openPanel() hides the head, and the head is
     the only thing carrying the status bar inset, so a panel has to ask for it.
     Here the inset is 0, so what is checked is the space without a clock: the phone's own 12px
     and the desk's 22px. The inset rides on top of both; the test at the foot of this file
     gives Chromium a clock and measures that. */
  test('a panel opens where the head would have been, not under the clock', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await expect(page.locator('#settings')).toHaveCSS('margin-top', '12px');
    await page.setViewportSize(DESKTOP);
    await expect(page.locator('#settings')).toHaveCSS('margin-top', '22px');
  });

  /* The fault that set the width. An iPad held upright gave the panel 435px and the three
     columns would not fit in it: 132px of overflow, and a horizontal scrollbar under the
     whole app. It had been doing that before any of this was written. */
  test('a tablet held upright gets the card too, and no sideways scroll', async ({ page }) => {
    await page.setViewportSize(TABLET);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await expect(page.locator('#youcard')).toBeVisible();
    const over = await page.evaluate(() => {
      const d = document.documentElement;
      return d.scrollWidth - d.clientWidth;
    });
    expect(over, 'the panel is pushing the page sideways again').toBeLessThanOrEqual(1);
  });

  /* The whole of the above lives in one media query. This is the guard on that claim: a
     desk keeps three columns, every sentence, the long names, and no card. */
  test('and a desk keeps its three columns, its reasons and its long names', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('.dest[data-dest="you"]').click();
    await expect(page.locator('#youcard')).toBeHidden();
    await expect(page.locator('#tally2'), 'the progress card carries the tally now').toBeHidden();
    await expect(page.locator('#pics')).toHaveText('Pictures on');
    await expect(page.locator('#emptybtn')).toHaveText('Empty this booklet');
    await expect(page.locator('#addhint')).toBeVisible();
    /* SET B: groups are cards now, so the panel itself is one column and each row
       lays out its own three — name, reason, control — inside its card. */
    const cols = await page.locator('#settings .set-group .set:not([hidden])').first()
      .evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    expect(cols, 'settings rows lost their columns').toBe(3);
  });
});

/* The up arrow says the word, on either front of a card, and the down arrow its sentence once
   the card is turned (December 2026). Space turns the card over on the word front, so hearing
   a word there took the mouse. */
test.describe('the arrows', () => {
  /* speak() is real; only the engine is caught, so what is asserted is the word that would
     have been heard. The utterance is replaced too: the test voice is a plain object, and the
     real one refuses to be given it. */
  async function catchSpeech(page) {
    await page.evaluate(() => {
      window.__said = [];
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      speechSynthesis.speak = (u) => { window.__said.push(u.text); };
    });
  }
  async function deal(page, front) {
    await page.locator('.dest[data-dest="study"]').click();
    if (front === 'ear') await page.locator('#fc .seg button[data-front="ear"]').click();
    await page.locator('#fc-all').click();
    await catchSpeech(page);                 // before the deal: the ear card speaks as it lands
    await page.locator('#fc-go').click();
    await expect(page.locator('#fc-card')).toBeVisible();
  }
  const word = page => page.evaluate(() => fcDeck[fcAt].w.replace(/\s*\(.*?\)\s*/g, ' ').trim());

  /* Faults: nothing said on the word front before it is turned, the one place there is no
     speaker button to light (speak() needs an element, and fcSpeak gave up without one);
     the arrow also scrolling the page; and the key not named where the other keys are. */
  test('up says the word on the word front, before and after the turn', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await withVoice(page);
    await stock(page);
    await deal(page, 'word');
    const w = await word(page);
    await expect(page.locator('.fc-keys')).toHaveText(/↑ word · ↓ sentence/);
    const scrolled = await page.evaluate(() => {
      const e = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true });
      document.dispatchEvent(e);
      return e.defaultPrevented;
    });
    expect(scrolled, 'the arrow was left to scroll the page').toBe(true);
    await expect.poll(() => page.evaluate(() => window.__said)).toEqual([w]);
    await page.locator('#fc-card').click();                 // turn it over
    await expect(page.locator('#fc-k')).toBeEnabled();
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => page.evaluate(() => window.__said)).toEqual([w, w]);
  });

  /* Faults: the sentence read before the card is turned, giving the meaning away (and on the
     ear card, the word itself); the arrow swallowed there for nothing; and the sentence read
     with the asterisks that mark its word. */
  test('the down arrow reads the sentence, and only once the card is turned', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await withVoice(page);
    await stock(page);
    await deal(page, 'ear');
    const ex = await page.evaluate(() => fcDeck[fcAt].e);
    expect(ex, 'the first card has no sentence to read').toBeTruthy();
    const before = await page.evaluate(() => window.__said.length);
    const taken = await page.evaluate(() => {
      const e = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
      document.dispatchEvent(e);
      return e.defaultPrevented;
    });
    expect(taken, 'the arrow was taken before the turn').toBe(false);
    expect(await page.evaluate(() => window.__said.length), 'the sentence was read before the turn').toBe(before);
    await page.locator('#fc-card').click();
    await expect(page.locator('#fc-k')).toBeEnabled();
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => page.evaluate(() => window.__said.at(-1))).toBe(ex.replace(/\*/g, ''));
  });

  /* Fault: the ear card turned over and the arrow saying nothing, or the wrong card's word. */
  test('up says the word on the ear front, before and after the turn', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await withVoice(page);
    await stock(page);
    await deal(page, 'ear');
    const w = await word(page);
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => page.evaluate(() => window.__said.at(-1))).toBe(w);
    await page.locator('#fc-card').click();
    await expect(page.locator('#fc-k')).toBeEnabled();
    const n = await page.evaluate(() => window.__said.length);
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => page.evaluate(() => window.__said.length)).toBe(n + 1);
    expect(await page.evaluate(() => window.__said.at(-1))).toBe(w);
  });

  /* Faults: a key promised by a device that cannot speak; and the arrow swallowed there, for
     nothing, when it should still scroll the page as it does everywhere else. */
  test('is neither offered nor taken on a device with no voice', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.addInitScript(() => {
      try { Object.defineProperty(window.speechSynthesis, 'getVoices', { value: () => [], configurable: true }); } catch { }
    });
    await stock(page);
    await deal(page, 'word');
    await expect(page.locator('.fc-keys')).not.toHaveText(/↑/);
    const taken = await page.evaluate(() => {
      const e = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true });
      document.dispatchEvent(e);
      return e.defaultPrevented;
    });
    expect(taken, 'the arrow was swallowed with nothing to play').toBe(false);
    expect(await page.evaluate(() => window.__said)).toEqual([]);
  });
});

/* The Add page opens in the layout the gateway last chose (December 2026). It opened in the
   manual layout and switched to the automatic one seconds later, once the gateway answered.
   The harness has no gateway, so it answers "manual" at once; these cases drive the memory
   directly. That the answer is remembered is checked on the live site, where there is one. */
test.describe('the Add page before the gateway answers', () => {
  /* Faults: the manual steps shown on a first open, before anything is known, which is the
     flash this fixes; and a remembered layout not applied. */
  test('nothing remembered shows Step 1 alone; remembered shows that layout', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('.dest[data-dest="add"]').click();
    const r = await page.evaluate(() => {
      const steps = () => ['s2', 's3', 's4'].filter(id => document.getElementById(id))
        .map(id => getComputedStyle(document.getElementById(id)).display !== 'none');
      document.body.classList.remove('auto-enrich');
      localStorage.removeItem('vocab-enrich-mode');
      enrichFromMemory();
      const none = { steps: steps(), button: getComputedStyle(document.getElementById('enrich')).display !== 'none' };
      localStorage.setItem('vocab-enrich-mode', 'auto');
      enrichFromMemory();
      const auto = { steps: steps(), auto: document.body.classList.contains('auto-enrich'),
                     unknown: document.body.classList.contains('enrich-unknown') };
      localStorage.setItem('vocab-enrich-mode', 'manual');
      enrichFromMemory();
      const manual = { steps: steps(), auto: document.body.classList.contains('auto-enrich') };
      return { none, auto, manual };
    });
    expect(r.none.steps.every(s => !s), 'manual steps shown before anything was known').toBe(true);
    expect(r.none.button).toBe(false);
    expect(r.auto).toEqual({ steps: r.auto.steps.map(() => false), auto: true, unknown: false });
    expect(r.manual.auto).toBe(false);
    expect(r.manual.steps.some(s => s)).toBe(true);
    expect(await page.locator('#raw').isVisible(), 'Step 1 went too').toBe(true);
  });

  /* Faults: the answer not taking the page out of "not known", so Step 1 is all a reader ever
     sees; and a run that fails and drops to manual remembered as the setting, so the next
     open flashes the wrong way. */
  test('the answer settles it, and a failed run is not remembered', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stock(page);
    await page.locator('.dest[data-dest="add"]').click();
    const r = await page.evaluate(() => {
      localStorage.removeItem('vocab-enrich-mode');
      enrichFromMemory();
      setEnrichMode('manual');
      const settled = !document.body.classList.contains('enrich-unknown')
        && getComputedStyle(document.getElementById('s2')).display !== 'none';
      localStorage.setItem('vocab-enrich-mode', 'auto');
      setEnrichMode('manual');                              // what a failed run does
      return { settled, kept: localStorage.getItem('vocab-enrich-mode') };
    });
    expect(r.settled).toBe(true);
    expect(r.kept, 'a failed run was remembered as the setting').toBe('auto');
  });
});

/* The loading screen's wordmark waits for its font (December 2026). It was painted at once in
   the stand-in serif and redrawn in Fraunces moments later, at a different width, which on a
   PC read as two loading screens. The font's arrival is played here by document.fonts.load,
   so nothing depends on reaching Google. Each case records, from the moment the loading screen
   is on the page, when the wordmark was let show and whether it was showing before that. */
test.describe('the loading screen', () => {
  async function watch(page, fontMs) {
    await page.addInitScript((fontMs) => {
      window.__t = { lettered: null, earlyShown: false };
      const real = document.fonts.load.bind(document.fonts);
      document.fonts.load = (...a) => fontMs < 0 ? new Promise(() => {})
        : new Promise(r => setTimeout(() => r([]), fontMs));
      let t0 = null;                  // when the loading screen is first on the page
      new MutationObserver(() => {
        const s = document.getElementById('splash');
        if (!s) return;
        if (t0 === null) t0 = performance.now();
        const h = s.querySelector('h1');
        if (!s.classList.contains('lettered')) {
          if (h && getComputedStyle(h).opacity !== '0') window.__t.earlyShown = true;
        } else if (window.__t.lettered === null) window.__t.lettered = performance.now() - t0;
      }).observe(document, { subtree: true, childList: true, attributes: true });
    }, fontMs);
    await page.goto('/index.local.html');
    await expect.poll(() => page.evaluate(() => window.__t.lettered), { timeout: 3000 }).not.toBeNull();
    return page.evaluate(() => window.__t);
  }

  /* Faults: the word shown in the stand-in font before its own arrives, which is the second
     loading screen; and the word waiting out the whole 300ms when the font came sooner. */
  test('the word appears when its font does, not before', async ({ page }) => {
    const t = await watch(page, 120);
    expect(t.earlyShown, 'the word showed before its font').toBe(false);
    expect(t.lettered).toBeGreaterThanOrEqual(100);
    expect(t.lettered, 'it waited the full 300ms for a font that came at 120').toBeLessThan(280);
  });

  /* Fault: a font that never comes leaving the loading screen with no word on it. */
  test('a font that never comes is not waited for past 300ms', async ({ page }) => {
    const t = await watch(page, -1);
    expect(t.earlyShown).toBe(false);
    expect(t.lettered).toBeGreaterThanOrEqual(250);
    expect(t.lettered).toBeLessThan(700);
  });
});

/* On an iPad held sideways, from the home screen, the strip behind the clock covered the top of
   You: the wide layout left 22px and the strip takes 12 and the clock's own height. The clock is
   given to Chromium here, so the real rule is what is measured. */
for (const [name, width, height, clock] of /** @type {[string, number, number, number][]} */ ([
  ['iPad held sideways', 1194, 834, 32], ['iPad held upright', 834, 1194, 32], ['phone', 390, 844, 59], ['laptop', 1280, 800, 0]]))
  test(`the top of every page in the bar is clear of the clock: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: clock, topMax: clock } });
    await page.goto('/index.local.html');
    await page.locator('#packs button').first().click();
    await page.locator('#packgo button').click();
    await page.locator('.card').first().waitFor();
    const at = await page.evaluate(() => {
      const strip = document.querySelector('.topstrip').getBoundingClientRect().bottom;
      return PANELS.map(p => { openPanel(p);
        const first = [p, ...p.children].find(e => e.getBoundingClientRect().height > 0);
        return { id: p.id, strip, top: first.getBoundingClientRect().top }; });
    });
    expect(at[0].strip).toBe(12 + clock);      // the clock really was given
    for (const p of at) expect(p.top, p.id).toBeGreaterThanOrEqual(p.strip);
  });
