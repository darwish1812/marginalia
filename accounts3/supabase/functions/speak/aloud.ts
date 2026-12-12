// Being tested on a field, out loud: what the speak function hands OpenAI so that a
// reader's browser can hold a spoken session with an examiner.
//
// The browser talks to OpenAI directly over WebRTC — audio does not pass through here. What
// passes through here is the pass: a client secret that lasts a minute, minted with the
// administrator's key, carrying a session whose rules were written on this side. The key
// never reaches the browser, and neither does the power to rewrite the rules: everything the
// examiner is told comes from this file and from the reader's own eight cards.
//
// Kept apart from index.ts so it can be tested without a database or a key.

export const MAX_WORDS = 8;

// Ten sessions a reader a day. Provisional: what a session costs has not been measured, and
// until it has, this is what bounds it. It counts sessions started, not finished.
export const PER_DAY = 10;

// Limits on what a reader can send as a card. A card from the booklet is far inside these;
// they exist so a hand-made request cannot turn the brief into an essay.
const LIMIT = { w: 80, p: 40, d: 400, e: 400, n: 400, a: 300 };

export type Card = { w: string; p?: string; d: string; e?: string; n?: string; a?: string };

// The reader's cards, checked and trimmed, or an error saying what was wrong with them.
export function cleanWords(raw: unknown): { words: Card[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'no words to test' };
  if (raw.length > MAX_WORDS) return { error: `at most ${MAX_WORDS} words a session` };
  const words: Card[] = [];
  for (const x of raw) {
    if (!x || typeof x !== 'object') return { error: 'a word is not a card' };
    const c: Record<string, string> = {};
    for (const k of Object.keys(LIMIT) as (keyof typeof LIMIT)[]) {
      const v = (x as any)[k];
      if (v == null || v === '') continue;
      if (typeof v !== 'string') return { error: `a card's ${k} is not text` };
      if (v.length > LIMIT[k]) return { error: `a card's ${k} is too long` };
      // The booklet marks the word in its example with asterisks; spoken, they are noise.
      c[k] = (k === 'e' ? v.replace(/\*/g, '') : v).trim();
    }
    if (!c.w || !c.d) return { error: 'every card needs its word and its meaning' };
    words.push(c as Card);
  }
  return { words };
}

// The examiner's instructions, in two parts (December 2026).
//
// They were one block fixed here, on the reasoning that the console's instructions box is for
// how the voice sounds and not for what it does. That held until the examiner needed changing:
// it put the answer in its own question, and judged answers against the card's exact words.
// Both are matters of teaching, and the administrator asked to be able to tune them from the
// console. So the teaching is now text in app_config.aloud_instructions, and only what makes
// the test work stays here: the order of the words, the one tool and when to call it, and
// silence until its result. An edit in the console can make the examiner worse at teaching; it
// cannot make the booklet lose its place, because none of that is in the editable part.
//
// The fixed part comes after the editable part, so the last word on how the test runs is
// always this file's. Two rules asked for by name live in the default text, where they can be
// seen: questions in English, never through the Arabic; and the Arabic as the last help.
export const EXAMINER_ROLE = `You are a patient, exact English vocabulary examiner. You are testing one learner, out loud, on the words below, which come from their own booklet. Speak English only.`;

// What the console's box holds until somebody changes it, and what an empty box falls back
// to. aloud-instructions.sql seeds the column with exactly this text; a test holds them equal.
//
// The kind of question is no longer chosen here: the booklet names one with each word, with
// the rule that kind needs, because a general "never put the answer in the question" lost to
// the moment it was asked. A hint asked for, or an "I do not know" before any hint, gets the
// hint: they were on the line that gives the Arabic, and the hint came only when asked twice.
//
// The hint itself is no longer the examiner's to write (December 2026). Told to give "one hint
// from the card's example or note", it gave the meaning in other words: for stipulation, "a
// condition someone insists on before agreeing to something", which is the card's meaning
// reworded and the answer. Run 108 times against the model, a hint gave the meaning away 39
// times. The booklet now writes the hint and hands it over through give_hint, and the
// examiner reads it out; in the same runs that gave the meaning away none of 108 times.
export const EXAMINER_DEFAULT = `How to ask
- Ask one short question about the current word, of the kind the booklet names with it.
- Never put the answer in the question. When you say the word, give nothing of its meaning — no synonym, no paraphrase, no example that explains it — until the learner has answered. When you describe the meaning, never say the word.
- If the learner says your question gave the answer away, agree in a few words and ask a different kind of question.
- Never ask a question whose answer is the Arabic, and never ask the question in Arabic.

How to judge
- The card's meaning is one right answer, not the only one. Accept any accurate meaning in the learner's own words: a synonym, a paraphrase, or the core of the meaning without every detail.
- If their meaning is right but different from the card's, accept it, and give the card's meaning in one short sentence.
- Only half right means the core of the meaning is missing or wrong — not that a detail is.
- Judge the meaning, not the English. A right meaning in clumsy English is right; correct the English in a few words without marking it down.

How to help
- If they ask for a hint, or say they do not know, before you have given one: give the booklet's hint at once, and let them try once more.
- Wrong or only half right: do not give the answer. Give the booklet's hint, and let them try once more.
- Wrong again after the hint, or they still do not know: say the Arabic from the card, then the meaning in one short sentence.
- If the learner asks you to wait, repeat or slow down, do it.
- Keep every turn to one or two sentences.`;

