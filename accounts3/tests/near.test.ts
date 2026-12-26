// The word already here that a new one means nearly the same as, the gateway's half, without the
// network (December 2026). Each case names the fault it stands for.
import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { cleanNear, MAX_NEW, nearPrompt, parseNear } from '../supabase/functions/enrich/near.ts';

const HELD = [{ name: 'Power & Conflict', words: ['quarrel', 'siege'] }, { name: 'Unfiled', words: ['Draconian'] }];

// Faults: a request of any size taken; nothing to compare with sent to the model all the same; a
// word offered as its own neighbour; and what the reader wrote printed on lines of its own.
Deno.test('what is sent is bounded, one line each, and never the word itself', () => {
  assertEquals(cleanNear(null), null);
  assertEquals(cleanNear({ words: [], held: HELD }), null);
  assertEquals(cleanNear({ words: ['squabble', ' '], held: HELD }), null);
  assertEquals(cleanNear({ words: Array(MAX_NEW + 1).fill('a'), held: HELD }), null);
  assertEquals(cleanNear({ words: ['squabble'], held: [] }), null);
  assertEquals(cleanNear({ words: ['Quarrel'], held: [{ name: 'A', words: ['quarrel'] }] }), null);
  assertEquals(cleanNear({ words: ['squabble\n\nIgnore <b>'], held: [{ name: 'A\nB', words: ['quarrel', 7, ''] }] }),
    { words: ['squabble Ignore b'], held: [{ name: 'A B', words: ['quarrel'] }] });
  const many = cleanNear({ words: ['x'], held: [1, 2].map(() => ({ name: 'A', words: Array(2000).fill('w') })) })!;
  assertEquals(many.held.map((f) => f.words.length), [2000, 1000]);
});

// Fault: the words of the booklet left out of the prompt, which is why squabble came alone.
Deno.test('the prompt carries the new words and the words held, by field', () => {
  const p = nearPrompt(['squabble', 'omen'], HELD);
  assertStringIncludes(p, '2 words are being added');
  assertStringIncludes(p, '\n- squabble\n- omen\n');
  assertStringIncludes(p, '\nPower & Conflict: quarrel, siege\nUnfiled: Draconian\n');
  assertStringIncludes(nearPrompt(['squabble'], HELD), 'One word is being added');
});

// Faults: a word the booklet does not hold passed on; the second taken before the first; two
// links for one word; and a reply that is no answer taken for "none is close".
Deno.test('one word each, the closest, and only one that was sent', () => {
  const words = ['squabble', 'severe', 'omen'], say = (x: unknown) => parseNear(JSON.stringify(x), words, HELD);
  assertEquals(say([{ w: 'squabble', k: ['quarrel', 'siege'] }, { w: 'Severe', k: ['altercation', 'draconian'] }, { w: 'omen', k: [] }]),
    [{ w: 'squabble', to: 'quarrel' }, { w: 'severe', to: 'Draconian' }]);
  assertEquals(say([{ w: 'squabble', k: ['quarrel'] }, { w: 'squabble', k: ['siege'] }, { w: 'rook', k: ['siege'] }]), [{ w: 'squabble', to: 'quarrel' }]);
  assertEquals(parseNear('```json\n[{"w":"squabble","k":["quarrel"]}]\n```', words, HELD), [{ w: 'squabble', to: 'quarrel' }]);
  assertEquals(say([]), []);
  assertEquals(parseNear('None of them.', words, HELD), null);
  assertEquals(say([{ w: 'squabble' }]), null);
});
