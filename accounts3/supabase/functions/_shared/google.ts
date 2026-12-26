// Google, as a provider (December 2026): its voices for the cards. It writes words too, on the
// OpenAI shape and with nothing here, so it is the one provider besides OpenAI that can hold
// either job. Shared for the reason eleven.ts is: enrich saves the choice and tells the booklet
// about it, and speak acts on it.

// Seven of Google's thirty, with Google's own word for each. Seven, as ElevenLabs has,
// because the list opens in place and thirty would be a phone's screen three times over. The console carries the
// same names.
export const GOOGLE_VOICES: Record<string, string> = {
  Kore: 'firm', Sulafat: 'warm', Aoede: 'breezy', Achernar: 'soft', Iapetus: 'clear', Charon: 'informative', Puck: 'upbeat',
};
export const hasGoogleVoice = (name: unknown): name is string =>
  typeof name === 'string' && Object.hasOwn(GOOGLE_VOICES, name);

export const googleVoiceFor = (asked: unknown, cfg: any): string =>
  hasGoogleVoice(asked) ? asked : hasGoogleVoice(cfg?.google_voice) ? cfg.google_voice : 'Kore';
