// Marginalia — spoken words (text-to-speech through the gateway, by OpenAI, ElevenLabs or Google).
//
// It exists for one reason: the administrator's key must never reach a reader's browser,
// so the browser asks here and this asks the company holding the voice.
//
// Two properties carry over from the enrichment gateway beside it:
//
//   1. The client sends text and a voice name, never a key, an endpoint or a model
//      override. What actually gets called is assembled here from the stored
//      configuration (F2 over there).
//
//   2. This function writes only its own log table. It never touches the app's
//      tables (F3 over there).
//
// What it deliberately does not do: enforce a quota. The reader chose none, so
// spending is bounded by the text cap below and recorded in tts_log for the day
// a quota is wanted. A single example sentence is a few dozen characters; the
// cap below is sentences, not chapters.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { firstSound, isRealtime, linePool, RATE, realtimeUrl, speedFor, wantsStream } from './readAloud.ts';
import { voiceFor } from '../_shared/voices.ts';
import { type Job, isRealtimeModel, ready, type Step, stepOf } from '../_shared/steps.ts';
import { cardVoices } from '../_shared/cardVoices.ts';
import { elevenSpeech } from './eleven.ts';
import { googleHeard, googleSpeech } from './google.ts';
import { keepFor } from './keep.ts';
import { audioName, cleanCard, hearForm, judgePrompt, KINDS, MAX_AUDIO, perDay, readVerdict, type Kind } from './aloud.ts';
import { LINES_PER_DAY, linePrompt, MANNER } from './lines.ts';
import { facePass } from './face.ts';
import { anamPass, notesFor, TRY_SECONDS } from './anam.ts';
import { tavusPass } from './tavus.ts';
import { modelCaller } from '../_shared/model.ts';
import { aloudWordsOf, FACES, faceOf, hasFace, mannerOf, videoBy, videoFor } from '../_shared/company.ts';
import { anamFaceOf, anamLengthOf, anamVoiceOf, hasAnamFace, hasAnamVoice } from '../_shared/anam.ts';
import { hasTavusFace, tavusFaceOf, tavusLengthOf } from '../_shared/tavus.ts';

const APP_ID = 'marginalia';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// The service role bypasses row level security entirely — it is the key to every
// account at once. It exists here and must never be sent anywhere, logged, or
// returned.
const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  // The timing below is for the console's voice test to show; a browser hides any header
  // not named here from the page that asked.
  'Access-Control-Expose-Headers': 'Server-Timing',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

