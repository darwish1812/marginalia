-- A second way to run the video call: Anam holds the conversation (December 2026). Run once in
-- the SQL editor, after video-call.sql and before deploying the enrich and speak functions that
-- read these. Safe to run again: nothing already set is changed.
--
-- video_by says who runs it. 'booklet' is the call as it was: the booklet decides every line,
-- OpenAI speaks and Simli draws the face. 'anam' is a person of Anam's who listens, thinks and
-- speaks, told by us what to ask. Each has its own face, voice and test call, so choosing one
-- does not lose what the other was set to; video_for is shared, because it is one call with two
-- ways of making it.
--
-- anam_length is minutes, and what Anam's plan allows: 3 on the free plan, 5 on the $12 one, 10
-- on the $49 one. It also decides how many words a call takes (_shared/anam.ts).
alter table public.app_config
  add column if not exists video_by text not null default 'booklet',
  add column if not exists anam_face text not null default 'Mira',
  add column if not exists anam_voice text not null default 'Dana',
  add column if not exists anam_length smallint not null default 3,
  add column if not exists anam_tested_at timestamptz;

alter table public.app_config drop constraint if exists app_config_video_by_check;
alter table public.app_config add constraint app_config_video_by_check
  check (video_by in ('booklet', 'anam'));
alter table public.app_config drop constraint if exists app_config_anam_length_check;
alter table public.app_config add constraint app_config_anam_length_check
  check (anam_length in (3, 5, 10));

-- Anam charges by the minute and there is no limit on minutes yet, so it is for the administrator
-- alone. The functions refuse it as well; this is for the row edited by hand.
alter table public.app_config drop constraint if exists app_config_anam_only_me_check;
alter table public.app_config add constraint app_config_anam_only_me_check
  check (not (video_by = 'anam' and video_for = 'all'));
