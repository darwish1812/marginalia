// ElevenLabs, as a voice: its voices and its models. Shared, because enrich saves the choice and tells the booklet about it,
// and speak acts on it; two lists would drift. The console carries the same names.

// Seven of the voices every ElevenLabs account has. Asked for by name and looked up here: an id
// taken from a request would let anyone signed in speak in any voice on the account.
export const ELEVEN_VOICES: Record<string, { id: string; about: string }> = {
  Bella: { id: 'hpp4J3VqNfWAUOO0d1Us', about: 'bright, American' },
  Sarah: { id: 'EXAVITQu4vr4xnSDxMaL', about: 'reassuring, American' },
  Matilda: { id: 'XrExE9yKIg1WjnnlVkGX', about: 'clear, American' },
  Alice: { id: 'Xb7hH8MSUJpSbSDYk0k2', about: 'engaging, British' },
  Lily: { id: 'pFZP5JQG7iQjIQuC4Bku', about: 'velvety, British' },
  George: { id: 'JBFqnCBsd6RMkjVDRZzb', about: 'warm, British' },
  Daniel: { id: 'onwK4e9ZLuTAKqWW03F9', about: 'steady, British' },
};
export const hasElevenVoice = (name: unknown): name is string =>
  typeof name === 'string' && Object.hasOwn(ELEVEN_VOICES, name);

// A booklet that was open when the voice moved here is still sending one of OpenAI's names.
// Refused, it would fall to the device's voice with no word as to why, so it gets the
// administrator's choice, as a retired OpenAI name does (voices.ts).
export const elevenVoiceFor = (asked: unknown, cfg: any): string =>
  hasElevenVoice(asked) ? asked : hasElevenVoice(cfg?.eleven_voice) ? cfg.eleven_voice : 'Bella';
