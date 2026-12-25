-- Whether the model draws a picture with a new word, set in the console (December 2026). Run
-- once in the SQL editor, before deploying the enrich function that reads it. Safe to run again.
--
-- Drawings already in a booklet are the reader's and are not touched by this. Photographs from
-- Wikimedia are a separate request and stay on either way.
alter table public.app_config
  add column if not exists drawings boolean not null default true;
