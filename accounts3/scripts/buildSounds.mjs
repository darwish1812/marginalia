/* Writes supabase/functions/enrich/pronounce.ts from the CMU Pronouncing Dictionary, which is
 * https://raw.githubusercontent.com/cmusphinx/cmudict/master/cmudict.dict
 *
 *   node scripts/buildSounds.mjs path/to/cmudict.dict
 *
 * One letter a sound, sorted, in one string: 3.6 MB becomes about 2, and a word is found by
 * halving it, so nothing is unpacked when the gateway starts. Stress is left out, but for the
 * weak vowel ("AH0"), which is a sound of its own to whoever is comparing. Names with an
 * apostrophe, a full stop or a digit are left out: the booklet has none. */
import { readFileSync, writeFileSync } from 'node:fs';
const PHONES = 'aa ae ah ao aw ax ay b ch d dh eh er ey f g hh ih iy jh k l m n ng ow oy p r s sh t th uh uw v w y z zh'.split(' ');
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmn';
const licence = readFileSync(new URL('./cmudict-licence.txt', import.meta.url), 'utf8').replaceAll('\r\n', '\n').trim();
const by = new Map();
for (const line of readFileSync(process.argv[2], 'utf8').split('\n')) {
  const [head, ...ps] = line.split('#')[0].trim().split(/\s+/);
  const w = (head || '').replace(/\(\d+\)$/, '');
  if (!/^[a-z-]+$/.test(w)) continue;
  const code = ps.map(p => ABC[PHONES.indexOf(p === 'AH0' ? 'ax' : p.replace(/\d/, '').toLowerCase())]).join('');
  if (!code || code.includes('undefined')) throw new Error('a sound that is not known: ' + line);
  by.set(w, [...new Set([...(by.get(w) || []), code])]);
}
/* sorted by code unit, as the search compares */
const rows = [...by].sort(([a], [b]) => a < b ? -1 : 1).map(([w, c]) => w + ' ' + c.join(','));
writeFileSync(new URL('../supabase/functions/enrich/pronounce.ts', import.meta.url),
  `// Written by scripts/buildSounds.mjs. Do not edit.\n//\n// How ${rows.length} English words are said, from the CMU Pronouncing Dictionary:\n//\n`
  + licence.split('\n').map(l => ('// ' + l).trimEnd()).join('\n')
  + `\n\nexport const PHONES = '${PHONES.join(' ')}'.split(' ');\nexport const ABC = '${ABC}';\nexport const SAID = \`\n${rows.join('\n')}\n\`;\n`);
console.log(rows.length, 'words');
