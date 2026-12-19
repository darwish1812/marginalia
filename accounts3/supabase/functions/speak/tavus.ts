// A video call run by Tavus: the same examiner as Anam's (anam.ts), held by another company. The
// instructions, the two tools and the notes are the same ones; what differs is how Tavus wants to
// be given them, and that is all there is here.
//
// Anam is told everything with each call. Tavus keeps the instructions and the tools in the
// account, as a character, and a call only names it. So the character is looked for by a name with
// a mark of its contents in it, and made when there is none. Nothing has to be remembered on our
// side, a new key finds an empty account and fills it, and a change to the instructions makes a new
// character by itself. The one it replaces stays in the account, where it costs nothing.
import type { Manner } from '../_shared/company.ts';
import { TAVUS_FACES } from '../_shared/tavus.ts';
import { brief, opening, TOOLS } from './anam.ts';

// Its own feeling for tone takes the place of Anam's tags, which it would read out.
const MOOD = 'Let what you feel show in your voice and your face: pleased when they are right, curious when their answer is an odd one, gentle when they are wrong. Never write tags or stage directions.';
const LAYERS = {
  llm: { model: 'tavus-gemma' },      // theirs to recommend: quick, and it calls a tool as it speaks
  conversational_flow: { turn_detection_model: 'sparrow-2', turn_taking_patience: 'medium', idle_engagement: 'patient' },
};
// What it says in the same breath as the call is its own, and it goes on with what we answer.
const tools = TOOLS.map(({ name, description, parameters }) => ({
  name, description, parameters, delivery: { app_message: true }, origin: 'llm', on_call: 'passthrough', on_resolve: 'generate_response',
}));

// The examiner has no name here, because the eight faces share a character. It is given with the call.
export const character = (manner: Manner) => ({ system_prompt: brief(null, manner, MOOD), layers: LAYERS, tools });
export async function characterName(manner: Manner): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(character(manner))));
  return `Marginalia ${manner} ` + [...new Uint8Array(h)].slice(0, 5).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function tavusPass(
  endpoint: string, key: string,
  who: { name: string; manner: Manner; seconds: number; notes: string[] }, get = fetch,
): Promise<{ id: string; url: string; token: string }> {
  const ask = async (method: string, path: string, body?: unknown) => {
    const r = await get(String(endpoint || 'https://tavusapi.com').replace(/\/+$/, '') + path, {
      method, headers: { 'Content-Type': 'application/json', 'x-api-key': key },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
    if (r.status === 304) return {};      // told again what it already had
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) {
      const said = j?.message || j?.error;
      throw new Error(`Tavus answered ${r.status}${typeof said === 'string' && said ? ' — ' + said.slice(0, 160) : ''}`);
    }
    return j;
  };

  const name = await characterName(who.manner), c = character(who.manner);
  let pal = ((await ask('GET', '/v2/pals?pal_type=user&limit=100')).data || []).find((p: any) => p.pal_name === name)?.pal_id;
  if (!pal) {
    // A tool's name is the account's, not the character's: one already there is brought up to date.
    const there = (await ask('GET', '/v2/tools?limit=100')).data || [];
    const ids = await Promise.all(c.tools.map(async (t) => {
      const { origin: _, ...now } = t, old = there.find((x: any) => x.name === t.name)?.tool_id;
      if (!old) return (await ask('POST', '/v2/tools', t)).tool_id;
      await ask('PATCH', '/v2/tools/' + old, now);
      return old;
    }));
    // Without its name until it has its tools: found half made by the next call, it could be given
    // no mark, and every word of that call would be lost.
    pal = (await ask('POST', '/v2/pals', {
      pal_name: 'Marginalia, being made', system_prompt: c.system_prompt, layers: c.layers, pipeline_mode: 'full',
      default_face_id: TAVUS_FACES[who.name], languages: ['en'], dynamic_greeting: true,
    })).pal_id;
    if (!pal) throw new Error('Tavus made no character');
    await ask('POST', `/v2/pals/${pal}/tools`, { tool_ids: ids });
    await ask('PATCH', '/v2/pals/' + pal, [{ op: 'replace', path: '/pal_name', value: name }]);
  }
  const call = await ask('POST', '/v2/conversations', {
    pal_id: pal, face_id: TAVUS_FACES[who.name], conversation_name: 'Marginalia', dynamic_greeting: true,
    // Only who holds this pass, and nobody beside them.
    require_auth: true, max_participants: 2,
    conversational_context: `# Now\nYour name is ${who.name}.\n${opening(who.notes)}`,
    // Our own clock ends it first, with a goodbye; this is for the page that died. Five seconds
    // after the reader leaves it is over, and nobody goes on paying for an empty room.
    properties: { max_call_duration: who.seconds + 12, participant_left_timeout: 5, participant_absent_timeout: 60, enable_recording: false, languages: ['en'] },
  });
  if (!call.conversation_url || !call.meeting_token) throw new Error('Tavus gave no way into the call');
  return { id: String(call.conversation_id), url: String(call.conversation_url), token: String(call.meeting_token) };
}
