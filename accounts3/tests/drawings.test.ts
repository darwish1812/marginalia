// The instructions with the drawing left out (December 2026). Each case names the fault it stands for.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { drawingsOn, drawPrompt, parseDrawing, withoutDrawings } from '../supabase/functions/enrich/drawings.ts';

const read = (f: string) => Deno.readTextFileSync(f).replaceAll('\r\n', '\n');
const PAGE = read('index.html');
const kept = (name: string) => PAGE.match(new RegExp('const ' + name + ' = `([^]*?)`;'))![1];
const FULL = kept('DEFAULT_TEMPLATE'), BLANK = kept('DEFAULT_PROPOSE');

// Faults: drawings off and still asked for, which costs the wait and the money and shows nothing;
// and a rule about the word itself lost along with them.
Deno.test('the drawing goes, and everything about the word stays', () => {
  const t = withoutDrawings(FULL);
  assert(!/"s"|"q"|svg|draw/i.test(t), 'something still asks for a drawing');
  for (let n = 1; n <= 9; n++) assertStringIncludes(t, `\n${n}. `);
  assert(!/\n1[01]\. /.test(t));
  assertStringIncludes(t, '{{WORDS}}');
  assertStringIncludes(t, '{{FIELDS}}');
  assert(t.endsWith('Schema: {"w":…, "x":…, "f":…, "p":…, "d":…, "e":…, "a":…, "n":…, "o":…}\nStraight quotes only, valid JSON, nothing before or after the array.'), t.slice(-300));
  assert(t.length < FULL.length / 3, 'most of the instructions were the drawing');
});

// Fault: instructions the owner has reworded, where the marks are not found, go on asking.
Deno.test('reworded instructions are told in a last line', () => {
  for (const t of ['Words: {{WORDS}}\nGive "w", "d" and "s", a small picture.', FULL.replace('Schema:', 'Shape:'), FULL.replace('10. "s" = ', '10. "s" is ')]) {
    const off = withoutDrawings(t);
    assertStringIncludes(off, '{{WORDS}}');
    assert(off.endsWith('leave "s" and "q" out of every object.'), off.slice(-120));
  }
});

// Fault: a blank booklet's instructions, which never asked for a drawing, changed for nothing.
Deno.test('instructions that ask for no drawing are left alone', () => {
  assertEquals(withoutDrawings(BLANK), BLANK);
});

// Fault: Copy prompt and the gateway leaving out different things.
Deno.test('the booklet leaves out what the gateway does', () => {
  const body = (s: string) => s.match(/function withoutDrawings\(t[^{]*(\{[^]*?\n\}\n)/)![1];
  assertEquals(body(PAGE), body(read('supabase/functions/enrich/drawings.ts')));
});

// Faults: drawings gone for everyone because the setting is not in the database yet; and a
// gateway that has the switch and does not read it.
Deno.test('drawings are on until they are turned off, and the gateway asks', () => {
  assertEquals([{}, null, { drawings: true }, { drawings: null }, { drawings: false }].map(drawingsOn), [true, true, true, true, false]);
  const g = read('supabase/functions/enrich/index.ts');
  assertStringIncludes(g, 'const template = drawingsOn(cfg) ? kept : withoutDrawings(kept);');
  assertStringIncludes(g, 'patch.drawings = c.drawings === true;');
  assertStringIncludes(g, 'drawings: drawingsOn(cfg),');
});

// Faults: a drawing asked for by rules of its own, which drift from the ones the rest are drawn by;
// the word's other rules sent with it; and the meaning left out, when it is all that is new. And the
// word sent: told "whittle", the model drew a knife on wood for the meaning of reducing.
Deno.test('one drawing is asked for by the same rule, for the meaning given', () => {
  const p = drawPrompt(FULL, { w: 'whittle', p: 'verb', d: 'To reduce something bit by bit.' } as { p: string; d: string })!;
  const rule = FULL.slice(FULL.indexOf('10. "s" = ') + 4, FULL.indexOf('\n11. "q" = '));
  assert(rule.length > 5000);
  assertStringIncludes(p, rule);
  assertStringIncludes(p, 'Meaning (verb): To reduce something bit by bit.\n');
  assert(!p.includes('whittle'), 'the word was sent');
  assert(!/"[adenoqf]" = |\{\{|Wikimedia/.test(p), 'another rule came with it');
  assertEquals(drawPrompt('Draw something.', { p: '', d: 'b' }), null);
  assertEquals(drawPrompt(withoutDrawings(FULL), { p: '', d: 'b' }), null);
});

// Faults: "no drawing, find a photograph" taken for a failure, and a failure for that.
Deno.test('a drawing, a word for a photograph, and no answer are told apart', () => {
  const s = "<svg viewBox='0 0 600 400'></svg>";
  assertEquals(parseDrawing('```json\n' + JSON.stringify({ s }) + '\n```'), { s });
  assertEquals(parseDrawing('{"s":null}'), { s: null });
  for (const bad of ['', 'Here it is.', '{}', '{"s":"a candle"}', '{"s":7}']) assertEquals(parseDrawing(bad), null, bad);
});
