/* What the spoken test says of its own, and the pass for a video call: the parts of the speak
 * function that decide what may be said and who may call, without a database or a key. */
import { assertEquals, assertMatch, assertRejects, assertStringIncludes } from 'jsr:@std/assert@1';
import { linePrompt, MANNER } from '../supabase/functions/speak/lines.ts';
import { facePass, IDLE, LONGEST } from '../supabase/functions/speak/face.ts';
import { FACES, faceOf, hasFace, MANNERS, mannerOf, videoFor } from '../supabase/functions/_shared/company.ts';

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
