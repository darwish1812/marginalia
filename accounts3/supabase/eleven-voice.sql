-- ElevenLabs can read the cards (December 2026). Run once in the SQL editor, after aloud-switch.sql
-- and before deploying the enrich and speak functions that read these. Safe to run again.
--
-- eleven_voice is the voice a new reader hears first while ElevenLabs has the voice. tts_voice
-- stays what it was, one of OpenAI's, so moving the voice and back loses neither choice.
--
-- aloud_tested_at says the provider that runs the spoken tests has answered. It was tts_tested_at
-- for both, when one provider did both. ElevenLabs reads only the cards and OpenAI keeps the tests,
-- so one mark would have to be wrong about one of them: moving the cards clears theirs, and the
-- tests, which have not moved, go on. Seeded from tts_tested_at inside the guard, so nothing a
-- reader sees changes today and a second run does not bring back a mark since cleared.
alter table public.app_config
  add column if not exists eleven_voice text not null default 'Bella';

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'app_config' and column_name = 'aloud_tested_at'
  ) then
    alter table public.app_config add column aloud_tested_at timestamptz;
    update public.app_config set aloud_tested_at = tts_tested_at;
  end if;
end $$;
