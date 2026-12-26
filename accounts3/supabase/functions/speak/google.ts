// One card read by Google. Apart from index.ts so it can be tested without a database or a key.
import { hasGoogleVoice } from '../_shared/google.ts';
import { wav } from './readAloud.ts';

// The whole word or sentence at ordinary speed; the booklet keeps it and slows it itself, as it
// does ElevenLabs'. Not on /audio/speech: Google serves the OpenAI shape for words, and answered
// that address with a 404 when it was asked (26 December 2026).
export async function googleSpeech(
  at: { endpoint: string; key: string; model: string }, text: string, voice: string, ask: typeof fetch = fetch,
): Promise<{ bytes: ArrayBuffer; type: string }> {
  if (!hasGoogleVoice(voice)) throw new Error('that is not a voice Google is asked for here');
  // The row holds the address the words are asked at. Its voice is beside that, not under it.
  const base = at.endpoint.replace(/\/+$/, '').replace(/\/openai$/, '');
  const res = await ask(`${base}/models/${encodeURIComponent(at.model.replace(/^models\//, ''))}:generateContent`, {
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
  if (!res.ok) {
    const why = (Array.isArray(j) ? j[0] : j)?.error?.message ?? '';
    throw new Error('it answered ' + res.status + (why ? ' — ' + why : ''));
  }
  const sound = (j?.candidates?.[0]?.content?.parts ?? []).find((p: any) => p?.inlineData?.data)?.inlineData;
  const bytes = sound ? Uint8Array.from(atob(sound.data), (c) => c.charCodeAt(0)) : new Uint8Array();
  // Kept by the booklet, an empty file would be a word that is silent for good.
  if (!bytes.length) throw new Error('it sent no sound');
  // The 3.8 models send a file; 3.1 sends bare sound and says its rate beside it.
  const type = String(sound.mimeType ?? '');
  if (!/^audio\/(l16|pcm)/i.test(type)) return { bytes: bytes.buffer as ArrayBuffer, type: type.split(';')[0] || 'audio/wav' };
  return { bytes: wav(bytes, Number(/rate=(\d+)/.exec(type)?.[1]) || 24000).buffer as ArrayBuffer, type: 'audio/wav' };
}
