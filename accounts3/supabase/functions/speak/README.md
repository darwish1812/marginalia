# speak — text-to-speech through the gateway, by OpenAI, ElevenLabs or Google

`POST /speak` with `{text, voice}` and a reader Bearer token; audio back, with its type:
`audio/wav` from a Realtime model (`gpt-realtime-2.1-mini`), `audio/mpeg` from any model
served on `/audio/speech` and from ElevenLabs.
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
project. **Run `eleven-voice.sql`, then `job-steps.sql`, before deploying this function or `enrich`**: without the
second nobody is chosen to write a spoken answer down, and spoken tests stop. The four that remain (`tts_enabled`, `tts_voice`, `tts_instructions`,
`tts_tested_at`) are this function's own and are read on every call.

## Prove it

Without a reader session there is nothing to prove it with from here — sign in
as the administrator, open `admin.html`, choose who reads the cards under
**Natural voice**, and press **Say it** to send the word. It works whether or not the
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

A body with `for: 'aloud'` is a line of a spoken test. It is allowed on the *Spoken tests*
switch (`aloud_enabled`) instead of `tts_enabled`, because the natural voice governs only a
card's word and sentence, and the test speaks in the OpenAI voice whether or not that
switch is on. Everything else about the request is the same, including the cap on the text.

## Tested aloud: `POST /aloud/answer`

One spoken answer in a test. It is multipart form data with a reader Bearer token:

- `audio`: the recording, at most 5 MB, as webm, ogg, mp4, m4a, aac, mp3 or wav;
- `card`: `{w, d}` as JSON;
- `kind`: `meaning` or `name`.

Back comes `{heard, verdict, why}`. `verdict` is one of the following:

- `right`, `half` or `wrong`: an answer, with a short `why`;
- `help`, `repeat` or `other`: the reader asked for something instead of answering;
- `nothing`: nothing could be written down.

This route only listens to one answer. What the test says is the booklet's, but for the
talk around the questions, which is the next route's.
Why the live conversation that came before it was dropped is in `ARCHITECTURE.md`, under
*Tested aloud*.

Two providers handle each answer:

1. Whoever is chosen for *Writes the answer down* does, with the model chosen there: OpenAI's shape on
   `/audio/transcriptions`, Google as `googleHeard` in `google.ts`.
2. Whoever is chosen for *Judges the answer* does, through `_shared/model.ts`, the same caller the
   enrichment uses. Unless another is chosen that is the words' provider, and the words must be on.

An answer given in a call with Simli's face is sent to `/aloud/answer?call=1`, and a line of one says
`call: true`: a call has steps of its own. `POST /test/step` with `{"job":"hear"}`, `judge`,
`call_hear` or `call_judge` tries one of the four nobody can hear, for an administrator, and marks it
if it gets a known answer right.

The answer is deliberately not sent to the transcriber as a keyword. If it were, the
transcriber would hear the word whether or not it was said. The judge's prompt and the
strict reading of its reply are in `aloud.ts`. A reply that is not one of the six verdicts
counts as a failure, not as a guess.

The reply carries `Server-Timing` for `gateway`, `hear` and `judge`. The first real answer
shows where the time goes.

Refusals:

- 409 unless `app_config.aloud_enabled` is on (`aloud-switch.sql`). That is the console's
  *Spoken tests* switch, not the voice's.
- 400 for a missing or oversized recording, an unknown format, a card without its word and
  meaning, or an unknown kind.
- 502 when nobody is chosen to write an answer down or judge it, or whoever is was never tried.
- 429 once a reader has sent 160 answers today (UTC).
- 502 when a step fails, with `heard` if the writing down got that far. The booklet then
  marks nothing and asks the reader to say it again.

Every answer is logged to `tts_log` with kind `aloud`, which is what the day's count reads.
`aloud.sql` must have been run once to add that column.

The old `POST /aloud` returned a pass for a live call. It now answers 410, so a booklet
left open from before the change is told to reload rather than failing silently.

```bash
npm run test:speak          # also runs tests/aloud.test.ts: the checks, the judge's prompt and its reading
```

## The talk around the questions: `POST /aloud/line`

