-- Spoken tests. Run once in the SQL editor, after tts-voice.sql and gateway.sql, and before
-- deploying the speak function that has POST /aloud.
--
-- tts_log has written one row per card read aloud. A spoken test is a different thing
-- bought from the same voice: one row per session, not per sentence, and the row is what a
-- reader's daily allowance is counted from. `kind` says which one a row is. Existing rows are
-- all readings, which the default records.
--
-- A column rather than a second table, because both are the same question asked of the log —
-- what did this reader spend on the voice — and a quota written later wants one place to ask it.

alter table public.tts_log
  add column if not exists kind text not null default 'read';

alter table public.tts_log
  drop constraint if exists tts_log_kind_check;
alter table public.tts_log
  add constraint tts_log_kind_check check (kind in ('read', 'aloud'));

-- The allowance counts today's sessions for one reader; this keeps that count cheap.
create index if not exists tts_log_subject_kind_started
  on public.tts_log (subject, kind, started_at);
