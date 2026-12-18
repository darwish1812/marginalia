// Who the spoken test is: its manner, and on a video call its face. Shared, because enrich saves
// the choice and tells the booklet about it, and speak acts on it; two lists would drift.

export const MANNERS = ['warm', 'playful', 'strict'] as const;
export type Manner = typeof MANNERS[number];
// Before video-call.sql has run there is no column, and a test still needs a manner.
export const mannerOf = (cfg: any): Manner =>
  (MANNERS as readonly string[]).includes(cfg?.aloud_manner) ? cfg.aloud_manner : 'warm';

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

// Off, only the administrator, or everyone.
export const VIDEO_FOR = ['off', 'me', 'all'] as const;
// Whether this person is offered the call. It needs a call that has worked once, for the reason
// the voice and the words do: turned on untested, every reader is the test.
export const videoFor = (cfg: any, admin: boolean): boolean =>
  !!cfg?.video_tested_at && (cfg.video_for === 'all' || (cfg.video_for === 'me' && admin));
