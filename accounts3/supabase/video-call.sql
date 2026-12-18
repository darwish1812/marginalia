-- How the spoken test is, and the same test as a video call (December 2026). Run once in the SQL
-- editor, after aloud-switch.sql and before deploying the enrich and speak functions that read
-- these. Safe to run again: nothing already set is changed.
--
-- The manner belongs to the spoken test and not to the call, because the call is that test with
-- a face on it. The face and its voice belong to the call: a spoken test speaks in the voice
-- each reader chose, and a face that borrowed it could be a man with a woman's voice.
--
-- Off until an administrator has made one call that worked; video_tested_at is that call.
alter table public.app_config
  add column if not exists aloud_manner text not null default 'warm',
  add column if not exists video_for text not null default 'off',
  add column if not exists video_face text not null default 'Anna',
  add column if not exists video_voice text not null default 'marin',
  add column if not exists video_tested_at timestamptz;

alter table public.app_config drop constraint if exists app_config_aloud_manner_check;
alter table public.app_config add constraint app_config_aloud_manner_check
  check (aloud_manner in ('warm', 'playful', 'strict'));
alter table public.app_config drop constraint if exists app_config_video_for_check;
alter table public.app_config add constraint app_config_video_for_check
  check (video_for in ('off', 'me', 'all'));

-- Two more things bought for a spoken test, each a row of its own: a line the test wrote for
-- itself, and a call begun. The first is what a reader's daily allowance of lines is counted
-- from. The second is what a limit on minutes would be counted from, if one is wanted.
alter table public.tts_log drop constraint if exists tts_log_kind_check;
alter table public.tts_log add constraint tts_log_kind_check
  check (kind in ('read', 'aloud', 'line', 'face'));
