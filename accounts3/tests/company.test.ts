/* What the spoken test says of its own, and the pass for a video call: the parts of the speak
 * function that decide what may be said and who may call, without a database or a key. */
import { assertEquals, assertMatch, assertRejects, assertStringIncludes } from 'jsr:@std/assert@1';
import { linePrompt, MANNER } from '../supabase/functions/speak/lines.ts';
import { facePass, IDLE, LONGEST } from '../supabase/functions/speak/face.ts';
import { ALOUD_WORDS_MOST, aloudWordsOf, FACES, faceOf, hasAloudWords, hasFace, MANNERS, mannerOf, videoBy, videoChange, videoFor } from '../supabase/functions/_shared/company.ts';
import { ANAM_FACES, ANAM_LENGTHS, ANAM_VOICES, anamFaceOf, anamLengthOf, anamVoiceOf, hasAnamFace, hasAnamLength } from '../supabase/functions/_shared/anam.ts';
import { anamPass, brief, notesFor, opening, TOOLS } from '../supabase/functions/speak/anam.ts';
import { perDay } from '../supabase/functions/speak/aloud.ts';

const card = { w: 'stipulation', d: 'A specific condition attached to an agreement.' };
const ok = (raw: unknown, name = '') => {
  const r = linePrompt(raw, 'warm', name);
  if ('error' in r) throw new Error(r.error);
  return r;
};

/* Fault: the examiner that worded its own hints gave the meanings away. Before a word is marked
   the writer must not be told the word or its meaning at all. */
Deno.test('a reply to a remark is written without the card', () => {
  const { prompt } = ok({ kind: 'aside', card, ask: 'meaning', heard: 'is it like soup?' });
  assertEquals(/stipulation|condition|agreement/i.test(prompt), false);
  assertStringIncludes(prompt, 'is it like soup?');
});

/* Fault: not told the answer it can still guess it, and say it. A line that touches the card is
   dropped, whichever way round the question was; the reader's own words may be said back. */
Deno.test('a reply that touches the answer is not said', () => {
  const aside = (o: object) => ok({ kind: 'aside', card, ask: 'meaning', heard: 'tell me', ...o });
  assertEquals(aside({}).finish('Think of a conditional offer.'), '');
  assertEquals(aside({}).finish('Ha, I can’t give that away, but you can have a hint.'), 'Ha, I can’t give that away, but you can have a hint.');
  assertEquals(aside({ heard: 'does it mean a condition?' }).finish('A condition, you say?'), 'A condition, you say?');
  assertEquals(aside({ ask: 'name' }).finish('You mean a stipulation?'), '');
  assertEquals(aside({ ask: 'name', card: { w: 'loom', d: 'To appear large.' } }).finish('Does it loom?'), '', 'a short word is the answer too');
});

/* Fault: the test introduced itself as somebody on a voice with no face and no name. */
Deno.test('a name is given on a call and not otherwise', () => {
  assertStringIncludes(ok({ kind: 'hello', count: 8 }, 'Hank').prompt, 'You are Hank');
  assertStringIncludes(ok({ kind: 'hello', count: 8 }, 'Hank').prompt, 'Give your name');
  assertStringIncludes(ok({ kind: 'hello', count: 8 }).prompt, 'Do not give yourself a name');
  const aside = { kind: 'aside', card, heard: 'What is your name?' };
  assertStringIncludes(ok(aside).prompt, 'you have none');
  assertEquals(ok(aside, 'Hank').prompt.includes('you have none'), false);
});

/* Faults: a line the voice refuses to read (TEXT in index.ts takes words and punctuation only),
   and a hand-made request turned into an essay of its own rules, or one for a job there is not. */
