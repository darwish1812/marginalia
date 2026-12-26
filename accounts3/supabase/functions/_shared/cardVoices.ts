// Whose voices read the cards, when they are not OpenAI's. Two companies can (ElevenLabs and
// Google), and both functions ask: enrich to tell the booklet which voices there are, speak to
// turn a name into one of them. Asked in one place so a third is added here and not in each.
import { ELEVEN_VOICES, elevenVoiceFor } from './eleven.ts';
import { GOOGLE_VOICES, googleVoiceFor } from './google.ts';

// Null for OpenAI's shape, whose voices the booklet already has (voices.ts).
export function cardVoices(adapter: unknown): { list: [string, string][]; pick: (asked: unknown, cfg: any) => string } | null {
  if (adapter === 'elevenlabs') return { list: Object.entries(ELEVEN_VOICES).map(([n, v]) => [n, v.about]), pick: elevenVoiceFor };
  if (adapter === 'google') return { list: Object.entries(GOOGLE_VOICES), pick: googleVoiceFor };
  return null;
}
