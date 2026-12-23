// Who the spoken test is: its manner, and on a video call its face. Shared, because enrich saves
// the choice and tells the booklet about it, and speak acts on it; two lists would drift.

export const MANNERS = ['warm', 'playful', 'strict'] as const;
export type Manner = typeof MANNERS[number];
// Before video-call.sql has run there is no column, and a test still needs a manner.
export const mannerOf = (cfg: any): Manner =>
  (MANNERS as readonly string[]).includes(cfg?.aloud_manner) ? cfg.aloud_manner : 'warm';

// How many words a spoken test asks (aloud-words.sql), and a Simli call with it. Eight before the
// column is there, which is what it was when it was fixed in the booklet. At most twelve: past
// that the squares at the top of a test are too narrow to tell apart on a small phone.
export const ALOUD_WORDS_MOST = 12;
export const hasAloudWords = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= ALOUD_WORDS_MOST;
export const aloudWordsOf = (cfg: any): number => (hasAloudWords(cfg?.aloud_words) ? cfg.aloud_words : 8);

// The eight faces chosen for the test, out of some thirty Simli lends. A face is asked for by
// name and looked up here: an id taken from a request would let anyone signed in call any face
// Simli has on our key.
export const FACES: Record<string, string> = {
  Anna: '14c60d62-6ebf-424d-b626-1f4f91c33b04',
  Sara: 'f735e62c-dce7-4c0b-8e85-1c7e21774c45',
  Mei: '084479bf-de7c-4df0-8d9c-5484193ecd27',
  Zahra: 'a6d08e06-038a-4b32-84ae-b02e0f0f1140',
  Ruby: '8ef039c1-06d7-4ea7-b01c-6b620c755a92',
  Lukas: 'a36d66df-a23d-4569-996b-d0e990019857',
  Hank: '9fcd5739-bf66-49a5-b525-d02d7f0bc2fc',
  Ethan: '20cfe7d7-cfd7-43ee-9301-72a7c7056eaf',
};
export const hasFace = (name: unknown): name is string =>
  typeof name === 'string' && Object.hasOwn(FACES, name);
export const faceOf = (cfg: any): string => (hasFace(cfg?.video_face) ? cfg.video_face : 'Anna');

// Who runs the call: the booklet, with Simli's face and OpenAI's voice, or a person of Anam's
// (_shared/anam.ts) or of Tavus's (_shared/tavus.ts). Before anam-call.sql there is no column, and
// it is the booklet.
export const VIDEO_BY = ['booklet', 'anam', 'tavus'] as const;
export type VideoBy = typeof VIDEO_BY[number];
export const videoBy = (cfg: any): VideoBy => ((VIDEO_BY as readonly string[]).includes(cfg?.video_by) ? cfg.video_by : 'booklet');
// Each has its own provider, and its own mark that one call has worked.
export const CALL_FROM: Record<VideoBy, { adapter: string; tested: string; key: string }> = {
  booklet: { adapter: 'simli', tested: 'video_tested_at', key: 'a Simli key' },
  anam: { adapter: 'anam', tested: 'anam_tested_at', key: 'an Anam key' },
  tavus: { adapter: 'tavus', tested: 'tavus_tested_at', key: 'a Tavus key' },
};
// Nothing limits the minutes yet, so these are for the administrator alone. The booklet's call could
// be opened to everyone before they were added; a company added later waits, like them, until
// somebody says otherwise.
const adminOnly = (by: VideoBy) => by !== 'booklet';

// Off, only the administrator, or everyone.
export const VIDEO_FOR = ['off', 'me', 'all'] as const;
// Whether this person is offered the call. It needs a call that has worked once, for the reason
// the voice and the words do: turned on untested, every reader is the test. Each way of running
// it has its own such call, because one working says nothing about the others. And Anam's
// and Tavus's are for the administrator alone, whatever the row says, until minutes are limited.
export const videoFor = (cfg: any, admin: boolean): boolean => {
  const by = videoBy(cfg);
  if (!cfg?.[CALL_FROM[by].tested]) return false;
  return cfg.video_for === 'all' ? admin || !adminOnly(by) : cfg.video_for === 'me' && admin;
};

// What a change to who runs the call, or who may make one, comes to: refused, or allowed with a
// key still to be looked for, and perhaps with fewer people let in. Asked of the settings as they
// will be, because the two can change in one request or in two.
export function videoChange(cfg: any, patch: Record<string, unknown>):
  { refuse: { error: string; message: string } } | { key: VideoBy | null; onlyMe: boolean } {
  const next: any = { ...cfg, ...patch }, by = videoBy(next), live = (next.video_for ?? 'off') !== 'off';
  if (!patch.video_by && !live) return { key: null, onlyMe: false };
  // A video call is the spoken test with a face on it, and untested, every reader is the test.
  if (!next[CALL_FROM[by].tested]) {
    return { refuse: { error: 'untested', message: 'Make one call first. Turned on untested, every reader is the test.' } };
  }
  // Asked for, Everyone is refused where only the administrator may call; choosing such a company
  // while calls were for everyone keeps the administrator's own.
  const everyone = adminOnly(by) && next.video_for === 'all';
  if (everyone && patch.video_for) return { refuse: { error: 'unlimited', message: 'Everyone waits for a limit on minutes.' } };
  return { key: by, onlyMe: everyone };
}
