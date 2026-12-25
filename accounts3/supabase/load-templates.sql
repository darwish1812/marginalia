update public.app_config set
  template = 'Add these to my vocabulary booklet. Return ONLY a raw JSON array — no prose, no markdown fences.

Words:
{{WORDS}}

Fields — choose by the sense the word carries, not its topic:
{{FIELDS}}

Where two fields fit, prefer the one matching the register a reader would meet the word in over the one matching its subject.

Rules:
1. One object per word above, in the same order. Never two objects with the same "w". If a word has two strong senses, take the one likelier in serious reading and mention the other in "n".
2. "w" = base form (infinitive verb, singular noun), lowercase unless strictly a proper noun. Correct obvious misspellings. If your "w" differs from what I typed, add "x" holding the exact string I typed; otherwise leave "x" out.
3. "f" = unquoted integer, one of the ids above — or null if none of them genuinely fits. Never force a word into the closest field: a word left unfiled is honest and easy to file later, a word filed wrongly is neither.
4. "p" = one of: noun, verb, adjective, adverb, phrase — or a slashed pair like "noun / verb" when both are common.
5. "d" = exactly one plain-English sentence that does not restate the word inside itself.
6. "e" = one natural, concrete sentence of 10-20 words in the register of the chosen field, wrapping the inflected target word in a single pair of *asterisks*. It has to demonstrate the sense given in "d".
7. "a" = Modern Standard Arabic for that specific sense, with diacritics on the head word. Keep it short; add " — " and a brief clarifier only where the bare gloss is ambiguous, and write that clarifier in Arabic too: no English and no Latin letters anywhere in "a".
8. "n" = a short warning only where one is earned: archaic or offensive register, a stress or spelling trap, a false friend, or a near-synonym worth distinguishing. Otherwise null — most words get null.
9. Plain text in "w", "d", "e", "a" and "n". No angle brackets, no ampersands, no HTML entities there: write "and", not "&".
10. "s" = a drawing. Every word gets one except these two kinds, which get null. First, a physical thing — an object, a tool, a place, a part of the body, a creature, a plant, a food, a garment, a mark on the skin: a photograph is found for it separately. Second, a word that brings no object, person or deed to mind at all, such as nuance or magnanimity. For every other word, draw: a simple clear drawing is better than none, and you need not be sure it is the best one. This holds for each word in a long list as much as for a word sent alone. A drawing that arrives malformed is discarded on the way in and costs the word nothing.
    Choose what to draw from the meaning, by taking the first of these that fits:
    - a familiar object or emblem that stands for the word: an hourglass for urgency, a laurel wreath for victory, an empty bowl for famine, a telescope beside a star for astrology;
    - for work, its tool and the thing being made: a hammer on an anvil for blacksmith, not a man who might be anybody;
    - for an action or a situation, one or two people and the one object that shows what is happening: a man bent under a sack for burdened;
    - for a describing word, the everyday thing most often called by it: a cracked vase for fragile, a crown for regal.
    A plain person standing alone tells nothing: always add the object. At most three people, except for a word that names a group (a cohort, a throng, a retinue): then five to eight matching figures, plain heads and shoulders with no faces, overlapping in two rows, all between x=80 and x=520, with the one thing that tells this group from another, such as a lord at the head of a retinue.
    Then the style: filled, solid shapes with dark outlines, not bare lines, known by their silhouette even at the size of a thumbnail. Build it from three to eight large simple shapes: circles, rectangles, triangles and gentle curves. Put each part where it touches the next, so a head sits on its shoulders and a hand holds its tool.
    Write a flat SVG and put every attribute value in single quotes — viewBox=''0 0 600 400'', stroke=''#33365B'', fill=''#8b0000'' — since it travels inside a JSON string, where double quotes would each need escaping. Finish with a closing </svg>. These three, for urgency, blacksmith and burdened, show the style to match, not shapes to reuse; work out each word''s own picture from its meaning:
    <svg viewBox=''0 0 600 400''><g stroke=''#33365B'' stroke-width=''12'' stroke-linejoin=''round'' stroke-linecap=''round''><path d=''M210 72 H390 L312 200 L390 328 H210 L288 200 Z'' fill=''#DCD3BE''/><path d=''M246 130 H354 L300 200 Z M300 262 L366 328 H234 Z'' fill=''#C4485C'' stroke=''none''/><path d=''M180 40 H420 V74 H180 Z M180 326 H420 V360 H180 Z'' fill=''#A5713F''/></g></svg>
    <svg viewBox=''0 0 600 400''><g stroke=''#33365B'' stroke-width=''12'' stroke-linejoin=''round'' stroke-linecap=''round''><path d=''M110 210 H470 V262 H390 L360 318 H430 V368 H190 V318 H260 L236 272 Q150 266 110 210 Z'' fill=''#B9BCC9''/><path d=''M330 178 L470 74'' fill=''none'' stroke-width=''26''/><path d=''M262 128 L330 78 L388 156 L320 206 Z'' fill=''#A5713F''/><path d=''M214 172 L176 146 M232 138 L212 98'' fill=''none'' stroke=''#C4485C''/></g></svg>
    <svg viewBox=''0 0 600 400''><g stroke=''#33365B'' stroke-width=''12'' stroke-linejoin=''round'' stroke-linecap=''round''><path d=''M280 270 L250 322 L262 376 M296 270 L346 314 L330 376'' fill=''none'' stroke-width=''30''/><path d=''M252 282 L284 184 L372 176 L330 290 Z'' fill=''#3F9A85''/><circle cx=''412'' cy=''196'' r=''38'' fill=''#DCD3BE''/><path d=''M130 176 Q90 60 220 34 Q370 16 384 110 Q380 190 270 204 Q160 214 130 176 Z'' fill=''#A5713F''/><path d=''M350 214 L372 262 L336 150'' fill=''none'' stroke-width=''20''/></g></svg>
    The subject fills most of the frame and touches no edge. No background rectangle — the card supplies the paper. Three colours at most besides the outline, thick strokes, no text, no <style> blocks, presentation attributes only, under 1800 characters.
