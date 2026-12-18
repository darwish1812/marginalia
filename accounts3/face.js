/* A video call with the spoken test: the face, and nothing about the test.
 *
 * Simli draws a face to fit sound it is given and plays the two together. It is given sound the
 * test's voice has already made, so what the face says is the booklet's own line, word for word;
 * an AI that talked for itself is what the spoken test was rebuilt to be rid of.
 *
 * A file of its own because two pages call: the booklet, and the console's test call. Loaded
 * only when a call begins, so a reader who never takes one never fetches it. One call is paid
 * for by the minute until it is hung up, so every way out of a page has to reach hangUp().
 */
import { SimliClient, LogLevel } from 'https://cdn.jsdelivr.net/npm/simli-client@3.2.0/+esm';

const HZ = 16000, BYTES_A_MS = HZ * 2 / 1000;
const JOIN_MS = 15000;          /* a call that has not begun by now is not going to */

/* Hair that stands high pushes the mouth down, and a wide picture ended above it. */
export const placeOf = name => ({Ruby: '45%', Sara: '33%'})[name] || '12%';

/* Simli refuses with a sentence, or with nothing, and not with an Error. Passed on as it came,
   the console told its administrator "That call did not work — undefined" about a bad key. */
const worded = e => typeof e === 'string' ? e : String(e && (e.message || e.reason) || '');

/* `drop` runs once, if the picture goes by itself: the minutes ran out, the line broke. */
export async function joinCall({pass, video, audio, drop}){
  let talking = null, over = false, up = false, why = '';
  const client = new SimliClient(pass, video, audio, null, LogLevel.ERROR);
  const hangUp = ()=>{
    if(over) return; over = true;
    if(talking) talking.end('CUT');
    try{ Promise.resolve(client.stop()).catch(()=>{}); }catch(e){}
  };
  const dropped = ()=>{ if(over) return; const was = up; hangUp(); if(was && drop) drop(); };
  client.on('speaking', ()=>{ if(talking) talking.began(); });
  client.on('silent', ()=>{ if(talking) talking.quiet(); });
  client.on('stop', dropped); client.on('error', e=>{ why = why || worded(e); dropped(); });
  let slow;
  try{
    await Promise.race([client.start(), new Promise((_, no)=>{ slow = setTimeout(()=>no(new Error('the call did not begin')), JOIN_MS); })]);
    if(over) throw new Error('the call was refused');
  }catch(e){ hangUp(); throw new Error(worded(e) || why || 'Simli refused the call'); }
  finally{ clearTimeout(slow); }
  up = true;

  /* A line, in the face's mouth. `sound` is a reader of 24 kHz sound that may still be arriving.
     Resolves when it has been said; rejects if it was cut off or never began, and the caller
     says it without a face. It is over when the face falls silent after the WHOLE of it: a pause
     at a comma is a silence too, and taken for the end it would hand the reader the button on
     the last words. */
  function say(sound){
    if(talking) talking.end('CUT');
    return new Promise((ok, no)=>{
      let from = 0, sent = 0, all = false, held = [], size = 0, guard = null;
      const wait = ms=>{ clearTimeout(guard); guard = setTimeout(()=>mine.end(from ? '' : 'the face said nothing'), ms); };
      const mine = talking = {
        began(){ if(from) return; from = performance.now(); if(all) wait(sent / BYTES_A_MS + 2500); },
        quiet(){ if(all && from && performance.now() - from > sent / BYTES_A_MS - 400) mine.end(''); },
        end(why){ if(talking !== mine) return; talking = null; clearTimeout(guard); why ? no(new Error(why)) : ok(); }};
      /* A third of a second in hand first, or the first piece to come late is a gap in a word. */
      const push = last=>{
        if(!size || (!last && !sent && size < 10000)) return;
        const b = new Uint8Array(size); let o = 0;
        for(const p of held){ b.set(p, o); o += p.length; }
        held = []; size = 0; sent += b.length;
        for(let i = 0; i < b.length; i += 6000) client.sendAudioData(b.subarray(i, i + 6000));
      };
      const thin = thinner();
      wait(20000);
      (async ()=>{
        for(;;){
          const {value, done} = await sound.read();
          if(talking !== mine) return;
          if(done) break;
          const t = thin(value);
          if(t.length){ held.push(t); size += t.length; push(false); }
        }
        push(true); all = true;
        if(!sent) return mine.end('there was nothing to say');
        wait(from ? Math.max(0, from + sent / BYTES_A_MS - performance.now()) + 2500 : 6000);
      })().catch(e=>mine.end(String(e && e.message || e)));
    });
  }
  return {say, hangUp};
}

/* The voice is made at 24 kHz and the face takes 16: every three samples become two. Pieces are
   split wherever the network likes, so what does not make three waits for the next one. */
export function thinner(){
  let left = new Uint8Array(0);
  return piece=>{
    const b = new Uint8Array(left.length + piece.length); b.set(left); b.set(piece, left.length);
    const n = Math.floor(b.length / 6), out = new Uint8Array(n * 4), i = new DataView(b.buffer), o = new DataView(out.buffer);
    left = b.slice(n * 6);
    for(let k = 0; k < n; k++){
      o.setInt16(k * 4, i.getInt16(k * 6, true), true);
      o.setInt16(k * 4 + 2, (i.getInt16(k * 6 + 2, true) + i.getInt16(k * 6 + 4, true)) >> 1, true);
    }
    return out;
  };
}
