-- Slipping: the words the reader had learned and then missed (December 2026).
--
-- A word that was ticked and is then missed, in the card test or the spoken one, goes into
-- Slipping and loses its tick. It comes out after right answers on two different days; a
-- miss while it is in there starts it again. The booklet keeps one small record a word:
--
--   {"since": "2026-12-22", "right": 0, "last": null}
--
-- since — the day it went in; right — days it has been right on since (0 or 1: at 2 the
-- word is out and the record is set back to null); last — the day of that right answer,
-- because a second right answer on the same day does not count.
--
-- On the word's own row, so a phone and a laptop share one pile, it is covered by the "own
-- words" policy already, and it goes when the word goes. Until this has run the booklet
-- keeps the pile on the device, and carries it up the first time it sees the column.
--
-- The check keeps a fault in the booklet from writing a record the picker cannot read.
--
-- Known gap, as with `tested`: merge_words() replaces a re-enriched word with a new row and
-- carries over only its tick, so a re-enriched word leaves Slipping.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'words' and column_name = 'slip'
  ) then
    alter table public.words add column slip jsonb;
    alter table public.words add constraint words_slip_valid check (
      slip is null or (
        jsonb_typeof(slip) = 'object'
        and jsonb_typeof(slip -> 'since') = 'string'
        and slip -> 'right' in ('0'::jsonb, '1'::jsonb)
        and (slip -> 'last' is null or jsonb_typeof(slip -> 'last') in ('string', 'null'))
      )
    );
  end if;
end $$;