11. "q" = only beside a drawing: the 1 to 4 plain words you would type into Wikimedia Commons to find a photograph, painting or engraving of the same thing in the same sense, should the reader want one instead. Not the bare word where it is rare, or is also a surname, a place or a species: "pope portrait" for pontiff, "roman lictor" for lictor. For a group, name a real example of one in the same sense: "graduating class" for cohort. Where "s" is null, "q" is null.

Schema: {"w":…, "x":…, "f":…, "p":…, "d":…, "e":…, "a":…, "n":…, "s":…, "q":…}
Straight quotes only, valid JSON, nothing before or after the array.',
  propose_template = 'These are the first words in a new vocabulary booklet, which has no fields yet. Return ONLY a raw JSON object — no prose, no markdown fences.

Words:
{{WORDS}}

First propose the fields. At most 8, and fewer is better than padding to the limit. Judge them by the register and sense these words carry, not by their topic — a field should be somewhere a reader would recognise meeting a word, not a subject heading. Each needs:
  "id"   = a small integer, 1 upwards
  "name" = two or three words, the way a chapter is named
  "note" = one sentence saying what belongs there. Write it carefully: it is the only thing that tells anyone, later, where a new word should go.

Then file every word above into one of them, or into null where none genuinely fits.

Return: {"fields":[{"id":…,"name":…,"note":…}], "words":[ … ]}

Each object in "words" follows these rules:
1. One object per word above, in the same order. Never two objects with the same "w". If a word has two strong senses, take the one likelier in serious reading and mention the other in "n".
2. "w" = base form (infinitive verb, singular noun), lowercase unless strictly a proper noun. Correct obvious misspellings. If your "w" differs from what I typed, add "x" holding the exact string I typed; otherwise leave "x" out.
3. "f" = unquoted integer, one of the ids you just proposed — or null if none of them genuinely fits.
4. "p" = one of: noun, verb, adjective, adverb, phrase — or a slashed pair like "noun / verb" when both are common.
5. "d" = exactly one plain-English sentence that does not restate the word inside itself.
6. "e" = one natural, concrete sentence of 10-20 words in the register of the chosen field, wrapping the inflected target word in a single pair of *asterisks*. It has to demonstrate the sense given in "d".
7. "a" = Modern Standard Arabic for that specific sense, with diacritics on the head word. Keep it short; add " — " and a brief clarifier only where the bare gloss is ambiguous, and write that clarifier in Arabic too: no English and no Latin letters anywhere in "a".
8. "n" = a short warning only where one is earned: archaic or offensive register, a stress or spelling trap, a false friend, or a near-synonym worth distinguishing. Otherwise null — most words get null.
9. Plain text in "w", "d", "e", "a" and "n". No angle brackets, no ampersands, no HTML entities there: write "and", not "&". Field names and notes are ordinary prose and may use "&" freely.

Straight quotes only, valid JSON, nothing before or after the object.',
  updated_at = now()
where app_id = 'marginalia';

notify pgrst, 'reload schema';
