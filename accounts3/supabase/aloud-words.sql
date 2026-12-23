-- How many words a spoken test asks, set in the console (December 2026). Run once in the SQL
-- editor, before deploying the enrich and speak functions that read it. Safe to run again.
--
-- It was eight, fixed in the booklet (ALOUD_MAX) and in the gateway's daily allowance (PER_DAY,
-- worked out from it), chosen with the first spoken test as a bound on spend when a live voice was
-- paid by the second. That design is gone; the number stayed. Now the administrator sets it, and
-- the allowance follows: two answers a word, ten tests a day.
--
-- At most twelve: the squares at the top of a test hold that many on a 320px phone before they
-- are too narrow to tell apart (.fc-steps in index.html). A call Anam or Tavus runs is not set
-- here; its minutes decide its words.
alter table public.app_config
  add column if not exists aloud_words integer not null default 8;

alter table public.app_config drop constraint if exists app_config_aloud_words_check;
alter table public.app_config add constraint app_config_aloud_words_check
  check (aloud_words between 1 and 12);
