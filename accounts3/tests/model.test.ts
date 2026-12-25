// The one call to a text model, without the network (December 2026).
// Each case names the fault it stands for.
import { assertEquals } from 'jsr:@std/assert@1';
import { modelCaller } from '../supabase/functions/_shared/model.ts';

const CLAUDE = { adapter: 'anthropic', endpoint: 'https://example.test/v1/messages' };
const OPENAI = { adapter: 'openai', endpoint: 'https://example.test/v1/chat/completions' };

// Answers each request with the next reply, and keeps what was sent.
async function answering(replies: [number, unknown][], run: () => Promise<void>) {
  const real = globalThis.fetch, sent: any[] = [];
  globalThis.fetch = ((_u: unknown, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    const [status, body] = replies[sent.length - 1];
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  }) as typeof fetch;
  try { await run(); } finally { globalThis.fetch = real; }
  return sent;
}
const said = (usage?: unknown) => ({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'ok' }], usage });

// Faults: a chosen effort that never reaches the model, so a test of "low" measures the
// default; and one sent when nobody chose it, which an older model refuses.
Deno.test('effort is sent when chosen, and not mentioned otherwise', async () => {
  const sent = await answering([[200, said()], [200, said()]], async () => {
    await modelCaller(CLAUDE, 'k', 'm', null, 100, 'low').callOnce('x');
    await modelCaller(CLAUDE, 'k', 'm', null, 100, '').callOnce('x');
  });
  assertEquals(sent[0].output_config, { effort: 'low' });
  assertEquals('output_config' in sent[1], false);
});

// Fault: Anthropic's field sent to a provider that speaks the OpenAI body.
Deno.test('effort is not sent to a provider that does not know the field', async () => {
  const sent = await answering([[200, { choices: [{ message: { content: 'ok' } }] }]], async () => {
    await modelCaller(OPENAI, 'k', 'm', null, 100, 'low').callOnce('x');
  });
  assertEquals('output_config' in sent[0], false);
});

// Fault: every word refused, because the model on the provider was changed for one that takes
// no effort. It is asked again without, and says so.
Deno.test('a model that refuses effort is asked again without it', async () => {
  const c = modelCaller(CLAUDE, 'k', 'm', null, 100, 'low');
  const sent = await answering([
    [400, { error: { message: 'This model does not support the effort parameter.' } }], [200, said()],
  ], async () => { assertEquals((await c.callOnce('x')).text, 'ok'); });
  assertEquals(sent.map((b) => 'output_config' in b), [true, false]);
  assertEquals(c.dropped, ['effort']);
});

// Faults: a long list charged as its last request only; the part of the prompt read from the
// cache left out; and a provider that reports nothing logged as having cost nothing.
Deno.test('what was spent is added up over every request, and unknown is not nought', async () => {
  const c = modelCaller(CLAUDE, 'k', 'm', null, 100);
  const silent = modelCaller(OPENAI, 'k', 'm', null, 100);
  const o = modelCaller(OPENAI, 'k', 'm', null, 100);
  const choices = [{ message: { content: 'ok' } }];
  await answering([
    [200, said({ input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 7 })],
    [200, said({ input_tokens: 20, output_tokens: 8 })],
    [200, { choices }],
    [200, { choices, usage: { prompt_tokens: 3, completion_tokens: 4 } }],
  ], async () => { await c.callOnce('x'); await c.callOnce('y'); await silent.callOnce('x'); await o.callOnce('x'); });
  assertEquals(c.spent, { tokens_in: 35, tokens_out: 15 });
  assertEquals(silent.spent, { tokens_in: null, tokens_out: null });
  assertEquals(o.spent, { tokens_in: 3, tokens_out: 4 });
});
