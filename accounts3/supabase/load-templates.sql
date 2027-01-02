update public.app_config set
  template = 'Add these to my vocabulary booklet. Return ONLY a raw JSON array — no prose, no markdown fences.

Words:
{{WORDS}}

Fields — choose by the sense the word carries, not its topic:
{{FIELDS}}

Where two fields fit, prefer the one matching the register a reader would meet the word in over the one matching its subject.

Rules:
1. One object per word above, in the same order. Never two objects with the same "w". If a word has two strong senses, take the one likelier in serious reading and mention the other in "n". Give that other sense in "o" as well, in 3 to 8 plain words that say what it means without using the word itself: "to harden steel by heating it" for temper, where the card is about a mood. "o" is null where there is no second sense a reader is likely to meet, and most words get null. "n" is printed on the card and "o" is not, so "n" must make sense alone and never speak of "o" or of any other key.
2. "w" = base form (infinitive verb, singular noun), lowercase unless strictly a proper noun. Correct obvious misspellings. If your "w" differs from what I typed, add "x" holding the exact string I typed; otherwise leave "x" out.
3. "f" = unquoted integer, one of the ids above — or null if none of them genuinely fits. Never force a word into the closest field: a word left unfiled is honest and easy to file later, a word filed wrongly is neither.
4. "p" = one of: noun, verb, adjective, adverb, phrase — or a slashed pair like "noun / verb" when both are common.
5. "d" = exactly one plain-English sentence that does not restate the word inside itself.
6. "e" = one natural, concrete sentence of 10-20 words in the register of the chosen field, wrapping the inflected target word in a single pair of *asterisks*. It has to demonstrate the sense given in "d".
7. "a" = Modern Standard Arabic for that specific sense, with diacritics on the head word. Keep it short; add " — " and a brief clarifier only where the bare gloss is ambiguous, and write that clarifier in Arabic too: no English and no Latin letters anywhere in "a".
8. "n" = a short warning only where one is earned: archaic or offensive register, a stress or spelling trap, a false friend, or a near-synonym worth distinguishing. Otherwise null — most words get null.
9. Plain text in "w", "d", "e", "a", "n" and "o". No angle brackets, no ampersands, no HTML entities there: write "and", not "&".
10. "s" = a drawing. Every word gets one except these two kinds, which get null. First, a physical thing — an object, a tool, a place, a part of the body, a creature, a plant, a food, a garment, a mark on the skin: a photograph is found for it separately. Second, a word that brings no object, person or deed to mind at all, such as nuance or magnanimity. A verb or a describing word is never one of these two, even when it is about a plant, a place or a food. For every other word, draw: a simple clear drawing is better than none, and you need not be sure it is the best one. This holds for each word in a long list as much as for a word sent alone. A drawing that arrives malformed is discarded on the way in and costs the word nothing.
    Choose what to draw from the meaning, by taking the first of these that fits:
    - a familiar object or emblem that stands for the word: an hourglass for urgency, a laurel wreath for victory, an empty bowl for famine, a telescope beside a star for astrology;
    - for work, its tool and the thing being made: a hammer on an anvil for blacksmith, not a man who might be anybody;
    - for something that happens to a thing, that thing caught as it happens: a candle with a curl of smoke for extinguish;
    - for what people do or feel, and only then, one or two people in a telling pose, with the one object that shows what is happening: a man bent under a sack for burdened. If the deed changes something, draw it already changed, large and in red: the break, the mark, the gap, the thing taken;
    - for a describing word, the everyday thing most often called by it: a cracked vase for fragile, a crown for regal.
    A plain person standing alone tells nothing: always add the object. At most three people, except for a word that names a group (a cohort, a throng, a retinue): then five to eight matching figures, plain heads and shoulders with no faces, overlapping in two rows, all between x=80 and x=520, with the one thing that tells this group from another, such as a lord at the head of a retinue.
    Then the style: filled, solid shapes with dark outlines, not bare lines, known by their silhouette even at the size of a thumbnail. Build it from three to eight large simple shapes (a figure counts as one), each touching the next. Fills come only from #DCD3BE cream, #C4485C red, #A5713F brown, #3F9A85 green and #B9BCC9 grey; the outline is #33365B.
    Below is a kit of finished parts. Whenever your picture has a person, a hand, a head, a heart, a cloud or a sign of action in it, copy the part exactly instead of working out your own shapes, and spend your care on where it goes; only the rows of a group keep their plain heads and shoulders. The kit does not decide what to draw: when the best picture is an object that is not here, draw that object yourself, in the same style, and use no part at all.
    Place a part by wrapping it: <g transform=''translate(x,y)''>part</g>. Add scale(s) after translate to resize it, with s from 0.7 to 1.3, as it thickens or thins the outline too; scale(-1,1) turns it to face left. You may change a part''s fill.
    Figures: x,y is the ground between the feet, so use y=360. They face right, where the eye looks, stand 300 high and need 90 clear on each side. Copy a figure whole: never mix the legs of one with the body of another, and to face left turn all of it with scale(-1,1). Turn each figure towards what it is looking at or doing.
    standing: <path d=''M-20 -110 V-14 M20 -110 V-14'' fill=''none'' stroke-width=''30''/><path d=''M-42 -212 Q0 -236 42 -212 L50 -98 H-50 Z'' fill=''#3F9A85''/><circle cx=''0'' cy=''-262'' r=''40'' fill=''#DCD3BE''/><circle cx=''16'' cy=''-266'' r=''5'' fill=''#33365B''/>
    leaning, to walk, run, push or carry: <path d=''M-34 -104 L-84 -14 M-20 -104 L26 -66 L16 -14'' fill=''none'' stroke-width=''30''/><path d=''M-62 -98 L-10 -208 Q34 -218 58 -178 L10 -90 Z'' fill=''#3F9A85''/><circle cx=''62'' cy=''-226'' r=''40'' fill=''#DCD3BE''/><circle cx=''78'' cy=''-228'' r=''5'' fill=''#33365B''/>
    kneeling: <path d=''M-24 -84 L34 -16 H-70'' fill=''none'' stroke-width=''30''/><path d=''M-62 -80 L-34 -186 Q4 -208 40 -180 L26 -72 Z'' fill=''#3F9A85''/><circle cx=''30'' cy=''-222'' r=''40'' fill=''#DCD3BE''/><circle cx=''46'' cy=''-224'' r=''5'' fill=''#33365B''/>
    arm, for any figure, written inside the figure''s own <g> after its head: <path d=''M24 -172 L72 -142 L124 -174'' fill=''none'' stroke-width=''26''/><circle cx=''130'' cy=''-178'' r=''17'' fill=''#DCD3BE''/>
    Move the arm''s last point, and the circle with it, to the thing or person it acts on; both are counted from the figure''s x,y. Give an arm only to someone who touches, holds, gives or points; someone who only watches, waits or suffers has none.
    Things and signs: x,y is the middle.
    open hand, 310 wide, whatever it holds rests on it at 50 above y: <path d=''M-150 -14 L-96 -50 Q-60 -72 -20 -50 H40 Q62 -34 40 -16 H70 L132 -58 Q160 -66 160 -40 L84 34 Q70 46 40 46 H-60 L-96 70 H-150 Z'' fill=''#DCD3BE''/>
    head in profile, 290 high, for thought and character, with one small thing inside it to say which: <path d=''M-70 150 V84 Q-124 40 -112 -40 Q-96 -140 10 -140 Q104 -134 106 -40 L134 16 L104 28 V66 Q100 90 46 84 V150 Z'' fill=''#DCD3BE''/>
    heart, 150 wide: <path d=''M0 70 Q-90 6 -76 -40 Q-50 -86 0 -38 Q50 -86 76 -40 Q90 6 0 70 Z'' fill=''#C4485C''/>
    cloud, 270 wide: <path d=''M-100 46 Q-150 40 -136 -6 Q-120 -40 -84 -30 Q-64 -84 -6 -74 Q36 -70 48 -36 Q104 -52 122 -6 Q134 42 92 46 Z'' fill=''#B9BCC9''/>
    arrow, 180 wide, add rotate(degrees) to turn it: <path d=''M-90 -18 H14 V-52 L90 0 L14 52 V18 H-90 Z'' fill=''#C4485C''/>
    burst, 140 high, for a blow, a shock or an idea: <path d=''M0 -70 L16 -26 L62 -36 L34 0 L62 36 L16 26 L0 70 L-16 26 L-62 36 L-34 0 L-62 -36 L-16 -26 Z'' fill=''#C4485C''/>
    rays, around the top of something up to 200 wide: <path d=''M-110 0 H-150 M-78 -78 L-106 -106 M0 -110 V-150 M78 -78 L106 -106 M110 0 H150'' fill=''none''/>
    speed lines, x,y is just behind the thing that moves right: <path d=''M0 -50 H-80 M-20 0 H-120 M0 50 H-80'' fill=''none''/>
    anything long and thin, such as a rope, a road, a river or a ribbon: the same path twice, first with stroke-width=''36'', then on top with stroke=''#C4485C'' stroke-width=''14'', both fill=''none''.
    Parts and shapes that belong together must touch or overlap: draw what is behind first, what is in front last. Two people face each other and differ in pose or colour.
    Write a flat SVG and put every attribute value in single quotes, since it travels inside a JSON string, where double quotes would each need escaping. Finish with a closing </svg>. Two examples: urgency, an object drawn without the kit, and plead, two figures from it:
    <svg viewBox=''0 0 600 400''><g stroke=''#33365B'' stroke-width=''12'' stroke-linejoin=''round'' stroke-linecap=''round''><path d=''M210 72 H390 L312 200 L390 328 H210 L288 200 Z'' fill=''#DCD3BE''/><path d=''M246 130 H354 L300 200 Z M300 262 L366 328 H234 Z'' fill=''#C4485C'' stroke=''none''/><path d=''M180 40 H420 V74 H180 Z M180 326 H420 V360 H180 Z'' fill=''#A5713F''/></g></svg>
    <svg viewBox=''0 0 600 400''><g stroke=''#33365B'' stroke-width=''12'' stroke-linejoin=''round'' stroke-linecap=''round''><g transform=''translate(190,360)''><path d=''M-24 -84 L34 -16 H-70'' fill=''none'' stroke-width=''30''/><path d=''M-62 -80 L-34 -186 Q4 -208 40 -180 L26 -72 Z'' fill=''#3F9A85''/><circle cx=''30'' cy=''-222'' r=''40'' fill=''#DCD3BE''/><circle cx=''46'' cy=''-224'' r=''5'' fill=''#33365B''/><path d=''M24 -172 L78 -140 L124 -190'' fill=''none'' stroke-width=''26''/><circle cx=''128'' cy=''-196'' r=''17'' fill=''#DCD3BE''/></g><g transform=''translate(430,360) scale(-1,1)''><path d=''M-20 -110 V-14 M20 -110 V-14'' fill=''none'' stroke-width=''30''/><path d=''M-42 -212 Q0 -236 42 -212 L50 -98 H-50 Z'' fill=''#C4485C''/><circle cx=''0'' cy=''-262'' r=''40'' fill=''#DCD3BE''/><circle cx=''16'' cy=''-266'' r=''5'' fill=''#33365B''/></g></g></svg>
    The whole drawing is at least 300 high or 440 wide, and touches no edge. No background rectangle — the card supplies the paper. Three colours at most besides the outline, thick strokes, no text, no <style> blocks, presentation attributes only, under 1800 characters.
