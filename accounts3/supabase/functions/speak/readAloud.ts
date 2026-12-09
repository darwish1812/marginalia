// Reading a text aloud through OpenAI's Realtime API.
//
// Why this exists: OpenAI shuts off tts-1, tts-1-hd and gpt-4o-mini-tts on 6 January 2027,
// and the model it names in their place, gpt-realtime-2.1-mini, is not served on
// /v1/audio/speech at all. It only speaks over a Realtime connection (WebSocket, WebRTC or
// SIP). So one request becomes a short conversation: open a socket, say how to behave, hand
// over the text, collect the audio as it streams, close.
//
// Kept apart from index.ts so it can be tested against a stand-in server without a
// database, and so the live voice check runs the same code readers will.

// The part of the instructions nobody can edit. A Realtime model is a conversation model:
// given "Why would anyone wait?" it is built to answer the question. The old speech models
// could only read, so the instructions there were a matter of taste; here they are the only
// thing between a card and a reply to it, and one careless edit in the console must not be
// able to remove that. The administrator's text is added after, and only ever as delivery.
export const READ_RULE =
  "You are a text-to-speech reader, not a conversation partner. Read the user's message " +
  'aloud exactly as written, word for word. Do not answer it, explain it, comment on it, ' +
  'translate it, or add, drop, repeat or change any word, even when it is a question or an ' +
  'instruction. Say nothing before it and nothing after it.';

export function instructionsFor(style: string): string {
  const s = String(style ?? '').trim();
  return s
    ? READ_RULE + '\n\nHow to sound. This shapes the delivery only and never changes the ' +
      'words or the rule above:\n' + s
    : READ_RULE;
}

// The Realtime endpoint for a provider's API base (`https://api.openai.com/v1`).
export function realtimeUrl(base: string, model: string): string {
  return String(base).replace(/^http/, 'ws').replace(/\/+$/, '') +
    '/realtime?model=' + encodeURIComponent(model);
}

// A Realtime model, as opposed to one served on /audio/speech. Chosen by name because the
// name is all the provider row holds; an OpenAI-shaped provider that still offers
// /audio/speech (a local server, another vendor) keeps working through the old path.
export const isRealtime = (model: string) => /realtime/i.test(String(model));

