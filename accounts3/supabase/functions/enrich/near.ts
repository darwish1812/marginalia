// The word already in the booklet that a new one means nearly the same as (December 2026).
//
// "squabble" came back unfiled and alone, from a reader who has "quarrel": the enrichment sends
// the names of the fields and never the words in them, so nothing could see it. This is asked
// beside the enrichment, as a request of its own. Tried on fifteen of the reader's words: asked
// inside the enrichment it found the word they had linked themselves 6 times in 9, and alone
// 7 in 9, in 4 to 7 seconds for three words, with nothing for all five that have nothing.
// Sound-alikes were tried in the same request and taken out: they were found 3 and 5 times in
// 10, some were not alike at all ("omnivore", "omen"), and the meanings got worse and slower.
// They are asked for by themselves, once a dictionary has found the likely ones: sounds.ts.
//
// The answer is only ever a word the booklet sent, so whatever is written in the list, this
// cannot be made to say anything else.

export type Held = { name: string; words: string[] };

export const MAX_NEW = 10;       // a request; a longer list comes as several
const MAX_HELD = 3000;           // words of the booklet, in all

// One line, and no brackets: what goes in here is the reader's own writing, printed in a prompt.
const plain = (s: unknown, n: number) => (typeof s === 'string' ? s : '').replace(/[\p{Cc}<>]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function cleanNear(raw: any): { words: string[]; held: Held[] } | null {
  if (!Array.isArray(raw?.words) || !raw.words.length || raw.words.length > MAX_NEW) return null;
  const words = raw.words.map((w: unknown) => plain(w, 60));
  if (words.some((w: string) => !w)) return null;
  let left = MAX_HELD;
  const held: Held[] = [];
  for (const f of (Array.isArray(raw.held) ? raw.held : []).slice(0, 20)) {
    // a new word is not its own neighbour
    const own = (Array.isArray(f?.words) ? f.words : []).slice(0, left).map((w: unknown) => plain(w, 60))
      .filter((w: string) => w && !words.some((n: string) => same(n, w)));
    left -= own.length;
    if (own.length) held.push({ name: plain(f.name, 80) || 'Unfiled', words: own });
  }
  return held.length ? { words, held } : null;
}

// Two are asked for and one is used. That is the wording that was tried; asked for one, the
// model may settle for a poor one, where a list may as easily be empty.
export function nearPrompt(words: string[], held: Held[]): string {
  const n = words.length;
  return `${n === 1 ? 'One word is' : n + ' words are'} being added to a reader's vocabulary booklet. For each, find what is already in the booklet and means nearly the same.

New words:
${words.map((w) => '- ' + w).join('\n')}

The words already in the booklet, by field:
${held.map((f) => `${f.name}: ${f.words.join(', ')}`).join('\n')}

"k" = a list of the words in the booklet that mean nearly the same as this one: close enough that a learner should see the two side by side. At most two, the closest first, each copied exactly from the list. Sharing a subject is not enough, and nor is looking or sounding alike. Most words have none, and then it is [].

Reply with a JSON array of ${n} object${n === 1 ? '' : 's'} and nothing else: {"w": the new word, "k": […]}`;
}

// One word for each new word that has one, or null where the reply was no answer.
export function parseNear(text: string, words: string[], held: Held[]): { w: string; to: string }[] | null {
  const t = String(text || ''), a = t.indexOf('['), b = t.lastIndexOf(']');
  let r: any = null;
  try { r = JSON.parse(t.slice(a, b + 1)); } catch (_) { /* said below */ }
  if (!Array.isArray(r) || r.some((x) => !x || !Array.isArray(x.k))) return null;
  const all = held.flatMap((f) => f.words), out: { w: string; to: string }[] = [];
  for (const x of r) {
    const w = words.find((o) => same(o, plain(x.w, 60)));
    const to = x.k.map((k: unknown) => all.find((o) => same(o, plain(k, 60)))).find(Boolean);
    if (w && to && !out.some((o) => o.w === w)) out.push({ w, to });
  }
  return out;
}
