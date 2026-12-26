// One card read by Google. Apart from index.ts so it can be tested without a database or a key.
import { hasGoogleVoice } from '../_shared/google.ts';
import { wav } from './readAloud.ts';

type At = { endpoint: string; key: string; model: string };
// The row holds the address the words are asked at. The rest is beside that, not under it.
const base = (endpoint: string) => endpoint.replace(/\/+$/, '').replace(/\/openai$/, '');
const plain = (model: string) => model.replace(/^models\//, '');
const reason = (j: any) => (Array.isArray(j) ? j[0] : j)?.error?.message ?? '';

// Google's newer address, which takes a manner beside the words and listens as well as speaks.
async function interact(at: At, body: Record<string, unknown>, ask: typeof fetch, failed: string): Promise<any[]> {
  const res = await ask(base(at.endpoint) + '/interactions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': at.key },
    body: JSON.stringify({ model: plain(at.model), ...body }),
  });
  const j = await res.json().catch(() => null), why = reason(j);
  if (!res.ok) throw new Error(failed + res.status + (why ? ' — ' + why : ''));
  return (j?.steps ?? []).filter((s: any) => s?.type === 'model_output').flatMap((s: any) => s.content ?? []);
}

// One spoken answer, written down. English only, for the reason hearForm gives.
export async function googleHeard(at: At, audio: Blob, ask: typeof fetch = fetch): Promise<string> {
  const bytes = new Uint8Array(await audio.arrayBuffer());
  let raw = '';
  // In pieces: spread whole, a minute's recording is more arguments than a call may have.
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const out = await interact(at, {
    input: [{ type: 'audio', data: btoa(raw), mime_type: audio.type.split(';')[0] }],
    generation_config: { transcription_config: { language_codes: ['en-US'] } },
  }, ask, 'writing it down failed: ');
  return out.filter((c) => c?.type === 'text').map((c) => c.text ?? '').join(' ');
}

const file = (data: string | undefined, type: string): { bytes: ArrayBuffer; type: string } => {
  const bytes = data ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) : new Uint8Array();
  // Kept by the booklet, an empty file would be a word that is silent for good.
  if (!bytes.length) throw new Error('it sent no sound');
  // The 3.8 models send a file; 3.1 sends bare sound and says its rate beside it.
  if (!/^audio\/(l16|pcm)/i.test(type)) return { bytes: bytes.buffer as ArrayBuffer, type: type.split(';')[0] || 'audio/wav' };
  return { bytes: wav(bytes, Number(/rate=(\d+)/.exec(type)?.[1]) || 24000).buffer as ArrayBuffer, type: 'audio/wav' };
};

// The whole word or sentence at ordinary speed; the booklet keeps it and slows it itself, as it
// does ElevenLabs'. Not on /audio/speech: Google serves the OpenAI shape for words, and answered
// that address with a 404 when it was asked (26 December 2026).
export async function googleSpeech(
  at: At, text: string, voice: string, style = '', ask: typeof fetch = fetch,
): Promise<{ bytes: ArrayBuffer; type: string }> {
  if (!hasGoogleVoice(voice)) throw new Error('that is not a voice Google is asked for here');
  // A manner is sent only where it has a place of its own. 3.1 has none, and in the same line as the
  // words it could be read out, so there the words are said plainly.
  if (style && /3\.8/.test(at.model)) {
    const out = await interact(at, {
      input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style }] }] }],
      response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice }] },
    }, ask, 'it answered ');
    const sound = out.filter((c) => c?.type === 'audio' && c.data).at(-1);
    return file(sound?.data, String(sound?.mime_type ?? ''));
  }
  const res = await ask(`${base(at.endpoint)}/models/${encodeURIComponent(plain(at.model))}:generateContent`, {
    method: 'POST',
    // In a header and never in the address, where Google also takes it and logs keep it.
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': at.key },
    body: JSON.stringify({
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
      },
    }),
  });
  const j = await res.json().catch(() => null);
  if (!res.ok) throw new Error('it answered ' + res.status + (reason(j) ? ' — ' + reason(j) : ''));
  const sound = (j?.candidates?.[0]?.content?.parts ?? []).find((p: any) => p?.inlineData?.data)?.inlineData;
  return file(sound?.data, String(sound?.mimeType ?? ''));
}