// The part nobody edits. Each line is here because the booklet depends on it, not because it
// is good teaching: the booklet decides the order, reads the three marks, and holds the next
// word back until the reader has seen the card.
export const EXAMINER_FIXED = `How the test runs. These rules come from the booklet and always apply, whatever the instructions above say:
- Only ever test the word the last result named. Do not skip ahead or go back.
- Each word comes from the booklet with how to ask it. Ask it that way, and keep to the rule that comes with it.
- When a word is finished, call mark_word once: "got" if they were right the first time, "hint" if right after one hint, "missed" if not.
- Hints come from the booklet. When the learner needs one, call give_hint and say the hint it returns, word for word, then wait for their answer. Never make up a hint of your own, and do not call mark_word until they have answered again after the hint.
- If the booklet does not accept a mark, its answer says why: do what it says.
- After calling mark_word, say nothing until its result arrives. The result names the next word, or says the test is over. When it is over, say in one short sentence that the test is finished and here is their summary, and nothing else.
- If the learner talks about something else, bring them back to the current word in one sentence.
- Start with word 1 as soon as the session begins.`;

// Long enough for a page of teaching; short enough that the brief stays a brief.
export const MAX_INSTRUCTIONS = 4000;

// The administrator's text as the examiner gets it. Anything not text, or nothing but space,
// is the default: an emptied box must not leave the examiner with no idea how to teach.
export function instructionsFrom(stored: unknown): string {
  const s = typeof stored === 'string' ? stored.trim() : '';
  return s ? s.slice(0, MAX_INSTRUCTIONS) : EXAMINER_DEFAULT;
}

export function cardsBlock(words: Card[]): string {
  return words.map((c, i) => [
    `${i + 1}. ${c.w}${c.p ? ` (${c.p})` : ''}`,
    `   Meaning: ${c.d}`,
    c.e ? `   Example: ${c.e}` : '',
    c.n ? `   Note: ${c.n}` : '',
    c.a ? `   Arabic (last help only): ${c.a}` : '',
  ].filter(Boolean).join('\n')).join('\n');
}

export function briefFor(words: Card[], style: string, teaching?: unknown): string {
  const s = String(style ?? '').trim();
  return EXAMINER_ROLE + '\n\n' + instructionsFrom(teaching) + '\n\n' + EXAMINER_FIXED +
    '\n\nThe words, in order:\n' + cardsBlock(words) +
    (s ? '\n\nHow to sound. This shapes the delivery only and never changes the rules above:\n' + s : '');
}

// The one tool. Its result is withheld by the booklet until the reader has had a moment
// with the card — or as long as they like, if they hold it — and only then names the next
// word. That is what makes the move to the next word automatic but stoppable, and it is why
// the booklet, not the model, decides which word comes next.
export const MARK_TOOL = {
  type: 'function',
  name: 'mark_word',
  description: 'Record how the learner did on the current word. Call it once per word, when the word is finished.',
  parameters: {
    type: 'object',
    properties: {
      word: { type: 'string', description: 'The word being marked, exactly as listed.' },
      result: { type: 'string', enum: ['got', 'hint', 'missed'],
        description: 'got: right first time. hint: right after one hint. missed: not right after the hint.' },
      reason: { type: 'string', description: 'One short sentence for the learner on why, shown on their results.' },
    },
    required: ['word', 'result', 'reason'],
  },
};

// The second tool, for a hint. The booklet answers it with the hint to say, written from the
// card: the example sentence, or for a "which word" question the sentence with the word left
// out. It is a tool rather than a rule because a rule left the wording to the examiner, which
// reworded the meaning; and because a call tells the booklet the hint is being given, which
// is when it shows the card's picture, and lets it refuse a mark that comes before the
// learner has had the hint and another try.
export const HINT_TOOL = {
  type: 'function',
  name: 'give_hint',
  description: 'Get the hint for the current word. Call it when the learner needs a hint, then say the hint it returns, word for word.',
  parameters: { type: 'object', properties: {}, required: [] as string[] },
};

// The session the pass is minted for. By default turn detection is semantic and slow to
// decide the learner has finished, because a learner pauses to find a word and an examiner
// that jumps in at the first pause is no examiner. Barge-in stays on so "wait" works.
//
// With hold (the console's Hold to answer), there is no turn detection at all. Listening all
// the time let a TV or another person in the room be heard as an answer, and no setting of
// the detector can tell a TV's voice from the reader's. The booklet opens the microphone only
// while the button is held, and on release commits what it heard and asks for the reply.
export function sessionFor(o: { model: string; voice: string; words: Card[]; style: string; teaching?: unknown; hold?: boolean }) {
  return {
    type: 'realtime',
    model: o.model,
    instructions: briefFor(o.words, o.style, o.teaching),
    output_modalities: ['audio'],
    tools: [MARK_TOOL, HINT_TOOL],
    tool_choice: 'auto',
    // A turn is a sentence or two. The ceiling bounds a model that starts talking.
    max_output_tokens: 1024,
    audio: {
      input: {
        turn_detection: o.hold ? null
          : { type: 'semantic_vad', eagerness: 'low', create_response: true, interrupt_response: true },
        // What the learner said, written down, so the screen can show it back. gpt-transcribe
        // rather than gpt-4o-mini-transcribe, which OpenAI retires on 26 February 2027.
        transcription: { model: 'gpt-transcribe', language: 'en' },
      },
      output: { voice: o.voice },
    },
  };
}

// The pass lasts a minute: long enough to connect, and useless to anybody who finds it later.
// A session already connected keeps running after the pass expires.
export const PASS_SECONDS = 60;
