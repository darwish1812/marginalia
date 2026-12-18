// A home for the words that have none (December 2026).
//
// A word that fits no field comes back unfiled, which is honest, and until now that was the end
// of it: the pile grew, and nothing ever said that five of them were all weather. This asks the
// model once, over the whole pile, when the reader presses for it.
//
// What was tried first, on the reader's own 154 words:
//   · Asked plainly for "a home for these", the model pushed words into fields that half fitted,
//     a storm under "hardship" because storms cause it. So it works word by word first, says what
//     each one is, and only then looks for a group among the ones left over.
//   · With all the fields used it was asked to widen one instead. It always found one, and the
//     names were clumsy and different each time. So the limit went from eight to ten, and with
//     ten used nothing is asked.
//   · Told that two subjects joined by "and" are not one, it took "landscape and weather" for such
//     a pair: it left the rock out of the group half the time, and sometimes gave no group at all.
//     Told to go back over what it had left, it gave up more often. Saying how broad one subject
//     may be, with an example of one and of two, put all five words in, eight times in eight.
// "Nothing" is a good answer and the prompt says so: five words with nothing in common got no
// suggestion in any run.

export type Loose = { w: string; d: string };
export type Shelf = { id: number; name: string; note: string; words: string[] };
export type Home = { name: string; note: string; words: string[] };

// The inks in index.html are the same number, so a field can always have one of its own.
export const MAX_FIELDS = 10;
// Sixty was tried. A model that thinks before it answers spends the reply's limit on thinking:
// with 4,000 tokens, the default, Claude Haiku 5.5 was cut off in six answers of eight, and with
// enough room the reader waited up to 22 seconds. The rest of a larger pile is asked about next time.
export const MAX_LOOSE = 30;
// Enough of a field to show what it is really used for. All of it would send a large booklet
// to the model at every press.
const MAX_HELD = 40;
// Two words are a coincidence.
const FEWEST = 3;

// One line, and no brackets: what goes in here is the reader's own writing, printed in a prompt.
const plain = (s: unknown, n: number) => (typeof s === 'string' ? s : '').replace(/[\p{Cc}<>]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function cleanLoose(raw: unknown): Loose[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_LOOSE) return null;
  const out: Loose[] = [];
  for (const r of raw) {
    const w = plain(r?.w, 60);
    if (!w) return null;
    if (!out.some((o) => same(o.w, w))) out.push({ w, d: plain(r.d, 240) });
  }
  return out;
}

// The words on each field, beside the fields that have already been checked.
export function shelve(fields: { id: number; name: string; note: string }[], raw: unknown): Shelf[] {
  const given = Array.isArray(raw) ? raw : [];
  return fields.map((f) => {
    const held = given.find((r) => Number(r?.id) === f.id)?.words;
    return { ...f, name: plain(f.name, 80), note: plain(f.note, 200), words: (Array.isArray(held) ? held.slice(0, MAX_HELD) : []).map((w) => plain(w, 60)).filter(Boolean) };
  });
}

export function suggestPrompt(fields: Shelf[], loose: Loose[]): string {
  return `A reader keeps a vocabulary booklet. Its words are filed in fields. Some words were left unfiled because no field seemed right. Say whether there is a good home for them. The reader decides; you only suggest, and suggesting nothing is a good answer.

Fields, each with what belongs there and words it holds:
${fields.map((f) => `${f.id}. ${f.name} — ${f.note}\n   ${f.words.join(', ')}`).join('\n') || '(none yet)'}

Unfiled words:
${loose.map((x) => `- ${x.w}: ${x.d}`).join('\n')}

They were left unfiled on purpose, by somebody who had read the fields. So a word goes into a field as it is only if the field's own description plainly covers it. A storm is not "hardship" because storms cause hardship, and a rock is not "abstraction" because scientists study it. When in doubt it fits nowhere, and that is a normal answer.

Answer with one JSON object, its parts in this order, because each is worked out from the one before:
"words": for every unfiled word, {"w":…, "kind": what sort of thing it is, in one to three words, "f": the id of the field whose description plainly covers it, or null}.
"group": the largest set of the words with "f" null that share one subject a reader would look under, at least ${FEWEST} of them, as a list of the words; otherwise []. Take the subject as broadly as it can be and still be one: soil, tools and flowers are all gardening, but gardening and law are two. "Things", "nouns" and "general" are not subjects.
"home": null if the group is empty. Otherwise a new field for the group, as there is room for one: {"name":…, "note":…}.
"name" is two to four words, the way a chapter is named, and true of everything that will be in it. "note" says what is in it, in under twelve words, written like the notes above: the subject itself, never "words for" or "belong here".

Return only the raw JSON object: {"words":[…],"group":[…],"home":…}`;
}

// What the reader is shown, or null where the reply was no answer at all. Nothing is passed on
// that the reader did not send: a word the model made up, a field that does not exist, a name
// already in use. Ids come back as "5" as often as 5.
export function parseSuggestion(text: string, fields: Shelf[], loose: Loose[]): { home: Home | null; fits: { w: string; f: number }[] } | null {
  const t = String(text || ''), a = t.indexOf('{'), b = t.lastIndexOf('}');
  let r: any = null;
  try { r = JSON.parse(t.slice(a, b + 1)); } catch (_) { /* said below */ }
  if (!r || !Array.isArray(r.words)) return null;
  const mine = (w: unknown) => loose.find((o) => same(o.w, plain(w, 60)))?.w;

  const fits: { w: string; f: number }[] = [];
  for (const x of r.words) {
    const w = mine(x?.w), f = x?.f == null || x.f === '' ? NaN : Number(x.f);
    if (w && fields.some((o) => o.id === f) && !fits.some((o) => o.w === w)) fits.push({ w, f });
  }
  const group: string[] = [];
  for (const g of Array.isArray(r.group) ? r.group : []) {
    const w = mine(g?.w ?? g);
    if (w && !group.includes(w) && !fits.some((o) => o.w === w)) group.push(w);
  }
  const name = plain(r.home?.name, 40);
  const ok = name && group.length >= FEWEST && fields.length < MAX_FIELDS && !fields.some((f) => same(f.name, name));
  return { home: ok ? { name, note: plain(r.home.note, 160), words: group } : null, fits };
}
