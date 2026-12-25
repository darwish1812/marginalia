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

// On unless it was turned off: before drawings.sql has run there is no answer to read.
export const drawingsOn = (cfg: any) => cfg?.drawings !== false;
