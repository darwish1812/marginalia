-- NO LONGER READ (December 2026). Spoken tests stopped being a live call with a voice model:
-- the booklet says every line itself and the reader always holds a button to answer, so
-- the column it adds has nothing left to control. Kept so a fresh database matches one that ran it;
-- running it does no harm. See ARCHITECTURE.md, "The conversation was replaced".
--
-- The spoken examiner's instructions, editable from the console (December 2026).
--
-- They were fixed in the speak function. A real session showed two things a teacher would
-- want to change without a deploy: the examiner put the answer in its own question, and it
-- judged answers against the card's exact words. The teaching is now this column; what keeps
-- a test running (word order, the mark_word tool, silence until its result) stays in code.
--
-- Added once and seeded with the default the speak function falls back to, so the console's
-- box opens on the text the examiner actually uses. tests/aloud.test.ts holds this text equal
-- to EXAMINER_DEFAULT in aloud.ts. Seeding inside the same guard keeps a second run from
-- overwriting what the administrator has written since.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'app_config' and column_name = 'aloud_instructions'
  ) then
    alter table public.app_config add column aloud_instructions text not null default '';
    update public.app_config set aloud_instructions = $ex$How to ask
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
- Keep every turn to one or two sentences.$ex$;
  end if;
end $$;
