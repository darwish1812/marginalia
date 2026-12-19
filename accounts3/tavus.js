/* Tavus, spoken to as if it were Anam: the few calls and events anam.js uses, and nothing else. So
 * the place, the marks and the end of a call are kept by the same code whichever runs it.
 *
 * Where the two differ, as the first real call showed. Tavus sends the whole of what the examiner is
 * going to say as they begin, then the same words again as they are spoken; Anam sends pieces. An
 * answer with a breath in it comes again from its beginning, longer. Everything of the examiner's is
 * sent twice, once under an old name. And a message of ours may come back as if the learner had said it.
 *
 * The call is a room of Daily's, which Tavus puts its person in. Leaving it ends the call: the
 * gateway asks for that (speak/tavus.ts), because only it has the key to end one with.
 */
import Daily from 'https://esm.sh/@daily-co/daily-js@0.96.0';

export const AnamEvent = {SESSION_READY: 'ready', VIDEO_PLAY_STARTED: 'video', AUDIO_STREAM_STARTED: 'audio', MESSAGE_STREAM_EVENT_RECEIVED: 'message',
  USER_SPEECH_STARTED: 'user on', USER_SPEECH_ENDED: 'user off', CONNECTION_CLOSED: 'closed'};
const E = AnamEvent;
const WITH_IT = 150;            /* a mark is sent a moment before the words that go with it */

export function createClient(pass, {disableInputAudio} = {}){
  const on = {}, tools = {}, ran = new Set();
  let turns = 0, hers = null, yours = null, call = null, gone = false, sync = null;
  const fire = (e, ...x)=>{ if(!gone) (on[e] || []).forEach(f=>f(...x)); };
  const send = (type, properties)=>{
    if(call && !gone) call.sendAppMessage({message_type: 'conversation', event_type: 'conversation.' + type, conversation_id: pass.id, properties}, '*');
  };
  const closed = why => fire(E.CONNECTION_CLOSED, 'closed', why);

  const words = s => String(s || '').replace(/<[^>]*(?:>|$)/g, '');       /* its tags for feelings are not words */
  const message = (role, id, content, endOfSpeech)=> fire(E.MESSAGE_STREAM_EVENT_RECEIVED, {role, id, content, endOfSpeech});
  /* The turn ends when the sound does, not when the words are known: the card would otherwise change
     while they are still reacting to the last one. */
  function theirs(text, end, cut){
    if(hers && hers.done && hers.text.startsWith(text)) return;
    if(!hers || hers.done) hers = {id: 'p' + ++turns, text: '', done: false};
    if(text.length > hers.text.length){ message('persona', hers.id, text.slice(hers.text.length), false); hers.text = text; }
    if(!end) return;
    if(!cut) yours = null;
    hers.done = true; message('persona', hers.id, '', true);
  }
  function learner(text){
    if(!text || text.startsWith('[APP]')) return;
    if(!yours || !text.startsWith(yours.text)) yours = {id: 'u' + ++turns, text: ''};
    if(text === yours.text) return;
    message('user', yours.id, text.slice(yours.text.length), true); yours.text = text;
  }
  async function run(p){
    if(!p.tool_call_id || ran.has(p.tool_call_id) || !tools[p.name]) return;
    ran.add(p.tool_call_id);
    /* Answered at once, the booklet had not yet heard them react, told them to, and they said
       "That is exactly right" twice over. */
    await new Promise(r=>setTimeout(r, WITH_IT));
    if(gone) return;
    let a = p.arguments;
    try{ if(typeof a === 'string') a = JSON.parse(a || '{}'); }catch(e){ a = {}; }
    const output = await tools[p.name].onStart({toolName: p.name, arguments: a || {}});
    send('tool_result', {tool_call_id: p.tool_call_id, output, status: 'success'});
  }
  function event(m){
    if(!m || m.message_type !== 'conversation') return;
    const p = m.properties || {}, user = p.role === 'user', type = String(m.event_type).replace('conversation.', '');
    if(p.role === 'replica') return;
    if(type === 'utterance.streaming'){ if(!user) theirs(words(p.speech), p.final, p.is_interrupted); }
    else if(type === 'utterance'){ if(user) learner(words(p.speech).trim()); else theirs(words(p.speech), false); }
    else if(type === 'started_speaking'){ if(user) fire(E.USER_SPEECH_STARTED); else if(hers && hers.done) hers = null; }
    /* the greeting is begun before we are in the room, and its words are never sent as spoken */
    else if(type === 'stopped_speaking'){ if(user) fire(E.USER_SPEECH_ENDED); else if(hers && !hers.done) theirs(hers.text, true, false); }
    else if(type === 'tool_call') run(p);
  }

  return {
    addListener(e, f){ (on[e] = on[e] || []).push(f); },
    registerToolCallHandler(name, h){ tools[name] = h; },
    interruptPersona(){ send('interrupt', {}); },
    sendUserMessage(text){ send('respond', {text}); },
    async streamToVideoElement(elId, mic){
      const el = document.getElementById(elId), stream = new MediaStream(), track = !disableInputAudio && mic && mic.getAudioTracks()[0];
      call = Daily.createCallObject({audioSource: track || false, videoSource: false, subscribeToTracksAutomatically: true});
      call.on('app-message', e=>event(e.data));
      call.on('track-started', ({participant, track: t})=>{
        if(gone || !participant || participant.local) return;
        stream.addTrack(t); el.srcObject = stream;
        if(t.kind === 'audio') fire(E.AUDIO_STREAM_STARTED, new MediaStream([t]));
        else el.addEventListener('playing', ()=>fire(E.VIDEO_PLAY_STARTED), {once: true});
        el.play().catch(()=>{});
      });
      call.on('participant-left', ({participant: p})=>{ if(p && !p.local) closed('Tavus left the call.'); });
      call.on('left-meeting', ()=>closed('The call was closed.'));
      call.on('error', e=>closed(e && e.errorMsg || 'The connection failed.'));
      await call.join({url: pass.url, token: pass.token});
      if(gone) return;
      /* Muting is done on the microphone's own track, and Daily may be sending a copy of it. */
      let open = true;
      sync = setInterval(()=>{ if(track && call && track.enabled !== open){ open = track.enabled; call.setLocalAudio(open); } }, 120);
      fire(E.SESSION_READY);
    },
    async stopStreaming(){
      if(gone) return; gone = true; clearInterval(sync);
      const c = call; call = null;
      if(c){ await c.leave().catch(()=>{}); await c.destroy().catch(()=>{}); }
    }
  };
}
