// The instructions with the drawing left out (December 2026). Each case names the fault it stands for.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { drawingsOn, withoutDrawings } from '../supabase/functions/enrich/drawings.ts';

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
