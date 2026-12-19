/* ElevenLabs reading the cards: what is asked of it, in whose voice, and who runs the spoken tests
 * meanwhile. A stand-in answers, so no key and no network. What it sounds like can only be heard. */
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { elevenSpeech } from '../supabase/functions/speak/eleven.ts';
import { ELEVEN_VOICES, elevenVoiceFor, hasElevenVoice, testsProvider } from '../supabase/functions/_shared/eleven.ts';
import { VOICES } from '../supabase/functions/_shared/voices.ts';

const at = (model: string) => ({ endpoint: 'https://api.elevenlabs.io/', key: 'k', model });
const answering = (res: () => Response) => {
  const asked: { url: string; headers: Headers; body: any }[] = [];
  const ask = ((url: string, o: RequestInit) => {
    asked.push({ url, headers: new Headers(o.headers), body: JSON.parse(String(o.body)) });
    return Promise.resolve(res());
  }) as unknown as typeof fetch;
  return { ask, asked };
};

/* Faults: the most natural model asked for where the quick ones live, which its documentation does
   not offer; and the key sent the way OpenAI takes one, which ElevenLabs refuses. */
Deno.test('each model is asked at its own address, with the key its own way', async () => {
  const { ask, asked } = answering(() => new Response(new Uint8Array([1, 2])));
  const got = await elevenSpeech(at('eleven_v4'), 'fealty', 'George', ask);
  await elevenSpeech(at('eleven_flash_v2_5'), 'fealty', 'George', ask);
  const id = ELEVEN_VOICES.George.id;
  assertEquals(asked.map((a) => new URL(a.url).pathname), ['/v1/text-to-dialogue', '/v1/text-to-speech/' + id]);
  assertEquals(asked[0].body, { inputs: [{ text: 'fealty', voice_id: id }], model_id: 'eleven_v4', language_code: 'en' });
  assertEquals(asked[1].body, { text: 'fealty', model_id: 'eleven_flash_v2_5', language_code: 'en' });
  for (const a of asked) assertEquals([a.headers.get('xi-api-key'), a.headers.get('authorization')], ['k', null]);
  assertEquals([got.type, got.bytes.byteLength], ['audio/mpeg', 2]);
});

/* Faults: a refusal that says only its number, when a key made without Text to Speech is the likely
   one; and an empty reply kept by the booklet as that word's sound for good. */
Deno.test('a refusal gives the reason, and silence is a failure', async () => {
  const say = (body: unknown, status = 401) => elevenSpeech(at('eleven_v4'), 'a', 'Bella', answering(() => new Response(JSON.stringify(body), { status })).ask);
  await assertRejects(() => say({ detail: { message: 'missing the permission text_to_speech' } }), Error, '401 — missing the permission text_to_speech');
  await assertRejects(() => say({ detail: [{ msg: 'field required' }] }, 422), Error, '422 — field required');
  await assertRejects(() => elevenSpeech(at('eleven_v4'), 'a', 'Bella', answering(() => new Response('<html>', { status: 502 })).ask), Error, 'it answered 502');
  await assertRejects(() => elevenSpeech(at('eleven_v4'), 'a', 'Bella', answering(() => new Response('')).ask), Error, 'no sound');
});

/* Faults: a booklet open since before the voice moved sending Cedar, and hearing the device; and a
   name from a request reaching ElevenLabs as an id. */
Deno.test('only a listed voice is asked for, and any other name is the administrator’s choice', async () => {
  assertEquals(elevenVoiceFor('Lily', { eleven_voice: 'George' }), 'Lily');
  assertEquals(elevenVoiceFor('cedar', { eleven_voice: 'George' }), 'George');
  for (const bad of ['constructor', '', null, 'bella']) assertEquals(elevenVoiceFor(bad, { eleven_voice: 'toString' }), 'Bella', String(bad));
  assertEquals(Object.keys(ELEVEN_VOICES).some((v) => VOICES.has(v)), false, 'a name both companies have would be kept as one sound');
  assertEquals(hasElevenVoice('Bella'), true);
  await assertRejects(() => elevenSpeech(at('eleven_v4'), 'a', '../x', answering(() => new Response('x')).ask), Error, 'not a voice');
});

/* Faults: the tests gone from every reader because the cards moved to ElevenLabs; tests given to a
   provider with no key or nothing that speaks; and, with two that could, the one in use passed over. */
Deno.test('the tests stay with OpenAI whoever reads the cards', () => {
  const groq = { id: 1, adapter: 'openai', voice_model: '', key_last4: 'aaaa' }, bare = { id: 2, adapter: 'openai', voice_model: 'm', key_last4: '' };
  const first = { id: 3, adapter: 'openai', voice_model: 'm', key_last4: 'bbbb' }, second = { ...first, id: 4 };
  const eleven = { id: 5, adapter: 'elevenlabs', voice_model: 'eleven_v4', key_last4: 'cccc' }, all = [eleven, groq, bare, first, second];
  assertEquals(testsProvider(eleven, all)?.id, 3);
  assertEquals(testsProvider(second, all)?.id, 4);
  assertEquals(testsProvider(bare, all)?.id, 2, 'the one holding the voice was passed over, and nobody told of its missing key');
  assertEquals(testsProvider(null, all)?.id, 3, 'deleting ElevenLabs took the tests with it');
  assertEquals(testsProvider(eleven, [eleven, groq, bare]), null);
});
