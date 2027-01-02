// A word written again for its other meaning (January 2027).
//
// "whittle" came back as "to reduce something bit by bit" when the reader meant carving wood.
// The Arabic could be asked for again as often as they liked (arabic.ts) and never came right,
// because it is asked for the meaning shown, and that was the wrong one. So the enrichment now
// names the other strong sense of a word that has two ("o", rule 1 of the template), and this
// writes the card for it: part of speech, meaning, sentence, Arabic and warning together, since
// any one of them alone would contradict the rest.
//
// The client sends the word as it came back, never prompt text (F2): the prompt is built here.

import { cleanSense, type Sense } from './arabic.ts';

export type Other = Sense & { o: string };
export type Card = { p: string; d: string; e: string; a: string; n: string | null; o: string; q: string };

// One line, and nothing the booklet would refuse to merge: it takes no "<" and no "&".
const plain = (s: unknown, n: number) => (typeof s === 'string' ? s : '').replace(/[\p{Cc}<>&]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export function cleanOther(raw: any): Other | null {
  const x = cleanSense(raw), o = plain(raw?.o, 120);
  return x && o ? { ...x, o } : null;
}

// Rules 4 to 8 of the enrichment template, for one word and one sense. "o" comes back as the
// sense being left, said shortly, so the booklet can offer the way back in the same few words.
export function sensePrompt(x: Other): string {
  return `A vocabulary booklet gives each English word a card for one of its senses. This card was written for a sense the reader did not mean. Write it for the other one.

Word: ${x.w}
The sense wanted: ${x.o}
The sense the card has now, which is not wanted: ${x.d}

Rules:
1. Every part is for the sense wanted, and none of it for the sense the card has now.
2. "p" = one of: noun, verb, adjective, adverb, phrase.
3. "d" = exactly one plain-English sentence that does not restate the word inside itself.
4. "e" = one natural, concrete sentence of 10-20 words, wrapping the inflected target word in a single pair of *asterisks*. It has to demonstrate the sense given in "d".
5. "a" = Modern Standard Arabic for that specific sense, with diacritics on the head word. Keep it short; add " — " and a brief clarifier only where the bare gloss is ambiguous, and write that clarifier in Arabic too: no English and no Latin letters anywhere in "a".
6. "n" = a short warning only where one is earned: archaic or offensive register, a stress or spelling trap, a false friend, or a near-synonym worth distinguishing. Otherwise null.
7. "o" = the sense the card has now, said in 3 to 8 plain words without the word itself, as a phrase: "to …" for a verb, no capital, no full stop.
8. "q" = the 1 to 4 plain words you would type into Wikimedia Commons to find a photograph of the sense wanted.
9. Plain text throughout. No angle brackets, no ampersands, no HTML entities.

Return only a raw JSON object: {"p":…, "d":…, "e":…, "a":…, "n":…, "o":…, "q":…}`;
}

// Set after "Also:", so a phrase and not a sentence: the model gave it a capital and a full stop.
const short = (s: unknown) => plain(s, 120).replace(/\.$/, '').replace(/^[A-Z](?=[a-z]* )/, (c) => c.toLowerCase());

// The card, or null where the reply is not one the booklet would keep: the same tests its list
// makes of a word (previewProblems), or a switch would put a word that failed them into it.
export function parseCard(text: string, x: Other): Card | null {
  const t = String(text || ''), i = t.indexOf('{'), j = t.lastIndexOf('}');
  let r: any = null;
  try { r = JSON.parse(t.slice(i, j + 1)); } catch (_) { return null; }
  const d = plain(r?.d, 300), e = plain(r?.e, 300), a = plain(r?.a, 160);
  if (d.length < 15 || d === x.d) return null;
  if (!/\*[^*]+\*/.test(e)) return null;
  if (!/[\u0600-\u06FF]/.test(a) || /[A-Za-z]/.test(a)) return null;
  return { p: plain(r.p, 30) || x.p, d, e, a, n: plain(r.n, 300) || null, o: short(r.o) || x.d, q: plain(r.q, 60) };
}
