-- Words that belong together (December 2026).
--
-- Two of the reader's words linked as close in meaning ('means') or as sounding alike
-- ('sounds'), made by hand from a card's ⋯ menu. a and b are the two words' norm, the key
-- the words table is unique on, so a link survives a word being re-enriched: merge_words()
-- replaces the row but keeps the norm. The booklet always writes a before b.
--
-- No foreign key to words: a link whose word is removed is not shown, and comes back if the
-- word does. It goes with the account, through user_id.
--
-- Until this has run the booklet keeps links on the device, and carries them up the first
-- time it finds the table.
create table if not exists public.links (
  user_id    uuid not null references auth.users on delete cascade default auth.uid(),
  a          text not null,
  b          text not null,
  kind       text not null check (kind in ('means', 'sounds')),
  created_at timestamptz not null default now(),
  primary key (user_id, a, b, kind),
  check (a <> b)
);

alter table public.links enable row level security;

drop policy if exists "own links" on public.links;
create policy "own links" on public.links
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
