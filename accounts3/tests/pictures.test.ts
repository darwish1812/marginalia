// The gateway's picture lookup, without the network (December 2026). Each case names the
// fault it stands for.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  chooseContent, cleanWords, parsePhrases, parsePicks,
} from '../supabase/functions/enrich/pictures.ts';

const words = [{ w: 'loom', p: 'noun', d: 'A machine for weaving.' }, { w: 'nuance', p: 'noun', d: 'A subtle difference.' }];

// Fault: a whole booklet sent in one request, when the model is shown three images a word.
Deno.test('at most twenty words, each with its word', () => {
  assert(cleanWords(words));
  assertEquals(cleanWords([]), null);
  assertEquals(cleanWords(Array.from({ length: 21 }, (_, i) => ({ w: 'w' + i }))), null);
  assertEquals(cleanWords([{ p: 'noun' }]), null);
});

// Faults: a phrase put on the wrong word when the reply came back in another order; and a
// "phrase" that is not plain words searched for anyway.
Deno.test('phrases land on their own words, and only plain words are searched', () => {
  assertEquals(parsePhrases('[{"w":"loom","q":"hand loom weaving"},{"w":"nuance","q":null}]', words),
    ['hand loom weaving', null]);
  assertEquals(parsePhrases('[{"w":"nuance","q":null},{"w":"loom","q":"hand loom"}]', words), ['hand loom', null]);
  assertEquals(parsePhrases('```json\n[{"w":"loom","q":"<img src=x>"},{"w":"nuance","q":"x"}]\n```', words), [null, 'x']);
  assertEquals(parsePhrases('no json here', words), [null, null]);
});

// Faults: an address from anywhere but Commons' own file hosts fetched by this gateway, now that
// the addresses come from a browser; Commons' own thumbnail host refused (every result was on it);
// more than three shown to the model, and paid for; and the size Commons chose kept, 960px at up
// to half a megabyte, where the card wants 500 and the model 250.
Deno.test('only Commons files are candidates, whatever the booklet sends', () => {
  const at = (i: number, src: string) => ({ src, by: '<b>Jane</b> Doe', lic: 'CC BY 4.0', page: `https://commons.wikimedia.org/wiki/File:X${i}.jpg` });
  const [w] = cleanWords([{ w: 'loom', found: [
    at(1, 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/aa/A.jpg/960px-A.jpg'),
    at(2, 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/B.jpg/960px-B.jpg?utm_source=x'),
    at(3, 'https://evil.example/wikipedia/commons/640px-Z.jpg'),
    at(4, 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ac/C.jpg/500px-C.jpg'),
  ] }])!;
  const c = w.found!;
  assertEquals(c.map((x) => x.page.slice(-6)), ['X1.jpg', 'X2.jpg']);
  assertEquals(c[0].by, 'Jane Doe');
  assertEquals(c[0].src, 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/aa/A.jpg/500px-A.jpg');
  assertEquals(c[0].look, 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/aa/A.jpg/250px-A.jpg');
  assertEquals(c[1].src, 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/B.jpg/500px-B.jpg', 'the tracking query was kept');
  for (const src of ['http://169.254.169.254/', 'https://upload.wikimedia.org.evil.example/wikipedia/commons/a.jpg', 'https://evil.example/?https://upload.wikimedia.org/wikipedia/commons/a.jpg', '', null]) {
    assertEquals(cleanWords([{ w: 'loom', found: [at(1, src as string)] }])![0].found, [], String(src));
  }
  assertEquals(cleanWords([{ w: 'loom', found: [null, 'x', 3] }])![0].found, []);
  assertEquals('found' in cleanWords([{ w: 'loom' }])![0], false, 'a word not searched for yet is not one with nothing found');
});

// Faults: a pick past the images shown taken as a picture; "none" taken as the first.
Deno.test('a pick is one of the images shown, or none', () => {
  assertEquals(parsePicks('[{"w":"loom","pick":2},{"w":"nuance","pick":null}]', words, [3, 0]), [1, null]);
  assertEquals(parsePicks('[{"w":"loom","pick":4},{"w":"nuance","pick":1}]', words, [3, 0]), [null, null]);
  assertEquals(parsePicks('[{"w":"loom","pick":0}]', words, [3, 3]), [null, null]);
});

// Fault: the images sent in one provider's shape to the other, which refuses the request.
Deno.test('images go in the shape the provider reads', () => {
  const img = [[{ data: 'AAA', type: 'image/jpeg' }]];
  const a = chooseContent('anthropic', [words[0]], img);
  const o = chooseContent('openai', [words[0]], img);
  assertEquals(a.at(-1), { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAA' } });
  assertEquals(o.at(-1), { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAA' } });
  assert(a[0].text.includes('none'), 'the model is not told it may choose none');
});
