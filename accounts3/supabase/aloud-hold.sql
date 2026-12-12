-- NO LONGER READ (December 2026). Spoken tests stopped being a live call with a voice model:
-- the booklet says every line itself and the reader always holds a button to answer, so
-- the switch it adds has nothing left to control. Kept so a fresh database matches one that ran it;
-- running it does no harm. See ARCHITECTURE.md, "The conversation was replaced".
--
-- Hold to answer: whether a spoken test listens all the time or only while the reader holds
-- a button. Run once in the SQL editor before deploying the speak and enrich functions that
-- read it. Safe to run again.
--
-- Off by default, which is how spoken tests have worked since they were added: the
-- microphone stays open and the voice decides when the reader has finished. That lets a TV
-- or another person in the room be heard as an answer. On, the microphone is open only while
-- the button is held, and the examiner answers when it is let go.
--
-- On app_config beside the voice's other settings, because it is a property of the app, not
-- of a provider, and the console's "What is on"-style switches are already written there.

alter table public.app_config
  add column if not exists aloud_hold boolean not null default false;
