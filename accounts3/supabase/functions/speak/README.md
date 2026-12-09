# speak — OpenAI text-to-speech through the gateway

`POST /speak` with `{text, voice}` and a reader Bearer token; audio back, with its type:
`audio/wav` from a Realtime model (`gpt-realtime-2.1-mini`), `audio/mpeg` from any model
served on `/audio/speech`.
`GET` nothing; anything else is 404.

## Deploy

```bash
supabase functions deploy speak
```

Needs, like `enrich`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the
function's environment, plus both migrations run once in the SQL editor:
`tts-voice.sql` for the `tts_` columns on `app_config` and the `tts_log` table,
and `gateway.sql` for `app_capabilities` and `providers.voice_model`.

`gateway.sql` also retires two of the columns `tts-voice.sql` created —
`tts_provider_id` and `tts_model` — so run them in that order on a fresh
project. The four that remain (`tts_enabled`, `tts_voice`, `tts_instructions`,
`tts_tested_at`) are this function's own and are read on every call.

## Prove it

Without a reader session there is nothing to prove it with from here — sign in
as the administrator, open `admin.html`, give a provider the **Voice** dot and
a voice model, then on the Voice row under **What is on** press **Test voice**
to unfold the panel and **Say it** to send the word. It works whether or not the
voice is switched on, because passing it is what earns the right to switch it
on. Hearing *fealty* means the key, the endpoint, the voice and the log row all
worked. Then press **Enable** on the row.

## How a Realtime model is asked

OpenAI shuts off its speech models on 6 January 2027, and the one it names in their place
is not served on `/audio/speech`. For a model with *realtime* in its name, `readAloud.ts`
opens a WebSocket, sends the settings and the text, collects the audio and closes. A fixed
reading rule — read exactly, never answer — always goes ahead of `tts_instructions`, which
shapes delivery only. The reasoning and the measurements are in `ARCHITECTURE.md`, under
*The voice moved to a Realtime model*.

```bash
npm run test:speak          # readAloud against a stand-in server: no key, no network
```

`scripts/voiceCheck.ts` runs every voice through the same code against OpenAI itself,
and needs a key; its header says how. Run it before changing the voice model.

## Tested aloud: `POST /aloud`

`{words:[{w,p,d,e,n,a}], voice}` with a reader Bearer token; back comes
`{pass, expires_at, calls}`. The pass is an OpenAI client secret good for 60 seconds, minted
with the administrator's key; the booklet sends its WebRTC offer to `calls` with it, and from
then on the reader's browser and OpenAI talk directly — no audio passes through here. The
examiner's rules and the session are in `aloud.ts`; why they are fixed is in
`ARCHITECTURE.md`, under *Tested aloud*.

The reply also carries `hold`: whether the console's *Hold to answer* is on, read from
`app_config.aloud_hold` (`aloud-hold.sql`). With it the session has no turn detection and
the booklet sends the reader's answer only while a button is held. The booklet takes the way
of answering from this reply, not from `/me`, so it always matches the session.

Refused with 409 unless `app_config.aloud_enabled` is on (`aloud-switch.sql`). That is the
console's *Spoken tests* switch, and it is not the voice's: with `tts_enabled` off the device
reads the cards and `POST /` refuses, while tests still run. Both need `tts_tested_at`.

Needs `aloud.sql` run once in the SQL editor first: it gives `tts_log` the `kind` column the
daily count reads. Without it every pass fails to log and the count is wrong.

Refusals: words missing, more than eight, a card without its word and meaning, or a field
over its limit → 400. The voice off or untested → 409, and a model without *realtime* in its
name → 409. Ten passes already today (UTC) → 429. OpenAI refusing the pass → 502 with its
reason.

```bash
npm run test:speak          # also runs tests/aloud.test.ts: the brief and the session
```

## Which provider speaks

The one holding the **Voice** column in the console — the `speech` row of
`app_capabilities` — and no other. There used to be a fallback to whichever
provider was doing the words, which walked a key towards Anthropic (no
`/audio/speech` to call) and meant nobody could tell by looking which provider
was about to be charged. The model is that provider's `voice_model`.

## Refusals worth checking

- Unsigned in → 401. Voice switch off, or never tested → 409.
- No provider holds the voice, the one that does is not an OpenAI shape, has no
  `voice_model`, or has no key → 502 naming which of the four it was.
- Text outside 1–2000 characters, or outside letters, marks, digits and
  sentence punctuation → 400. A 2000-character ceiling is generosity and a
  spending cap in one number.
- Voice outside the ten names in `voices.ts` → the administrator's default voice, or
  Cedar. Not a 400: `fable`, `onyx` and `nova` left the list with the old models, and a
  booklet loaded before that still sends them. Only a listed name ever reaches the key.
  On `/test` the same. A missing voice field is still a 400.
- Upstream failure → 502 with the reason, and the reader's app falls back to
  the device voice without saying anything. A failed call still writes its
  `tts_log` row, marked with the error.
- No quota is enforced — the reader chose none. Every call is logged with its
  character count for the day one is wanted. A Realtime model bills in tokens, not
  characters, so a quota should count those; each call is capped at 4,096 output tokens.
- A Realtime answer cut short, silent, or closed before it finished → 502. Half a
  sentence is worse than the device voice saying all of it.
