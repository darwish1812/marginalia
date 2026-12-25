// Photographs for cards, from Wikimedia Commons (December 2026).
//
// The model drew a picture for any word naming something that could be photographed, and the
// drawings of things misled: a loom drawn by a model is a few lines that could be anything,
// and a reader trusts a picture before a definition. A test of five libraries on the same
// eight searches — Wikimedia Commons, Openverse, the Smithsonian, the Art Institute of
// Chicago and The Met — put Commons first: the right picture was in its top three for all
// eight, every licence allows any use, and it needs no key. Openverse is mostly Flickr, with
// almost half its results barred from commercial use; the museums matched words in titles,
// not objects ("blister" found a self-portrait), and The Met's search answered 410 Gone.
//
// Taking the first result is not enough. "Blister" found blister beetles first and "quill
// pen" a quill-shaped cloud; "apothecary shop" found brick house fronts. So the lookup is
// three steps, and the model is in the first and the last:
//   1. the model says which words name a physical thing, and the words to search for each
//   2. the booklet searches Commons for them, and sends back the first three of each
//   3. the model is shown those three images and says which one shows the word in the
//      card's meaning — or none, and a card with no picture is better than a wrong one.
// The search was made here until 25 December 2026, and for a week found nothing: Commons answers a
// program's search "too busy" while a reader's browser, asking the same thing in the same minute,
// is answered every time. Its refusal is a 200 with an error inside, which was read as "no such
// photograph". Asking again did not mend it: five tries in fourteen seconds, then 429.
// The images are fetched here and sent as data, not as addresses for the provider to fetch:
// Commons asks every client to name itself, and a provider's fetcher is not ours to name.

export type Word = { w: string; p?: string; d?: string; found?: Candidate[] };
export type Candidate = { src: string; look: string; by: string; lic: string; page: string };
export type Picture = { src: string; by: string; lic: string; page: string };

// Commons asks automated clients to say who they are. Nothing about the reader goes in it.
export const UA = 'Marginalia/1.0 (vocabulary booklet; picture lookup)';
export const MAX_WORDS = 20;

