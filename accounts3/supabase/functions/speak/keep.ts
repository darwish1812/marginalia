// Remembering a lookup for a short while, between one tap and the next.
//
// Why this exists: measured from the console on 2026-12-09, every word a reader tapped spent
// about 0.9 s in the gateway fetching the voice's key — three database lookups in a row, at
// about 0.3 s each — and another 0.3 s on the settings, before OpenAI was asked anything.
// Neither changes from one tap to the next. A warm gateway keeps them for a minute.
//
// What it costs: a change made in the console reaches readers up to a minute late — a new
// key, a voice switched off. The console's own test always reads afresh (see index.ts).
// A gateway that has gone cold starts with nothing kept, so the first tap after a quiet
// spell pays the full lookup either way.
//
// Kept apart from index.ts so it can be tested without a database.

export function keepFor<T>(
  ms: number,
  load: () => Promise<T>,
  // Whether an answer is worth keeping. A refusal — no key yet, no provider — is not: the
  // administrator fixing it in the console should not then wait a minute to see it work.
  worth: (v: T) => boolean = () => true,
  now: () => number = Date.now,
) {
  let kept: { at: number; v: Promise<T> } | null = null;
  const get = (): Promise<T> => {
    if (kept && now() - kept.at < ms) return kept.v;
    const at = now();
    // The promise is kept, not its answer, so taps that arrive together share one lookup.
    const v = load();
    kept = { at, v };
    v.then((x) => { if (!worth(x) && kept?.v === v) kept = null; },
           () => { if (kept?.v === v) kept = null; });
    return v;
  };
  get.forget = () => { kept = null; };
  return get;
}
