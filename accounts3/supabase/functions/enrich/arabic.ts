// One word's Arabic, written again (December 2026).
//
// The reader asked for a way to redo one word's Arabic in the list being added, without
// sending the word again: sent again, the whole entry is rewritten, and the meaning, sentence
// and picture the reader had already read and liked can all change. Only the Arabic is
// asked for here. The meaning shown is sent with it, so the Arabic is for that sense: what
// most often went wrong was a gloss for another sense of the word, or an English clarifier
// after the dash ("بِخُنُوعٍ — submissively, without resistance"), which rule 7 of the
// enrichment template allows and the reader did not want.
//
// The client sends the word as it came back, never prompt text (F2): the prompt is built here.

export type Sense = { w: string; p: string; d: string; e: string; a: string; no?: string[] };

// One line, and no brackets: what goes in here came from a model and is printed in a prompt.
const plain = (s: unknown, n: number) => (typeof s === 'string' ? s : '').replace(/[\p{Cc}<>]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export function cleanSense(raw: any): Sense | null {
  const w = plain(raw?.w, 60), d = plain(raw?.d, 300);
  if (!w || !d) return null;
  const a = plain(raw.a, 200), no = (Array.isArray(raw.no) ? raw.no : []).slice(-12).map((s: unknown) => plain(s, 200)).filter((s: string) => s && s !== a);
  return { w, p: plain(raw.p, 30), d, e: plain(raw.e, 300).replace(/\*/g, ''), a, ...(no.length ? { no } : {}) };
}

export function arabicPrompt(x: Sense): string {
  return `A vocabulary booklet gives each English word a short Arabic gloss. The reader did not like this one. Write it again.

Word: ${x.w}${x.p ? ` (${x.p})` : ''}
Meaning: ${x.d}
${x.e ? `Sentence: ${x.e}\n` : ''}The gloss the reader did not like: ${x.a || '(none)'}
${x.no ? `Glosses refused before it: ${x.no.join(' / ')}\n` : ''}
Rules:
1. Modern Standard Arabic for exactly the sense in "Meaning", as the word is used in the sentence — not another sense of the word.
2. Diacritics on the head word.
3. Short: the gloss, and only where the bare gloss would be ambiguous, " — " and a brief clarifier.
4. Arabic only, the clarifier too: no English, no Latin letters.
5. Not the same as the gloss the reader did not like${x.no ? ', nor as any refused before it' : ''}.

Return only a raw JSON object: {"a":"…"}`;
}

// The new gloss, or null where the reply is no answer: not the JSON asked for, no Arabic in
// it, Latin letters in it, or a gloss the reader has already refused. Only the last one was sent
// at first, so the one before it could come back as new, and be charged for.
export function parseArabic(text: string, x: Sense): string | null {
  const t = String(text || ''), i = t.indexOf('{'), j = t.lastIndexOf('}');
  let r: any = null;
  try { r = JSON.parse(t.slice(i, j + 1)); } catch (_) { return null; }
  const a = plain(r?.a, 160).replace(/&/g, '');
  if (!/[\u0600-\u06FF]/.test(a) || /[A-Za-z]/.test(a)) return null;
  if (a === x.a || x.no?.includes(a)) return null;
  return a;
}