// Sentences, not chapters. An example sentence with room to spare is under two
// hundred characters; two thousand is generosity, and more importantly a ceiling
// on what one call can spend. Letters and marks from any script, the sentence
// punctuation an example needs, and nothing that could carry structure.
const TEXT = /^[\p{L}\p{M}\p{N}\s'’"“”.,!?;:\-–—()…]{1,2000}$/u;

// Who is asking, checked here against the project's published signing key (ES256) rather than
// by asking the sign-in service. That question took about 0.3 s on every word a reader tapped,
// measured 2026-12-09. getClaims checks the signature and the expiry; for a token signed the
// old way it still asks the service. What it costs: a token stays good here until it expires
// (an hour at most) even after its reader signs out elsewhere. Only the id is needed.
async function caller(req: Request): Promise<{ id: string } | null> {
  const auth = req.headers.get('Authorization') ?? '';
  const jwt = auth.replace(/^Bearer\s+/i, '');
  if (!jwt) return null;
  const { data, error } = await db.auth.getClaims(jwt);
  const sub = data?.claims?.sub;
  if (error || typeof sub !== 'string' || !sub) return null;
  return { id: sub };
}

async function isAdmin(userId: string) {
  const { data } = await db.from('admins').select('user_id').eq('user_id', userId).maybeSingle();
  return !!data;
}

// Provider rows carry chat endpoints (`…/v1/chat/completions`), not API bases —
// appending `/audio/speech` to one of those is how a 404 reading
// `/v1/chat/completions/audio/speech` happens. The base is what is left after
// the chat suffix comes off; anything else is taken as a base already.
function speechBase(endpoint: string): string {
  return String(endpoint || 'https://api.openai.com')
    .replace(/\/+$/, '')
    .replace(/\/(chat\/completions|v1\/messages)$/, '');
}

// Who does a step, with its key. Every step has its own row in app_capabilities, or follows
// another's (steps.ts). Which provider speaks was one row for the cards, and the spoken test's was
// worked out from it, always an OpenAI one; it is chosen now, as who writes an answer down is.
//
// How the cards' voice sounds — the voice name, the instructions, whether it is on — is a different
// question and stays on app_config where it always was. `cfg` is passed in for the two marks there.
type Who = { key: string; endpoint: string; model: string; adapter: string; voice: string; step: Step };
async function stepNow(job: Job, cfg: any): Promise<Step> {
  const [{ data: caps }, { data: rows }] = await Promise.all([
    db.from('app_capabilities').select('*').eq('app_id', APP_ID), db.from('providers').select('*').order('id'),
  ]);
  return stepOf(job, caps ?? [], rows ?? [], cfg);
}
const NOBODY: Partial<Record<Job, string>> = {
  hear: 'nobody is chosen to write the answers down', call_hear: 'nobody is chosen to write the answers down',
  call_ask: 'nobody is chosen to say the lines of a video call',
};
async function whoDoes(job: Job): Promise<Who | { error: string }> {
  const step = await stepNow(job, null), p = step.provider;
  if (!p) return { error: NOBODY[job] ?? 'no provider holds the voice — choose one in the console' };
  if (p.adapter !== 'openai' && !cardVoices(p.adapter)) return { error: 'that provider has no voice this can call' };
  if (!step.model) return { error: `${p.name} has no model chosen for this` };
  const { data: s } = await db.from('provider_secrets')
    .select('api_key').eq('provider_id', p.id).is('user_id', null).maybeSingle();
  if (!s?.api_key) return { error: 'that provider has no key' };
  return { key: s.api_key as string, endpoint: speechBase(p.endpoint), model: step.model, adapter: p.adapter, voice: step.voice, step };
}

// Who judges a spoken answer: whoever writes the words, unless somebody else is chosen for it. Its
// own key first, the shared one second, as enrich does. `trying` is the console's own test of it,
// which is how it earns the mark this otherwise asks for.
async function judgeKey(userId: string, job: 'judge' | 'call_judge', trying = false): Promise<{ provider: any; model: string; key: string } | { error: string }> {
  const s = await stepNow(job, null), p = s.provider;
  if (!trying && !ready(s)) return { error: s.same ? 'answers are checked by the words provider, and it is off or untested' : 'whoever judges the answers was never tested' };
  if (!p || !s.model) return { error: 'nobody is chosen to judge the answers' };
  const own = await db.from('provider_secrets').select('api_key')
    .eq('provider_id', p.id).eq('user_id', userId).maybeSingle();
  const shared = own.data?.api_key ? null : await db.from('provider_secrets').select('api_key')
    .eq('provider_id', p.id).is('user_id', null).maybeSingle();
  return { provider: p, model: s.model, key: own.data?.api_key ?? shared?.data?.api_key ?? '' };
}

// One answer written down. OpenAI's shape takes it as a form, Google as part of the question.
async function writeDown(ear: Who, audio: Blob, name: string, userId: string): Promise<string> {
  if (ear.adapter === 'google') return (await googleHeard(ear, audio)).trim().slice(0, 1000);
  const res = await fetch(ear.endpoint + '/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + ear.key, 'OpenAI-Safety-Identifier': await safetyId(userId) },
    body: hearForm(audio, name, ear.model),
  });
  const out = await res.json().catch(() => null);
  if (!res.ok) throw new Error('writing it down failed: ' + res.status + (out?.error?.message ? ' — ' + out.error.message : ''));
  return String(out?.text ?? '').trim().slice(0, 1000);
}

// Kept for a minute between taps; see keep.ts for why and what it costs. A refusal is not
// kept, so a key added in the console works on the next tap.
const KEEP_MS = 60_000;
// Connections to OpenAI, held open for a minute between taps. See linePool in readAloud.ts.
const lines = linePool(KEEP_MS);
const keptConfig = keepFor(KEEP_MS, async () =>
  (await db.from('app_config').select('*').eq('app_id', APP_ID).maybeSingle()).data, (v) => !!v);
const keepKey = (job: Job) => keepFor(KEEP_MS, () => whoDoes(job).catch((e) => ({ error: String(e) })),
  // Nor is a step with no mark yet: kept, it would go on being refused for a minute after it passed.
  // The two marks on app_config are not known here, and are read with the settings.
  (v) => !('error' in v) && (v.step.tested || v.step.from === 'speech' || v.step.from === 'call_ask'));
