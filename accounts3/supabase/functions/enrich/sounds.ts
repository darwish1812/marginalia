// The word already in the booklet that a new one could be mistaken for by ear (December 2026).
//
// In two steps, because neither will do alone. Asked for it outright the model misses half, and
// links "omnivore" to "omen": it has only the spelling to go by. Compared sound by sound, from a
// dictionary, nine of the reader's ten came out nearest, but so does "insolent" with "inherent",
// as high as "persevere" with "severe", for sharing an ending and a rhythm. So the dictionary
// proposes, and the model is asked one easy question about the few pairs it proposes.
//
// A word that is not in the dictionary (a tenth of the reader's own) gets nothing, and nor does a
// phrase. Those are still linked by hand.
import { ABC, PHONES, SAID } from './pronounce.ts';
import type { Held } from './near.ts';

export type Pair = { w: string; to: string };

const NEAR = 0.6;                // alike enough to be asked about
const EACH = 2;                  // and no more than this many for one word
export const SURE = 70, MAYBE = 45;      // out of 100: linked by itself; offered; under it, nothing

// ---- how a word is said ----
export function said(word: string): string[] {
  const w = word.toLowerCase();
  if (!/^[a-z-]+$/.test(w)) return [];
  let lo = 0, hi = SAID.length - 1;               // both on a line break
  while (lo < hi) {
    const mid = SAID.lastIndexOf('\n', (lo + hi) >> 1), at = mid < lo ? lo : mid;
    const end = SAID.indexOf('\n', at + 1);
    if (end < 0) return [];
    const [k, codes] = SAID.slice(at + 1, end).split(' ');
    if (k === w) return codes.split(',');
    if (k < w) lo = end; else { if (at === hi) return []; hi = at; }
  }
  return [];
}

// ---- how alike two are, from 0 to 1 ----
const VOWELS = new Set([...'aa ae ah ao aw ax ay eh er ey ih iy ow oy uh uw'.split(' ')].map((p) => ABC[PHONES.indexOf(p)]));
const set = (s: string) => new Set(s.split(' ').map((p) => ABC[PHONES.indexOf(p)]));
const KIN = ['p b', 't d', 'k g', 'f v', 's z', 'sh zh', 'ch jh', 'th dh', 'm n ng', 's sh', 'z zh', 'ch sh', 'jh zh', 'l r', 'f th', 'v dh', 'w v', 't ch', 'd jh'].map(set);
const VKIN = ['ih iy eh', 'aa ao ah', 'uh uw'].map(set);
const WEAK = ABC[PHONES.indexOf('ax')];
const gap = (p: string) => VOWELS.has(p) ? 0.5 : 0.8;
function swap(a: string, b: string): number {
  if (a === b) return 0;
  const va = VOWELS.has(a), vb = VOWELS.has(b), kin = (s: Set<string>) => s.has(a) && s.has(b);
  if (va && vb) return a === WEAK || b === WEAK || VKIN.some(kin) ? 0.25 : 0.5;
  if (va || vb) return 1;
  return KIN.some(kin) ? 0.4 : 0.9;
}
const len = (s: string) => [...s].reduce((n, p) => n + gap(p), 0);
function apart(a: string, b: string): number {
  let row = [0];
  for (const y of b) row.push(row[row.length - 1] + gap(y));
  for (const x of a) {
    const next = [row[0] + gap(x)];
    for (let j = 0; j < b.length; j++) next.push(Math.min(row[j] + swap(x, b[j]), row[j + 1] + gap(x), next[j] + gap(b[j])));
    row = next;
  }
  return row[row.length - 1];
}
export function alike(as: string[], bs: string[]): number {
  let best = 0;
  for (const a of as) for (const b of bs) best = Math.max(best, 1 - apart(a, b) / Math.max(len(a), len(b)));
  return best;
}
// "transpire" and "transpired" are one word, not two that are mixed up.
export function oneWord(a: string, b: string): boolean {
  const x = a.toLowerCase(), y = b.toLowerCase(), short = Math.min(x.length, y.length);
  let n = 0;
  while (n < short && x[n] === y[n]) n++;
  return n === short || (n >= 5 && n >= short - 2);
}

export function soundPairs(words: string[], held: Held[]): Pair[] {
  const all = held.flatMap((f) => f.words).map((w) => ({ w, s: said(w) })).filter((x) => x.s.length);
  return words.flatMap((w) => {
    const s = said(w);
    if (!s.length) return [];
    return all.filter((o) => !oneWord(w, o.w)).map((o) => ({ w, to: o.w, n: alike(s, o.s) })).filter((o) => o.n >= NEAR)
      .sort((p, q) => q.n - p.n).slice(0, EACH).map(({ w, to }) => ({ w, to }));
  });
}

// ---- the question ----
export function soundPrompt(pairs: Pair[]): string {
  return `A reader learning English keeps a vocabulary booklet. Some pairs of words are easy to mix up by ear, as "flagrant" and "fragrant" are, or "moral" and "morale". For each pair below, say how likely it is that a learner who hears one could take it for the other, or mix the two up later.

Sharing only an ending, a beginning or a rhythm is not enough: "nation" and "station" may be mixed up, "nation" and "vacation" are not.

${pairs.map((p, k) => `${k + 1}. ${p.w} / ${p.to}`).join('\n')}

Reply with a JSON array of ${pairs.length} object${pairs.length === 1 ? '' : 's'} and nothing else: {"n": the number, "s": how likely, from 0 to 100}`;
}

// The likeliest for each word, and whether it is sure enough to be linked by itself; or null
// where the reply was no answer.
export function parseSounds(text: string, pairs: Pair[]): { w: string; to: string; sure: boolean }[] | null {
  const t = String(text || ''), a = t.indexOf('['), b = t.lastIndexOf(']');
  let r: any = null;
  try { r = JSON.parse(t.slice(a, b + 1)); } catch (_) { /* said below */ }
  if (!Array.isArray(r) || r.some((x) => !x || typeof x.s !== 'number')) return null;
  const best = new Map<string, { to: string; s: number }>();
  for (const x of r) {
    const p = pairs[Number(x.n) - 1];
    if (p && x.s >= MAYBE && x.s > (best.get(p.w)?.s ?? 0)) best.set(p.w, { to: p.to, s: x.s });
  }
  return [...best].map(([w, o]) => ({ w, to: o.to, sure: o.s >= SURE }));
}
