// The instructions with the drawing left out (December 2026).
//
// Drawings can be turned off in the console. The rules for "s" and "q" are taken out, and both
// in the Schema line, rather than the drawing being thrown away on arrival: drawing is most of
// what the model reads and most of what it writes, so only not asking saves the wait and the
// money. Photographs are asked for separately (pictures.ts) and are not touched.
//
// Instructions the owner has reworded may not have those marks, so whatever still asks is
// answered by a last line. The booklet has the same function, for Copy prompt; a test holds
// the two together.
export function withoutDrawings(t: string): string {
  const from = t.search(/^\d+\. "s" = /m), to = from < 0 ? -1 : t.indexOf('\n\nSchema:', from);
  const cut = to < 0 ? t : (t.slice(0, from).trimEnd() + t.slice(to)).replace(', "s":…, "q":…', '');
  return /"[sq]"/.test(cut) ? cut + '\n\nNo drawings this time, whatever is said above: leave "s" and "q" out of every object.' : cut;
}

// One drawing, for one meaning of a word (January 2027). A word switched to its other meaning kept
// the picture of the one it left: a stick being cut, beside "to reduce something bit by bit". The
// rule for "s" is taken from the instructions themselves, so a drawing asked for alone is drawn
// as the others are, and a rule reworded in the console is followed here as well. The word itself is
// not sent: told "whittle", the model drew a knife on wood for the meaning of reducing. Null where
// drawings are off or the rule cannot be found: the booklet then looks for a photograph.
export function drawPrompt(t: string, x: { p: string; d: string }): string | null {
  const from = t.search(/^\d+\. "s" = /m);
  if (from < 0) return null;
  const rest = t.slice(from), to = rest.search(/\n\d+\. "q" = |\n\nSchema:/);
  if (to < 0) return null;
  return `Draw the picture for one word in a vocabulary booklet. You are given its meaning and not the word, because the word has another meaning that must not be drawn.

Meaning${x.p ? ` (${x.p})` : ''}: ${x.d}

${rest.slice(0, to).replace(/^\d+\. /, '')}

Return only a raw JSON object: {"s":…}
Straight quotes only, valid JSON, nothing before or after the object.`;
}

// The drawing; null where the model says the word is for a photograph. Anything else is no answer.
// Whether it is a drawing the booklet would take is the booklet's to judge, as it is for the rest.
export function parseDrawing(text: string): { s: string | null } | null {
  const t = String(text || ''), i = t.indexOf('{'), j = t.lastIndexOf('}');
  let r: any = null;
  try { r = JSON.parse(t.slice(i, j + 1)); } catch (_) { return null; }
  if (r?.s === null) return { s: null };
  return typeof r?.s === 'string' && /^\s*<svg[\s>]/i.test(r.s) && r.s.length <= 20000 ? { s: r.s } : null;
}

// On unless it was turned off: before drawings.sql has run there is no answer to read.
export const drawingsOn = (cfg: any) => cfg?.drawings !== false;
