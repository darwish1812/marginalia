-- Spoken tests get a switch of their own (December 2026).
--
-- They used to ride on tts_enabled: turn the natural voice off to save on reading, and the
-- spoken tests went with it, because both were "the voice". They share a provider and a
-- model, not a decision. Reading is the device's job when the natural voice is off; a spoken
-- test has no device fallback and is either offered or not.
--
-- The column is added once and seeded from tts_enabled, so nothing a reader sees changes on
-- the day this runs. Seeding inside the same guard keeps a second run from flipping the
-- switch back to whatever the voice happens to be set to by then.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'app_config' and column_name = 'aloud_enabled'
  ) then
    alter table public.app_config add column aloud_enabled boolean not null default false;
    update public.app_config set aloud_enabled = tts_enabled;
  end if;
end $$;
