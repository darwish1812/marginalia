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
7. "a" = Modern Standard Arabic for that specific sense, with diacritics on the head word. Keep it short; add " — " and a brief clarifier only where the bare gloss is ambiguous.
8. "n" = a short warning only where one is earned: archaic or offensive register, a stress or spelling trap, a false friend, or a near-synonym worth distinguishing. Otherwise null — most words get null.
9. Plain text in "w", "d", "e", "a" and "n". No angle brackets, no ampersands, no HTML entities there: write "and", not "&".
10. "s" = a drawing, only for a word that is not a physical thing but that one small scene or familiar emblem would bring to mind at a glance: an action or a role you could see (a quarrel, a huddle, a bystander), a condition with a visible sign (famine, a tantrum), or a practice with a well-known emblem (astrology, alchemy). Draw the scene or the emblem, not a diagram of the idea. A physical thing — an object, a tool, a place, a part of the body, a creature, a plant, a food, a garment, a mark on the skin — gets null: a photograph is found for it separately. So does any word no picture would bring to mind, such as nuance or magnanimity: if the picture would need words or arrows to be understood, give null. A drawing that arrives malformed is discarded on the way in and costs the word nothing.
    Build it from filled, solid shapes with dark outlines, not from bare lines: one large subject, known by its silhouette even at the size of a thumbnail. For a role, draw the person, head and shoulders with a simple face, wearing or holding the one or two things that mark the role, and draw those things large and whole. For an action or a condition, draw the people or things in it, at most three. A few abstract lines, or an object floating by itself that could be anything, is worse than no drawing.
    Write a flat SVG and put every attribute value in single quotes — viewBox=''0 0 600 400'', stroke=''#33365B'', fill=''#8b0000'' — since it travels inside a JSON string, where double quotes would each need escaping. Finish with a closing </svg>. This one, for pilgrim, shows the style to match, not a picture to copy:
    <svg viewBox=''0 0 600 400''><g stroke=''#33365B'' stroke-width=''12'' stroke-linejoin=''round'' stroke-linecap=''round''><path d=''M120 380 C124 300 180 262 236 254 H324 C380 262 436 300 440 380 Z'' fill=''#A5713F''/><path d=''M226 150 V196 C226 286 334 286 334 196 V150 Z'' fill=''#DCD3BE''/><path d=''M150 142 Q280 176 410 142 Q350 122 340 72 Q280 34 220 72 Q210 122 150 142 Z'' fill=''#A5713F''/><path d=''M258 192 v4 M302 192 v4 M262 230 Q280 240 298 230'' fill=''none''/><path d=''M490 380 V60'' fill=''none'' stroke-width=''18''/><circle cx=''490'' cy=''50'' r=''18'' fill=''#DCD3BE''/></g></svg>
    The subject fills most of the frame and touches no edge. No background rectangle — the card supplies the paper. Three colours at most besides the outline, thick strokes, no text, no <style> blocks, presentation attributes only, under 1800 characters.
11. "q" = only beside a drawing: the 1 to 4 plain words you would type into Wikimedia Commons to find a photograph, painting or engraving of the same thing in the same sense, should the reader want one instead. Not the bare word where it is rare, or is also a surname, a place or a species: "pope portrait" for pontiff, "roman lictor" for lictor. Where "s" is null, "q" is null.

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
7. "a" = Modern Standard Arabic for that specific sense, with diacritics on the head word. Keep it short; add " — " and a brief clarifier only where the bare gloss is ambiguous.
8. "n" = a short warning only where one is earned: archaic or offensive register, a stress or spelling trap, a false friend, or a near-synonym worth distinguishing. Otherwise null — most words get null.
9. Plain text in "w", "d", "e", "a" and "n". No angle brackets, no ampersands, no HTML entities there: write "and", not "&". Field names and notes are ordinary prose and may use "&" freely.

Straight quotes only, valid JSON, nothing before or after the object.',
  updated_at = now()
where app_id = 'marginalia';

notify pgrst, 'reload schema';
