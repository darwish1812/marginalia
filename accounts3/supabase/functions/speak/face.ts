// A pass for one video call. Simli draws the face: the booklet sends it the sound of a line the
// voice has already made, and it plays the two back together. The reader's browser talks to Simli
// itself, so it needs something to show at the door; this buys that something with our key, which
// stays here.
//
// Simli charges by the minute for as long as a call is open, so a call ends by itself after ten
// minutes, or two of silence. The booklet hangs up at every way out of a test; these are for the
// one it misses.
export const LONGEST = 600, IDLE = 120;

export function simliBase(endpoint: string): string {
  return String(endpoint || 'https://api.simli.ai').replace(/\/+$/, '');
}

export async function facePass(endpoint: string, key: string, faceId: string, get = fetch): Promise<string> {
  const r = await get(simliBase(endpoint) + '/compose/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-simli-api-key': key },
    body: JSON.stringify({ faceId, handleSilence: true, maxSessionLength: LONGEST, maxIdleTime: IDLE }),
    signal: AbortSignal.timeout(15000),
  });
  const text = await r.text();
  let j: any = {};
  try { j = JSON.parse(text); } catch { /* Simli refuses in plain text */ }
  if (!r.ok || !j?.session_token) {
    const said = typeof j?.detail === 'string' ? j.detail : text;
    throw new Error(`Simli answered ${r.status}${said ? ' — ' + String(said).slice(0, 160) : ''}`);
  }
  return String(j.session_token);
}
