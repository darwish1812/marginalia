// One card read by ElevenLabs. Apart from index.ts so it can be tested without a database or a key.
import { ELEVEN_VOICES } from '../_shared/eleven.ts';

// The whole word or sentence as one MP3, at ordinary speed: the booklet keeps it and slows it
// itself, as it does any voice that is not streamed.
export async function elevenSpeech(
  at: { endpoint: string; key: string; model: string }, text: string, voice: string, ask: typeof fetch = fetch,
): Promise<{ bytes: ArrayBuffer; type: string }> {
  const id = ELEVEN_VOICES[voice]?.id;
  if (!id) throw new Error('that is not a voice ElevenLabs is asked for here');
  // Two addresses. The v3 and v4 models are documented for Text to Dialogue, which is several
  // voices in one piece of sound and here is one; the Flash models are asked on Text to Speech.
  const dialogue = /^eleven_v\d/.test(at.model);
  const res = await ask(
    at.endpoint.replace(/\/+$/, '') + (dialogue ? '/v1/text-to-dialogue' : '/v1/text-to-speech/' + id) + '?output_format=mp3_44100_128',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'xi-api-key': at.key },
      // The booklet reads out English words and sentences, and one word alone is little for a
      // model to tell the language by.
      body: JSON.stringify(dialogue
        ? { inputs: [{ text, voice_id: id }], model_id: at.model, language_code: 'en' }
        : { text, model_id: at.model, language_code: 'en' }),
    },
  );
  if (!res.ok) {
    // Theirs is not OpenAI's shape of error, and the reason is worth having: a key made without
    // Text to Speech is refused here, and says so.
    const said = (await res.json().catch(() => null))?.detail;
    const why = typeof said === 'string' ? said : said?.message ?? (Array.isArray(said) ? said[0]?.msg : '') ?? '';
    throw new Error('it answered ' + res.status + (why ? ' — ' + why : ''));
  }
  const bytes = await res.arrayBuffer();
  // Kept by the booklet, an empty file would be a word that is silent for good.
  if (!bytes.byteLength) throw new Error('it sent no sound');
  return { bytes, type: 'audio/mpeg' };
}
