-- Google can read the cards (December 2026). Run once in the SQL editor, after eleven-voice.sql and
-- before deploying the enrich and speak functions that read this. Safe to run again.
--
-- The voice a new reader hears first while Google has the voice. Its own column, as ElevenLabs' is,
-- so moving the voice between the three and back loses nobody's choice.
alter table public.app_config
  add column if not exists google_voice text not null default 'Kore';