Deno.test('what comes back is fit to be said, and what goes in is bounded', () => {
  assertEquals(ok({ kind: 'bye' }).finish('**Well done!** <smiles> 😊\nSee you soon.'), 'Well done! smiles See you soon.');
  const { prompt } = ok({ kind: 'right', card, heard: 'x'.repeat(5000), opener: 'y'.repeat(5000), said: Array(50).fill('z'.repeat(5000)) });
  assertEquals(prompt.length < 2600, true, String(prompt.length));
  for (const bad of [null, {}, { kind: 'wrong', card }, { kind: 'constructor' }, { kind: 'right' }, { kind: 'missed', card: { w: 'x', d: 'y'.repeat(900) } }])
    assertEquals('error' in linePrompt(bad, 'warm', ''), true, JSON.stringify(bad)?.slice(0, 60));
});

Deno.test('each manner is told to the writer and to the voice', () => {
  for (const m of MANNERS) {
    const r = linePrompt({ kind: 'bye' }, m, '');
    assertStringIncludes('prompt' in r ? r.prompt : '', MANNER[m].way);
    assertMatch(MANNER[m].voice, /\w{4}/);
  }
  assertEquals(mannerOf({}), 'warm');               // before video-call.sql
  assertEquals(mannerOf({ aloud_manner: 'toString' }), 'warm');
});

/* Faults: the length of a spoken test fixed in the code, with a daily allowance worked out from
   that fixed number; and a length the squares at the top of a test cannot hold. The console sets
   it now (aloud-words.sql), the allowance follows it, and anything but a whole 1 to 12 is refused
   rather than written. */
Deno.test('how many words a spoken test asks, and the answers a day that follow', () => {
  assertEquals(aloudWordsOf({}), 8);                 // before aloud-words.sql: what it was
  assertEquals(aloudWordsOf({ aloud_words: 5 }), 5);
  for (const bad of [0, 13, 2.5, '8', null, -1]) {
    assertEquals(hasAloudWords(bad), false, String(bad));
    assertEquals(aloudWordsOf({ aloud_words: bad }), 8, String(bad));
  }
  assertEquals(ALOUD_WORDS_MOST, 12);
  assertEquals(hasAloudWords(12), true);
  assertEquals(perDay(8), 160);                      // as it was, fixed
  assertEquals(perDay(5), 100);
  assertEquals(perDay(12), 240);
});

/* Faults: a call offered before one has ever worked; "only me" offered to everyone. */
Deno.test('who is offered a video call', () => {
  const t = '2026-12-18T00:00:00Z';
  const cases: [object | null, boolean, boolean][] = [
    [null, true, false], [{}, true, false],
    [{ video_for: 'all' }, true, false],                             // never tested
    [{ video_for: 'off', video_tested_at: t }, true, false],
    [{ video_for: 'me', video_tested_at: t }, true, true],
    [{ video_for: 'me', video_tested_at: t }, false, false],
    [{ video_for: 'all', video_tested_at: t }, false, true],
  ];
  for (const [cfg, admin, want] of cases) assertEquals(videoFor(cfg, admin), want, JSON.stringify({ cfg, admin }));
});

Deno.test('only the eight chosen faces can be named', () => {
  assertEquals(Object.keys(FACES).length, 8);
  for (const id of Object.values(FACES)) assertMatch(id, /^[0-9a-f-]{36}$/);
  assertEquals([hasFace('Hank'), hasFace('toString'), hasFace(FACES.Hank)], [true, false, false]);
  assertEquals([faceOf({ video_face: 'Hank' }), faceOf({ video_face: 'Nobody' }), faceOf(null)], ['Hank', 'Anna', 'Anna']);
});

/* Faults: a call with no end of its own, paid for until somebody notices; the key anywhere but
   the one header; and Simli's reason for refusing thrown away. */
Deno.test('a pass is for one bounded call, and a refusal says why', async () => {
  let asked: { url: string; o: any } | null = null;
  const says = (status: number, body: string) => ((url: string, o: any) => { asked = { url, o }; return Promise.resolve(new Response(body, { status })); }) as unknown as typeof fetch;
  assertEquals(await facePass('https://api.simli.ai/', 'k-secret', FACES.Hank, says(200, '{"session_token":"one-call"}')), 'one-call');
  assertEquals(asked!.url, 'https://api.simli.ai/compose/token');
  assertEquals(asked!.o.headers['x-simli-api-key'], 'k-secret');
  assertEquals(asked!.o.body.includes('k-secret'), false);
  assertEquals(JSON.parse(asked!.o.body), { faceId: FACES.Hank, handleSilence: true, maxSessionLength: LONGEST, maxIdleTime: IDLE });
  assertEquals([LONGEST, IDLE], [600, 120]);
  await assertRejects(() => facePass('', 'k', FACES.Hank, says(401, 'Invalid API key')), Error, 'Invalid API key');
  await assertRejects(() => facePass('', 'k', FACES.Hank, says(200, '{}')), Error, 'Simli answered 200');
});

