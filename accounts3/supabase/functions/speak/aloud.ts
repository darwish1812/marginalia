// Being tested on a field, out loud: what the speak function does with one spoken answer.
//
// The booklet runs the test (December 2026). It says each question and each hint itself, in the
// reading voice, from fixed text; it decides the order, the hint and the end. What it cannot do
// is understand an answer in the reader's own words, so that one thing comes here: the recording
// of one answer and the card it answers. This writes the answer down (OpenAI's transcription) and
// asks a text model whether it is right, and hands both back. Nothing else.
//
// It replaced a live examiner: OpenAI's Realtime voice, given the cards and rules, holding the
// conversation itself. Every fix to that examiner took a decision back from it — which question,
// which hint, when to mark, when to end — until all it still decided was whether to do those
// things at all, and that is what failed: asked for a hint, it said "Got it, let me think about a
// helpful hint for the meaning" and ended its turn without one. Here the model is asked one
// closed question and its answer is one of six words; it never speaks to the reader.
//
// Kept apart from index.ts so it can be tested without a database or a key.

// Answers a reader a day, counted from midnight UTC: two answers a word, ten tests. It was 160,
// fixed, for tests that were fixed at eight words; since the console sets the length
// (aloud-words.sql, December 2026) it follows it, so a longer test does not run out on the
// eighth test of the day and a shorter one does not leave room for thirty. Provisional: what an
// answer costs has not been measured against a real bill; this is what bounds it until it has.
export const perDay = (words: number): number => words * 2 * 10;

// A held answer is let go at a minute (AL_LONGEST in the booklet). Compressed speech is a few
// hundred kilobytes a minute; five megabytes is room for any browser's encoding and a ceiling
// on what one request can send on our key.
export const MAX_AUDIO = 5 * 1024 * 1024;

// What browsers record in, and the name OpenAI needs to read it: it tells the format from the
// file's name. Chrome and Firefox record webm (Opus), Safari mp4 (AAC).
const AUDIO: Record<string, string> = {
  'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'mp4', 'audio/x-m4a': 'm4a',
  'audio/aac': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
};
export function audioName(type: string): string | null {
  const ext = AUDIO[String(type || '').split(';')[0].trim().toLowerCase()];
  return ext ? 'answer.' + ext : null;
}

// The transcription request. gpt-transcribe, not gpt-4o-mini-transcribe, which OpenAI shuts
// down on 26 February 2027. English only: an answer is English, and a guessed language turned a
// mumbled English word into a sentence of something else. No keywords: hinting the card's word
// to the transcriber would make it hear the word the reader was trying to find.
export const HEAR_MODEL = 'gpt-transcribe';
export function hearForm(audio: Blob, name: string, model = HEAR_MODEL): FormData {
  const f = new FormData();
  f.append('file', audio, name);
  f.append('model', model);
  // Its own list of languages; every other model on this address takes the one.
  f.append(model === HEAR_MODEL ? 'languages[]' : 'language', 'en');
  return f;
}

// The two kinds of question the booklet asks, in turn: what a word means, and which word a
// meaning belongs to. The booklet sends which one it asked, because "right" means different
// things for each.
export const KINDS = ['meaning', 'name'] as const;
export type Kind = typeof KINDS[number];

export type Card = { w: string; d: string };
const LIMIT = { w: 80, d: 400 };

// The card being answered, checked. Only the word and its meaning go: they are all the judge
// needs, and a hand-made request cannot turn them into an essay of somebody else's rules.
export function cleanCard(raw: unknown): { card: Card } | { error: string } {
  if (!raw || typeof raw !== 'object') return { error: 'no card' };
  const c: Record<string, string> = {};
  for (const k of Object.keys(LIMIT) as (keyof typeof LIMIT)[]) {
    const v = (raw as any)[k];
    if (typeof v !== 'string' || !v.trim()) return { error: `the card has no ${k === 'w' ? 'word' : 'meaning'}` };
    if (v.length > LIMIT[k]) return { error: `the card's ${k === 'w' ? 'word' : 'meaning'} is too long` };
    c[k] = v.trim();
  }
  return { card: c as Card };
}

// The question as the booklet asked it, so the judge reads what the reader heard.
export function questionFor(card: Card, kind: Kind): string {
  if (kind === 'meaning') return `What does “${card.w}” mean?`;
  const d = card.d.replace(/\.\s*$/, '');
  return `Which word means: ${d.charAt(0).toLowerCase() + d.slice(1)}?`;
}

// What an answer can be. The first three are verdicts; the last three are the reader asking for
// something, which the booklet answers with its own fixed text.
export const VERDICTS = ['right', 'half', 'wrong', 'help', 'repeat', 'other'] as const;
export type Verdict = typeof VERDICTS[number];

// The rules that were the console's examiner instructions, kept where they were asked for —
// the meaning is one right answer, not the only one; judge the meaning, not the English — and
// rewritten for a marker rather than a speaker.
export function judgePrompt(card: Card, kind: Kind, heard: string): string {
  const right = kind === 'meaning'
    ? `"right": an accurate meaning of "${card.w}" in their own words. The card's meaning is one right answer, not the only one: a synonym, a paraphrase, or the core of the meaning without every detail is right. Judge the meaning, not the English: clumsy English with the right meaning is right.`
    : `"right": they said "${card.w}" or a form of it (another tense, a plural). Speech recognition may have spelled it wrongly; a word that sounds the same is right.`;
  return `You are marking one answer in a spoken English vocabulary test. Reply with JSON only.

Word: "${card.w}"
Its meaning on the learner's card: "${card.d}"
The question they were asked: ${questionFor(card, kind)}
What they said, written down by speech recognition: """${heard}"""

Choose exactly one verdict:
- ${right}
- "half": part of it is there, but the core is missing or wrong. A missing detail is not half; it is right.
- "wrong": an answer, but not a right one.
- "help": they ask for a hint, say they do not know, or ask for the answer.
- "repeat": they ask to hear the question again, or more slowly.
- "other": anything else, such as a question about the word, or talk that is not an answer.

Reply exactly like this:
{"verdict": "right", "why": "One short sentence to the learner, under 20 words, on why."}
"why" is for right, half and wrong; for the others it is "".`;
}

// The model's reply, read strictly. Anything but one of the six verdicts is no verdict at all,
// and the booklet says it could not check the answer rather than guess one: a wrong guess here
// marks a word the reader knew as missed.
export function readVerdict(text: string): { verdict: Verdict; why: string } | null {
  const m = /\{[\s\S]*\}/.exec(String(text || ''));
  if (!m) return null;
  let j: any;
  try { j = JSON.parse(m[0]); } catch { return null; }
  const v = String(j?.verdict ?? '').trim().toLowerCase();
  if (!(VERDICTS as readonly string[]).includes(v)) return null;
  const marks = v === 'right' || v === 'half' || v === 'wrong';
  const why = marks && typeof j.why === 'string' ? j.why.trim().slice(0, 200) : '';
  return { verdict: v as Verdict, why };
}
