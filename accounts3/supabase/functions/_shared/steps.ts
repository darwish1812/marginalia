// Who does each step of a job, and with which model (job-steps.sql, December 2026). Shared, because
// enrich saves the choice and tells the booklet what is on, and speak acts on it. The console has
// the same rules in its own words, and tests/steps.test.ts runs both over the same cases.

export type Ability = 'writes' | 'speaks' | 'listens' | 'live';
// `same` is the step an empty one follows.
export const JOBS = {
  translate: { needs: 'writes', same: null },
  speech: { needs: 'speaks', same: null },
  ask: { needs: 'speaks', same: 'speech' },
  hear: { needs: 'listens', same: null },
  judge: { needs: 'writes', same: 'translate' },
  call_ask: { needs: 'live', same: null },
  call_hear: { needs: 'listens', same: 'hear' },
  call_judge: { needs: 'writes', same: 'translate' },
} as const satisfies Record<string, { needs: Ability; same: string | null }>;
export type Job = keyof typeof JOBS;
export const isJob = (j: unknown): j is Job => typeof j === 'string' && Object.hasOwn(JOBS, j);

const hostOf = (u: unknown) => { try { return new URL(String(u)).hostname; } catch { return ''; } };
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

// What a provider can be given. Google does not speak live: Simli's face is moved by a live voice,
// and Google's, tried on 26 December 2026, read out its own instructions once in eight and fell
// silent once.
export function abilities(p: any): Ability[] {
  if (LOCAL.test(hostOf(p?.endpoint))) return ['writes'];
  if (p?.adapter === 'anthropic') return ['writes'];
  if (p?.adapter === 'google') return ['writes', 'speaks', 'listens'];
  if (p?.adapter === 'elevenlabs') return ['speaks'];
  if (p?.adapter !== 'openai') return [];
  if (hostOf(p.endpoint) === 'api.openai.com') return ['writes', 'speaks', 'listens', 'live'];
  if (Array.isArray(p.can)) return (['writes', 'speaks', 'listens'] as Ability[]).filter((a) => p.can.includes(a));
  return p.voice_model ? ['writes', 'speaks'] : ['writes'];
}
// A model on somebody's own computer writes, and only the words, which the console can try by calling
// it from the page. The gateway cannot reach it, so a spoken test given to it could never be marked.
export const canDo = (job: Job, p: any): boolean =>
  abilities(p).includes(JOBS[job].needs) && (job === 'translate' || !LOCAL.test(hostOf(p?.endpoint)));
export const HEARS: Record<string, string> = { openai: 'gpt-transcribe', google: 'gemini-transcribe-1' };
// The model a step uses when none is named: the provider's own, from before steps had one.
export const modelFor = (p: any, needs: Ability): string => String(
  (needs === 'writes' ? p?.model : needs === 'listens' ? HEARS[p?.adapter] : p?.voice_model) ?? '');

export type Step = {
  job: Job; provider: any | null; model: string; voice: string;
  // follows another step, and which one's row it is really in
  same: boolean; from: Job;
  tested: boolean;
  // the words are off, and this step is done by whoever writes them
  off: boolean;
};
export function stepOf(job: Job, caps: any[], providers: any[], cfg: any): Step {
  const row = caps.find((c) => c.job === job), { needs, same } = JOBS[job];
  if (same && !row?.provider_id) {
    const s = stepOf(same as Job, caps, providers, cfg);
    return { ...s, job, same: true, off: same === 'translate' && !caps.find((c) => c.job === 'translate')?.enabled };
  }
  const provider = providers.find((p) => p.id === row?.provider_id) ?? null;
  return {
    job, provider, model: provider ? row.model || modelFor(provider, needs) : '', voice: String(row?.voice ?? ''),
    same: false, from: job, off: false,
    // Two marks are kept where the switches that read them are.
    tested: !!(job === 'speech' ? cfg?.tts_tested_at : job === 'call_ask' ? cfg?.video_tested_at : row?.tested_at),
  };
}
export const ready = (s: Step): boolean => !!(s.provider && s.model && s.tested && !s.off);
export const isRealtimeModel = (m: unknown) => /realtime/i.test(String(m)) && !/whisper|transcribe|translate/i.test(String(m));