/* ---- a call run by Anam ---- */

/* Faults: a call that worked with Simli taken to mean one will work with Anam; and minutes nobody
   has limited put in front of every reader, even by a row edited by hand. */
Deno.test('who is offered a call Anam runs', () => {
  const t = '2026-12-18T00:00:00Z';
  const cases: [object, boolean, boolean][] = [
    [{ video_by: 'anam', video_for: 'me', video_tested_at: t }, true, false],
    [{ video_by: 'booklet', video_for: 'me', anam_tested_at: t }, true, false],
    [{ video_by: 'anam', video_for: 'me', anam_tested_at: t }, true, true],
    [{ video_by: 'anam', video_for: 'me', anam_tested_at: t }, false, false],
    [{ video_by: 'anam', video_for: 'all', anam_tested_at: t }, false, false],
    [{ video_by: 'anam', video_for: 'all', anam_tested_at: t }, true, true],
    [{ video_by: 'anam', video_for: 'off', anam_tested_at: t }, true, false],
  ];
  for (const [cfg, admin, want] of cases) assertEquals(videoFor(cfg, admin), want, JSON.stringify({ cfg, admin }));
  assertEquals([videoBy(null), videoBy({}), videoBy({ video_by: 'Anam' })], ['booklet', 'booklet', 'booklet']);      // before anam-call.sql
});

/* Faults: everyone let in to Anam in one request, or in two, whichever came second; and a way of
   calling that has never worked put in front of somebody. */
Deno.test('what changing who runs the call is allowed to do', () => {
  const t = '2026-12-18T00:00:00Z', both = { video_tested_at: t, anam_tested_at: t, video_by: 'booklet', video_for: 'all' };
  const said = (cfg: object, patch: Record<string, unknown>) => { const v = videoChange(cfg, patch); return 'refuse' in v ? v.refuse.error : `${v.key}${v.onlyMe ? ', only me' : ''}`; };
  assertEquals(said(both, { video_by: 'anam' }), 'anam, only me');
  assertEquals(said(both, { video_by: 'anam', video_for: 'all' }), 'unlimited');
  assertEquals(said({ ...both, video_by: 'anam', video_for: 'me' }, { video_for: 'all' }), 'unlimited');
  assertEquals(said({ ...both, video_by: 'anam', video_for: 'me' }, { video_by: 'booklet', video_for: 'all' }), 'booklet');
  assertEquals(said({ ...both, anam_tested_at: null }, { video_by: 'anam' }), 'untested');
  assertEquals(said({ ...both, anam_tested_at: null, video_for: 'off' }, { video_by: 'anam' }), 'untested');
  assertEquals(said({ ...both, video_tested_at: null, video_by: 'anam' }, { video_for: 'off' }), 'null', 'off is always allowed');
  assertEquals(said({ video_tested_at: t }, { video_for: 'all' }), 'booklet', 'before anam-call.sql');
});

Deno.test('only the chosen faces, voices and lengths can be asked of Anam', () => {
  for (const list of [ANAM_FACES, ANAM_VOICES]) { assertEquals(Object.keys(list).length, 8); assertEquals(new Set(Object.values(list)).size, 8); for (const id of Object.values(list)) assertMatch(id, /^[0-9a-f-]{36}$/); }
  assertEquals([hasAnamFace('Mira'), hasAnamFace('toString'), hasAnamFace('Anna'), hasAnamLength(5), hasAnamLength('5'), hasAnamLength(60)], [true, false, false, true, false, false]);
  assertEquals([anamFaceOf(null), anamVoiceOf({ anam_voice: 'marin' }), anamLengthOf({}).words], ['Mira', 'Dana', 3]);
  for (const [m, l] of Object.entries(ANAM_LENGTHS)) assertEquals(l.seconds < Number(m) * 60, true, 'ended by them, in the middle of a word');
});