// Only Commons' own file hosts — upload. and, since late 2026, thumb. for its thumbnails; the
// first live search found every thumbnail on thumb. and kept none of them — so a model or a stored row can never send a card's image to
// anywhere else. The booklet holds the same two patterns.
export const SRC_OK = /^https:\/\/(upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/[^\s"'<>]+$/;
export const PAGE_OK = /^https:\/\/commons\.wikimedia\.org\/wiki\/File:[^\s"'<>]+$/;

export function cleanWords(raw: unknown): Word[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_WORDS) return null;
  const out: Word[] = [];
  for (const r of raw) {
    const w = typeof r?.w === 'string' ? r.w.trim().slice(0, 80) : '';
    if (!w) return null;
    out.push({ w, p: String(r.p ?? '').slice(0, 40), d: String(r.d ?? '').slice(0, 400),
      ...(Array.isArray(r.found) ? { found: candidatesFrom(r.found) } : {}) });
  }
  return out;
}

// Roles were all refused here until 25 December 2026, so a pontiff or a lictor whose card came
// back without a drawing had no picture at all, though Commons has good ones of both. The line
// is whether you would know the role on sight; a bystander looks like anybody. This is asked
// only of words with no drawing, so a drawing still comes first.
export function phrasesPrompt(words: Word[]): string {
  return `For each word below, decide whether it names a physical thing you could photograph: an object, a tool, a building or place, a part of the body, a creature, a plant, a food, a garment, a mark or wound on the skin — or a role or office known on sight by its dress or by what it carries, such as a pontiff, a knight or a lictor. Read it in the sense given, not in any other.

For each physical thing, give the words you would type into Wikimedia Commons to find a plain photograph, painting or engraving of that thing alone, 1 to 4 words, in that sense: "hand loom weaving", "blister foot", "pewter tankard", "apothecary shop interior", "pope portrait" for pontiff. Not the bare word where it is also a surname, a place or a species. Search for the thing, not for an idea of it.

For anything else — an action, a quality, a feeling, an idea, a practice, a role with no dress or tool of its own (a bystander, a rival) — give null, even if a scene could suggest it. A photograph of an idea misleads.

Words:
${words.map((x, i) => `${i + 1}. ${x.w}${x.p ? ` (${x.p})` : ''}: ${x.d || ''}`).join('\n')}

Return ONLY a raw JSON array, one object per word in the same order: [{"w":"...","q":"..." or null}]. Nothing before or after it.`;
}

function jsonArray(text: string): any[] | null {
  const t = String(text || '').trim().replace(/^```(json)?|```$/g, '').trim();
  const a = t.indexOf('['), b = t.lastIndexOf(']');
  if (a < 0 || b < a) return null;
  try { const v = JSON.parse(t.slice(a, b + 1)); return Array.isArray(v) ? v : null; } catch (_) { return null; }
}

// By position first, the way the words were asked; by name only if the reply came back in
// another order. A phrase is plain words: anything else is not something to search for.
export function parsePhrases(text: string, words: Word[]): (string | null)[] {
  const arr = jsonArray(text) ?? [];
  return words.map((x, i) => {
    const hit = (arr[i] && String(arr[i].w || '').toLowerCase() === x.w.toLowerCase()) ? arr[i]
      : arr.find((o) => String(o?.w || '').toLowerCase() === x.w.toLowerCase());
    const q = typeof hit?.q === 'string' ? hit.q.trim() : '';
    return q && q.length <= 60 && /^[\p{L}\p{N} '\-]+$/u.test(q) ? q : null;
  });
}

const strip = (s: unknown) => String(s ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);

// The first three the booklet found, in Commons' own order. They come from a reader's browser, so
// nothing about them is taken on trust: this gateway fetches these addresses, and only a file on
// Commons' own hosts may be one. Each carries two sizes of the same image:
// 500px to show on the card, and 250px for the model to look at, which is cheaper. Both are
// among the widths Commons keeps ready: asked for 640 it answered with 960, at up to half a
// megabyte an image, so the width is set in the address rather than left to the request.
// An image narrower than that comes back as the file itself, with no width in the address,
// and is used as it is. The tracking query Commons appends is dropped.
export function candidatesFrom(raw: any[]): Candidate[] {
  return raw.slice(0, 3)
    .map((p: any) => {
      const src = String(p?.src ?? '').split('?')[0].replace(/\/\d+px-([^/]+)$/, '/500px-$1');
      return { src, look: src.replace(/\/500px-([^/]+)$/, '/250px-$1'), by: strip(p?.by) || 'unknown',
               lic: strip(p?.lic) || 'see Commons', page: String(p?.page ?? '') };
    })
    .filter((c) => SRC_OK.test(c.src) && PAGE_OK.test(c.page));
}

export function choosePrompt(words: Word[]): string {
  return `Below are words from a vocabulary booklet, each with its meaning and up to three photographs found for it, numbered 1 to 3. For each word, choose the photograph that shows the thing the word names, in that meaning, most plainly — the thing itself, recognisable at a glance. Choose none if no photograph shows it: a picture of the wrong thing is worse than no picture. A photograph that shows something else with the same name (a beetle for a blister on the skin, a cloud shaped like a quill for a quill pen) is the wrong thing.

Return ONLY a raw JSON array, one object per word in the order given: [{"w":"...","pick":1, 2, 3 or null}]. Nothing before or after it.`;
}

export function parsePicks(text: string, words: Word[], counts: number[]): (number | null)[] {
  const arr = jsonArray(text) ?? [];
  return words.map((x, i) => {
    const hit = (arr[i] && String(arr[i].w || '').toLowerCase() === x.w.toLowerCase()) ? arr[i]
      : arr.find((o) => String(o?.w || '').toLowerCase() === x.w.toLowerCase());
    const n = Number(hit?.pick);
    return Number.isInteger(n) && n >= 1 && n <= counts[i] ? n - 1 : null;
  });
}

// One message holding the instructions, then each word followed by its images. The shape of
// an image block is the provider's: Anthropic's messages and the OpenAI chat shape differ.
export function chooseContent(adapter: string, words: Word[], images: { data: string; type: string }[][]): any[] {
  const img = (x: { data: string; type: string }) => adapter === 'anthropic'
    ? { type: 'image', source: { type: 'base64', media_type: x.type, data: x.data } }
    : { type: 'image_url', image_url: { url: `data:${x.type};base64,${x.data}` } };
  const out: any[] = [{ type: 'text', text: choosePrompt(words) }];
  words.forEach((x, i) => {
    out.push({ type: 'text', text: `Word: ${x.w}${x.p ? ` (${x.p})` : ''} — ${x.d || ''}` });
    images[i].forEach((m, k) => { out.push({ type: 'text', text: `Photograph ${k + 1}:` }); out.push(img(m)); });
  });
  return out;
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function asPicture(c: Candidate): Picture {
  return { src: c.src, by: c.by, lic: c.lic, page: c.page };
}