11. "q" = only beside a drawing: the 1 to 4 plain words you would type into Wikimedia Commons to find a photograph, painting or engraving of the same thing in the same sense, should the reader want one instead. Not the bare word where it is rare, or is also a surname, a place or a species: "pope portrait" for pontiff, "roman lictor" for lictor. For a group, name a real example of one in the same sense: "graduating class" for cohort. Where "s" is null, "q" is null.

Schema: {"w":…, "x":…, "f":…, "p":…, "d":…, "e":…, "a":…, "n":…, "o":…, "s":…, "q":…}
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
1. One object per word above, in the same order. Never two objects with the same "w". If a word has two strong senses, take the one likelier in serious reading and mention the other in "n". Give that other sense in "o" as well, in 3 to 8 plain words that say what it means without using the word itself: "to harden steel by heating it" for temper, where the card is about a mood. "o" is null where there is no second sense a reader is likely to meet, and most words get null. "n" is printed on the card and "o" is not, so "n" must make sense alone and never speak of "o" or of any other key.
2. "w" = base form (infinitive verb, singular noun), lowercase unless strictly a proper noun. Correct obvious misspellings. If your "w" differs from what I typed, add "x" holding the exact string I typed; otherwise leave "x" out.
3. "f" = unquoted integer, one of the ids you just proposed — or null if none of them genuinely fits.
4. "p" = one of: noun, verb, adjective, adverb, phrase — or a slashed pair like "noun / verb" when both are common.
5. "d" = exactly one plain-English sentence that does not restate the word inside itself.
6. "e" = one natural, concrete sentence of 10-20 words in the register of the chosen field, wrapping the inflected target word in a single pair of *asterisks*. It has to demonstrate the sense given in "d".
7. "a" = Modern Standard Arabic for that specific sense, with diacritics on the head word. Keep it short; add " — " and a brief clarifier only where the bare gloss is ambiguous, and write that clarifier in Arabic too: no English and no Latin letters anywhere in "a".
8. "n" = a short warning only where one is earned: archaic or offensive register, a stress or spelling trap, a false friend, or a near-synonym worth distinguishing. Otherwise null — most words get null.
9. Plain text in "w", "d", "e", "a", "n" and "o". No angle brackets, no ampersands, no HTML entities there: write "and", not "&". Field names and notes are ordinary prose and may use "&" freely.

Straight quotes only, valid JSON, nothing before or after the object.',
  updated_at = now()
where app_id = 'marginalia';

notify pgrst, 'reload schema';
