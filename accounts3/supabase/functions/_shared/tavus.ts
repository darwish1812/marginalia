// Who can make a video call when Tavus runs it, and for how long. Shared, and a file of its own,
// for the reasons anam.ts gives. A face is asked for by name and looked up here, so a request
// cannot call anybody else Tavus has on our key.
//
// All eight are on its newest model, Phoenix-4.5, and are among the seventeen its free plan may
// use. There is no list of voices: each face comes with its own.

export const TAVUS_FACES: Record<string, string> = {
  Brooke: 'rc8992fe8e8e',
  Lucy: 'r4067604db72',
  Audrey: 'r8fbdfb197a8',
  Maya: 'r1ce7f5b22d4',
  Deborah: 'r042bf0ddb46',
  Shane: 'r7473bbefa5d',
  Thomas: 'rff4f230c435',
  Jamie: 'r79996137c01',
};
// Minutes, and the words that fit. Three took 1:37 in a real call; five and eight are worked out
// from that and have not been timed. The call is ended by us, two seconds before its time.
export const TAVUS_LENGTHS: Record<number, { seconds: number; words: number }> = {
  3: { seconds: 178, words: 3 },
  5: { seconds: 298, words: 5 },
  10: { seconds: 598, words: 8 },
};

export const hasTavusFace = (name: unknown): name is string => typeof name === 'string' && Object.hasOwn(TAVUS_FACES, name);
export const hasTavusLength = (n: unknown): n is number => typeof n === 'number' && Object.hasOwn(TAVUS_LENGTHS, n);

// Before tavus-call.sql has run there are no columns, and each is its first.
export const tavusFaceOf = (cfg: any): string => (hasTavusFace(cfg?.tavus_face) ? cfg.tavus_face : 'Brooke');
export const tavusLengthOf = (cfg: any) => TAVUS_LENGTHS[hasTavusLength(cfg?.tavus_length) ? cfg.tavus_length : 3];
