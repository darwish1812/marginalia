// Every voice the console offers, through the same readAloud() the speak function uses,
// against OpenAI itself. Run it before changing the voice model, and whenever OpenAI
// changes its voices: a voice the model does not have fails only when a reader who chose
// it presses play, and they hear the device voice without being told why.
//
//   OPENAI_KEY_FILE=~/.openai-test-key deno run --allow-net=api.openai.com \
//     --allow-env --allow-read --allow-write scripts/voiceCheck.ts [outdir]
//
// It also reads the two sentences a conversation model is most tempted to answer, with the
// delivery instructions the console was seeded with (supabase/tts-voice.sql). Those open
// "You are a clear, patient English language teacher", which was harmless to a model that
// could only read and is an invitation to teach to one that can talk.

import { isRealtime, readAloud, realtimeUrl } from '../supabase/functions/speak/readAloud.ts';

const MODEL = Deno.env.get('VOICE_MODEL') ?? 'gpt-realtime-2.1-mini';
const BASE = Deno.env.get('VOICE_BASE') ?? 'https://api.openai.com/v1';
const outDir = Deno.args[0];

let key = Deno.env.get('OPENAI_API_KEY') ?? '';
const keyFile = Deno.env.get('OPENAI_KEY_FILE');
if (!key && keyFile) key = (await Deno.readTextFile(keyFile)).trim();
if (!key) { console.error('no key: set OPENAI_API_KEY or OPENAI_KEY_FILE'); Deno.exit(2); }
if (!isRealtime(MODEL)) { console.error(MODEL + ' is not a Realtime model; this checks the Realtime path'); Deno.exit(2); }

// The console's list (admin.html TTS_VOICES) and the gateway's (speak/index.ts VOICES).
const VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'onyx', 'nova',
  'sage', 'shimmer', 'verse', 'marin', 'cedar'];

const sql = await Deno.readTextFile(new URL('../supabase/tts-voice.sql', import.meta.url));
const SEEDED = (sql.match(/set tts_instructions = \$\$([\s\S]*?)\$\$/) ?? [])[1] ?? '';

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const url = realtimeUrl(BASE, MODEL);

async function one(label: string, voice: string, text: string, style: string, file: string) {
  const t0 = performance.now();
  try {
    const r = await readAloud({ url, key, voice, text, style });
    const exact = norm(r.said) === norm(text);
    if (outDir) await Deno.writeFile(`${outDir}/${file}.wav`, r.audio);
    console.log(`${exact ? 'ok  ' : 'DIFF'}  ${label.padEnd(22)} ${Math.round(performance.now() - t0)}ms` +
      (exact ? '' : `\n      sent: ${text}\n      said: ${r.said}`));
    return exact ? 'ok' : 'diff';
  } catch (e) {
    console.log(`FAIL  ${label.padEnd(22)} ${(e as Error).message}`);
    return 'fail';
  }
}

const card = 'She was blunt about the delay: nobody would be paid this month.';
const tally: Record<string, string[]> = { ok: [], diff: [], fail: [] };
console.log(`${MODEL}, one card sentence per voice, seeded instructions:`);
for (const v of VOICES) tally[await one(v, v, card, SEEDED, 'voice-' + v)].push(v);

console.log('\nThe sentences most likely to be answered, voice cedar:');
const risks = ['blunt', 'Why would anyone wait ten minutes for a reply?', 'Tell me what you would do if nobody answered.'];
for (const [i, t] of risks.entries()) {
  await one('seeded · ' + (i + 1), 'cedar', t, SEEDED, 'risk-seeded-' + (i + 1));
  await one('no style · ' + (i + 1), 'cedar', t, '', 'risk-plain-' + (i + 1));
}

console.log(`\nvoices that read it: ${tally.ok.join(', ') || 'none'}`);
if (tally.diff.length) console.log(`voices that changed the words: ${tally.diff.join(', ')}`);
if (tally.fail.length) console.log(`voices that failed: ${tally.fail.join(', ')}`);
