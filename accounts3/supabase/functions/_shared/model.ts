// The one way this project calls a text model, for both the gateways that need one: enrich,
// which writes cards, and speak, which judges a spoken answer against a card (December 2026).
// It lived inside enrich until the spoken test needed it too; a second copy would have been a
// second place for Anthropic's content blocks or a refused temperature to be handled wrongly.
//
// Isolated behind one interface on purpose. If this ever moves to a shared gateway serving
// several apps, extraction is a URL and a shared secret rather than a rewrite — everything
// above and below this function stays where it is.
export type CallArgs = {
  adapter: string;
  endpoint: string;
  apiKey: string;
  model: string;
  prompt: string;
  temperature: number | null;
  maxTokens: number;
  drop?: string[];        // parameters a previous attempt was told this model will not take
  effort?: string;        // how hard Claude works at the answer; '' or absent is its own default
  content?: unknown[];    // in place of the prompt: text and images, for the picture lookup
};

// The provider's own sentence out of a refusal. Google puts the same shape inside a list, and read
// as an object that gave nothing: its reason was lost, and so was the retry below that depends on it.
export function whyRefused(body: string): string {
  try { const j = JSON.parse(body); return String((Array.isArray(j) ? j[0] : j)?.error?.message ?? ''); } catch (_) { return ''; }
}

// What a request was charged for. Null when the provider does not say.
export type Spent = { tokens_in: number | null; tokens_out: number | null };

export async function callModel(a: CallArgs): Promise<{ text: string; ms: number; spent: Spent }> {
  const started = Date.now();
  const drop = a.drop ?? [];

  // Sent only when somebody has deliberately chosen one. It is a tuning knob most readers
  // never touch, enrichment wants consistent output rather than varied, and newer models
  // reject it outright — so an unset temperature means "do not mention temperature",
  // not "send the default".
  const body: Record<string, unknown> = {
    model: a.model,
    messages: [{ role: 'user', content: a.content ?? a.prompt }],
  };
  if (a.temperature != null && Number.isFinite(a.temperature) && !drop.includes('temperature')) {
    body.temperature = a.temperature;
  }
  if (!drop.includes('max_tokens')) {
    // Anthropic requires it; the OpenAI shape treats it as optional.
    body[a.adapter === 'anthropic' ? 'max_tokens' : 'max_tokens'] = a.maxTokens;
  }
  // Anthropic's own field, and only when an administrator has chosen a level: a model that has
  // never heard of effort refuses the request over it, and OpenAI's name for it is another.
  if (a.adapter === 'anthropic' && a.effort && !drop.includes('effort')) {
    body.output_config = { effort: a.effort };
  }

  const res = a.adapter === 'anthropic'
    ? await fetch(a.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // A local model has no key and no use for the header; sending an empty one makes
          // some servers answer 401 about a credential nobody asked for.
          ...(a.apiKey ? { 'x-api-key': a.apiKey } : {}),
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(body),
      })
    // Everything else speaks the OpenAI body.
    : await fetch(a.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(a.apiKey ? { Authorization: `Bearer ${a.apiKey}` } : {}),
        },
        body: JSON.stringify(body),
      });

  if (!res.ok) {
    const body = await res.text();
    // Providers put a precise, actionable sentence in here — "your credit balance is too
    // low", "model not found", "max_tokens too large" — and both the OpenAI and Anthropic
    // shapes keep it in the same place. Flattening that to "could not be reached" throws
    // away the only part of the answer worth reading.
    const said = whyRefused(body);
    // The status is carried so the app can tell "the key was refused" from "slow down",
    // which are different messages to a reader and different actions to an administrator.
    throw Object.assign(new Error(body.slice(0, 400)), { status: res.status, said });
  }

  const j = await res.json();

  // Anthropic answers with an array of content blocks, not one string. Reading [0].text
  // assumes the first block is the text — it is not, whenever the model emits anything
  // before it, and the result is a silent empty reply. Take every text block and join them.
  // The OpenAI shape can also hand back a null content with the words somewhere else.
  const text = a.adapter === 'anthropic'
    ? (Array.isArray(j?.content) ? j.content : [])
        .filter((b: any) => b && (b.type === 'text' || typeof b.text === 'string'))
        .map((b: any) => b.text ?? '').join('')
    : (j?.choices?.[0]?.message?.content
       ?? j?.choices?.[0]?.message?.reasoning_content
       ?? j?.choices?.[0]?.text
       ?? '');

  // An empty reply is a failure, and until now it was a silent one: the function reported
  // success with nothing in it and the console said "not valid JSON", which is true of ""
  // and tells nobody anything. Say what actually came back instead.
  if (!String(text).trim()) {
    const why = j?.stop_reason ?? j?.choices?.[0]?.finish_reason ?? 'no reason given';
    const shape = a.adapter === 'anthropic'
      ? 'content blocks: ' + (Array.isArray(j?.content)
          ? (j.content.map((b: any) => b?.type ?? '?').join(', ') || 'none')
          : typeof j?.content)
      : 'choices: ' + (Array.isArray(j?.choices) ? j.choices.length : typeof j?.choices);
    throw Object.assign(
      new Error('the model returned no text (' + shape + ', stop reason: ' + why + ')'),
      { status: 502, said: 'The model answered with no text at all. Stop reason: ' + why
        + '. If that is "max_tokens", raise the limit; if the batch was large, lower the words per request.' },
    );
  }

  // Thinking is inside the output count, which is the point of keeping it: it is paid for and
  // never seen, so what a card costs could only be guessed at from the length of the reply.
  const n = (...xs: unknown[]) => {
    const got = xs.filter((x): x is number => typeof x === 'number');
    return got.length ? got.reduce((x, y) => x + y, 0) : null;
  };
  const u = j?.usage;
  const spent: Spent = a.adapter === 'anthropic'
    ? { tokens_in: n(u?.input_tokens, u?.cache_creation_input_tokens, u?.cache_read_input_tokens), tokens_out: n(u?.output_tokens) }
    : { tokens_in: n(u?.prompt_tokens), tokens_out: n(u?.completion_tokens) };

  return { text: String(text), ms: Date.now() - started, spent };
}

