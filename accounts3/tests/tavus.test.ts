// A video call run by Tavus, as far as the gateway goes: who is let in, what Tavus is asked for, and
// what is kept in its account. Tavus is a pretend one here. `npm run test:speak` runs this.
import { assertEquals, assertMatch, assertRejects, assertStringIncludes } from 'jsr:@std/assert@1';
import { CALL_FROM, VIDEO_BY, videoBy, videoChange, videoFor } from '../supabase/functions/_shared/company.ts';
import { hasTavusFace, hasTavusLength, TAVUS_FACES, TAVUS_LENGTHS, tavusFaceOf, tavusLengthOf } from '../supabase/functions/_shared/tavus.ts';
import { brief } from '../supabase/functions/speak/anam.ts';
import { character, characterName, tavusPass } from '../supabase/functions/speak/tavus.ts';

const t = '2026-12-19T00:00:00Z';

/* Faults: a call that worked with Anam taken to mean one will work with Tavus; and minutes nobody
   has limited opened to every reader, which is what any company not thought of here would get. */
Deno.test('Tavus needs a test call of its own, and is for the administrator', () => {
  const cases: [object, boolean, boolean][] = [
    [{ video_by: 'tavus', video_for: 'me', anam_tested_at: t, video_tested_at: t }, true, false],
    [{ video_by: 'tavus', video_for: 'me', tavus_tested_at: t }, true, true],
    [{ video_by: 'tavus', video_for: 'me', tavus_tested_at: t }, false, false],
    [{ video_by: 'tavus', video_for: 'all', tavus_tested_at: t }, false, false],
    [{ video_by: 'tavus', video_for: 'off', tavus_tested_at: t }, true, false],
    [{ video_by: 'anam', video_for: 'me', tavus_tested_at: t }, true, false],
  ];
  for (const [cfg, admin, want] of cases) assertEquals(videoFor(cfg, admin), want, JSON.stringify({ cfg, admin }));
  const all = { video_tested_at: t, anam_tested_at: t, tavus_tested_at: t, video_by: 'booklet', video_for: 'all' };
  const said = (cfg: object, patch: Record<string, unknown>) => { const v = videoChange(cfg, patch); return 'refuse' in v ? v.refuse.error : `${v.key}${v.onlyMe ? ', only me' : ''}`; };
  assertEquals(said(all, { video_by: 'tavus' }), 'tavus, only me');
  assertEquals(said(all, { video_by: 'tavus', video_for: 'all' }), 'unlimited');
  assertEquals(said({ ...all, tavus_tested_at: null }, { video_by: 'tavus' }), 'untested');
  assertEquals(VIDEO_BY.map((b) => CALL_FROM[b].adapter), ['simli', 'anam', 'tavus']);
  assertEquals(videoBy({ video_by: 'toString' }), 'booklet');
});

/* Fault: any face Tavus has, called on our key. */
Deno.test('only the chosen faces and lengths can be asked of Tavus', () => {
  assertEquals(new Set(Object.values(TAVUS_FACES)).size, 8);
  assertEquals([hasTavusFace('Brooke'), hasTavusFace('toString'), hasTavusFace('Mira'), hasTavusLength(5), hasTavusLength('5'), hasTavusLength(60)], [true, false, false, true, false, false]);
  assertEquals([tavusFaceOf(null), tavusFaceOf({ tavus_face: 'Mira' }), tavusLengthOf({}).words], ['Brooke', 'Brooke', 3]);
  for (const [m, l] of Object.entries(TAVUS_LENGTHS)) assertEquals(l.seconds < Number(m) * 60, true);
});

/* Faults: Anam's tags read out by a voice that does not know them; the same character used whatever
   the manner; and instructions that were changed here and never reached the account. */
Deno.test("the instructions are Anam's, but for the tags, and each manner is its own character", async () => {
  const c = character('warm');
  assertStringIncludes(c.system_prompt, 'You are the examiner in Marginalia');
  assertEquals(/\[(warm|playful|laughter)\]|null|undefined/.test(c.system_prompt), false);
  assertStringIncludes(c.system_prompt, 'Never write tags');
  assertStringIncludes(brief('Mira', 'warm'), 'You are Mira, the examiner in Marginalia');
  assertStringIncludes(brief('Mira', 'warm'), '[laughter]');
  assertEquals(c.system_prompt.split('# Goal')[1], brief('Mira', 'warm').split('# Goal')[1]);
  const names = await Promise.all((['warm', 'playful', 'strict'] as const).map(characterName));
  assertEquals(new Set(names).size, 3);
  for (const n of names) assertMatch(n, /^Marginalia (warm|playful|strict) [0-9a-f]{10}$/);
});

