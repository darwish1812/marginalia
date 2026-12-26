// The word already here that a new one could be mistaken for by ear, the gateway's half, without
// the network (December 2026). Each case names the fault it stands for.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { PHONES, SAID } from '../supabase/functions/enrich/pronounce.ts';
import { alike, MAYBE, oneWord, parseSounds, said, soundPairs, soundPrompt, SURE } from '../supabase/functions/enrich/sounds.ts';

const HELD = [{ name: 'A', words: ['nuance', 'incense', 'severe', 'inherent', 'tavern', 'transpired', 'ride out'] }, { name: 'B', words: ['alms', 'quarrel'] }];

// Faults: a word in the file not found, at its ends above all, where a search by halves goes
// wrong; and one that is not there looked for without end, or answered with its neighbour.
Deno.test('every word in the dictionary is found, and no other', () => {
  const rows = SAID.trim().split('\n');
  assert(rows.length > 100000);
  for (const l of [...rows.filter((_, k) => k % 97 === 0), rows[0], rows[rows.length - 1]]) {
    const [w, codes] = l.split(' ');
    assertEquals(said(w).join(','), codes);
  }
  assertEquals(said('Nuance'), said('nuance'));
  for (const w of ['', 'a a', 'whinge', 'aaaaaaaa', 'zzzzzzzz', '-', 'ride out', 'nuance\nx', 'épée']) assertEquals(said(w), []);
  assertEquals(PHONES.length, 40);
});

// Faults: the letters compared and not the sounds; and a pair scored one way round only.
Deno.test('words are as alike as they sound', () => {
  const n = (a: string, b: string) => alike(said(a), said(b));
  assertEquals(n('knight', 'night'), 1);
  assert(n('persevere', 'severe') > 0.7);
  assert(n('cough', 'bough') < n('cough', 'coffee'));
  assertEquals(n('nuance', 'nuisance'), n('nuisance', 'nuance'));
});

// Faults: two forms of one word offered as a mix-up; more than two asked about for one word; the
// second likeliest before the first; and a question asked where there is nothing to ask.
Deno.test('only the likeliest are asked about, and never the same word', () => {
  assertEquals(soundPairs(['nuisance'], HELD), [{ w: 'nuisance', to: 'nuance' }, { w: 'nuisance', to: 'incense' }]);
  assertEquals(soundPairs(['transpire', 'contemplate', 'whinge'], HELD), []);
  assert(oneWord('desolate', 'desolation') && !oneWord('desertion', 'desecration'));
  const crowd = ['assertion', 'desecration', 'exertion'];
  for (const w of crowd) assertEquals(soundPairs(['desertion'], [{ name: 'A', words: [w] }]).length, 1, w);
  assertEquals(soundPairs(['desertion'], [{ name: 'A', words: crowd }]).length, 2);
});

Deno.test('the question lists the pairs by number', () => {
  const p = soundPrompt([{ w: 'nuisance', to: 'nuance' }, { w: 'persevere', to: 'severe' }]);
  assertStringIncludes(p, '\n1. nuisance / nuance\n2. persevere / severe\n');
  assertStringIncludes(p, 'array of 2 objects');
});

// Faults: a doubtful pair linked without asking; one under the line offered; two for one word; a
// number that is no pair; and a reply that is no answer taken for "none is alike".
Deno.test('sure enough is linked, less is offered, and the rest is not said', () => {
  const pairs = [['nuisance', 'nuance'], ['nuisance', 'incense'], ['populace', 'opulence'], ['insolent', 'inherent']].map(([w, to]) => ({ w, to }));
  const say = (...s: number[]) => parseSounds(JSON.stringify(s.map((s, k) => ({ n: k + 1, s }))), pairs);
  assertEquals(say(SURE, 90, MAYBE, MAYBE - 1), [{ w: 'nuisance', to: 'incense', sure: true }, { w: 'populace', to: 'opulence', sure: false }]);
  assertEquals(say(SURE - 1, 10, 0, 0), [{ w: 'nuisance', to: 'nuance', sure: false }]);
  assertEquals(parseSounds('[{"n":9,"s":99}]', pairs), []);
  assertEquals(parseSounds('None of them.', pairs), null);
  assertEquals(parseSounds('[{"n":1}]', pairs), null);
});
