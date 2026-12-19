-- A third way to run the video call: Tavus holds the conversation (December 2026). Run once in the
-- SQL editor, after anam-call.sql and before deploying the enrich and speak functions that read
-- these. Safe to run again: nothing already set is changed.
--
-- It is here beside Simli and Anam while the administrator decides which to keep. Like each of
-- them it has its own face and its own test call, so trying it loses nothing of theirs. It has no
-- voice of its own to set: each of Tavus's faces comes with one.
--
-- tavus_length is minutes, and decides how many words a call takes (_shared/tavus.ts). Tavus's
-- plans do not end a call after so many, as Anam's do; they count them up over the month.
alter table public.app_config
  add column if not exists tavus_face text not null default 'Brooke',
  add column if not exists tavus_length smallint not null default 3,
  add column if not exists tavus_tested_at timestamptz;

alter table public.app_config drop constraint if exists app_config_video_by_check;
alter table public.app_config add constraint app_config_video_by_check
  check (video_by in ('booklet', 'anam', 'tavus'));
alter table public.app_config drop constraint if exists app_config_tavus_length_check;
alter table public.app_config add constraint app_config_tavus_length_check
  check (tavus_length in (3, 5, 10));

-- Paid for by the minute, with no limit on minutes yet, so for the administrator alone, as Anam
-- is. One rule for both now, and for any other company after them: everyone is let in only where
-- the booklet runs the call.
alter table public.app_config drop constraint if exists app_config_anam_only_me_check;
alter table public.app_config drop constraint if exists app_config_call_only_me_check;
alter table public.app_config add constraint app_config_call_only_me_check
  check (video_by = 'booklet' or video_for <> 'all');
