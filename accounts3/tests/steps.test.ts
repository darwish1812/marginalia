/* Who does each step of a job, and with which model. The rules are written twice, for the gateway
 * (_shared/steps.ts) and for the console (admin.html), which cannot import it. Both are run here
 * over the same cases: a console that says a test will work, when the gateway will refuse it, is
 * the fault this file is for. */
import { assertEquals } from 'jsr:@std/assert@1';
import * as gate from '../supabase/functions/_shared/steps.ts';

const html = Deno.readTextFileSync('admin.html').replaceAll('\r\n', '\n');
const from = html.indexOf('const HOW = {'), upTo = html.indexOf('/* A typed box is painted only while', from);
const line = (start: string) => html.split('\n').find((l) => l.startsWith(start))!;
const local = line('const isLocal = '), cap = line('function capOf(');
const page = new Function(local + '\n' + cap + '\nlet STATE = null;\n' + html.slice(from, upTo) + '\nreturn {HOW, abilities, canDo, modelFor, stepOf, isRealtime, HEARS};')();

const P = [
  { id: 1, name: 'Anthropic', adapter: 'anthropic', endpoint: 'https://api.anthropic.com/v1/messages', model: 'haiku', voice_model: '' },
  { id: 2, name: 'OpenAI', adapter: 'openai', endpoint: 'https://api.openai.com/v1/chat/completions', model: 'mini', voice_model: 'gpt-realtime-2.1-mini' },
  { id: 3, name: 'Google', adapter: 'google', endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'flash', voice_model: 'tts' },
  { id: 4, name: 'ElevenLabs', adapter: 'elevenlabs', endpoint: 'https://api.elevenlabs.io', model: '', voice_model: 'eleven_v4' },
  { id: 5, name: 'LM Studio', adapter: 'openai', endpoint: 'http://localhost:1234/v1/chat/completions', model: 'm', voice_model: 'v' },
  { id: 6, name: 'Groq', adapter: 'openai', endpoint: 'https://api.groq.com/openai/v1/chat/completions', model: 'llama', voice_model: '' },
  { id: 7, name: 'Mine', adapter: 'openai', endpoint: 'https://x.test/v1/chat/completions', model: '', voice_model: '', can: ['listens', 'live', 'speaks'] },
  { id: 8, name: 'Simli', adapter: 'simli', endpoint: 'https://api.simli.ai', model: '', voice_model: '' },
  { id: 9, name: 'Old', adapter: 'openai', endpoint: 'https://y.test/v1/chat/completions', model: 'm', voice_model: 'v', can: null },
];

/* Faults: Google offered the lines of a call; a company given a step it cannot do; a model on
   somebody's own computer given a spoken test, which the gateway cannot reach. */
Deno.test('what each company can do', () => {
  assertEquals(P.map((p) => gate.abilities(p).join(' ')), ['writes', 'writes speaks listens live', 'writes speaks listens', 'speaks', 'writes', 'writes', 'speaks listens', '', 'writes speaks']);
  const can = (job: gate.Job) => P.filter((p) => gate.canDo(job, p)).map((p) => p.id);
  assertEquals([can('translate'), can('judge'), can('ask'), can('hear'), can('call_ask')], [[1, 2, 3, 5, 6, 9], [1, 2, 3, 6, 9], [2, 3, 4, 7, 9], [2, 3, 7], [2]]);
  assertEquals([gate.isJob('hear'), gate.isJob('constructor'), gate.isJob(null)], [true, false, false]);
});

const row = (job: string, provider_id: number | null = null, more = {}) => ({ job, provider_id, model: '', voice: '', enabled: false, tested_at: null, ...more });
const CASES: [string, any[], any, string, unknown[]][] = [
  ['as the switch from two choices leaves it', [row('translate', 1, { enabled: true, tested_at: 'x' }), row('speech', 2), row('ask'), row('hear', 2, { model: 'gpt-transcribe', tested_at: 'x' }), row('judge')], { tts_tested_at: 'x' }, 'ask', [2, 'gpt-realtime-2.1-mini', true, 'speech', true, false]],
  ['the words off, and judging follows them', [row('translate', 1, { tested_at: 'x' }), row('judge')], {}, 'judge', [1, 'haiku', true, 'translate', true, true]],
  ['judging given to somebody, the words off', [row('translate', 1), row('judge', 3, { tested_at: 'x' })], {}, 'judge', [3, 'flash', false, 'judge', true, false]],
  ['a step with its own model', [row('speech', 2, { model: 'gpt-realtime-3' })], {}, 'speech', [2, 'gpt-realtime-3', false, 'speech', false, false]],
  ['the call follows the spoken test, not the voice', [row('speech', 4), row('hear', 3, { tested_at: 'x' }), row('call_hear')], {}, 'call_hear', [3, 'gemini-transcribe-1', true, 'hear', true, false]],
  ['the call’s lines are marked by a call', [row('call_ask', 2, { tested_at: 'x' })], {}, 'call_ask', [2, 'gpt-realtime-2.1-mini', false, 'call_ask', false, false]],
  ['nobody writes the answers down', [row('hear')], {}, 'hear', [null, '', false, 'hear', false, false]],
  ['no rows at all, before job-steps.sql', [], {}, 'call_judge', [null, '', true, 'translate', false, true]],
  ['a provider deleted under it', [row('hear', 99, { tested_at: 'x' })], {}, 'hear', [null, '', false, 'hear', true, false]],
];
/* Faults: a step the same as another not following it, or following and claiming a mark of its own;
   the words turned off and answers still judged by them. */
Deno.test('who does each step, in the gateway and on the page', () => {
  for (const [why, caps, cfg, job, want] of CASES) {
    const g = gate.stepOf(job as gate.Job, caps, P, cfg), c = page.stepOf(job, { capabilities: caps, providers: P, config: cfg });
    assertEquals([g.provider?.id ?? null, g.model, g.same, g.from, g.tested, g.off], want, why);
    assertEquals([c.prov?.id ?? null, c.model, c.same, c.from, c.tested, c.off], want, why + ', on the page');
  }
  assertEquals(gate.ready(gate.stepOf('judge', CASES[1][1], P, {})), false, 'answers judged while the words are off');
  assertEquals(gate.ready(gate.stepOf('judge', CASES[2][1], P, {})), true);
});

/* Fault: a rule changed in one of the two files. */
Deno.test('the page and the gateway have the same rules', () => {
  assertEquals(page.HOW, gate.JOBS);
  assertEquals(page.HEARS, gate.HEARS);
  for (const p of P) {
    assertEquals(page.abilities(p), gate.abilities(p), p.name);
    for (const j of Object.keys(gate.JOBS) as gate.Job[]) assertEquals([page.canDo(j, p), page.modelFor(p, gate.JOBS[j].needs)], [gate.canDo(j, p), gate.modelFor(p, gate.JOBS[j].needs)], p.name + ' ' + j);
  }
  for (const m of ['gpt-realtime-2.1-mini', 'gpt-realtime-whisper', 'gpt-4o-mini-tts', '']) assertEquals(page.isRealtime(m), gate.isRealtimeModel(m), m);
});