// When a provider refuses a request because of one named parameter — "`temperature` is
// deprecated for this model" — it has told us precisely how to succeed. Dropping that
// parameter and asking once more is unambiguous, because the request is otherwise identical.
// Only ever tried once, and only for a parameter we actually sent. Shared by the words and
// the pictures, so the two cannot drift into treating the same refusal differently.
export function modelCaller(prov: any, apiKey: string, model: string, temperature: number | null, maxTokens: number, effort = '') {
  const dropped: string[] = [];
  // Added up over every request the caller makes, because a long list goes out in several.
  const spent: Spent = { tokens_in: null, tokens_out: null };
  const counted = (r: Awaited<ReturnType<typeof callModel>>) => {
    if (r.spent.tokens_in != null) spent.tokens_in = (spent.tokens_in ?? 0) + r.spent.tokens_in;
    if (r.spent.tokens_out != null) spent.tokens_out = (spent.tokens_out ?? 0) + r.spent.tokens_out;
    return r;
  };
  const callOnce = async (prompt: string, content?: unknown[]) => {
    const args = () => ({
      adapter: prov.adapter, endpoint: prov.endpoint, apiKey,
      model, prompt, temperature, maxTokens, drop: dropped, content, effort,
    });
    try {
      return counted(await callModel(args()));
    } catch (e: any) {
      const said = String(e.said ?? '');
      const blamed = ['temperature', 'max_tokens', 'top_p', 'effort'].find(
        p => said.includes(p) && !dropped.includes(p));
      if (!blamed || !(e.status >= 400 && e.status < 500)) throw e;
      dropped.push(blamed);
      return counted(await callModel(args()));
    }
  };
  return { callOnce, dropped, spent };
}