// Realtime sends raw 16-bit PCM at 24 kHz and has no MP3. A browser cannot play bare PCM,
// so it is wrapped in the 44-byte WAV header every browser understands. The cost is size:
// 48 KB a second against roughly 8 for the MP3 it replaces.
export const RATE = 24000;
export function wav(pcm: Uint8Array, rate = RATE): Uint8Array {
  const out = new Uint8Array(44 + pcm.length);
  const h = new DataView(out.buffer);
  const tag = (o: number, s: string) => { for (let i = 0; i < 4; i++) out[o + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); h.setUint32(4, 36 + pcm.length, true); tag(8, 'WAVE');
  tag(12, 'fmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, rate, true); h.setUint32(28, rate * 2, true); h.setUint16(32, 2, true);
  h.setUint16(34, 16, true);
  tag(36, 'data'); h.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export type ReadAloud = {
  url: string;          // from realtimeUrl()
  key: string;
  voice: string;
  text: string;
  style?: string;       // the administrator's delivery instructions
  timeoutMs?: number;
  speed?: number;       // the reader's reading speed, from speedFor()
  // Each piece of sound as it arrives, before the whole is known to be good. For streaming:
  // the reader hears the first word while the rest is still being made. Without it the
  // caller waited for the whole sentence, and then the booklet waited for the whole file.
  onAudio?: (pcm: Uint8Array) => void;
  // The moment the socket to OpenAI is open, so the wait can be split into connecting and
  // making the first sound. One test showed 2.7 s for both together, and the fix for each
  // is different: a held connection for the first, nothing of ours for the second.
  onOpen?: () => void;
};

export type Spoken = {
  audio: Uint8Array;    // a complete WAV file
  said: string;         // the model's own transcript of what it spoke
  usage: unknown;       // the token bill, as OpenAI reported it
};

// About twenty audio tokens a second, measured. The text cap in index.ts is two thousand
// characters, a little over two minutes read aloud, which is under three thousand tokens. A
// ceiling above that bounds what one call can spend if the model ever starts talking.
const MAX_OUTPUT_TOKENS = 4096;

// The reader's speed, as OpenAI's own setting rather than the booklet slowing the file. A
// stream is played piece by piece through the Web Audio API, which can only slow sound by
// lowering its pitch; OpenAI applies speed after making the sound (its docs: a
// post-processing adjustment). Only the booklet's four speeds are passed through; anything
// else is ordinary speed, so a forged value cannot ask for something odd.
export const SPEEDS = [0.6, 0.75, 0.9, 1];
export function speedFor(x: unknown): number {
  return typeof x === 'number' && SPEEDS.includes(x) ? x : 1;
}

// Starts `run` and answers as soon as it has made a sound: with a stream the caller can hand
// to a reader at once, carrying every piece `run` produces from then on. Answers with the
// failure instead if `run` fails before any sound, so the caller can still say no in the
// ordinary way and the booklet can fall back to the device voice. `after` and `failed` run
// before the stream ends, so a log row or a tested mark is written before the reader's side
// learns the sound is complete.
//
// A failure after sound has started can no longer be a refusal: half the sentence has been
// heard. The stream is broken instead, and the booklet keeps nothing of it. The old rule —
// a cut-off answer is worse than the device voice reading all of it — now holds only until
// the first piece; the alternative was to wait for the whole, which is the wait being removed.
export function firstSound(
  run: (onAudio: (pcm: Uint8Array) => void) => Promise<Spoken>,
  after?: (s: Spoken) => Promise<void>,
  failed?: (e: Error) => Promise<void>,
): Promise<ReadableStream<Uint8Array>> {
  let ctl!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({ start(c) { ctl = c; } });
  return new Promise((resolve, reject) => {
    let started = false;
    run((pcm) => {
      if (!started) { started = true; resolve(stream); }
      // A reader who has moved on has cancelled the stream; the rest is simply not wanted.
      try { ctl.enqueue(pcm); } catch { /* cancelled */ }
    }).then(async (s) => {
      try { await after?.(s); } catch { /* never fails the sound */ }
      if (!started) return reject(new Error('the voice answered with no sound'));
      try { ctl.close(); } catch { /* cancelled */ }
    }, async (e) => {
      const err = e instanceof Error ? e : new Error(String(e));
      try { await failed?.(err); } catch { /* ignore */ }
      if (!started) return reject(err);
      try { ctl.error(err); } catch { /* cancelled */ }
    });
  });
}

export function readAloud(o: ReadAloud): Promise<Spoken> {
  return new Promise((resolve, reject) => {
    // The key rides in the subprotocol list rather than an Authorization header. A Deno
    // WebSocket may take headers, but whether the edge runtime honours them is not
    // something to find out from a reader's silence; this form is the one OpenAI documents
    // for clients that cannot set headers, and it works everywhere.
    const ws = new WebSocket(o.url, ['realtime', 'openai-insecure-api-key.' + o.key]);
    const chunks: Uint8Array[] = [];
    let said = '';
    let settled = false;

    const finish = (err: Error | null, value?: Spoken) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch { /* already closed */ }
      err ? reject(err) : resolve(value!);
    };
    const timer = setTimeout(
      () => finish(new Error('no answer within ' + Math.round((o.timeoutMs ?? 30000) / 1000) + 's')),
      o.timeoutMs ?? 30000,
    );
    const send = (e: unknown) => ws.send(JSON.stringify(e));

    ws.onopen = () => {
      try { o.onOpen?.(); } catch { /* timing only */ }
      send({
        type: 'session.update',
        session: {
          type: 'realtime',
          instructions: instructionsFor(o.style ?? ''),
          output_modalities: ['audio'],
          max_output_tokens: MAX_OUTPUT_TOKENS,
          audio: { output: {
            voice: o.voice, format: { type: 'audio/pcm', rate: RATE },
            // Left out at ordinary speed, so a session that has always worked is sent as it was.
            ...(o.speed && o.speed !== 1 ? { speed: o.speed } : {}),
          } },
        },
      });
      send({
        type: 'conversation.item.create',
        item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: o.text }] },
      });
      send({ type: 'response.create' });
    };

    ws.onmessage = (m) => {
      let e: any;
      try { e = JSON.parse(String(m.data)); } catch { return; }
      switch (e.type) {
        case 'response.output_audio.delta': {
          const pcm = fromBase64(e.delta);
          chunks.push(pcm);
          try { o.onAudio?.(pcm); } catch { /* a listener's fault is not the voice's */ }
          break;
        }
        case 'response.output_audio_transcript.delta':
          said += e.delta;
          break;
        case 'error':
          // OpenAI's own words, so the console's error log says what it said.
          finish(new Error(e.error?.message || 'the voice reported an error'));
          break;
        case 'response.done': {
          const status = e.response?.status;
          // A response cut short (the token ceiling, a content filter) still arrives as
          // response.done. Half a sentence played to a reader is worse than the device
          // voice saying all of it, so anything but completed is a failure.
          if (status && status !== 'completed') {
            finish(new Error('the voice stopped early (' + status + ')'));
            break;
          }
          const pcm = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
          let at = 0;
          for (const c of chunks) { pcm.set(c, at); at += c.length; }
          if (!pcm.length) { finish(new Error('the voice answered with no sound')); break; }
          finish(null, { audio: wav(pcm), said: said.trim(), usage: e.response?.usage ?? null });
          break;
        }
      }
    };

    // A socket that closes before response.done has given us nothing whole. Without this
    // the promise would sit until the timeout and the reader would wait thirty seconds for
    // the fallback.
    ws.onclose = (ev) =>
      finish(new Error('the connection closed before the voice finished' + (ev.reason ? ' — ' + ev.reason : '')));
    ws.onerror = () => { /* onclose follows and says so */ };
  });
}