/* Faults: more words than the minutes hold; a hand-made request with an essay for a card; and a
   question that gave its own answer ("what does backlash mean", and its meaning in one breath). */
Deno.test('the words go one at a time, and no more than fit', () => {
  const two = [{ ...card, kind: 'meaning' }, { w: 'gaunt', d: 'Thin and hollow-looking.', kind: 'name' }];
  const made = notesFor(two, 3);
  if ('error' in made) throw new Error(made.error);
  assertStringIncludes(made.notes[0], 'WORD 1 of 2: "stipulation"');
  assertStringIncludes(made.notes[0], 'Ask exactly this: What does “stipulation” mean?');
  assertStringIncludes(made.notes[1], 'The word itself is secret');
  assertStringIncludes(made.notes[1], 'Which word means: thin and hollow-looking?');
  assertEquals(opening(made.notes).includes('gaunt'), false, 'the second word was given with the first');
  for (const bad of [null, [], {}, [two[0], two[0], two[0], two[0]], [{ ...card, kind: 'sentence' }], [{ ...card }], [{ w: 'x', d: 'y'.repeat(900), kind: 'name' }], Array(9).fill(two[0])])
    assertEquals('error' in notesFor(bad, Array.isArray(bad) && bad.length === 9 ? 99 : 3), true, JSON.stringify(bad)?.slice(0, 60));
});

/* Fault: the rules that came from things going wrong in real calls, edited away unnoticed. */
Deno.test('each manner is told to their person, and the rules with it', () => {
  for (const m of MANNERS) {
    const b = brief('Finn', m);
    assertStringIncludes(b, 'You are Finn, the examiner'); assertStringIncludes(b, MANNER[m].way);
    for (const rule of ['Until you have called mark_word, never say it', 'say you are an AI', 'Never make up a hint', 'Never say an answer is right when it is wrong']) assertStringIncludes(b, rule);
  }
  assertEquals(TOOLS.map((t) => [t.name, t.awaitResult]), [['give_hint', true], ['mark_word', true]]);
});

/* Faults: the key in the body; a call with no end of its own; the sound kept by somebody else;
   and the reason for a refusal thrown away. */
Deno.test('a pass from Anam is for one bounded call that nobody keeps', async () => {
  let asked: { url: string; o: any } | null = null;
  const says = (status: number, body: string) => ((url: string, o: any) => { asked = { url, o }; return Promise.resolve(new Response(body, { status })); }) as unknown as typeof fetch;
  const who = { name: 'Finn', voice: 'Corey', manner: 'playful' as const, seconds: 178, notes: ['WORD 1 of 1'] };
  assertEquals(await anamPass('https://api.anam.ai/', 'k-secret', who, says(200, '{"sessionToken":"one-call"}')), 'one-call');
  assertEquals(asked!.url, 'https://api.anam.ai/v1/auth/session-token');
  assertEquals(asked!.o.headers.Authorization, 'Bearer k-secret');
  assertEquals(asked!.o.body.includes('k-secret'), false);
  const b = JSON.parse(asked!.o.body), p = b.personaConfig;
  assertEquals([p.name, p.avatarId, p.voiceId, p.maxSessionLengthSeconds, p.directorNotes.presetStyle], ['Finn', ANAM_FACES.Finn, ANAM_VOICES.Corey, 178, 'playful']);
  assertEquals(b.sessionOptions.dataRetention, { recording: false, transcripts: false });
  assertStringIncludes(p.systemPrompt, 'Then ask the first question. WORD 1 of 1');
  await assertRejects(() => anamPass('', 'k', who, says(401, '{"message":"Invalid API key"}')), Error, 'Anam answered 401 — Invalid API key');
  await assertRejects(() => anamPass('', 'k', who, says(200, 'not json')), Error, 'Anam answered 200');
});
