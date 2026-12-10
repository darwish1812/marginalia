-- Each word's last three spoken-test results, kept with the word (December 2026).
--
-- The end of a spoken test now compares this test with the last time the reader was asked
-- the same words, and shows each word's last three results. Those results were kept on the
-- device, so a reader testing on a phone and on a laptop had two halves of one history, and
-- each device would have compared against the wrong "last time". On the word's own row they
-- follow the reader everywhere, are covered by the "own words" policy already, and go when
-- the word goes.
--
-- Oldest first, at most three, each one of got / hint / missed: the same three results the
-- examiner's mark_word tool gives. The check keeps a fault in the booklet from writing
-- anything else into a column the end screen draws as coloured squares.
--
-- Known gap: merge_words() replaces a re-enriched word with a new row and carries over only
-- its tick, so a re-enriched word starts its results again.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'words' and column_name = 'tested'
  ) then
    alter table public.words add column tested text[] not null default '{}';
    alter table public.words add constraint words_tested_valid
      check (cardinality(tested) <= 3 and tested <@ array['got','hint','missed']::text[]);
  end if;
end $$;
