/* A video call run by Anam, or by Tavus: their person asks, listens and answers, and this keeps it
 * a test. It was written for Anam and speaks to it directly; tavus.js makes the other one answer to
 * the same names, so that there is one set of rules about the place and the marks and not two.
 *
 * The other way round from face.js, where the booklet decides every line and the face only says
 * it. Here the talk is hers, and what is ours is the place and the record: which word it is, the
 * hint, the mark, when it is over. She asks for each through a tool and is told what comes next,
 * so a word cannot be skipped, marked twice, or given away before its turn. What she is told at
 * the start is the gateway's (speak/anam.ts); what she is told on the way is here.
 *
 * Two pages call: the booklet, and the console's test call. It is paid for by the minute until it
 * is hung up, so every way out of a page has to reach hangUp().
 */
/* Asked for when a call is: whichever is not in use can be down without harm. Exported so that a
   page can have it in hand before it asks for a pass, since a pass is a call being paid for. */
const FROM = {anam: ['Anam', 'https://esm.sh/@anam-ai/js-sdk@4.31.0'], tavus: ['Tavus', './tavus.js']};
export const sdk = by => import(FROM[by][1]);

const JOIN_MS = 25000;          /* a call that has not begun by now is not going to */
const GOODBYE_S = 22;           /* what is left when she is told to say goodbye */
const AFTER_BYE = 1800;         /* how long after her goodbye the call is ended */
const NO_BYE = 12000;           /* and after how long a silence without one. She has taken nine and a
                                   half seconds to begin an answer, so it is longer than that */
const BYE = /\b(?:good-?\s?bye|bye|farewell|see you)\b/i;
export const RESULTS = { got_it: 'got', with_a_hint: 'hint', missed: 'missed' };

/* by: who runs it, anam or tavus, whose pass it is.
   cards: {w, d, kind, question, hint}, one for each note the gateway wrote.
   see: what the page is told —
     word(i)      its question is being asked
     hint(i)      its hint has been given
     mark(i, r)   it is settled: got, hint or missed
     turn(t)      speaking; hearing, the reader is talking; thinking, she has it and has not
                  answered; listening, it is the reader's turn; or waiting, before her first word
     heard(text)  what she took the reader to have said
     over(why)    it ended by itself: done, time, or lost. Once, and never after hangUp(). */
