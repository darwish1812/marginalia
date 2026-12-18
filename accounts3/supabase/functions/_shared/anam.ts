// Who can make a video call when Anam runs it, and for how long. Shared for the reason company.ts
// is: enrich saves the choice, speak acts on it. A file of its own because these are Anam's ids
// and those are Simli's, and one list read as the other is a call to nobody.
//
// A face and a voice are asked for by name and looked up here, so a request cannot call anybody
// else Anam has on our key. Mira is the face Anam calls Mia; the name is the one the trial used.

export const ANAM_FACES: Record<string, string> = {
  Mira: 'edf6fdcb-acab-44b8-b974-ded72665ee26',
  Layla: 'ae2ea8c1-db28-47e3-b6ea-493e4ed3c554',
  Evelyn: 'bb4f5306-ffdb-4437-a837-da6fdc23cbff',
  Anne: '27e12daa-50fc-4384-93c2-ebca73f1f78d',
  Hana: 'cc97774e-853d-4ca0-b31c-d1d927251b00',
  Gabriel: '6cc28442-cccd-42a8-b6e4-24b7210a09c5',
  Simon: '9ed85ab6-595b-4491-8f55-94379560e1cf',
  Finn: '8a339c9f-0666-46bd-ab27-e90acd0409dc',
};
export const ANAM_VOICES: Record<string, string> = {
  Dana: '8cc80a30-4fc0-11f1-84b0-52bacf74fa75',
  Amanda: '90313ddc-4fc0-11f1-84b0-52bacf74fa75',
  Skylar: '8fc06972-4fc0-11f1-84b0-52bacf74fa75',
  Lucy: 'c48ea379-5050-11f1-9076-5e955d484d11',
  Evie: 'c48c9810-5050-11f1-9076-5e955d484d11',
  Corey: '91a47e5a-4fc0-11f1-84b0-52bacf74fa75',
  Archie: '91b4ce0f-4fc0-11f1-84b0-52bacf74fa75',
  George: 'c48d1f07-5050-11f1-9076-5e955d484d11',
};
// Minutes, as Anam's plans allow them, and the words that fit. Three words took 1:35 in a real
// call with two of them missed; five and eight are worked out from that and have not been timed.
// Two seconds short of the plan's limit, so that the call is ended by us and not cut off.
export const ANAM_LENGTHS: Record<number, { seconds: number; words: number }> = {
  3: { seconds: 178, words: 3 },
  5: { seconds: 298, words: 5 },
  10: { seconds: 598, words: 8 },
};

const named = (list: Record<string, string>) => (name: unknown): name is string =>
  typeof name === 'string' && Object.hasOwn(list, name);
export const hasAnamFace = named(ANAM_FACES);
export const hasAnamVoice = named(ANAM_VOICES);
export const hasAnamLength = (n: unknown): n is number => typeof n === 'number' && Object.hasOwn(ANAM_LENGTHS, n);

// Before anam-call.sql has run there are no columns, and each is its first.
export const anamFaceOf = (cfg: any): string => (hasAnamFace(cfg?.anam_face) ? cfg.anam_face : 'Mira');
export const anamVoiceOf = (cfg: any): string => (hasAnamVoice(cfg?.anam_voice) ? cfg.anam_voice : 'Dana');
export const anamLengthOf = (cfg: any) => ANAM_LENGTHS[hasAnamLength(cfg?.anam_length) ? cfg.anam_length : 3];