JSON in, `{text}` out: one short line in the test's manner (`aloud_manner`). `kind` is `hello`,
`aside` (a reply to a remark), `right`, `missed` or `bye`. A `face` that is one of the eight
gives the line that name to go by; without one it has none, and says so if asked.

`text` is empty whenever there is no line: the words' provider failed, or the reader has had
200 today. That is not an error, because the booklet then says a line of its own. 409 unless
spoken tests are on. Logged to `tts_log` with kind `line`.

## A video call: `POST /aloud/face`

`{face}` in, `{pass, name}` out: a pass for one call with that face, from Simli. The key never
leaves the server. Simli ends the call after ten minutes, or two of silence.

- 409 unless spoken tests are on and `video_for` lets this reader in (*Only me* is
  administrators). An administrator may send `test: true` while it is off; that is the
  console's test call.
- 502 when there is no Realtime voice model, no Simli key, or Simli refuses, saying which.

Logged with kind `face`. No limit on minutes is enforced yet.

**Run `video-call.sql` before deploying this function or `enrich`.** Without its columns the
two new settings cannot be saved, and the new kinds of log row are refused.

## A video call run by Anam or Tavus: `POST /aloud/call`

`{by, face, cards: [{w, d, kind}]}` in, `{pass, name, seconds, notes}` out: a pass for one call, and
for each card what their person is to be told when its turn comes. `by` is `anam` or `tavus`, and
`anam` when it is left out. Only the first is in the
instructions the call begins with; the booklet (`anam.js`) hands over the others as it goes. `kind`
is `meaning` or `name`, as for an answer. The key never leaves the server, and neither do the
instructions.

- 409 unless spoken tests are on, `video_by` is the same as `by`, and `video_for` lets this person in.
  Under either that is administrators only, whatever `video_for` says, until there is a limit on
  minutes.
- 400 for more cards than the call's minutes hold (`anam_length`, `tavus_length`), or a card that is not one.
- An administrator may send `test: true` with one card, a `face` and, for Anam, a `voice`, whoever runs
  the call; it ends by itself after a minute.
- 502 when there is no key, or the company refuses, saying which.

`pass` is a string for Anam, and `{id, url, token}` for Tavus. The first Tavus call in each manner
also makes a character and two tools in the Tavus account (`tavus.ts`), and takes a little longer.

`POST /aloud/face` is 409 while Anam or Tavus runs the call, and this is while the booklet does. Logged with
kind `face`, like the other.

**Run `anam-call.sql` before deploying this function or `enrich`.** Without its columns the call
stays the booklet's, and choosing Anam is refused with the database's reason. Then `tavus-call.sql`,
for the same reason.

## Which provider speaks

The one chosen in that step on the console: the `speech` row of `app_capabilities` for the cards, `ask`
for a spoken test's questions and `call_ask` for the lines of a call with Simli's face. `ask` left empty
is whoever reads the cards. The model is the row's, or that provider's `voice_model` when the row has none.

It may be ElevenLabs (`eleven.ts`) or Google (`google.ts`), but for `call_ask`, which needs a Realtime
voice. Each step has its own mark: `tts_tested_at` for the cards, `video_tested_at` for a call's lines and
the row's `tested_at` for the rest. An ElevenLabs key needs *Text to Speech* set to *Access*; a Google
key needs billing, or it stops after a few requests a day. **Run `google-voice.sql` before deploying**, as
with `eleven-voice.sql`.

## Refusals worth checking

- Unsigned in → 401. Voice switch off, or never tested → 409.
- No provider holds the voice, the one that does is not an OpenAI shape, ElevenLabs or Google, has no
  `voice_model`, or has no key → 502 naming which of the four it was.
- Text outside 1–2000 characters, or outside letters, marks, digits and
  sentence punctuation → 400. A 2000-character ceiling is generosity and a
  spending cap in one number.
- Voice outside the ten names in `_shared/voices.ts` → the administrator's default voice, or
  Cedar; under ElevenLabs, outside the seven in `_shared/eleven.ts` → `eleven_voice`, or Bella; under Google, outside the seven in `_shared/google.ts` → `google_voice`, or Kore. Not a 400: `fable`, `onyx` and `nova` left the list with the old models, and a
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
