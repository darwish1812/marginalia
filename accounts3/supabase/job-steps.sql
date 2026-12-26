-- Every step of a job chooses its own company and model (December 2026). Run once in the SQL editor,
-- BEFORE deploying the enrich and speak functions that read it: they look for these rows and find
-- nobody to run a spoken test without them. Safe to run again.
--
-- There were two choices, who writes and who reads aloud, and everything else was worked out from
-- them: a spoken test was said and written down by whichever OpenAI provider could, and judged by
-- the one that writes. One key can now do several of those (Google writes, speaks and listens), and
-- there was nowhere to say so. Each step is a row now, beside the two that were here.
--
--   ask         says a spoken test's questions      empty: whoever reads the cards
--   hear        writes the answer down
--   judge       judges the answer                   empty: whoever writes the words
--   call_ask    says the lines when Simli draws the face
--   call_hear   writes the answer down, on that call    empty: as the spoken test
--   call_judge  judges the answer, on that call         empty: whoever writes the words
--
-- Empty means the same as the step named beside it, and follows it when that changes.
alter table public.app_capabilities
  add column if not exists model text not null default '',
  add column if not exists voice text not null default '';

alter table public.app_capabilities drop constraint if exists app_capabilities_job_known;
alter table public.app_capabilities add constraint app_capabilities_job_known
  check (job in ('translate', 'speech', 'ask', 'hear', 'judge', 'call_ask', 'call_hear', 'call_judge'));

-- What a company added by its address can do. Null for the ones this gateway knows.
alter table public.providers add column if not exists can text[];

-- The model used to be the provider's, one for words and one for the voice. It is the step's now;
-- the provider's is what a step without one falls back to.
update public.app_capabilities c set model = p.model
  from public.providers p where p.id = c.provider_id and c.job = 'translate' and c.model = '';
update public.app_capabilities c set model = p.voice_model
  from public.providers p where p.id = c.provider_id and c.job = 'speech' and c.model = '';

-- Where one provider does both, its answering the tests' voice test was it answering the cards' too.
-- Only the first time, before the rows below exist: later the voice may have moved and lost its mark.
-- aloud_tested_at itself is left as it is. The functions running until the new ones are deployed
-- still read it, and clearing it here turned spoken tests off for those minutes.
update public.app_config f set tts_tested_at = f.aloud_tested_at
 where f.tts_tested_at is null and f.aloud_tested_at is not null
   and not exists (select 1 from public.app_capabilities a where a.app_id = f.app_id and a.job = 'ask')
   and exists (select 1 from public.app_capabilities c join public.providers p on p.id = c.provider_id
                where c.app_id = f.app_id and c.job = 'speech' and p.adapter = 'openai');

-- Today's answers, written down, so that nothing a reader hears changes when the functions do. The
-- provider that runs the tests is worked out as testsProvider did: the one with the voice if it is
-- OpenAI's shape, or else the first of that shape with a voice model and a key. aloud_tested_at was
-- the mark for all of it, and is copied to each row that needs one of its own; the new functions read only those.
-- `on conflict do nothing`: a second run must not undo a choice made since.
with held as (
  select f.app_id, f.aloud_tested_at, f.tts_voice, p.id as pid, coalesce(p.adapter, '') as adapter
    from public.app_config f
    left join public.app_capabilities c on c.app_id = f.app_id and c.job = 'speech'
    left join public.providers p on p.id = c.provider_id
), runs as (
  select h.*, r.id as rid, r.voice_model as rmodel, h.adapter = 'openai' as same
    from held h
    left join public.providers r on r.id = case when h.adapter = 'openai' then h.pid else (
      select x.id from public.providers x
       where x.adapter = 'openai' and x.voice_model <> '' and coalesce(x.key_last4, '') <> ''
       order by x.id limit 1) end
)
insert into public.app_capabilities (app_id, job, provider_id, model, voice, tested_at)
select app_id, 'ask', case when same then null else rid end,
       case when same then '' else coalesce(rmodel, '') end,
       case when same then '' else coalesce(tts_voice, '') end,
       case when same then null else aloud_tested_at end from runs
union all
select app_id, 'hear', rid, case when rid is null then '' else 'gpt-transcribe' end, '', aloud_tested_at from runs
union all
select app_id, 'judge', null, '', '', null from runs
union all
select app_id, 'call_ask', case when rmodel ~* 'realtime' then rid end,
       case when rmodel ~* 'realtime' then rmodel else '' end, '', null from runs
union all
select app_id, 'call_hear', null, '', '', null from runs
union all
select app_id, 'call_judge', null, '', '', null from runs
on conflict do nothing;
