/* Google as a provider: what is asked of it for a card, in whose voice, and what comes back. A
 * stand-in answers with what Google really sent on 26 December 2026. What it sounds like can only
 * be heard. */
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { googleHeard, googleSpeech } from '../supabase/functions/speak/google.ts';
import { cardVoices } from '../supabase/functions/_shared/cardVoices.ts';
import { ELEVEN_VOICES } from '../supabase/functions/_shared/eleven.ts';
import { GOOGLE_VOICES, googleVoiceFor } from '../supabase/functions/_shared/google.ts';
import { callModel, whyRefused } from '../supabase/functions/_shared/model.ts';
import { VOICES } from '../supabase/functions/_shared/voices.ts';

const at = (model = 'gemini-3.8-flash-tts') => ({ endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai', key: 'k', model });
const answering = (body: unknown, status = 200) => {
  const asked: { url: string; headers: Headers; body: any }[] = [];
  const ask = ((url: string, o: RequestInit) => {
    asked.push({ url, headers: new Headers(o.headers), body: JSON.parse(String(o.body)) });
    return Promise.resolve(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
  }) as unknown as typeof fetch;
  return { ask, asked };
};
const sound = (mimeType: string, bytes: number[]) =>
  ({ candidates: [{ content: { parts: [{ inlineData: { mimeType, data: btoa(String.fromCharCode(...bytes)) } }] } }] });

/* Faults: the voice asked for under the words' own address, which Google answers with a 404; and the
   key put in the address, where Google also accepts it and every log on the way keeps it. */
Deno.test('a card is asked for beside the words, with the key out of the address', async () => {
  const { ask, asked } = answering(sound('audio/wav', [1, 2, 3]));
  const got = await googleSpeech(at(), 'fealty', 'Sulafat', '', ask);
  assertEquals(asked[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent');
  assertEquals([asked[0].headers.get('x-goog-api-key'), asked[0].headers.get('authorization')], ['k', null]);
  assertEquals(asked[0].body.contents, [{ parts: [{ text: 'fealty' }] }]);
  assertEquals(asked[0].body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Sulafat');
  assertEquals([got.type, [...new Uint8Array(got.bytes)]], ['audio/wav', [1, 2, 3]]);
});

/* Fault: 3.1 sends bare sound with no header, which kept as it came is a word no browser can play. */
Deno.test('bare sound is made into a file, at the rate it was sent', async () => {
  const got = await googleSpeech(at('gemini-3.1-flash-tts-preview'), 'a', 'Kore', '', answering(sound('audio/l16; rate=16000; channels=1', [5, 6, 7, 8])).ask);
  const v = new DataView(got.bytes);
  assertEquals([got.type, got.bytes.byteLength, new TextDecoder().decode(got.bytes.slice(0, 4))], ['audio/wav', 48, 'RIFF']);
  assertEquals([v.getUint32(24, true), v.getUint32(40, true)], [16000, 4]);
});

/* Faults: a refusal that says only its number, when a key without billing is the likely one; and a
   reply with no sound in it kept by the booklet as that word's sound for good. */
Deno.test('a refusal gives the reason, and silence is a failure', async () => {
  const say = (body: unknown, status: number) => googleSpeech(at(), 'a', 'Kore', '', answering(body, status).ask);
  await assertRejects(() => say({ error: { message: 'You exceeded your current quota' } }, 429), Error, '429 — You exceeded your current quota');
  await assertRejects(() => say('<html>', 502), Error, 'it answered 502');
  await assertRejects(() => say({ candidates: [{ finishReason: 'OTHER' }] }, 200), Error, 'no sound');
  await assertRejects(() => googleSpeech(at(), 'a', '../x', '', answering({}).ask), Error, 'not a voice');
});

/* Faults: a booklet still sending another company's voice, and hearing the device; one name meaning
   two sounds; and OpenAI's own voices replaced while it still reads the cards. */
Deno.test('each company is asked only for its own voices', () => {
  assertEquals(cardVoices('google')!.pick('Puck', { google_voice: 'Aoede' }), 'Puck');
  assertEquals(cardVoices('google')!.pick('cedar', { google_voice: 'Aoede' }), 'Aoede');
  for (const bad of ['constructor', '', null, 'Bella']) assertEquals(googleVoiceFor(bad, { google_voice: 'toString' }), 'Kore', String(bad));
  assertEquals(cardVoices('elevenlabs')!.pick('Kore', { eleven_voice: 'George' }), 'George');
  assertEquals(cardVoices('google')!.list[0], ['Kore', 'firm']);
  assertEquals(cardVoices('elevenlabs')!.list[0], ['Bella', 'bright, American']);
  assertEquals([cardVoices('openai'), cardVoices(undefined)], [null, null]);
  assertEquals(Object.keys(GOOGLE_VOICES).filter((v) => VOICES.has(v.toLowerCase()) || v in ELEVEN_VOICES), []);
});

/* Faults: a test's manner put in the same line as the words, where it can be read out; sent to 3.1,
   which has no place for it; and the first of several sounds taken for the whole. */
Deno.test('a manner is sent beside the words, and only to a model with a place for it', async () => {
  const steps = { steps: [{ type: 'thought', content: [{ type: 'audio', data: btoa('no') }] }, { type: 'model_output', content: [{ type: 'audio', mime_type: 'audio/wav', data: btoa('yes') }] }] };
  const { ask, asked } = answering(steps);
  const got = await googleSpeech(at(), 'What does fealty mean?', 'Kore', 'Firm, and brisk.', ask);
  assertEquals(asked[0].url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assertEquals(asked[0].body.input, [{ type: 'user_input', content: [{ type: 'text', text: 'What does fealty mean?', annotations: [{ type: 'speech_metadata', style: 'Firm, and brisk.' }] }] }]);
  assertEquals([asked[0].body.model, asked[0].body.generation_config], ['gemini-3.8-flash-tts', { speech_config: [{ voice: 'Kore' }] }]);
  assertEquals([got.type, new TextDecoder().decode(got.bytes)], ['audio/wav', 'yes']);
  const old = answering(sound('audio/wav', [1]));
  await googleSpeech(at('gemini-3.1-flash-tts-preview'), 'What?', 'Kore', 'Firm, and brisk.', old.ask);
  assertEquals([new URL(old.asked[0].url).pathname.split(':')[1], JSON.stringify(old.asked[0].body).includes('Firm')], ['generateContent', false]);
  await assertRejects(() => googleSpeech(at(), 'a', 'Kore', 'Firm.', answering({ steps: [] }).ask), Error, 'no sound');
});

/* Faults: a recording's name with its codec, which Google does not know; a long one spread into one
   call, which stops the function; a silence taken for a failure; and a refusal without its reason. */
Deno.test('an answer is written down by Google', async () => {
  const { ask, asked } = answering({ steps: [{ type: 'model_output', content: [{ type: 'text', text: 'It means ' }, { type: 'text', text: 'loyalty.' }] }] });
  const long = new Uint8Array(400_000).fill(65);
  assertEquals((await googleHeard(at('models/gemini-transcribe-1'), new Blob([long], { type: 'audio/webm;codecs=opus' }), ask)).replace(/\s+/g, ' '), 'It means loyalty.');
  const { model, input, generation_config } = asked[0].body;
  assertEquals([model, input[0].type, input[0].mime_type, atob(input[0].data).length], ['gemini-transcribe-1', 'audio', 'audio/webm', 400_000]);
  assertEquals(generation_config, { transcription_config: { language_codes: ['en-US'] } });
  const short = new Blob(['x'], { type: 'audio/mp4' });
  assertEquals(await googleHeard(at(), short, answering({ steps: [] }).ask), '');
  await assertRejects(() => googleHeard(at(), short, answering([{ error: { message: 'API key not valid' } }], 400).ask), Error, 'writing it down failed: 400 — API key not valid');
});

/* Fault: Google puts its refusal inside a list, so "pass a valid API key" reached the administrator
   as nothing, and a refused setting was never dropped and asked again without. */
Deno.test('Google’s reason for refusing words is read', async () => {
  const theirs = '[{"error":{"code":400,"message":"Please pass a valid API key","status":"INVALID_ARGUMENT"}}]';
  assertEquals(whyRefused(theirs), 'Please pass a valid API key');
  assertEquals(whyRefused('{"error":{"message":"as before"}}'), 'as before');
  for (const none of ['', '<html>', '[]', 'null', '{}']) assertEquals(whyRefused(none), '');
  const real = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response(theirs, { status: 400 }))) as typeof fetch;
  try {
    const e = await callModel({ adapter: 'google', endpoint: 'https://x.test', apiKey: 'k', model: 'm', prompt: 'p', temperature: null, maxTokens: 9 } as any).catch((x) => x);
    assertEquals([e.status, e.said], [400, 'Please pass a valid API key']);
  } finally { globalThis.fetch = real; }
});