export async function joinCall({by = 'anam', pass, seconds, notes, cards, mic, video, ctx, see}){
  const {createClient, AnamEvent: E} = await sdk(by), name = FROM[by][0];
  let at = 0, shown = -1, due = 0, after = '', over = null, gone = false, live = 0;
  let talking = false, user = false, muted = false, reacted = false, nudged = false, loud = 0, spoke = 0, quiet = 0, state = '';
  let tick = null, ears = null, ok, no;
  const marks = [], hinted = [], lines = new Map(), yours = new Map(), seen = {};
  const begun = new Promise((y, n)=>{ ok = y; no = n; });
  begun.catch(()=>{});

  /* A copy of the microphone, so that hanging up does not close the booklet's own: a test that
     loses its call goes on without one, and needs it. */
  const tracks = mic ? mic.getAudioTracks().map(t=>t.clone()) : [];
  const client = createClient(pass, {disableInputAudio: !mic, metrics: {disableClientMetrics: true}});
  const on = (e, f)=> client.addListener(e, (...x)=>{ if(!gone) f(...x); });

  const hangUp = ()=>{
    if(gone) return; gone = true;
    clearInterval(tick); clearTimeout(slow);
    if(ears && ears !== ctx) ears.close().catch(()=>{});
    tracks.forEach(t=>t.stop());
    try{ Promise.resolve(client.stopStreaming()).catch(()=>{}); }catch(e){}
    video.srcObject = null;
    no(new Error('the call was ended'));
  };
  const ended = (why, more)=>{
    if(gone) return;
    if(!live) no(new Error(more || name + ' refused the call'));
    const up = live; hangUp();
    if(up) see.over(why, more);
  };
  const slow = setTimeout(()=>fail('the call did not begin'), JOIN_MS);
  function fail(why){ no(new Error(why)); hangUp(); }

  /* ---- what she is told on the way ---- */
  const low = s => s.charAt(0).toLowerCase() + s.slice(1).replace(/\.\s*$/, '');
  const answerTo = i => cards[i].kind === 'meaning' ? `“${cards[i].w}” means ${low(cards[i].d)}.` : `the word is “${cards[i].w}”.`;
  /* a message she acts on and the reader did not say; the instructions tell her what [APP] is */
  const tell = text =>{ try{ if(talking) client.interruptPersona(); client.sendUserMessage('[APP] ' + text); }catch(e){} };
  const finish = why =>{ over = {why, at: performance.now(), text: '', said: false}; };
  const show = ()=>{ if(live && shown !== due && due < cards.length){ shown = due; see.word(due); } };

  function hint(how){
    hinted[at] = true; show(); see.hint(at);
    return `${how} The hint is on their screen. Read it out as it is written: ${cards[at].hint} Say nothing else about what the word means, then let them try.`;
  }
  /* A right answer after a hint is never recorded as a right one without. */
  function mark(result, how){
    const i = at; show();
    nudged = false; marks[i] = result === 'got_it' && hinted[i] ? 'with_a_hint' : result; at++; after = ''; yours.clear();
    see.mark(i, RESULTS[marks[i]]);
    if(at < cards.length){ due = at; return `${how} Move on in a few words and ask the next question. ${notes[at]}`; }
    const n = r => marks.filter(m=>m === r).length; finish('done');
    return `${how} That was the last word and the test is over. Right first time: ${n('got_it')}. With a hint: ${n('with_a_hint')}. Missed: ${n('missed')}. Say how it went in your own words, in two short sentences, and say goodbye. Do not ask anything.`;
  }
  /* The booklet keeps the place, not her: a mark for any other word is refused. Whether she has
     said anything yet about what they just said is told to her, because left to judge it she
     said "No, not that" twice over, or not at all. */
  const same = w => String(w || '').replace(/["“”]/g, '').trim().toLowerCase() === cards[at].w.trim().toLowerCase();
  function tool(name, a){
    if(over) return 'The test is already over. Just say goodbye if you have not.';
    if(!same(a.word)) return `Nothing was changed. The word being tested now is "${cards[at].w}".`;
    if(name === 'give_hint') return hint(reacted ? 'You have already answered them, so do not say it again: go straight to the hint.'
      : 'If they gave a wrong answer, first say kindly, in a few words, that it is not that.');
    if(!Object.hasOwn(RESULTS, a.result || '')) return 'Nothing was changed. The result must be got_it, with_a_hint or missed.';
    return mark(a.result, nudged ? 'Recorded. The answer has been said already, so do not say it again.'
      : a.result === 'missed' ? `Recorded as missed.${reacted ? '' : ' Say kindly that it was not that.'} Now tell them the answer: ${answerTo(at)} Add one short way to remember it.`
      : reacted ? 'Recorded. You have already reacted to their answer, so do not do it again.'
      : 'Recorded. First react to their answer in a few words.');
  }

  /* In the first call a person made she told them what "blunt" means, never marked it, and asked
     them to explain it again: the word was lost. The answer is now given to her by the mark
     itself; this is for when she says it all the same. She is asked once for the mark, since only
     she knows if they were right. If it still does not come the word is missed, which costs the
     reader less than a wrong pass. */
  function unmarked(text){
    if(over || shown !== at || !gaveAway(cards[at], text)) return;
    const w = cards[at].w;
    if(nudged) return tell(mark('missed', `The booklet has recorded "${w}" as missed, so do not mark it and do not talk about it again.`));
    nudged = true;
    tell(`You have just said the answer to "${w}" and it is not marked. Call mark_word for it now, before you say anything: got_it or with_a_hint if they had it right, missed if they did not.`);
  }

  /* ---- what is said ----
     Both sides come in pieces that carry their turn's id. The tags that colour her voice are not
     words. After a mark the card stays up while she reacts, and gives way to the next question as
     she comes to ask it, or as soon as anybody does anything else. */
  function said(e){
    const id = e.role + e.id, was = lines.get(id) || '', piece = e.content || '', all = was + piece;
    if(!was && !piece.trim()) return;
    lines.set(id, all);
    const text = all.replace(/\[\w+\]\s*/g, '').trim();
    /* A long answer comes as two turns when there is a breath in it. Shown one at a time, all that
       was left on the screen of a whole sentence was its last word: "it." */
    if(e.role === 'user'){
      if(reacted) yours.clear();
      reacted = false; yours.set(id, text); show(); see.heard([...yours.values()].join(' '));
      return;
    }
    /* Each turn ends with an empty piece, sent after the sound: counted as words, it kept the
       call open after the goodbye. */
    if(piece.trim()){ spoke = performance.now(); reacted = true; }
    if(over){ over.text += piece; over.said = !!e.endOfSpeech && BYE.test(over.text); }
    if(shown !== due && live){ after += piece; if(asks(cards[due], after) || e.endOfSpeech) show(); }
    if(e.endOfSpeech) unmarked(text);
  }

  /* She takes a second or two over an answer. Told "your turn" in it, a reader says it again. Not
     for ever: a cough is nothing to answer, and then it is their turn after all. */
  const THINKS_MS = 5000, HELLO_MS = 8000;
  const turn = ()=>{ const now = performance.now(), t = talking ? 'speaking' : user && !muted ? 'hearing'
      : quiet > loud && now - quiet < THINKS_MS ? 'thinking' : !loud && now - live < HELLO_MS ? 'waiting' : 'listening'; if(t !== state && live && !gone){ state = t; see.turn(t); } };
  /* We are told when the reader starts and stops, and not by Anam when she does, so her sound is listened to. */
  function listen(stream){
    ears = ctx || new AudioContext();
    const a = ears.createAnalyser(), b = new Float32Array(a.fftSize = 1024);
    ears.createMediaStreamSource(stream).connect(a); if(ears.resume) ears.resume();
    seen.sound = ()=>{ a.getFloatTimeDomainData(b); return b.some(v=>Math.abs(v) > .012); };
  }
  tick = setInterval(()=>{
    const now = performance.now();
    if(seen.sound && seen.sound()) loud = now;
    const t = loud > 0 && now - loud < 700;
    talking = t; turn();
    if(!live) return;
    /* Cut off in the middle of a word the call would look broken, so she is told in time. */
    if(!over && seconds - (now - live) / 1000 < GOODBYE_S){
      finish('time');
      tell('The time for this call is nearly up. Say so kindly in one short sentence, and say goodbye. Do not ask anything.');
    }
    /* Only after the goodbye. The mark arrives before her reaction to the last answer is heard, so
       any words after it were once taken for the goodbye, and a pause before what she had to say
       about the answer ended the call on her. It is over when a turn with a goodbye in it is. */
    if(over && (over.said && spoke < loud && now - loud > AFTER_BYE || now - Math.max(over.at, loud, spoke) > NO_BYE)) ended(over.why);
  }, 60);

  const start = ()=>{ if(!seen.ready || !seen.picture || live) return; live = performance.now(); clearTimeout(slow); ok(); };
  on(E.SESSION_READY, ()=>{ seen.ready = true; start(); });
  on(E.VIDEO_PLAY_STARTED, ()=>{ seen.picture = true; start(); });
  on(E.AUDIO_STREAM_STARTED, listen);
  on(E.MESSAGE_STREAM_EVENT_RECEIVED, said);
  on(E.USER_SPEECH_STARTED, ()=>{ user = true; if(live) show(); turn(); });
  on(E.USER_SPEECH_ENDED, ()=>{ user = false; quiet = performance.now(); turn(); });
  on(E.CONNECTION_CLOSED, (why, more)=> ended(over ? over.why : live && (performance.now() - live) / 1000 > seconds - 6 ? 'time' : 'lost', String(more || '')));
  for(const t of ['give_hint', 'mark_word'])
    client.registerToolCallHandler(t, {onStart: async p=> gone ? '' : tool(t, p.arguments || {})});

  client.streamToVideoElement(video.id, mic ? new MediaStream(tracks) : undefined).catch(e=>fail(worded(e, name)));
  await begun;

  return {
    begin(){ show(); state = ''; turn(); },
    hint(){ if(!over && !hinted[at]) tell(hint('They pressed Hint.')); },
    repeat(){ if(!over){ show(); tell(`They did not catch it. Ask the question again: ${cards[at].question}`); } },
    tellMe(){ if(over) return; const was = answerTo(at); tell(mark('missed', `They gave up on the last word, and it is recorded, so do not call a tool. Tell them the answer kindly: ${was}`)); },
    mute(m){ muted = m; tracks.forEach(t=>{ t.enabled = !m; }); turn(); },
    hangUp
  };
}

/* Their refusals, in words the administrator can act on. The raw one is kept for anything else. */
function worded(e, name){
  const m = String(e && (e.details && e.details.cause || e.message) || e || '');
  if(/concurren/i.test(m)) return 'another call is still open. Wait a minute, then try again';
  if(/usage|quota|spend|minutes/i.test(`${e && e.code} ${m}`)) return 'the minutes may be used up. ' + name + ' said: ' + m;
  return m || name + ' refused the call';
}

/* Has she come to the next question? By its own word, or by the words that open the other kind. */
export function asks(card, text){
  return card.kind === 'name' ? /\bwhich word\b|\bword means\b/i.test(text) : whole(card.w).test(text);
}
/* A word with its ordinary endings, and not the letters inside another: "go" is not in "good". */
const whole = w => new RegExp(`(?<![\\p{L}])${w.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:e?s|e?d|ing|ly)?(?![\\p{L}])`, 'iu');
const stems = s => new Set((s.toLowerCase().match(/\p{L}{4,}/gu) || []).map(w=>w.slice(0, 5)));
/* Has she said the answer? The word itself; or of a meaning, most of the words in it that the
   question and the hint have not said already. A meaning of one such word is too little to tell. */
export function gaveAway(card, text){
  const told = card.question + ' ' + card.hint;
  if(card.kind === 'name') return !whole(card.w).test(told) && whole(card.w).test(text);
  const heard = stems(text), known = stems(told), key = [...stems(card.d)].filter(w=>!known.has(w));
  return key.length > 1 && key.filter(w=>heard.has(w)).length / key.length >= .6;
}