// A pretend account: it keeps what it is given, and says what it was asked.
function account(refuse: Record<string, [number, unknown]> = {}) {
  const pals: any[] = [], tools: any[] = [], asked: { to: string; body: any; key: string }[] = [];
  const get = ((url: string, o: any) => {
    const u = new URL(url), to = `${o.method} ${u.pathname}`, body = o.body ? JSON.parse(o.body) : null;
    asked.push({ to, body, key: o.headers['x-api-key'] });
    const say = (status: number, j: unknown) => Promise.resolve(new Response(status === 304 ? null : JSON.stringify(j), { status }));
    if (refuse[to]) { const r = refuse[to]; delete refuse[to]; return say(...r); }
    if (to === 'GET /v2/pals') return say(200, { data: pals });
    if (to === 'GET /v2/tools') return say(200, { data: tools });
    if (to === 'POST /v2/tools') { if (tools.some((x) => x.name === body.name)) return say(409, { message: 'name taken' }); tools.push({ ...body, tool_id: 't' + tools.length }); return say(200, tools.at(-1)); }
    if (to.startsWith('PATCH /v2/tools/')) return say(304, null);
    if (to === 'POST /v2/pals') { pals.push({ ...body, pal_id: 'p' + pals.length }); return say(200, { pal_id: pals.at(-1).pal_id }); }
    if (to.endsWith('/tools')) { pals.find((p) => to.includes(p.pal_id)).tools = body.tool_ids; return say(200, {}); }
    if (to.startsWith('PATCH /v2/pals/')) { pals.find((p) => to.endsWith(p.pal_id)).pal_name = body[0].value; return say(200, {}); }
    if (to === 'POST /v2/conversations') return say(200, { conversation_id: 'c1', conversation_url: 'https://tavus.daily.co/c1', meeting_token: 'one-call' });
    return say(404, { message: 'no ' + to });
  }) as unknown as typeof fetch;
  return { get, pals, tools, asked, count: (to: string) => asked.filter((a) => a.to === to).length };
}
const WHO = { name: 'Lucy', manner: 'warm' as const, seconds: 178, notes: ['WORD 1 of 2', 'WORD 2 of 2: hush-hush'] };

/* Faults: the key sent on with the call; a call with no end of its own, or recorded, or that others
   can walk in on; the second word known before its turn; a new character made for every call. */
Deno.test('a pass from Tavus is for one bounded call, and the character is made once', async () => {
  const a = account();
  assertEquals(await tavusPass('https://tavusapi.com/', 'k-secret', WHO, a.get), { id: 'c1', url: 'https://tavus.daily.co/c1', token: 'one-call' });
  assertEquals(a.asked.every((x) => x.key === 'k-secret' && !JSON.stringify(x.body).includes('k-secret')), true);
  const call = a.asked.at(-1)!.body;
  assertEquals([call.pal_id, call.face_id, call.require_auth, call.max_participants], ['p0', TAVUS_FACES.Lucy, true, 2]);
  assertEquals([call.properties.max_call_duration, call.properties.participant_left_timeout, call.properties.enable_recording], [190, 5, false]);
  assertStringIncludes(call.conversational_context, 'Your name is Lucy.');
  assertStringIncludes(call.conversational_context, 'Then ask the first question. WORD 1 of 2');
  assertEquals(JSON.stringify(a.asked).includes('hush-hush'), false, 'told the second word');
  assertEquals([a.pals[0].pal_name, a.pals[0].tools], [await characterName('warm'), ['t0', 't1']]);
  assertEquals(a.tools.map((x) => [x.name, x.delivery.app_message, x.on_resolve]), [['give_hint', true, 'generate_response'], ['mark_word', true, 'generate_response']]);

  await tavusPass('', 'k', { ...WHO, name: 'Shane' }, a.get);
  assertEquals([a.count('POST /v2/pals'), a.count('POST /v2/tools')], [1, 2], 'made again');
  /* another manner is another character, with the tools there already are, brought up to date */
  await tavusPass('', 'k', { ...WHO, manner: 'strict' }, a.get);
  assertEquals([a.pals.length, a.tools.length, a.pals[1].tools, a.count('PATCH /v2/tools/t0')], [2, 2, ['t0', 't1'], 1]);
});

/* Faults: a character left without its tools found by the next call, which could then mark nothing;
   and Tavus's reason for refusing thrown away. */
Deno.test('a half-made character is not used, and a refusal says why', async () => {
  const a = account({ 'POST /v2/pals/p0/tools': [500, { message: 'try later' }] });
  await assertRejects(() => tavusPass('', 'k', WHO, a.get), Error, 'Tavus answered 500 — try later');
  assertEquals(a.pals[0].pal_name === await characterName('warm'), false);
  await tavusPass('', 'k', WHO, a.get);
  assertEquals(a.asked.at(-1)!.body.pal_id, 'p1');
  await assertRejects(() => tavusPass('', 'k', WHO, account({ 'GET /v2/pals': [401, { message: 'Invalid access token' }] }).get), Error, 'Tavus answered 401 — Invalid access token');
  await assertRejects(() => tavusPass('', 'k', WHO, account({ 'POST /v2/conversations': [200, {}] }).get), Error, 'no way into the call');
});