const keptKey = { speech: keepKey('speech'), ask: keepKey('ask'), hear: keepKey('hear'), call_ask: keepKey('call_ask'), call_hear: keepKey('call_hear') };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  const url = new URL(req.url);
  // Deployed, the path is /functions/v1/speak/... ; served locally it is /speak/... .
  const route = url.pathname.replace(/^.*\/speak/, '') || '/';

  // Who is asking, the settings and (when a word is to be spoken) the key are three separate
  // lookups that need nothing from each other. They ran one after another, five round trips
  // to the database before OpenAI was even called, on every word a reader tapped. The key is
  // fetched before the caller is known, but nothing is done with it until they are.
  const t0 = Date.now();
  const speaking = (route === '/' || route === '/test' || route === '/aloud/answer' || route === '/aloud/face') && req.method === 'POST';
  // Read before the lookups, because it says which key to look up: a line of a spoken test may
  // be another company's to say than a card is, and a line of a call with Simli's face another's
  // again. So may a voice tried in the console: while ElevenLabs read the cards, a test voice tried
  // there went to ElevenLabs, which spoke its own default under the OpenAI name asked for.
  // An answer is a form, read later, so its call is said in the address.
  const line = (route === '/' || route === '/test') && req.method === 'POST' ? await req.json().catch(() => null) : null;
  const forTest = line?.for === 'aloud' || route.startsWith('/aloud');
  const inCall = line?.call === true || url.searchParams.get('call') === '1';
  const who = route === '/aloud/answer' ? (inCall ? 'call_hear' : 'hear')
    : route === '/aloud/face' || forTest && inCall ? 'call_ask' : forTest ? 'ask' : 'speech';
  // Each lookup's own time, for Server-Timing. One test showed 3.2 s of ours before OpenAI was
  // asked anything, and nothing said which lookup it was.
  const took: Record<string, number> = {};
  // Promise.resolve first: a Supabase query is only thenable, with no .finally of its own.
  // Calling it directly threw on every request — readers included — for the minutes this
  // was deployed without it.
  const timed = <T>(name: string, p: PromiseLike<T>) =>
    Promise.resolve(p).finally(() => { took[name] = Date.now() - t0; });
  // The console's voice test always reads afresh: it is how the administrator checks a change
  // they have just made, and a minute-old key would test the wrong thing.
  if (route === '/test') { keptConfig.forget(); keptKey[who].forget(); }
  // A call is let in on the switch as it stands. A minute-old answer would turn away the test
  // call made straight after spoken tests were turned on, and let in one after they were off.
  if (route === '/aloud/face' || route === '/aloud/call') keptConfig.forget();
  const [user, cfg, early] = await Promise.all([
    timed('auth', caller(req)),
    timed('config', keptConfig()),
    speaking ? timed('key', keptKey[who]()) : Promise.resolve(null),
  ]);
  const tReady = Date.now();
  if (!user) return json({ error: 'not signed in' }, 401);
  const userId = user.id;

  // The delivery direction, written in the console's Voice block.
  const instructions = String((cfg as any)?.tts_instructions ?? '').trim().slice(0, 1000);

  // One spoken answer, for both routes below. `done` runs once the whole of it has been
  // made, before the reader's side hears that it is complete: it is how /test marks the voice
  // tested only when the whole word came through.
  //
  // OpenAI's own speech models shut off on 6 January 2027, and the model named in their place
  // is served only over a Realtime connection — see readAloud.ts. That path is streamed: the
  // reply starts as soon as OpenAI makes its first piece of sound, as bare 16-bit PCM, and the
  // booklet plays each piece as it comes. It used to wait here for the whole sentence, build a
  // WAV, and send that; the booklet then waited for the whole file. That was the pause before
  // every new word, and the reason OpenAI's own demo sounded so much quicker.
  //
  // Server-Timing says where the wait went: `gateway` is ours (who is asking, settings, key),
  // `voice` is OpenAI's, from asking to the first piece of sound.
  //
  // The voice is named here and not by the routes, because which names there are depends on who
  // is speaking: a list of one company's would turn every other name into its own default.
  async function answer(text: string, asked: string, speed: number, stream: boolean, done?: (by: Who) => Promise<void>, style = instructions): Promise<Response> {
    const chars = [...text].length;
    let streamed = false, voice = asked.slice(0, 40);
    try {
      const resolved = early ?? await whoDoes(who);
      if ('error' in resolved) throw new Error(resolved.error);
      voice = voiceOf(resolved, asked);
      // A page that did not ask for a stream gets the whole word in one file, below.
      if (isRealtime(resolved.model) && stream) {
        streamed = true;
        const tAsk = Date.now();
        let tFirst = 0, tOpen = 0;
        const sound = await firstSound(
          (onAudio) => lines.read({
            url: realtimeUrl(resolved.endpoint, resolved.model),
            key: resolved.key, voice, text, style, speed,
            onOpen: () => { tOpen = Date.now(); },
            onAudio: (pcm) => { if (!tFirst) tFirst = Date.now(); onAudio(pcm); },
          }),
          async () => { await logSpeech(chars, voice, null); await done?.(resolved); },
          async (e) => { await logSpeech(chars, voice, e.message); },
        );
        return new Response(sound, {
          status: 200,
          headers: {
            ...CORS, 'Content-Type': `audio/pcm;rate=${RATE}`, 'Cache-Control': 'no-store',
            // gateway and voice are the two the console sums up; the rest split them. auth,
            // config and key ran side by side, so each is its finish time, not a share.
            'Server-Timing': [
              `gateway;dur=${tAsk - t0}`, `voice;dur=${tFirst - tAsk}`,
              ...Object.entries(took).map(([k, v]) => `${k};dur=${v}`),
              `connect;dur=${tOpen - tAsk}`, `sound;dur=${tFirst - tOpen}`,
            ].join(', '),
          },
        });
      }
      const audio = await whole(resolved, text, voice, style, speed);
      await logSpeech(chars, voice, null);
      await done?.(resolved);
      return new Response(audio.bytes, {
        status: 200,
        headers: { ...CORS, 'Content-Type': audio.type, 'Cache-Control': 'no-store' },
      });
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      // The streamed path has already logged its own failure through firstSound.
      if (!streamed) await logSpeech(chars, voice, why);
      return json({ error: 'the voice did not answer — ' + why }, 502);
    }
  }

  // The administrator's voice for this step, if it has one of its own, in place of the cards'.
  function voiceOf(by: Who, asked: string): string {
    const v = by.voice, set = v ? { tts_voice: v, eleven_voice: v, google_voice: v } : cfg;
    return cardVoices(by.adapter)?.pick(asked, set) ?? voiceFor(asked.toLowerCase(), set);
  }

  // The whole of it as one file. A Realtime model still goes down a held line and at the speed asked;
  // any other is read at ordinary speed, and the booklet slows it itself. The style is OpenAI's to
  // follow. ElevenLabs takes no directions, only a voice. Google takes them for a test's manner and
  // not for a card, whose directions were written for OpenAI and are hidden while Google reads.
  async function whole(by: Who, text: string, voice: string, style: string, speed: number): Promise<{ bytes: ArrayBuffer; type: string }> {
    if (isRealtime(by.model)) {
      const said = await lines.read({ url: realtimeUrl(by.endpoint, by.model), key: by.key, voice, text, style, speed });
      return { bytes: said.audio.buffer as ArrayBuffer, type: 'audio/wav' };
    }
    return by.adapter === 'elevenlabs' ? await elevenSpeech(by, text, voice)
      : by.adapter === 'google' ? await googleSpeech(by, text, voice, forTest ? style : '')
      : await callSpeech(by, text, voice, style);
  }

  // /audio/speech, for a provider without a Realtime model. Throws with the upstream's own
  // words; the caller decides what the failure means.
  async function callSpeech(
    resolved: { key: string; endpoint: string; model: string }, text: string, voice: string, style: string,
  ): Promise<{ bytes: ArrayBuffer; type: string }> {
    // Any other model is asked on /audio/speech, which an OpenAI-shaped provider other than
    // OpenAI may still serve. Instructions are sent only when set; a model that does not
    // take them answers with an error, which the Test voice button surfaces before any
    // reader is offered the voice.
    const res = await fetch(resolved.endpoint + '/audio/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + resolved.key },
      body: JSON.stringify({
        model: resolved.model,
        input: text,
        voice,
        ...(style ? { instructions: style } : {}),
        response_format: 'mp3',
      }),
    });
    if (!res.ok) {
      let said = '';
      try { said = (await res.json())?.error?.message || ''; } catch { /* not json */ }
      throw new Error('it answered ' + res.status + (said ? ' — ' + said : ''));
    }
    return { bytes: await res.arrayBuffer(), type: 'audio/mpeg' };
  }

  async function markStep(job: Job) {
    await db.from('app_capabilities').update({ tested_at: new Date().toISOString() }).eq('app_id', APP_ID).eq('job', job);
  }

  async function logSpeech(chars: number, voice: string, error: string | null) {
    // Written down whether it worked or not: a failure row is how a broken
    // provider is found, and a success row is what a future quota will bill.
    // Logging must never fail the request.
    try {
      await db.from('tts_log').insert({
        app_id: APP_ID,
        subject: userId,
        chars,
        voice,
        error,
      });
    } catch { /* ignore */ }
  }

  // ---- POST /test -----------------------------------------------------
  // The administrator's own ears. It bypasses the tested gate below on purpose:
  // the gate exists to keep untested voices from readers, and this is how a
  // voice earns its mark. Passing marks the voice tested; failing marks
  // nothing. Readers can never reach it — isAdmin says so first.
  if (route === '/test' && req.method === 'POST') {
    if (!(await isAdmin(userId))) return json({ error: 'not an administrator' }, 403);
    const body = line;
    const text = typeof body?.text === 'string' && body.text.trim() ? body.text.trim() : 'fealty';
    const voice = typeof body?.voice === 'string' ? body.voice : '';
    if (!text || !TEXT.test(text)) return json({ error: 'bad request' }, 400);
    // Ordinary speed: the test is of the voice, not of a reader's setting. It marks the step that
    // was asked, and a step that follows the cards is the cards' own, so it marks theirs. A line of
    // a call is marked by the call itself (enrich): a voice that speaks may still move no face.
    return answer(text, voice, 1, wantsStream(body), async (by) => {
      if (by.step.from === 'speech') {
        await db.from('app_config').update({ tts_tested_at: new Date().toISOString() }).eq('app_id', APP_ID);
        keptConfig.forget();
      } else if (by.step.from === 'ask') await markStep('ask');
    }, forTest ? MANNER[mannerOf(cfg)].voice : instructions);
  }

  // ---- POST /test/step --------------------------------------------------
  // The console trying the two steps nobody can hear: writing an answer down, and judging one. Each
  // is given an answer it should get right, and is marked only if it does. The answer written down
  // is said first by whoever asks the questions, because this has no recording of anybody.
  if (route === '/test/step' && req.method === 'POST') {
    if (!(await isAdmin(userId))) return json({ error: 'not an administrator' }, 403);
    const job = (await req.json().catch(() => null))?.job as Job;
    if (!['hear', 'judge', 'call_hear', 'call_judge'].includes(job)) return json({ error: 'bad request' }, 400);
    try {
      let got = '';
      if (job === 'hear' || job === 'call_hear') {
        const ear = await whoDoes(job);
        if ('error' in ear) throw new Error(ear.error);
        const mouth = await whoDoes('ask');
        if ('error' in mouth) throw new Error('there was no voice to try it with: ' + mouth.error);
        const said = await whole(mouth, 'It means not willing to do something.', voiceOf(mouth, ''), '', 1)
          .catch((e) => { throw new Error('there was no voice to try it with: ' + (e?.message ?? e)); });
        got = await writeDown(ear, new Blob([said.bytes], { type: said.type }), audioName(said.type) ?? 'answer.wav', userId);
        if (!/willing/i.test(got)) throw new Error(got ? `it wrote “${got.slice(0, 80)}” for “It means not willing to do something”` : 'it wrote nothing down');
        await markStep(ear.step.from); keptKey[job].forget();
      } else {
        const judge = await judgeKey(userId, job as 'judge' | 'call_judge', true);
        if ('error' in judge) throw new Error(judge.error);
        const { callOnce } = modelCaller(judge.provider, judge.key, judge.model, null, 300);
        const v = readVerdict((await callOnce(judgePrompt({ w: 'reluctant', d: 'Not willing to do something.' }, 'meaning', 'when you do not want to do it'))).text);
        if (v?.verdict !== 'right') throw new Error(v ? 'it marked a right answer as ' + v.verdict : 'its reply was not a verdict');
        got = v.verdict;
        const { from } = await stepNow(job, null);
        // The words earn their mark by writing a word, not by judging one.
        if (from !== 'translate') await markStep(from);
      }
      return json({ ok: true, got });
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : String(e) }, 502);
    }
  }

  // ---- POST / ---------------------------------------------------------
  if (route === '/' && req.method === 'POST') {
    const body = line;
    // A line of a spoken test goes on the tests' switch, not the natural voice's. The test
    // spoke in the reading voice when it was rebuilt (December 2026), so with the natural
    // voice off — which is meant to govern only a card's word and sentence — the test fell
    // back to the device's voice and sounded like a machine reading a form. The test is the
    // OpenAI voice whenever tests are on; the lines are capped like any other text here.
    if (forTest ? (cfg as any)?.aloud_enabled !== true : !cfg?.tts_enabled) {
      return json({ error: forTest ? 'spoken tests are off' : 'spoken words are off' }, 409);
    }
    // Whoever says it has to have answered the console's test once. Whether each is on is its own
    // switch, above; one gate used to cover both, so a voice turned off to save on reading refused
    // every test too. A call is tried by making one, so its lines are said to the administrator
    // before it has a mark.
    if (early && !('error' in early)) {
      const from = early.step.from, mark = from === 'speech' ? cfg?.tts_tested_at : from === 'call_ask' ? (cfg as any)?.video_tested_at : early.step.tested;
      if (!mark && !(from === 'call_ask' && await isAdmin(userId))) return json({ error: 'spoken words were never tested' }, 409);
    }
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (typeof body?.voice !== 'string') return json({ error: 'bad request' }, 400);
    if (!text || !TEXT.test(text)) return json({ error: 'bad request' }, 400);
    // A test speaks in its own manner, not in the direction written for reading a card: that one
    // asks for a word said clearly, and a conversation said clearly is a machine reading a form.
    return answer(text, body.voice, speedFor(body?.rate), wantsStream(body), undefined,
      forTest ? MANNER[mannerOf(cfg)].voice : instructions);
  }

  // ---- POST /aloud ----------------------------------------------------
  // The live examiner's pass, gone (December 2026). A booklet opened before the change still
  // asks here; it is told to reload rather than shown a bare "not found".
  if (route === '/aloud' && req.method === 'POST') {
    return json({ error: 'the spoken test has changed — reload the booklet' }, 410);
  }

  // ---- POST /aloud/answer ---------------------------------------------
  // One spoken answer: the recording and the card it answers, as a form. Written down by the
  // whoever is chosen for it, judged by whoever is chosen for that, and both handed back. See
  // aloud.ts for why this is all the AI a spoken test has. Its own switch, as before.
  if (route === '/aloud/answer' && req.method === 'POST') {
    if ((cfg as any)?.aloud_enabled !== true) return json({ error: 'spoken tests are off' }, 409);
    const form = await req.formData().catch(() => null);
    const audio = form?.get('audio');
    if (!(audio instanceof File) || !audio.size) return json({ error: 'no answer was sent' }, 400);
    if (audio.size > MAX_AUDIO) return json({ error: 'that answer is too long' }, 413);
    const name = audioName(audio.type);
    if (!name) return json({ error: 'that recording is in a format the test cannot read' }, 415);
    let raw: unknown = null;
    try { raw = JSON.parse(String(form?.get('card') ?? '')); } catch { /* checked below */ }
    const cleaned = cleanCard(raw);
    if ('error' in cleaned) return json({ error: cleaned.error }, 400);
    const kind = String(form?.get('kind') ?? '') as Kind;
    if (!KINDS.includes(kind)) return json({ error: 'bad request' }, 400);

    const since = new Date(); since.setUTCHours(0, 0, 0, 0);
    const { count } = await db.from('tts_log').select('id', { count: 'exact', head: true })
      .eq('subject', userId).eq('kind', 'aloud').is('error', null).gte('started_at', since.toISOString());
    const most = perDay(aloudWordsOf(cfg));
    if ((count ?? 0) >= most) {
      return json({ error: `that is today's ${most} spoken answers — more tomorrow` }, 429);
    }

    // One row an answer; a failure is logged too but does not count against the reader.
    const log = async (chars: number, error: string | null) => {
      try {
        await db.from('tts_log').insert({ app_id: APP_ID, subject: userId, chars, voice: '', error, kind: 'aloud' });
      } catch { /* logging must never fail the request */ }
    };
    const tAsk = Date.now();
    let tHeard = 0, heard = '';
    try {
      const ear = early ?? await whoDoes(who);
      if ('error' in ear) throw new Error(ear.error);
      if (!ear.step.tested) throw new Error('writing answers down was never tested');
      const judge = await judgeKey(userId, inCall ? 'call_judge' : 'judge');
      if ('error' in judge) throw new Error(judge.error);

      heard = await writeDown(ear, audio, name, userId);
      tHeard = Date.now();
      // Nothing heard is not an answer, and asking a model to judge silence is asking it to
      // make something up. The booklet says it caught nothing.
      if (!heard) {
        await log(0, null);
        return json({ heard: '', verdict: 'nothing', why: '' });
      }
      const { callOnce } = modelCaller(judge.provider, judge.key, judge.model, null, 300);
      const said = await callOnce(judgePrompt(cleaned.card, kind, heard));
      const v = readVerdict(said.text);
      if (!v) throw new Error('the answer could not be judged: ' + said.text.slice(0, 120));
      await log([...heard].length, null);
      return new Response(JSON.stringify({ heard, ...v }), {
        status: 200,
        headers: {
          ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
          // Where an answer's wait goes: ours, writing it down, judging it. Measured here
          // rather than claimed, because how long a turn takes was never measured before.
          'Server-Timing': [`gateway;dur=${tAsk - t0}`, `hear;dur=${tHeard - tAsk}`, `judge;dur=${Date.now() - tHeard}`].join(', '),
        },
      });
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      await log([...heard].length, why);
      return json({ error: why, heard }, 502);
    }
  }

  // ---- POST /aloud/line -----------------------------------------------
  // One line of the test's own, written and handed back as text; the booklet has it said like
  // any other. See lines.ts for what it may be about and what is kept from it. Everything that
  // goes wrong here is an empty line and a 200: the test goes on without it, and a reader can do
  // nothing about it. It is logged all the same, or nobody would know why the test went quiet.
  if (route === '/aloud/line' && req.method === 'POST') {
    if ((cfg as any)?.aloud_enabled !== true) return json({ error: 'spoken tests are off' }, 409);
    const body = await req.json().catch(() => null);
    const job = linePrompt(body, mannerOf(cfg), hasFace(body?.face) ? body.face : '');
    if ('error' in job) return json({ error: job.error }, 400);
    const log = async (chars: number, error: string | null) => {
      try {
        await db.from('tts_log').insert({ app_id: APP_ID, subject: userId, chars, voice: '', error, kind: 'line' });
      } catch { /* logging must never fail the request */ }
    };
    const since = new Date(); since.setUTCHours(0, 0, 0, 0);
    const [judge, { count }] = await Promise.all([
      judgeKey(userId, hasFace(body?.face) ? 'call_judge' : 'judge'),
      db.from('tts_log').select('id', { count: 'exact', head: true })
        .eq('subject', userId).eq('kind', 'line').gte('started_at', since.toISOString()),
    ]);
    if ((count ?? 0) >= LINES_PER_DAY) return json({ text: '' });
    try {
      if ('error' in judge) throw new Error(judge.error);
      const { callOnce } = modelCaller(judge.provider, judge.key, judge.model, null, 300);
      const text = job.finish((await callOnce(job.prompt)).text);
      await log([...text].length, null);
      return json({ text });
    } catch (e) {
      await log(0, e instanceof Error ? e.message : String(e));
      return json({ text: '' });
    }
  }

  // ---- POST /aloud/face -----------------------------------------------
  // A pass for one video call, for whoever the switch lets in. The console's test call comes
  // here too, with a face the administrator is looking at and has not kept yet, and only they get
  // in while the switch is off.
  //
  // The booklet says which of the eight it is calling, here and for every line. It was looked up
  // here instead, from settings a minute old, and Hank said "I'm Anna" to the first person to
  // call after he was chosen.
  if (route === '/aloud/face' && req.method === 'POST') {
    if ((cfg as any)?.aloud_enabled !== true) return json({ error: 'spoken tests are off' }, 409);
    const body = await req.json().catch(() => null);
    const admin = await isAdmin(userId);
    const trying = admin && body?.test === true;
    if (!trying && !(videoBy(cfg) === 'booklet' && videoFor(cfg, admin))) return json({ error: 'video calls are off' }, 409);
    const name = hasFace(body?.face) ? body.face : faceOf(cfg);
    const log = async (error: string | null) => {
      try {
        await db.from('tts_log').insert({ app_id: APP_ID, subject: userId, chars: 0, voice: name, error, kind: 'face' });
      } catch { /* logging must never fail the request */ }
    };
    try {
      // The face is moved by raw sound, which only the Realtime voice gives. A voice that comes
      // as a finished file would leave a face on the screen with its mouth shut.
      const voice = early ?? await whoDoes('call_ask');
      if ('error' in voice) throw new Error(voice.error);
      if (!isRealtimeModel(voice.model)) throw new Error('the voice in use cannot be given a face — it needs a Realtime voice model');
      const simli = await callKey('simli');
      if (!simli) throw new Error('there is no Simli key');
      const pass = await facePass(simli.endpoint, simli.key, FACES[name]);
      await log(null);
      return json({ pass, name });
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      await log(why);
      return json({ error: why }, 502);
    }
  }

  // ---- POST /aloud/call -----------------------------------------------
  // A pass for one video call run by Anam or by Tavus. The booklet sends the cards of the test and
  // gets back, with the pass, what their person is to be told about each when its turn comes: the
  // wording is ours and stays here. The console's test call sends one card, the face and voice
  // being looked at, and is over in a minute whatever happens to the page that made it.
  //
  // Which of the two is the page's to say, as the face is: it has that company's script in its
  // hand, and a pass from the other would be no use to it. One that has been changed since the page
  // was opened is refused, and the test goes on with a voice. A page from before there were two
  // says nothing, and means Anam.
  if (route === '/aloud/call' && req.method === 'POST') {
    if ((cfg as any)?.aloud_enabled !== true) return json({ error: 'spoken tests are off' }, 409);
    const body = await req.json().catch(() => null);
    const admin = await isAdmin(userId);
    const trying = admin && body?.test === true, by = body?.by === 'tavus' ? 'tavus' : 'anam';
    if (!trying && !(videoBy(cfg) === by && videoFor(cfg, admin))) return json({ error: 'video calls are off' }, 409);
    const length = trying ? { seconds: TRY_SECONDS, words: 1 } : by === 'tavus' ? tavusLengthOf(cfg) : anamLengthOf(cfg);
    const made = notesFor(body?.cards, length.words);
    if ('error' in made) return json({ error: made.error }, 400);
    const name = by === 'tavus' ? (hasTavusFace(body?.face) ? body.face : tavusFaceOf(cfg)) : hasAnamFace(body?.face) ? body.face : anamFaceOf(cfg);
    const voice = trying && hasAnamVoice(body?.voice) ? body.voice : anamVoiceOf(cfg);
    const log = async (error: string | null) => {
      try {
        await db.from('tts_log').insert({ app_id: APP_ID, subject: userId, chars: 0, voice: `${by === 'tavus' ? 'Tavus' : 'Anam'} ${name}`, error, kind: 'face' });
      } catch { /* logging must never fail the request */ }
    };
    try {
      const from = await callKey(by);
      if (!from) throw new Error(`there is no ${by === 'tavus' ? 'Tavus' : 'Anam'} key`);
      const who = { name, voice, manner: mannerOf(cfg), seconds: length.seconds, notes: made.notes };
      const pass = await (by === 'tavus' ? tavusPass : anamPass)(from.endpoint, from.key, who);
      await log(null);
      return json({ pass, name, seconds: length.seconds, notes: made.notes });
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      await log(why);
      return json({ error: why }, 502);
    }
  }

  return json({ error: 'not found' }, 404);
});

// The key of a company a video call is bought from, or null.
async function callKey(adapter: 'simli' | 'anam' | 'tavus'): Promise<{ endpoint: string; key: string } | null> {
  const { data: p } = await db.from('providers').select('id, endpoint').eq('adapter', adapter).order('id').limit(1).maybeSingle();
  if (!p) return null;
  const { data: s } = await db.from('provider_secrets').select('api_key').eq('provider_id', p.id).is('user_id', null).maybeSingle();
  return s?.api_key ? { endpoint: p.endpoint, key: s.api_key } : null;
}

async function safetyId(id: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('marginalia:' + id));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 64);
}
