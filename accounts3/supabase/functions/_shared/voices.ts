// Which of OpenAI's voices a request may use; ElevenLabs' are in eleven.ts. Apart from index.ts so it can be tested without starting
// the server that index.ts starts on import.

// The voices OpenAI sells. Anything else is either a typo or a different
// provider's name smuggled in, and neither should reach the key.
//
// Ten, not thirteen. fable, onyx and nova belonged to the speech models that shut off on
// 6 January 2027; gpt-realtime-2.1-mini refuses them by name ("Invalid value: 'nova'"),
// checked 2026-12-08 with scripts/voiceCheck.ts. The console and the booklet carry the same
// ten.
export const VOICES = new Set([
  'alloy', 'ash', 'ballad', 'coral', 'echo',
  'sage', 'shimmer', 'verse', 'marin', 'cedar',
]);

// A reader who chose one of the three that went is still sending its name from a copy of
// the booklet loaded before the list shrank. Refusing them sent them to the device voice
// with no word as to why; the administrator's default voice is closer to what they chose.
// Whatever it is, only a name from the list above ever reaches OpenAI.
export function voiceFor(asked: string, cfg: any): string {
  if (VOICES.has(asked)) return asked;
  const fallback = String(cfg?.tts_voice || '').toLowerCase();
  return VOICES.has(fallback) ? fallback : 'cedar';
}
