-- How hard Claude works at an answer, and what each request was charged for (December 2026).
--
-- Every drawing had been made at the model's own default effort because there was nowhere to
-- say otherwise, and what a card costs was guessed from the length of the reply: thinking is
-- paid for and never seen.
--
-- Run this BEFORE deploying enrich. The gateway writes the two counts in the same update as
-- `returned` and `requested`, so without the columns that whole update is refused, and a run
-- that failed would keep its charge against the reader's allowance.

-- '' means "do not send it", which is what every provider did before this column.
alter table public.providers add column if not exists effort text not null default ''
  check (effort in ('', 'low', 'medium', 'high', 'xhigh', 'max'));

-- Null for every run before this, and for a provider that does not report them.
alter table public.runs add column if not exists tokens_in  integer;
alter table public.runs add column if not exists tokens_out integer;

notify pgrst, 'reload schema';
