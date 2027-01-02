# Marginalia — architecture

How the booklet is put together, for whoever has to change it. `README.md` is the other half
of this: what the app does and how to stand one up. This file is about the inside.

---

## 1. Overview & purpose

Marginalia is a single-page vocabulary reader. Words are collected wherever they are met —
a film, a novel, a game, a video — and the app gives them somewhere to live: a definition,
an example sentence that shows the word actually working, a Modern Standard Arabic gloss,
a spoken pronunciation, and a field to belong to.

The problem it solves is not "look up a word". Dictionaries do that. The problem is that
words collected in a notes app never come back — they sit in a list with no context, no
translation, no example, and no reason to be reread. This app turns a bare list into cards
worth returning to, and then keeps them across every device the reader owns.

Enrichment is deliberately not automated. The app builds a precise prompt, you take it to a
model, and you bring the reply back. That keeps the app free of API keys, free of a server,
and free of a per-word cost — and it puts a human between the model and the booklet.

A word does not have to be filed. Where none of the reader's fields genuinely fits, the
prompt asks for `null` and the booklet gathers those under "Unfiled" — because a word filed
wrongly is worse than a word not filed at all, and a taxonomy that quietly absorbs whatever
does not fit stops meaning anything within a month.

**One design decision explains most of the rest: a database row, a rendered card and a line
in a starter pack are the same shape.** The single-letter column names (`w`, `f`, `p`, `d`,
`e`, `a`, `n`, `i`) are not shorthand for its own sake — they are the exact keys the model
returns and the exact keys `render()` reads. A word travels from Postgres to the screen
without being translated on the way, and the only mapping code in the app
(`rowToWord`/`wordToRow`) exists to add and drop bookkeeping columns, nothing more.

---

## 2. Architecture & tech stack

| Layer | What it is |
|---|---|
| **Language** | Plain HTML, CSS and ES2020 JavaScript. No framework, no bundler, no build step, no transpiler. |
| **Dependencies** | Exactly one: `@supabase/supabase-js@2`, loaded from jsDelivr as a classic `<script>`. Google Fonts are loaded but optional. |
| **Hosting** | Any static file server. GitHub Pages in practice. |
| **Backend** | Supabase — Postgres for data, GoTrue for auth. No server of the project’s own and no Edge Functions; the only server-side code is three Postgres functions, for writes that must happen all at once. |
| **Storage** | Postgres when signed in; `localStorage` when not, and as an offline mirror when signed in. |
| **Speech** | The browser's own `speechSynthesis` — and, when the administrator switches
the voice on, OpenAI's or ElevenLabs' voices through the `speak` Edge Function, cached in
Cache Storage per text, voice and rate, with the device voice as the silent
fallback. No quota; every synthesis is logged in `tts_log` for the day one is wanted. |
| **Offline** | A hand-rolled cache in `localStorage` for the words, and `sw.js` for the app itself since 2026-11-14. The two are separate on purpose and the distinction was the fault: the words survived losing signal, the *booklet* did not — with no network the browser could not fetch `index.html`, so a reader met the error page while their vocabulary sat in storage with nothing able to read it. The worker precaches the shell and nothing else: it never answers a POST, and never answers anything on another origin bar the one CDN script the page cannot start without. Supabase auth, rows and functions always go to the network, because a cached session is a lie about an account and a cached 401 is worse. Strategy is stale-while-revalidate rather than a version-named cache — there is no build step and nobody to remember to bump a number, so a version key would have gone stale the first time somebody published without touching it, and stayed stale in silence. The exception, since December 2026, is our own scripts (`anam.js`, `face.js`): the network first, and the copy if it fails or takes four seconds. They are asked for only when a video call starts, so a copy refreshed "for next time" served the call after next, and a fix to the call was live while every device's next call still had the fault. What it costs: on the first open after a publish the page is still the previous one and its scripts are new, so a change to what they ask of each other has to work with the page before it. |

### The two modes

The whole app hangs off one boolean, computed once at the top of the `<script>`:

```js
const ACCOUNTS = !!(SUPABASE_URL && SUPABASE_ANON_KEY && window.supabase);
```

- **Configured** → sign-in gate, per-account words in Postgres, sync across devices.
- **Not configured, or the CDN is unreachable** → the original single-user booklet: words in
  this browser, `words.json` download as the way they leave it.

Neither is a degraded state. The second is the fallback the whole way down, and the code
paths above the storage seam cannot tell them apart.

### The three layers

```
┌──────────────────────────────────────────────────────────────┐
│ UI — render() · search · speech · panels · the add-words     │
│ loop · print styles.  Knows about cards, never about rows.   │
└───────────────────────────┬──────────────────────────────────┘
                            │  load · addWords · saveField · setField
                            │  removeWord · seeded · stock · setDone …
┌───────────────────────────▼──────────────────────────────────┐
│ `store` — the seam.  One of two objects, chosen by whether   │
│ a session exists.  Same eleven questions, either way.        │
└───────┬─────────────────────────────────────┬────────────────┘
        │                                     │
┌───────▼──────────────────┐   ┌──────────────▼────────────────┐
│ localStore               │   │ cloudStore                    │
│ A starter pack plus      │   │ Supabase — words, fields,     │
│ localStorage: additions, │   │ corrections, profiles.  RLS   │
│ field edits, overrides,  │   │ scopes every read and write   │
│ tombstones.              │   │ to auth.uid().  Mirrors rows  │
│                          │   │ to localStorage for offline.  │
└──────────────────────────┘   └───────────────────────────────┘
```

### Security model, in one paragraph

The anon key is public and lives in the file and in git. It names the project, not the
person. Every table has row level security enabled in the same statement that creates it,
with a single policy: a row is visible and writable only when its `user_id` equals
`auth.uid()`. Separation is enforced by Postgres, not by the app — a doctored copy of the
page or a hand-written `curl` with the anon key gets exactly the same answer the app does.
Consequently, none of the client's `select()` calls filter by user; they do not need to.

---

## 3. Core data flow & logic

### 3.1 Boot — `boot()`

1. `fetch('words.json')`. On success it is also written to `localStorage['vocab-words-cache']`.
   On failure, that cache is read instead; if neither works, `failed()` prints a diagnosis
   that distinguishes a `file://` open from a 404 from a dead network.
2. The parsed file becomes the module-level `SEED` — the literary starter pack. It is used
   for one thing only: stocking a booklet that has never been stocked. Fields and words both
   belong to the booklet from that moment on, and `SEED` is not consulted again.
3. If `ACCOUNTS` is false — show the book, `store` stays `localStore`. A device that has
   never been stocked gets the first-run picker; otherwise `apply(SEED)`.
4. Otherwise ask `sb.auth.getSession()` who is already here, hand the answer to `enter()`,
   and then subscribe to `onAuthStateChange` so every later change goes through the same
   function. A magic link, an OAuth return and a reset link all arrive as a session in the
   URL fragment which `supabase-js` picks up on its own.

### 3.2 Signed in / signed out — `enter(session)`

One function owns the difference, and it is the only place `store` is reassigned.

**With a session:** record `uid`/`email` on `cloudStore`, point `store` at it, clear the
in-memory `done` set, hide the gate, then ask `store.seeded()`. A booklet that has never been
stocked gets the first-run picker; otherwise `apply(SEED)`. A network failure answers *yes* on
purpose — nobody should be offered a fresh start because their connection hiccupped. If the load throws, `failed()`
explains it — including the "a free project pauses after a week and may be waking up" case,
which is the most likely reason a load fails in practice.

**Without one:** reset `cloudStore`, point `store` back at `localStore`, empty `W` and
`CORRECTIONS`, show the gate in place of the book. The cover's eyebrow is rewritten from
`SEED` here, because `render()` — which normally writes the real counts — never runs when
signed out.

`apply(data)` is the join: it calls `store.load()` and assigns all three results to the
globals `FIELDS`, `W` and `CORRECTIONS` — fields come from the store now, not from the file —
then runs the painters: `render()`, `loadProgress()`, `showLocal()`, `renderFix()`,
`renderFields()`.

### 3.3 The storage seam — `localStore`, `cloudStore`

Both answer the same eleven calls. This is the most load-bearing structure in the file: the
merge path, the learned marks, filing, removal and the first-run stocking were each written
once and none of them learns where it is saving to.

| Call | `localStore` | `cloudStore` |
|---|---|---|
| `load(seed)` | `seed.words` plus this device's unsaved additions, with its overrides and removals laid over the top. A word already in the committed file otherwise wins. | `seedAccount()`, then `select *` from `words`, `corrections` and `fields`. Writes the rows to a per-account cache. On any failure, falls back to that cache and sets the global `offline`. |
| `addWords(add, retired)` | Rewrites the local additions list, dropping retired norms. | One `merge_words()` call — retire and insert in a single transaction. |
| `saveField(f)` / `removeField(id, moveTo)` | Rewrites the local field list; `removeField` records the moves. | `upsert` / one `remove_field()` call. |
| `setField(w, f)` / `removeWord(w)` | Records an override or a tombstone beside the file. | `update` / `delete` on that one row. |
| `removeAllWords()` | Clears local additions and tombstones the rest. | `delete` across the account. Fields are left standing. |
| `restock(pack)` | Forgets the tombstones and the overrides, then stocks the pack as if for the first time. | The same writes as a seed, by the ordinary paths — `remove_field` for the fields the pack does not name, `upsert` for the ones it does, `merge_words` for its words. |
| `addFixes(fixes)` | Appends to the local corrections list. | `upsert` on `(user_id, norm_wrong)`, ignoring duplicates. |
| `doneList()` | The `vocab-booklet-progress` array. | `this.ready`, taken straight off the loaded rows' `done` column. |
| `setDone(w, on)` | Rewrites the whole array from the in-memory set; the arguments are ignored. | Updates that one row. Optimistic — the tick has already moved on screen, and a failure is reported in the status line rather than snatched back. |
| `clearDone()` | Empties the array. | `update({done:false})` across the account. |

`savedNote` is a per-store string appended to the merge confirmation, so the same message
says "Saved in this browser" locally and "Saved to your account" in the cloud.

The offline mirror (`vocab-rows-<uid>`) is what lets the booklet open on a train. Reads come
from it when the network does not answer; writes always require a connection and say so.

### 3.4 Stocking a new account — `seedAccount(seed, uid)`

The starter pack comes from `words.json`, which the browser has already fetched, so the
database never needs its own copy. The guard is `profiles.seeded_at` — not "does this
account have any words" — because an account whose words were all deleted on purpose would
otherwise be re-stocked on the next sign-in and the deletions would undo themselves.

Fields, words, corrections and the stamp are four writes that are only correct together, so
the client makes one call to `seed_account()` and Postgres does them in one transaction.
Every insert ignores conflicts, so a seed interrupted halfway is harmless: the next sign-in
completes it. `seeded_at` is stamped last.

**Restocking is a different call on purpose.** Emptying the booklet leaves a reader in the
one state the first-run picker was written for — fields standing, not a word in them — so the
picker is offered there too, and `store.restock(pack)` is what its start button reaches. It
cannot be `seed_account()`: that is guarded by `seeded_at`, and the guard is doing exactly
its job. So `restock()` asks for the same four writes through the ordinary paths instead —
the fields the pack names replace the ones standing, including all of them when it names
none — which is also the honest description of what it is. Locally there is one more thing to
undo first: `removeAllWords()` writes every word into the tombstone list, and without
clearing it the pack's words would be filtered straight back out on the way in.

**Three functions exist for exactly this reason** — `seed_account`, `merge_words` and
`remove_field`. Each is several statements that are only right as a unit, and a browser
that loses its connection partway through would otherwise leave an account in a state no
screen describes. All three are `security invoker`, so row level security applies to them
exactly as it applies to the app: a function here is a way to be atomic *inside* the
policies, never a way around them.

The `profiles` row itself is created by a Postgres trigger (`handle_new_user`, a
`security definer` function) the instant the auth user exists, so the client never has to
decide whether a missing profile means "new" or "something broke mid-signup".

### 3.5 The add-words loop

This is where most of the app's real logic lives.

**Step 1 — `check`.** The pasted blob is split on newlines, commas and semicolons,
numbering like `3.` or `4)` is stripped, and each item is sorted into one of four buckets
using two normalisers:

- `norm(s)` — lowercase, NFKD, strip everything but letters, spaces and hyphens.
  This is what "already have this word" means everywhere in the app, which is why the
  database carries the uniqueness on `norm` rather than on `w`.
- `stem(s)` — `norm` plus two passes of suffix stripping. Used only to *suggest* a
  near-match; it never blocks anything.

| Bucket | Meaning | Fate |
|---|---|---|
| `dups` | Already here, with a definition. | Dropped, shown greyed. |
| `again` | Already here but bare — captured, not enriched. | Re-offered, so the panel can reach them. |
| `nears` | Shares a stem with an existing word. | Offered with a `≈ existing` note; your call. |
| `fresh` | Genuinely new. | Offered. |

Every offered chip can be removed individually. Steps 2 and 3 stay disabled until this runs.

**Step 2 — `buildPrompt()`.** Writes a prompt carrying the field list with its notes and ten
numbered rules covering base forms, misspelling correction (returned as `x`), field choice,
part of speech, the shape of `d` and `e`, the Arabic, when a caution is earned, a no-markup
rule, and when a drawing (`s`) is and is not appropriate. Rule 3 permits `"f": null` and
explains when to use it: a word left unfiled is honest and easy to file later, a word filed
wrongly is neither.

There is a **second prompt**, `buildProposePrompt()`, used only when the booklet has no
fields at all — a blank start, or every field deleted. It asks the model to propose the
taxonomy from this first batch and then file into it, returning `{"fields":…, "words":…}`
instead of a bare array. This is the one moment where that is the better question: nobody
knows their fields before they own fifty words, and they do know them afterwards. It may
propose eight though ten are allowed, so that later words still have room for a subject. The
prompt is emphatic about the field `note`, because that sentence is the only thing telling
anyone — model or reader — where a new word belongs later.

**Step 3 — `mergeArray(arr)`.** Deliberately split from the paste handler: it takes
a parsed array and knows nothing about textareas, markdown fences or where the array came
from. That is the seam a future API call would use without touching any of the below.

1. **Validate.** Every object needs a non-empty `w`, an `f` that exists in `FIELDS`, and a
   non-empty `d`. The five plain-text keys (`w`, `d`, `e`, `a`, `n`) are rejected if they
   contain `<` or `&`. Any failure rejects the whole batch and changes nothing.
2. **Corrections.** An `x` key holds the word as it was actually typed. Where it differs from
   `w`, a `{wrong, right}` pair is recorded for the misspellings table and the norm is added
   to the retired set, so the card filed under the wrong spelling does not linger. The `x`
   key is then deleted so it never reaches `words.json`.
3. **Drawings.** An `s` key holds raw SVG typed by a model. `artToSrc()` requires
   it to parse as SVG with a `viewBox`, strips `script`, `foreignObject`, `image`, `iframe`,
   `style`, `a`, `use`, `animate` and `set`, removes every `on*` and every `href`-like
   attribute, re-serialises, enforces a 2,600-character ceiling, and returns a
   `data:image/svg+xml` URI. It becomes the `src` of an `<img>` — never inline markup — so
   the browser will not run script even if some survived. Anything malformed is dropped
   without blocking the merge.
4. **Carry pictures across.** A word being re-enriched keeps its existing picture unless the
   reply drew a new one, and a corrected spelling inherits the picture from the misspelling.
5. **Save.** `W` is recomputed as `kept ∪ new`, the new words are normalised through
   `rowToWord` so a freshly merged word and a reloaded one are byte-identical in an export,
   and `store.addWords(add, retired)` writes them. Then `render()`, `loadProgress()`,
   `showLocal()`.

**A home for unfiled words (December 2026).** A word that fits no field is left unfiled, and
nothing looked at the pile again. Once the list and the booklet hold five such words, a closed
line under the list offers to find them a home. Pressed, it asks the gateway's `/suggest`
(`enrich/suggest.ts`), which answers with a new field for three or more words that share a
subject, or nothing, and with any word that belongs in a field there is. The model is asked only
on the press; the line therefore says "find", since nothing is known yet. Nothing is made until
Keep, which saves the field first, then the list, then the words that were already waiting. A
list that cannot be saved takes the field back with it.

Eight fields became ten for this. A reader with all eight used is the one whose words have
nowhere to go, and the other way out was tried first: asked to widen a field instead, the model
always found one, with a clumsy name that changed at each asking. What ten costs: the two new
inks, olive and rust, are nearly one colour to a reader who does not see green, so a field's
name has to stand beside its ink; and the index and the pickers are two rows longer. A stone
grey in place of olive measured better and looked like slate.

A press is charged as one word of the allowance, and a failure as none. Not offered: where there
is no gateway, where a reply is merged without being read (`auto_merge`), or with ten fields
used. Tried with GPT-5.4 on the original 154 words: the same five of eight unfiled words grouped
in 8 runs of 8, four sport words in 8 of 8, and no group in 16 of 16 where there was none to
find. Claude Haiku 5.5, which the live gateway used at the time, did the same, 32 runs of 32, and
named the fields more plainly; on words the prompt had never been tried with, food and law were
grouped 12 times in 12 and six unlike words left alone 6 times in 6. It takes 3 to 7 seconds
where GPT-5.4 takes 2 to 4, because it thinks first, and that is why a press asks about thirty
words and not sixty (`MAX_LOOSE`). GPT-5.4 mini did it badly.

**One word's Arabic, written again (December 2026).** A word that came back with poor Arabic
could be kept with it, or left out and sent again; sent again, the whole entry was rewritten,
and the meaning, sentence and picture the reader had already read could all change. Each row
of the list now has a round mark beside its Arabic, the picture's own "another one". Pressed,
it asks the gateway's `/arabic` (`enrich/arabic.ts`) for the Arabic alone, sending the word,
its part of speech, the meaning and sentence shown, and the gloss being replaced, so that the
new one is for that sense. The prompt asks for Arabic only, the clarifier after " — " too: the
reader's own case was *meekly*, "بِخُنُوعٍ — submissively, without resistance", which rule 7 of
the template allows. A reply with Latin letters, with no Arabic, or the same as before is no
answer, on the gateway and again in the booklet. The new gloss takes the old one's place; a line
under the word says *New Arabic* and offers *Bring back the old one*. A press is charged as one
word of the allowance, like `/suggest`, and a failure as none.

Mocked three ways: replace with a way back, choose between the old and the new written out one
above the other, and say first what it should be. The reader chose the first. **Cost:** the old
and the new are seen one at a time. On a phone the Arabic has about 167px beside a picture, and
the mark beside it took 33px of that; there it stands in the row's right margin, under the ×,
and the Arabic is given a line of its own even when short, or the mark would stand on the ×.
Offered only where a gateway is (the same condition as photographs), and only on the rows that
can be kept. Only in the list being added: a word already in the booklet has no such mark.

**A word's other meaning, in one press (January 2027).** The mark above could not put right what
most needed it. *whittle* came back as reducing something bit by bit, the reader meant carving
wood, and the Arabic never came right however often it was pressed, because it is asked for the
meaning shown. Rule 1 of the template already had the model choose between two strong senses and
mention the other in the warning; it now names that other one in `"o"` as well, null for most
words. The row says *Also: to carve wood with a knife*, and *Use this one* asks the gateway's
`/sense` (`enrich/sense.ts`) for the card in that sense: meaning, sentence, Arabic and warning
together, because any one alone contradicts the rest. The sense left behind is kept with its own
Arabic, so going back and forth is asked for, and charged as one word, once. A link that was
close in meaning goes with the meaning it was close to; a sound-alike stays. `"o"` never
reaches the booklet: a word kept has one card, as before.

Mocked beside typing the Arabic, meaning and sentence in by hand, and beside saying what was meant
in a few words; the reader chose this. **Cost:** a word with two meanings is a line longer in the
list (64px on a phone or a tablet, 35 on a laptop), every enrichment asks one thing more, and it is no help
when the meaning wanted is not the one offered. The field stays as it was, because it may be the
reader's own choice. Only in the list being added, like the mark above.

**The picture goes with the meaning.** It stayed at first, on the grounds that its own mark could
find another, and that was wrong: the first word switched live showed a stick being cut beside "to
gradually reduce something until less remains". Each meaning now has its own. The words change at
once and the picture follows, since a drawing takes several times as long: the gateway's `/draw`
draws by the template's own rule for `"s"`, and where that says the meaning is a thing, a photograph
is looked for as for any word. Going back shows the first picture again, and neither is asked for
twice. A picture that comes after the reader has gone back waits with the meaning it is for, and one
that comes after Keep goes to the card. `/draw` is given the meaning and not the word: told
"whittle", the model drew a knife on wood for the meaning of reducing. It is not charged for, as it
only ever follows a switch, which is.

Tried on Haiku outside the gateway, with the drawing rules left out, on twelve words twice: every
word with two meanings had the other named (7 of 7, then 8 of 8) and the rest had none. The first
wording put "the other sense is in o" into five warnings, which are printed on the card, so the
rule now says the warning must make sense alone.

The refresh above sent only the gloss being replaced, so the one before it could come back as new
and be charged for. It now sends every gloss refused (`no`), and neither side takes one of them.

**A card put right by hand (January 2027).** Mocked with the two above and not chosen at first; asked
for once the switch had been lived with, because the model may be wrong however often it is asked. A
pencil beside the Arabic puts the Arabic, the meaning and the sentence in boxes where they stand, and
*Changed. Bring back the old one* stands under the word after. Nothing is sent, so nothing is charged
and it needs no gateway. The word is found in a typed sentence and marked (`markWord`), since the gaps
in the tests are made from that mark: first by the form the old sentence used, then by its usual
endings. Keep pressed with the boxes open takes what is in them. A meaning typed by the reader may be
short: the fifteen letters asked of the model's are a test for a reply that went wrong.
**Cost:** on a phone a row whose meaning is one line is 21px taller, or the pencil hung over the next
row's ×. An irregular form the old sentence did not use ("bore", where it had "bears") is not found
and is refused. The picture stays as it was, and so do the warning and any link. Only in the list
being added, like the marks above.

**Another picture of a deed is looked for twice (January 2027).** The mark on a picture made one
search, by the phrase the model gave, and a reader going round whittle's saw nobody carving wood.
Commons matches words, not meaning: "man whittling wood" gave a mummy and a road sign, and "pleading
woman clasped hands" one castle, where "whittling" and "pleading" alone gave the deed. Nor is the
short form always the better: "besieging" gives maps and "medieval siege army" sieges. So a verb is
searched for by both and the results take turns (`searchesFor`, `picsFor`). Tried on real searches
for ten verbs. **Cost:** a second search on the first press, and some that do not fit are still among
them; the reader judges, and nothing is asked of the model. Commons' own categories were tried too:
"Whittling" holds a family portrait and a scout's neckerchief before anybody whittling.

**Photographs, from Wikimedia Commons (December 2026).** The model drew a picture for any
word naming something that could be photographed, and those drawings misled: a loom drawn by
a model is a few lines that could be anything, and a reader trusts a picture before a
definition. Asked the same word twice, the model also drew it once and not the next time. Max
tokens was suspected and is not the cause: a reply that runs out is cut off mid-array and the
whole batch fails, which had not happened since the limit was raised; one word's reply was
747 characters. Now a word that names a thing gets a photograph, and the drawing rule (rule 10)
covers only words that are not things but that a scene or emblem shows — a quarrel, famine,
astrology. Words nothing shows get no picture.

**Drawings in filled shapes, and search words beside them (25 December 2026).** *Pontiff* came
back as a trapezium, a diamond and a hooked stick, and *lictor* as three sticks and a flag. The
rule's one example was a bare unfilled circle, and bare outlines are what the model drew; the
rule asked for "a familiar emblem", which only helps a reader who knows the emblem. It now asks
for one filled subject, a role drawn as a person wearing or holding what marks it, and shows a
complete drawing in that style (a pilgrim). Mocked beside a photograph on both cards, the reader
chose the drawing first, with a photograph to change to. What it costs: a longer prompt on every
request, and one worked example that later drawings may lean on too much. The drawings in the
mock were made by Claude Opus, not by the model the booklet uses: how well that model follows the
rule had not been tried when this was written. The reader then found pontiff and lictor
better, and *cohort* poor. The rule allowed at most three people in a scene, and three figures
are not a group, so a word that names a group now asks for five to eight, kept near the middle
because the thumbnail enlarges a drawing by a third and cuts its sides.

The same day the booklet's own model was tried on eight pictured words. It took the one example,
a pilgrim's head and shoulders, as a body to reuse: *disguise* and *seamstress* were the same
person in the same coat, and the seamstress had no needle. The reader's judgement was that the
style was better and the meaning worse, the old spool and needle having said *sewing* at a
glance. "For a role, draw the person" was the mistake. The rule was rewritten to start from what
a reader must see to guess the word, tools and deeds before people, with an anvil under a hammer
and a man bent under a sack for examples: neither is a portrait.

That version was too strict for the model it was written for. It ended "or give null", and on
twenty words that already had drawings Haiku 5.5 took the way out seventeen times, even for
*bystander*, which the rule names as a word to draw. Sonnet 5.6 drew twelve of the twenty under
the same text, most of them better, at twenty times the price a token. The reader asked for
Haiku to be mended first, and it was the wording: drawing is now the ordinary answer, the choice
is a short list that begins with a familiar object, and the shapes asked for are few and simple.
The same twenty words then came back with twenty drawings, about fourteen of them clear to the
person judging. None of the rule's new examples is one of the twenty.

What it costs. Haiku is good where an object can stand for the word and poor where people must be
seen doing something: *downtrodden* was a boot that reads as a top hat, *bystander* a person
beside a lamp post. It also drew *grub* and *sustenance*, which are food and were meant to be left
for a photograph. Twenty words took 117 seconds. All of this is one run of each, judged by eye.
Sonnet is the answer if the weak ones come to matter, and it is a setting, not a change here.

**Ready-made figures, and lists sent in groups (25 December 2026).** The reader wanted better
drawings from Haiku without a dearer model. Five rules were tried on it: finished parts to copy,
a plan written before the drawing, more examples, the parts mended, and the old rule with only
the figures added. The reader chose the mended parts. The rule now carries three figures
(standing, leaning, kneeling), an arm, a hand, a head and a few signs, to be copied rather than
worked out, because working out a body is what Haiku cannot do. *Eavesdrop*, *quarrel* and
*vandal* now show someone doing something.

What it costs. Objects are no better, and some are worse: on eleven words no rule had been
adjusted for, about three were better, two worse (*isolate* lost its prisoner, *tyranny* its
chain) and six the same, one run each, judged by eye. *Downtrodden* came back as a boot and
nobody under it. A word is dearer: 0.11 to 0.15 of a cent against about 0.09, by the tokens
counted, the higher figure from twenty words sent through the published page. It is slower too:
eleven words took 91 and 113 seconds, and a third run was cut off by the gateway after 119.

That last is why the booklet now sends a list in groups of at most five, four at a time. Lists of twenty
are ordinary, and in one request they would have been lost; in groups, twenty took 81 seconds. One group failing keeps the others,
and its words stay in the box. The gateway's own division, one part after another inside a
request, is left for a blank booklet, which must go whole so that its fields are proposed once;
past `batch_size` it still joins its parts in a form the booklet cannot read. **Cost:** the
instructions are sent once for each group, about 0.05 of a cent, and a list counts as several
runs in the log.

The reader then waited 53 seconds for three words that had taken about 14 the week before, sent
them again, and asked what was wrong. Between eight and nine parts in ten of what the model
writes for this rule is thinking, and a list of up to five went as one request, so its words
waited for one another. A list is now spread evenly over the four: the same three took 25. Low
effort was tried as well, on ten words. It was about a third faster and its drawings were mixed,
a crown slipped down over a face, so the effort was left alone.

**Drawings can be turned off (25 December 2026).** *AI drawings* in the console, `app_config.drawings`
from `drawings.sql`, on unless it is false. Off, the rules for the drawing are left out of the
instructions (`withoutDrawings()` in `enrich/drawings.ts`, and the same in the booklet for Copy
prompt), so 10,683 characters become 2,105. Throwing the drawing away on arrival would have saved
nothing. **Measured** on three words, one request each, through Claude Code and not the gateway:
Haiku took 15, 25 and 36 seconds with drawings, and 9, 6 and 8 without. **Cost:** a word that
cannot be photographed then has no picture, for every reader. Every word is then without a
drawing, so photographs are looked for more often, and that request was not in the times above.
Instructions the owner has reworded may not have the marks the cut is made at; they are answered
with a last line instead, which should save the writing but not the reading.

**The gateway beside the database (25 December 2026).** Some of the wait was never the model's.
`runs.ms` counts only the model, so nothing in the log showed it: `/me`, which asks no model
anything, took 4 to 10 seconds. Supabase runs a function near the reader, here Mumbai, and each
request reads the database in Stockholm about ten times in turn. Asked for in Frankfurt the same
request took about one second (`toGateway` in `index.html`, and the same in `admin.html`; it
carries the voice, the spoken tests, the console and the closing of an account too). **Cost:** a region asked for is not
left by itself when it fails. The booklet leaves it only after asking again, signed in, and
getting no answer from the gateway itself, since words sent twice are charged twice. A reader elsewhere gains less, but the
database is in the same place for everyone.

The softer rule before this one had Haiku putting English beside the Arabic, so rule 7 now says the clarifier is
in Arabic too. No later run showed it again; whether the longer rule was the cause is not known.

Refresh on *pontiff* offered six playgrounds named after a Mr Pontiff. A word with a drawing is
never sent to the gateway's search, which is where the better search words come from, so the icon
fell back on the bare word. The reply now gives them itself, as `q`, beside a drawing only.
Nothing filters what they find: "pope portrait" gave four portraits and two caricatures. And a
role known on sight that comes back with no drawing is no longer refused a photograph by the
gateway; a bystander still is. Small pictures are cut from near the top, since the middle of a
portrait is its chest.

Five libraries were tried on the same eight searches. Commons had the right picture in its top
three for all eight, every licence allows any use, and it needs no key. Openverse is mostly
Flickr, with almost half its results barred from commercial use or change; the Smithsonian and
the Art Institute matched words in titles rather than objects ("radish" found a seashell,
"blister" a self-portrait), and the Art Institute's images would not load off its own site;
The Met's search answered 410 Gone. Pixabay needs a key and was not tried.

Commons' first result is not enough — "blister" found blister beetles first — so the gateway's
`/picture` (`enrich/pictures.ts`) is three steps: the model says which words name a thing and
what to search for; the booklet searches Commons and sends back the first three; the model is
shown the three images and picks one or none. A wrong picture is worse than none, so none is an answer. The
search phrase matters as much as the choice: on the mock, "blister on skin" and "apothecary
shop" found the wrong things where "blister foot" and "apothecary shop interior" did not.
The images are fetched by the gateway and sent as data, since Commons asks clients to name
themselves. It asks for Commons' standard widths, 500px for the card and 250 for the model:
asked for 640, Commons answered with 960 at up to half a megabyte. Its thumbnails come from
`thumb.wikimedia.org` now as well as `upload.`; the first live search kept none of them until
both were allowed. A lookup is logged as a run of no words, so failures show in the console
and it is not charged against the allowance — words already enriched are not words again.
Known gap: nothing limits how often a reader asks.

**The search is the booklet's, not the gateway's (25 December 2026).** The gateway made it at
first, and from 20 December no lookup found anything. Commons answers a search from a program
"too busy" nearly every time, as a 200 with an error inside, and the gateway read that as "no
such photograph". Tried side by side in one minute from one connection, a browser was answered six
times in six and the gateway's request once in six. Asking again was tried and rejected: two
words in three were still refused after five tries in fourteen seconds, and then came 429. Nor
does the gateway pretend to be a browser. So it is asked twice, for the words to search by and
then to choose, and a search that did not go through leaves the word *No picture yet* with a way
to try again. What it costs: a second request, and the search words for a thing now go to Commons
from the reader's browser without a press, as they already did when the icon was pressed. The
gateway will fetch only from Commons' own file hosts, since the addresses now come from outside.

A photograph is stored in the existing picture column as `{src, by, lic, page}`, not in a new
column: its licence wants the author and licence shown, a bare address has nowhere to keep
them, and `merge_words()` and the carry-across in `mergeArray` already move `i` untouched.
`picOf()` accepts a photograph only from Commons' file hosts and links its credit only to a
Commons file page. The booklet asks only with a gateway, and only for words with no picture:
while the words that came back are being read, or after the merge where they are merged
without being read. Photographs are loaded from Commons each time, not copied: offline, a card shows
no picture rather than a broken one.

**The picture and the field are settled before Keep (December 2026).** The search used to
start after Keep and report nothing, so a reader kept words without knowing which had a
picture, and "none was found" looked the same as "still looking". It starts when the words
come back now (`lookAhead()`), and each row says which it is: looking, the picture, *No
picture*, or *No picture yet* when the search did not go through. A picture can be enlarged
and left out. Keep never waits: an answer that comes after it goes to the cards, and one that
comes in the middle of the save waits for the save, since until then nobody knows which of the
two it is for. Words already asked about are passed to `mergeArray` as `looked`, so they are
not asked, and paid for, twice. What it costs: a search for words that are then thrown away.

A picture the reader does not like is changed by an icon on it (`anotherPic()`): each press
shows the next, and the one showing is what is kept, ahead of a drawing in the reply. The
search goes from the browser straight to Commons (`commonsPics()`), by the phrase the gateway
found for the word, or the `q` that came beside a drawing, or, where there is neither, by the word itself. No model is asked, since the
reader is the judge, so it spends nothing; what it costs is that nothing filters the results,
and a word for an idea finds whatever is called by it — "opulence" finds a shop. The word does
go to Commons from the reader's own browser, as the request for its picture already did. A
menu of six pictures with a search box was mocked first and turned down as more than the
question needed, so there is nowhere to type other words. Animations are left out, at up to
13MB each, and so are numbered copies of one picture.

One row is open at a time, and a press on any row closes the picture that is open
(`openOnly()`). Only the small picture used to close the large one. The large one has a fixed
frame, so that neither the list nor the icon moves as pictures of different shapes go by.

The tag that says where a word is filed is now what you press to change it, with the same
menu a card has (`fieldMenu()`). On a phone the meaning runs under the picture rather than
beside it: beside it, four rows grew from 576px to 748; under it they grow from 524 to 583
(the first pair was measured with a desktop scrollbar in the way). On a tablet and a laptop
the column costs 2px.

The picture moved into the opened card, between the meaning and the sentence, shown whole with
its credit. It was a quarter-strength drawing in the corner behind the text; a photograph at a
quarter is a stain. Three placements were mocked on real cards: that corner, a thumbnail
beside the word, and inside the opened card. Inside was chosen: the thumbnail had to shrink to
48px on a phone and the square crop cut the subjects. Measured, the tallest opened card grows
from 432px to 744px on a phone, and nothing changes at rest. This reverses an earlier decision
that a drawing shows on a closed card, because it is what the word looks like: with a
photograph it is also the answer, and it now comes after the reader has had a chance to recall.

That placement was right about *when* and wrong about *how big*. Shown at the card's full width
and up to 260px tall, the picture made every opened card that much taller on a laptop as well as
a phone, and a drawing such as alchemy's flask sat alone in a wide empty panel. Three ways to
make it smaller were mocked on five real cards (two drawings, three photographs, one of them a
tall print) and measured with all five opened: a shorter full-width picture saved 12-19%; the
picture beside the text saved 33-36% on tablet and laptop but only 12% on a phone, where the
card is too narrow for two columns; a thumbnail beside the Arabic saved 37-45% at every width.
The thumbnail was chosen. It is 64px wide and exactly as tall as the Arabic box beside it (or
the meaning, for a word with no Arabic), so both its edges line up with the box's; a fixed
64px square hung below a one-line gloss and stopped short of a two-line one. A tap grows it to
the card's width with its credit, a second tap or closing the card shrinks it. It is a
button, so the tap does not reach the card and close it. What it costs: a photograph says
little at 64px, so seeing one properly takes a tap. The mock's first measurements were wrong
twice over, and are recorded so the method is not trusted blindly: the frame was squeezed to
the narrow pane, so "768px" was really 463, and the first pass ran before the fonts and the
tall photograph had arrived.

Two corrections after it shipped. A drawing sat on a white tile, chosen to frame it; on the
card it read as something stuck on, and it turned to the card's grey tint when it grew. It is
on the Arabic box's own tint now, small and grown, and enlarged by a third in the thumbnail,
where fitted whole the alchemy flask was a speck; a wide scene then reaches the tile's edges.
Of three ways mocked (that tint, no background, the tint with the drawing enlarged) the reader
chose the last. And the thumbnail moved to the left of the Arabic. On the right it sat just
past the box's gold rule, so the rule ran between the gloss and its picture; on the left the
box keeps its rule on the card's right edge, as on a card with no picture.

**A closed card says it has a picture by a turned-down corner.** With the picture inside the
opened card, and most cards without one, nothing told a reader which cards were worth opening
for it. Three markers were mocked on real cards: a small icon on the number's line (tried
beside the number, then at the far left, in three shapes: a picture frame, `FIG.`, photo
corners), a 26px peek of the picture itself by the buttons, and the card's top-right corner
folded down. I recommended the icon, at the far left as `FIG.`: the fold is faint on cream
paper against the night page, it sits beside the ⋯ button, and in a real book a turned-down
corner means "I marked this", which a later bookmark feature might want. The reader chose the
fold, as part of the card rather than a symbol added to it. Its outer half is the page's own
night, so it reads as folded away rather than as a smudge; it goes when the card opens, when
pictures are switched off, and in print, where it would be a dark triangle on white. A
screen reader is told "With a picture." after the word, since the fold is only drawn. If a
bookmark is ever wanted, this corner is the thing to revisit.

**The escape hatch — "Add as needs-detail now".** Inserts the words with `f: null` and empty
everything. Anything without a definition renders in the synthetic "Waiting for detail"
section at the top of the book; the words are searchable immediately and move to their real
field when enriched. The batch is measured against the book *and against itself* first, so a
word already captured, or two typings that normalise alike, cannot be inserted twice.
"Queue the N waiting" loads every bare word back into a fresh prompt.

**The object reply.** The paste handler unwraps `{fields, words}` before anything else,
creating the proposed fields and then handing on the bare array — so `mergeArray` still
receives an array and still knows nothing about where it came from. Every `"f"` in the reply
is checked against the fields that are *about* to exist before any of them are written,
because `mergeArray` can only validate against `FIELDS`, which is exactly what has not been
saved yet. A reply that does not hang together writes nothing at all.

### 3.6 Rendering — `render()`

Rebuilds the entire book from `W` on every change. Sections come from `FIELDS`, plus up to
two synthetic ones at the top:

- **Waiting for detail** (id `0`) — any word with no definition.
- **Unfiled** (id `-1`) — a word that has a definition but no field, *or* a field id that
  is not in `FIELDS`.

That second clause is the load-bearing one. Together the three tests are exhaustive and
disjoint, so every word in `W` renders exactly once no matter what `f` holds — which is
what lets a field be deleted without its words falling off the page. They are released to
Unfiled rather than lost.

Within a section the words are sorted alphabetically by `localeCompare`, at base
sensitivity. Insertion order meant something only to whoever typed the list; a field of
thirty is findable by eye only if it reads like a glossary. The card numbers follow the
render, so they number the page rather than the history.

Cards are built as HTML strings and
everything model-authored goes through `esc()` first — including before the `*asterisk*`
transform, never after, because a signed-in session token lives in this browser and an
unescaped card is how someone would take it. Each card also carries a flattened
`data-s` string, which is the entire search index.

`applyFilters()` is the only thing that sets `display` on a card. The search box and the
mark filter — All / Not yet / Learned, three segments in the bar — are two questions about
the same card, and one function answers both before hiding any section with no visible card
left. Two handlers hiding on their own terms would undo each other: a keystroke would bring
back a card the filter had just taken away. Ticking a card that the current filter no longer
wants fades it out over 160ms rather than dropping it on the frame, so the next card does
not spring up under a finger still coming down.

**A newer version is offered (December 2026).** The worker answers with the copy it has and fetches
the new one behind it, so a publish was seen on the opening after next, and on an iPad that wakes the
same page for days, not at all. The booklet now asks when it opens and when it is come back to, at most
once a minute, and floats *New version* over the bottom of the book. Pressing it reloads and brings
back the search, the marks, the field, the open card at its height, and anything pasted into Add and
not saved. Three places were mocked: a fifth item in the menu, which covers nothing and is easy to
miss; a bar under the search box, which takes 40px; and this, which the reader chose.
There is no version number to trust, so the page's own scripts and styles are compared with the
published ones. **Cost:** it covers part of a card until it is pressed; a publish that changes only the
markup is not noticed, and arrives as it did before; and the page is asked for once more at each
opening. Ignored, the new version still comes by itself at a later opening.

**The rail holds still on a tablet held upright (December 2026).** Between 720 and 1179px it was
`position:relative`, for the fold button to stand against, which undid the sticky it has at every
other width, and the four destinations went up the page with the cards. Sticky holds the button too.

**The book by keyboard (December 2026).** Shift and an arrow open the card beside, above or below;
with Ctrl as well, up says the open card's word and down its sentence, the same way round as in
Study. Plain arrows always scroll. They were first to move between cards while one was open, which
would have stopped the page scrolling under a reader who had only opened a card.
The open card holds its height on the screen and the book moves behind it. Two others were tried in
a running mockup: scrolling only when the card would not fit, where going down opened every card on
the bottom edge with nothing visible below; and keeping the next row in view. The reader asked for
this one, where they set the height by scrolling or by where they open a card. It is remembered from
press to press, so a stop at either end of the book does not lose it.
The keys keep out of the boxes, a selection, the sheets, the panels and Study, whose arrows are its
own. By link has no rows, so only the reading keys work there. **Cost:** the page moves at every
press up or down, a card opened at the very bottom hides what is under it until the reader scrolls,
and nothing in the app names the keys. Three lines in *View* did for a day; the reader had not
asked for them and took them out.

**The line through a learned word is lower (December 2026).** A `line-through` ran at the height of
the bar of an *e*, and on the reader's tablet a crossed *c* was read as one. It is an underline
raised to `-.21em` now, since a line-through cannot be moved: 16 to 18px down the word, where the
bar is at 14.5 to 15.5 and the old line was at 13 to 15. The first height chosen by eye, `-.29em`, was
14 to 16, on the bar itself, and only measuring showed it. Mocked and turned down: a faded word, a
pressed tick, a "Learned" watermark and a stamp (too much, on a book where nearly every word is
learned), darker paper, a ribbon on what is left, a line under the word, a highlighter, and the
line in the field's colour. **Cost:** the word looks a little less crossed out, and the line still
passes through the foot of the *c*. Not yet seen on the tablet.

**Every field keeps the same columns (December 2026).** The grid was `auto-fit`, which drops the
columns a field has no card for, so under Not yet a field's last word was centred and wider than
its neighbours: 560px against 445 at 1194 wide. It is `auto-fill` now, and a card has one width
and one left edge at each screen size. **Cost:** a bare space after a field's last card, widest
where three columns fit; there a field of two words also has narrower cards than it had, 458px
for 560 at 1695 wide.

**The book by date (December 2026).** The reader could not find again the words they had just
added: alphabetical inside each field scatters an evening's words over eight fields. *View* has
*In what order: By field / By date*, remembered on the device. By date the headings are days,
newest first, each with its count. Three ways were mocked in running copies of the app. *Added: last 7 / 30 days* in the test picker tests a whole week in one go and combines
with a field, but only tests, and made the picker 69px taller on a 375×812 phone. A *Newest*
row on the picker's shelf was the fewest presses, but only tests, and always twenty. The reader
chose the timeline, the only one where the new words can be read as well.

- `bookByDate()` moves the cards `render()` has just built; it does not build its own. So a card
  keeps its number and its field's ink in both orders. The correction to the paragraph above:
  by date, the numbers do not run down the page.
- The date is the row's `created_at`, carried on the word as `t`. New detail for a word keeps
  it, as `merge_words()` keeps the row; a corrected spelling is a new row and so a new date.
  Days are the device's calendar days, not 24 hours.
- `applyFilters()` asks a field of the card by date, not of the section.
- Each day first had a *Test these* button, which opened the picker on that day's words alone.
  The reader had it taken out once it was in use: the timeline is for finding and reading, and
  Study is where a test starts. The code behind it went too (`fcDay`, in fc363b5).
- A *New* mark on cards never opened was mocked ten ways after that and turned down; the
  timeline already answers which words are new.

What it costs: a day's words cannot be tested on their own; a field is told by its ink
alone; and words with no date sit under *Earlier* (on a device with no account, everything added
before this, and the starter pack).

**The book by link (December 2026).** A link showed only on one opened card, so the reader had no
way to look at the words that belong together, and asked for a tree map or a mind map. *In what
order* has a third answer, *By link*: each family of linked words drawn as its own small map,
largest first, a solid line for *Close in meaning* and a dashed one for *Sounds like*. Three ways
were mocked with example links on the reader's words. *One word in the middle*, its links round
it, is the truest mind map but shows one family at a time and needs a list of every other word
under it. A *tree map* of the fields shows how many words are linked and not which goes with
which, which was the question. Links are made two at a time, so they make many small
families and not one tree; that decided it.

- `mapLay()` arranges a family: linked words pull, near ones push, from up to ninety starts, and
  the best is kept (no word on another, no line through a word, no lines crossed, then the
  shortest). The starts are fixed, so a family looks the same each time. A phrase wider than the
  page wraps.
- The cards are still built by `render()` into sections this view hides, so `applyFilters()`
  asks them what it always did, then `drawMap()` draws the families with a word left. A family
  stands whole: half of one would say that a word has no links.
- **The card opens under its family's row.** It was first mocked as a sheet fixed over the map.
  The reader found that at the foot of the page, with no scroll left, it covered the word just
  pressed. Now nothing above the card moves, and the page scrolls to show the card only as far as
  the word stays under the bar. It is the word's own card, moved there and put back.

What it costs: a long page on a phone with many links, and a bare one with few; the families below
move down while a card is open; and on a 320×568 phone most cards run past the foot of the screen.
**Not verified in a browser:** links that come from an account, since the tests run signed out;
they come through the same `linkAll()` the cards use.

### 3.6a The shell

Everything used to hang off one sticky toolbar: the search box, the mark filter, two reading
lenses, a mode, a settings menu and a running tally — seven controls of three different kinds
in a single row. It held that row only above 1400px. Between 1400 and 720 two media queries
tightened the gaps, the padding, the letter-spacing and the search box's minimum to buy back
the forty pixels an iPad in landscape was short of. Below 720 the compromise gave out and
four of the seven folded behind a `⋯`. Underneath the bar hung three panels — Add words,
Settings, Edit fields — which meant the app's whole navigation model was one bar and a
drawer, with nowhere to put anything new.

What stands there now is an app shell: **Book, Add, Study, You**, in a sidebar at 1180px and
up, a 78px rail with the field index beside it between 720 and 1180, and a bar along the
bottom under 720. `.shell` is a two-column grid and that is the whole of the layout; the
three arrangements are three `grid-template-columns` and a handful of rules about which way
the rail runs.

**The page is still the scroller.** The nav is `position:sticky` with `height:100dvh` rather
than a pane with its own overflow, and the head above the book is sticky the way the bar was.
That is deliberate and load-bearing: `keepStill()`, every `scroll-margin-top` in the
stylesheet, the print rules and the splash observer all assume the document scrolls, and a
shell that took the scroll away would have broken four things to tidy one.

Three modules went with the bar, and nothing replaced them:

- **`sizePanels()`**, `--barh` and `--panelmax`. A panel dropping out of a sticky bar had to
  be told how much room was left underneath it, measured on every scroll frame. A panel is a
  destination now, in the page's own flow, so there is nothing left to measure.
- **`openMore()`** and the `.bar-extra` sheet. Study mode and العربية moved into the View
  lens, Settings became a destination, and what is left in the head fits a phone in one row.
  There is nothing to overflow. (It fitted only while nothing was set. "View · All · by date"
  was too wide for the row, so the button dropped to a second one, until December 2026: see
  *The phone's filter is an icon* below.)
- **The swatch strip.** The eight inks with their counts sat on the cover, so the index of
  the whole booklet was gone on the first flick. `renderIndex()` draws the same list three
  times — a column for a screen with room for one, a strip of chips for a tablet that has folded
  the column, and the same chips inside the View lens for a phone — and all carry `data-field`,
  so one delegated handler serves them.

**`openPanel()` became the router.** It already knew how to show one panel and hide the rest;
it now also hides the book and the head, and lights the matching tab. `go(dest)` is the four
destinations on top of it, and Study is the odd one: the deck is a fixed overlay rather than a
view, so it opens over whatever you were reading and `fcClose()` hands the tab back.

**The field filter is the third question `applyFilters()` answers.** The search box and the
mark filter were always answered together there, because two handlers each writing `display`
on its own terms undo each other. Choosing a field in the index is the same kind of question,
so it goes in the same function — and it hides sections rather than cards, since the section
is the thing that carries the field.

**A card opens where it sits.** At rest it is the word, its part of speech, its meaning and
its speaker; `.card.open` adds the sentence, the picture, the caution and the Arabic. The
toggle goes through `keepStill()`, like every other change to a card's height. The speaker is never hidden:
hearing a word is the point of this booklet, and it stays on the card at every width.

**Study mode is how the book comes (December 2026).** At rest a card is then the word alone, and
its meaning waits for a tap, because a meaning already on the screen is read rather than
remembered. It is kept per device in `vocab-study-mode`, since a default that forgot being turned
off would be asked to go at every visit. What it costs: reading down a page of meanings takes one
press in the lens first, and switching the Arabic on shows nothing until a card is opened. It had
a reveal of its own, several cards open at once and a grown picture left grown; that went, and it
opens cards the way the book does, one at a time.

The search box goes to 16px on a phone. Below 16px, iOS Safari zooms the page in when the
field takes focus and does not zoom back out.

**The head sits above the chip strip on purpose, and the number is on the head rather than on
the popover.** The View lens hangs off `.head`, which carried a `backdrop-filter` then and has a
`z-index` still — and either builds a stacking context, which is a ceiling. The lens's `z-index:40`
counted only against its brothers inside the head; against the chip strip, a later sibling in
the same sticky wrapper, it counted for nothing, and the strip painted over the first 40px of
it. On a phone, which had the strip then, the lens's *Which words* heading was behind the
chips. A folded tablet still has both, and is where the test looks now.

Two things to keep in mind about that class of fault. The first is that the fix belongs on the
element that owns the stacking context, never on the thing inside it: raising the popover's
number changes nothing, because the ceiling is the head. The second is that `toBeVisible()`
cannot see it. The element was on screen, laid out, painted — and covered. The test asks
`elementFromPoint` what is actually under that corner instead.

**The phone's filter is an icon, and the fields are inside it (December 2026).** The head was
158px on a 375px phone with the book sorted by date: the search box, the View button on a line
of its own, and the strip of fields. It is 69px now. Keeping the strip and shrinking only the
button was mocked beside it, at 118px, and turned down for still having a second row. What it
costs: changing field is two presses instead of one, and the chosen field is not named on
screen until the lens is opened. A dot on the icon is there for that, because a filter nobody can
see looks like lost words. It was a number for a day, counting every setting changed from how the
book comes, and the reader found it confusing: a number beside a list of words reads as a number
of words. The dot means one thing, that a field is chosen. *Not yet* and *Learned* lit it too at first,
since they hide words as well, and the reader wanted it for the field alone; the cost is that on a
phone those two show only inside the lens.
Choosing a field closes the lens; the other settings leave it open.

### 3.6b Flash cards

A mode rather than a page: a fixed overlay over the book, opened from the bar. The picker
asks two things — **how to ask** (the word, or by ear) and **which fields** — then `fcPool()`
builds the deck: enriched words only, since a bare capture has no meaning to hide, and by
default without the ones already ticked. The deck is shuffled, lives in a local array, and
is dropped when the overlay closes. Nothing about it is persisted. Closing it part way gives
back the page underneath; a finished round of cards goes to the book, wherever Study was opened from.

The fields are checkboxes, so any number of them can go into one deck. `fcPool()` takes a
`Set` of field ids and `fcSel` holds the ticks, out at module scope rather than read off the
DOM, so a finished round returns to a picker with the same fields still ticked. Everything
the book cannot place — no field, or a field since deleted — falls into one bucket the
picker calls **Unfiled**, so no enriched word is unreachable.

Ticking is no longer starting: with several fields in play the deck cannot be built until
you say you are done choosing, so there is a start button carrying the running total. That
costs a single field one extra tap, which is the price of the other seven being reachable
together. Only the total is recomputed on a tick — a field's own count depends solely on the
skip setting, so nothing else on the screen can have changed, and re-rendering would take
the focus off the box just ticked. The skip setting does re-render, and a field it empties is
disabled and dropped from `fcSel` rather than left ticked and untestable.

One field keeps its own ink; a mixed deck belongs to no field and takes `--ink-1` rather than
borrowing a colour that would be a lie.

`.fc-body` centres with `justify-content: safe center`. The picker can be taller than a phone
— eight fields, both fronts, a start button — and plain `center` splits the overrun between
both ends, putting the heading above the top of the scroller where no scrolling can reach it
and the start button off the bottom. `safe` centres only while it fits. The guard is
`:not(.answering)`: the card screen does not scroll, and a card too tall for it scrolls inside
itself.

**The card that covered Close (December 2026).** The card had `max-height:100%` to do exactly
that, and it did nothing: a percentage of a deck with no height of its own is no limit. So on a
short phone held upright a turned card ran up over **Close**, which could not be pressed. With the
reader's 154 words it touched Close on 52 at 375×667 and on all of them at 320×568, where it also
hid the answers. The sideways phone below had been given the real fit, the deck and the card
shrinking in a column, for its own size only; it is every size's now. A shade along the card's
edge says there is more. A short phone upright also gives the card slimmer margins and drops
"Swipe to answer". What it costs: 5 of the 154 cards scroll at 375×667, and 145 at 320×568, where
the example is below the fold. Seen in Chrome only, not on an iPhone.

Both fronts turn over into the same full card, so there is one thing to learn rather than
two. On the ear front the circle is the single exception to *tap turns the card over*: it
replays the word, and it earns the exception by looking like a play button. By ear is
offered only when `fcCanHear()` finds a voice — a listening test with nothing to hear is
worse than no option at all.

`fcSpeak()` clears `current` before delegating, which makes the two speakers here behave
differently from the book's. In the book a second tap on the same button stops a sentence
part-way, and that is right there. Here it is wrong twice: the ear card speaks itself on
arrival, so the first press of the circle would have silenced it rather than repeated it,
and the circle and the pill are two ways of asking for one thing — pressing one after the
other should say the word twice, not say it and then stop it. Each control is also passed
as its own button, so the speaking highlight lands on the one that was pressed. Both are
real `<button>` elements: the circle began as a `<div>`, which put it outside the tab order
and left it unnamed to a screen reader.

Turning an ear card over removes its listening face — circle, waveform and the row of dots
standing in for the hidden word — and drops the narrow listening width. All three were
answering a question that has just been answered, and leaving them made the card top-heavy
with its text cramped into 340px. The revealed word then moves up to lead the card: left
inside the reveal it sat beneath a horizontal rule, so the card appeared to begin somewhere
above its own top edge.

Two pieces of copy are dropped on turning for the same reason — they describe a state that
has passed. "Tap to turn over" goes (its 22px top margin had been holding it clear of
content the ear card sheds, so leaving it stranded that margin at the top of the card), and
the hint beneath the buttons stops saying *turn it over* and says *swipe to answer*. Turned,
both fronts are the same ordinary card: word, part of speech, rule, meaning, gloss,
sentence, replay.

The turn is animated, and `fcReveal()` exists so that it can be. The obvious build — two
faces in one box, one rotated 180° behind the other — does not work here, because the faces
are different sizes: the listening card is 340px and short, the answer 560px and tall, and a
two-faced box has to be one height. So `fcTurn()` rotates the card a quarter turn onto its
edge, calls `fcReveal()` while it is invisible, drops it to −90° with no transition and
swings it back. The change of size happens at 90°, where there is nothing to see. The deck
carries the `perspective`; without one the rotation is an affine squash rather than a turn.
Anyone who has asked not to be moved gets `fcReveal()` on its own. The inline transform is
cleared at the end, because from then on the drag owns it.

Answering is a swipe, with buttons and arrow keys saying the same thing. **The pointer is
captured only once the drag has committed to the horizontal, never on `pointerdown`** —
capturing early retargets the subsequent `click` to the card, and since both speakers sit
inside the card, every tap on them was being swallowed and read as "turn the card over".
It survived a first round of testing because a programmatic `.click()` fires no pointer
events at all; only a real click reproduces it. Dragging is live only once the card is face up, so a swipe can never grade a word that was never looked at,
and `fcNext()` turns a face-down card instead of recording an answer — answering before
looking is how a reader fools themselves. The first ten pixels of a drag decide whether the
gesture is a swipe or a scroll and it stays decided, because a slightly diagonal flick that
both scrolls and answers is unusable; `touch-action: pan-y` leaves the vertical to the
browser. **I know it** and **Again** write through `setLearned()` — the one place a ✓ moves — so the
book's card, the tally and the *Not yet* filter update together and cannot drift apart.
**Again** pushes the word to the back of the deck rather than dropping it, and takes its ✓
off. Until December 2026 it did only the first: a word already ticked — dealt because *leave
out the words I have already ticked* was off — kept its ✓ through a miss, so a test could
only ever raise the tally. A missed word is held unticked for the rest of the round
(`fcHeld`): when it comes round again and is known, it is not ticked, because its answer was
on screen a minute earlier and remembering the card is not knowing the word. The cost is
that a word honestly known the second time waits for a later test to be ticked. The end
screen counts the held words as *left unticked for another test*.

**Slipping (December 2026).** A word the reader had ticked and then misses — *Again* here, a
hint or a miss in the spoken test — goes into Slipping and loses its ✓. It comes out after
right answers on **two different days**: right twice in one sitting is remembering the card.
A miss while it is in the pile starts it again. The reader asked for it because ticked words
were being forgotten with nothing to show for it. Three designs were weighed: this automatic
pile; a flag the reader sets by hand, which relies on noticing, the very thing that fails;
and spaced repetition, which changes what a ✓ means. A clickable mockup was approved before
any of it was built; mockups are not kept in the repository.

It shows in three places. The picker has a **Slipping** row, dashed and in no field's ink
because it gathers from all of them, shown greyed when empty so the pile can be found before
it is needed. It sits **under the fields**, beside Sounds alike, on a shelf headed *Across
every field* — see the paragraph on that shelf below. It deals its words ticked or not — one right answer ticks a word
again, and leaving it out then would strand it. Over a turned slipping card, outside the card
because it is the booklet speaking about the word, a line says where it stands (*Right on 18
Dec. Know it today and it leaves.*); it waits for the turn, because before that it would be a
hint. The end of a round lists what moved, going in first.

One record a word, `{since, right, last}` — `right` 0 or 1, `last` the day of that right
answer so a second one the same day is recognised. The logic is `slipMiss()` and
`slipRight()`, which both tests call. Signed in, and once `supabase/slipping.sql` has run, it
is the word's `slip` column; until then, and signed out, it is on the device, carried up the
first time the column appears. **Not verified in a browser:** the account path, since the
tests run signed out; it mirrors `tested`, which is.

**Words that belong together (December 2026).** Two of the reader's words can be linked as
*close in meaning* or as *sounding alike*. Asked for because near words, often filed in
different fields, were being learned apart, and because some pairs (*flagrant*, *fragrant*)
are confused by ear. A new word is linked by itself to the one it is closest to in meaning, and
to one it could be mistaken for by ear (at the end of this section); any other link is made by hand: **Link to a word** in a card's ⋯ menu opens a
sheet with the two kinds, a search over the reader's enriched words, and Link / Unlink on
each row. Each press is saved at once and repaints both cards; Done only closes.

On the card the links sit under the example, as small names in their own field's ink, each
going to its card — a search or filter hiding that card is cleared first, because a link that
leads nowhere is worse than one that loses your place. They were off until asked
for, as the reader first wanted, and are **on by default** since 25 December 2026 (below), with a
**Linked words** switch in View beside the Arabic one, and only on an opened card. The switch is a class on the body, not on each card, so a card drawn later
needs nothing done to it. The label (*Close in meaning*) shares the first line with the
words; on a line of its own, as first built, it cost 18px for two words of label.

**Which cards have links (25 December 2026).** The switch above is now on from the start, at the
reader's word, and remembered under `vocab-links-show`: it forgot the answer on every reload, which
did not matter while off was what everyone got. A closed card says that it has links, and how many,
in a tag beside its kinds of word (`linkTag()`); pressing it opens the card at them. 59 of the
reader's 257 cards have links, and before this the only way to know was to open each one. Mocked:
a mark by the number, a mark in the number's place, the linked word named at the foot, a second
card behind, a dot for each link in its field's ink, and this. The reader chose this one. **Cost:**
it stands among the kinds of word and is not one, so it has no fill; and at 320px one card with two
kinds of word (*consort*) grows a line. The View button names the switch only when it is off, since
naming it always took a phone's head to two rows.

**A shorter opened card (December 2026, the same month).** With the links and the Careful
note an opened card passed 430px on a phone. Measured on *blunt* at 375 wide, the parts an
opened card adds were: Careful 65px, Arabic 64, the example 59, the links 59, and the
**Hear the sentence** pill on its own row 32. Three ways were mocked on the reader's own
cards (*eunuch*, *gelded*, *brazen*): tighten (nothing hidden), the Arabic only with its
switch, and folding Arabic, Linked and Careful behind labels. The reader chose the first.
Where the sentence's speaker should go took a second round: after the sentence's last word
(disliked: it hung off the line's end, and sat alone on a line when the sentence filled its
last); on the ink rule; beside the word's speaker; and in the sentence's top right corner,
first with the whole sentence as the button. The reader chose the corner with only the icon
as the button, so pressing the sentence still opens and closes the card as it always did.
The speaker is a 26px circle answering a tap 44px across, level with the sentence's first
line, and `.ex` keeps 38px clear for it. **Measured:** *blunt* opened, with one link and its
Careful note, went from 430px to 378 at 375 wide, and is 353 at 768 and 1280. **Cost:** the
sentence's text is 38px narrower, so some sentences take a line more; and "Hear the
sentence" is no longer written, only drawn — its name is in the button's label for a screen
reader.

The **Sounds alike** row in the picker, beside Slipping and drawn the same way, deals every
enriched word with a sound-alike link, ticked or not. Each is asked as a **choice card**: the
reader's own example sentence with the word taken out, and two buttons, the word and one of
its sound-alikes. This tests the very mix-up the link records; a meaning card would only show
the other word afterwards. Both choices are in their plain form even where the sentence
inflects (*rodents*): offering one inflected and the other not would give the answer away. A
word with no marked example is asked by its meaning. After a choice, Space, Enter or → goes
on with the verdict the choice gave, whichever arrow is pressed. A right choice is *I know it*,
a wrong one *Again*, with the same ✓ and Slipping rules. **Next** is the plain outline, not the
green of *I know it*: after a wrong choice a green button read as a pass.

**The arrows choose, before a choice (December 2026, correcting the above).** This card first
let no key answer before a choice, because the arrows mean *Again* and *I know it* everywhere
else and would have graded a word not yet chosen. That reasoning was right about grading, but
it left the arrows doing nothing at all here, so a reader moving through the test by keyboard
had to take the mouse on every Sounds-alike card. Now, while the card is unanswered, ← chooses
the left word and → the right one. They choose and never grade: the card stays, showing both
meanings, until Space, Enter or → goes on. Left and right are the order the two buttons are
drawn in; the card always offers exactly two, and they stay side by side even on a phone. The
key hint (shown from 1200px, like every key hint) reads *← or → chooses the word that fits ·
then Space or → for the next*.

What it costs: a stray arrow used to be ignored here and now answers the card for good, with no
undo. → pressed twice quickly is choose-then-go-on, which is the point, but means a reader
going too fast can pass a verdict without reading it. A held key's repeats are ignored on this
card for that reason: without that, holding → chose and went straight past the verdict. ← never
went back a card anywhere in the test, so nothing that worked before is lost; on the other
cards the arrows still mean *Again* and *I know it*.

**The shelf: Slipping and Sounds alike under the fields (December 2026, corrected the same
month).** Both rows were first built over the fields, across both columns, each with a
sentence saying what it held. That was wrong. On a phone they took 189px before the first
field, which started 243px below *Which words*, and they read as two more fields. They now
sat under the fields, until January 2027 (below), behind a rule and a heading, **Across every field**, as tiles a field's
size, dashed and in no field's ink. Their grid is the fields' own, so they are two to a row
where the fields are and one to a row on a phone; two to a row on a phone, *Sounds alike*
wrapped. Three ways were mocked — this shelf, round chips after "Also ask", and tiles tagged
"from every field" at the end of the grid — and the shelf's heading was then tried four ways
("Not fields · …", this one, the eight inks in a row, a sentence). The reader chose this
one: it names what the rows are rather than what they are not. **Cost:** the two sentences
are gone, so an empty Slipping row no longer says how a word gets in; the card line and the
end of a round still explain it. Measured with the reader's eight fields: the *Which words*
block went from 780px to 722px at 375 wide and from 491 to 418 at tablet and laptop width,
and the first field now starts 38px below its heading.

**Check again, and the piles back over the fields (January 2027).** The tests leave ticked
words out, so a word forgotten since was found only by chance, and with most of a booklet
ticked there was little left to ask: 10 words of 154 in the copy it was mocked with. *Check
again* deals the 20 ticked words that have gone longest without a test. Right, and the word
goes to the back of the queue; missed, and it goes into Slipping like any ticked word. Words
in Slipping are left out, having a pile of their own, and so is any word tested that day,
since a booklet with few ticks would deal the same ones over again. Any test counts, the
spoken ones too, and a spoken test takes the front of the queue, as it asks only eight. The
day is `checked` on the word's row (`supabase/check-again.sql`), and until that has run, on
the device. A word never tested goes by the day it was added. Three ways were mocked: this; a
few ticked words dealt with every field; and ticks that wear off after 60 days. The reader
chose this, which leaves a tick meaning what it did. **Cost:** it waits to be pressed.

A third tile on the shelf described above was 977px down a phone showing 734, and Start was at
1,096. So the picker was laid out again, and **the shelf is over the fields after all**. What
was wrong with it there the first time was its size, two full rows with sentences, 189px; the
three tiles are now one row, 67px on a phone. With it: the fields whose words are all ticked
fold into one line (*3 fields finished*); *All* and *None* are for the fields alone, where with
the piles one press had made a round of 50 words; *Leave out the words I have already ticked*
is beside the fields, the only thing it changes; and on a phone Start stays at the foot of the
screen. Two others were mocked: a switch between the piles and the fields, which needs no
scrolling but hides one half and cannot mix them; and a list where one press starts a round,
the quickest, but one pile at a time and three presses to test a field. Measured in the mockup
at 375×812: 408px to scroll became 181. **Cost:** Start covers a strip of the list on a phone.

**The kind of word (December 2026).** The reader wanted to practise the adjectives and
adverbs, to use them and not only know them. Above the fields a switch, *Kind of word: Every
kind · Adjectives & adverbs*, the same two-way control as *Ask me with*, so it reads as a
setting of the round and not as one more field. Turned on, every count is of that kind only —
each field, Slipping and Sounds alike — a field with none is greyed, and the round deals only
those words; a line under the switch says the counts have changed. A word tagged with a pair
("verb / adjective") counts. Not offered in a booklet with no such word. In the reader's 243
words: 67 adjectives, 4 adverbs and 3 pairs. Two ways were mocked: one more tile on the shelf,
*Adjectives & adverbs · 74*, beside Slipping; and this. The tile was one press and shorter
(722px became 776 at 375 wide, against 817 for the switch, whose first field moves from 38px
to 133px down), but it adds to what else is ticked: with *Character & Temperament* it gives
all 35 of that field, not its 21 adjectives. The reader chose the switch. **Cost:** one more
control, and while it is on, a field's tile means fewer words than it did a moment before.

One record a link, `{a, b, kind}`, `a` and `b` the two words' `norm` with `a < b`, so a link
survives re-enrichment. A link whose other word has gone is not shown, and comes back with
it. Signed in, and once `supabase/links.sql` has made the table, it is a row of `links`;
until then, and signed out, it is on the device under `vocab-links`, carried up the first
time the table is found. Offline, the last list this device saw is used.

**A new word links itself (26 December 2026).** Suggestions were first set aside as not
important. Then *squabble* came back unfiled and alone, to a reader who had *quarrel*: the
enrichment is sent the fields and never the words in them, so nothing could see it. Now, beside
the enrichment, `askNear()` sends the booklet's words to the gateway's `/near`
(`enrich/near.ts`), which names the one word, if any, that each new one means nearly the same
as. The new word is linked to it on Keep, and takes its field if it came back with none; a line
under the meaning says *Linked to quarrel*. One link only, and the other word's links are not
carried on. A field the model did choose stands: the reader's own links stay inside one field
only 2 times in 7. A word being written again is left alone, so that a link taken off stays off.

Mocked with buttons under each word, as pairs side by side, and as a question on the card; the
reader found all three too much, and asked for it to happen by itself. **Cost:** a wrong link is
found and undone afterwards, from the card. On fifteen of the reader's words it found 7 of the 9
partners they had chosen, nothing for the five that have none, and one that was doubtful. It is
a request of its own because asked inside the enrichment it found 6 of 9, and because, going at
the same time, it adds nothing to the wait: 4 to 7 seconds for three words, which take 25. The
words are held for it 4 seconds at most, and a failure is not said. It is not charged as a word,
since the reader did not press for it. Two words new in the same list are not compared with each
other, and a reply pasted by hand gets no link.

**Sound-alikes, in two steps (the same day).** They were first left to be made by hand. Asked
outright, the model found 3 and 5 of the reader's 10, linked *omnivore* to *omen*, and made the
meanings slower and worse: it has only the spelling to go by, and spelling alone puts
*transpire* beside *transpired*. Compared sound by sound, from the CMU Pronouncing Dictionary, 7
of the 10 came out nearest and close. But thirty more words, picked at random, gave four wrong
of five: *insolent* is as near *inherent* as *persevere* is to *severe*, for the ending and the
rhythm they share, so no score separates them. So the dictionary proposes, at most two for a
word, and the model is asked only how likely those are to be mixed up (`enrich/sounds.ts`). On
fifteen pairs it put the seven good ones at 40 to 75 and the eight wrong ones at 8 to 40.

At 70 it is linked by itself; from 45 it is offered, *Sounds like opulence* with a **Link**
button; under that nothing is said. The offer is the reader's own rule: linked without asking
only when it is about 90% sure. **That figure is not proven**: the limits were chosen on the
fifteen pairs they are judged by, and the model's number moves by five or so between runs
(*desecration* and *desertion* came to 45 and then 40). An offer not taken is not made again. A
sound-alike never files a word.

A chain stands before a meaning and an ear before a sound, in gold where the link is made and
grey where it is only offered. Both had the chain at first, and the reader had to read them to
tell one from the other. Sound on the right and meaning on the left was mocked too, and the
card's own small labels; the reader chose both on the left. **Cost:** two lines at every width.

The dictionary is a two-megabyte file in the gateway (`pronounce.ts`, written by
`scripts/buildSounds.mjs`), searched where it lies, so the reader's device never has it. **Cost:**
a word that is not in it gets nothing, which is 25 of the reader's 241 single words, and so does a
phrase. One question more to the model, at the same moment as the other, and only for words the
dictionary has something for: 59 of the reader's 256. Where words go in without being read
first there is nowhere to offer, so only the sure ones are linked. One from outside the booklet
(*egregious* — *gregarious*) is still not built. **Not verified in a browser:** the account
path, since the tests run signed out.

Every way of answering goes through `fcAnswer()`, which sends the card off the screen and
then calls `fcNext()`. The buttons used to call `fcNext()` directly, so a card answered by
button was replaced on the spot while the same answer given by swipe was thrown — one
decision with two different faces. `fcAnswer()` also guards the gap: a card already on its
way out ignores further presses, so a double-click cannot burn two words. Reduced motion
skips the throw and answers immediately.

Dragging works with a mouse as well as a finger and is left enabled at every width — there
is no page scroll inside a fixed overlay for it to fight, and it costs nothing to leave on.
What does change with the pointer is the wording: `fcTapText()` says *tap* on a coarse
pointer and *click* on a fine one, and it lives on the card because the card is the thing
being acted on. The line under the buttons stays empty until there is something new to say.

The answer buttons arrive **disabled** and are handed over by `fcReveal()`. Two presses to
answer a card you already knew is not an accident and not friction to be removed — it is
the method, and Anki works the same way: a deck you can tick without looking stops meaning
anything, because a word you half-remembered gets written into the book as learned and the
*Not yet* filter stops showing you the one word you needed. What was wrong was that the
buttons looked live on a face-down card and, when pressed, quietly turned it instead. A
control that does something other than its label is worse than one that waits its turn.

The answer controls move with the grip, not the width alone: a row across the bottom on a
phone, the two bottom corners on a tablet where the thumbs already are, and a centred pair
with the keys named beneath them on a desktop, where there is no thumb to reach with.

**A phone held sideways (December 2026).** At 844×390 a phone is wide enough for the tablet
layout, but only about 250px of the screen is left for the card, and nothing limited its
height. A turned card is roughly 370px, so it ran up under the count, with its word cut off,
and down over both buttons. Locking the phone upright was rejected because an iPhone ignores
a web page's request to stay upright, and reading on a phone in a stand is a real use. Three
fixes were mocked on the real card at 844×390, all measured on a turned card:

- **Fit the card to the space and scroll the rest:** 149px of 368 on screen.
- **Move the buttons to either side:** 259px of 392. The card goes taller because it has to
  be narrower, so its text wraps more.
- **Tighten everything (chosen):** 251px of 263, and the whole card at 932×430.

The chosen fix keeps the tablet's own layout and makes it smaller: the word at 30px instead of
46, the Arabic at 17 instead of 19, less padding, corner buttons 180×45 instead of 210×57, and
no "Swipe to answer". The fit sits underneath it, so a longer card scrolls inside itself
instead of covering anything. The cost is smaller type on a sideways phone. It applies only
to `(orientation:landscape) and (max-height:500px)`, so a tablet and a laptop are unchanged,
and a test holds each side of that line.

`loadProgress()` re-applies the ✓ marks to the freshly built DOM and then re-applies the
filter over it, which is why it always runs immediately after `render()` — a merge would
otherwise leave the filter showing a page it no longer describes. It marks the union of
`store.doneList()` and the in-memory `done` set: on a device that quietly refused to save,
the store's word alone would rub out ticks the tally still counts.

### 3.6b Running to the edges

Added to an iPad's Home Screen the app owns the whole display, but it was stopping short of
it: the strip holding the clock and the battery was not the booklet's navy, so it read as a
page pasted onto the screen. Everything iOS needs was already in the markup —
`apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style: black-translucent`,
`theme-color` — except `viewport-fit=cover`, without which iOS insets the web view to the
safe area and `black-translucent` never gets to mean anything.

**`black-translucent` turned out to be the wrong half of that, and went in December 2026.**
iOS 26 blurs the top of a Home Screen app, about 105pt down, so on an iPhone the search box and
the number on the filter looked faded until the page was scrolled. It was first looked for in
the number's own styles, which were solid. Safari leaves the blur out only where it paints a
solid bar behind the clock (`_updateFixedColorExtensionViews` in WebKit's `WKWebView.mm`), and
it paints none while the page claims that space, which is what `black-translucent` does. Without
it the page starts below the clock, and Safari colours the bar from whatever is fixed at the top
centre: `.topstrip`, 12px of navy in the 12px every screen already leaves clear. Moving the head
down out of the blur was the other way, and would have spent 40pt of every phone screen on it.
The rules are from WebKit's source and github.com/rexdotsh/ios-pwa-top-blur; no test here can
see the blur, but an iPhone with the icon added again showed it gone. The strip then cut the top off
the number then on the filter, which stood 6px above its button; the dot there now is level with it.
Anything in the head has to stay out of the first 12px. On an iPad the bar behind the clock follows other rules, and was not checked.

iOS always draws the clock and the battery; no web app can remove them, and only Safari's
Fullscreen API can hide them outright, which does not apply to a Home Screen launch. What
changed is that the background now runs underneath them.

Covering the whole screen makes the whole screen ours to keep clear, and nothing in the repo
used `env(safe-area-inset-*)` before. The insets are added to padding that already existed —
the cover's top, `.wrap`'s gutters, `body`'s bottom, all four sides of the flash-card overlay,
and the signed-out grid — so on anything without insets they resolve to `0px` and the layout
is what it always was. The panel's is subtracted in the stylesheet rather than in
`sizePanels()`, because a stylesheet can read `env()` and a script cannot.

The sticky bar takes its inset only while it is stuck (`.bar-wrap.stuck`, set from the rect
`sizePanels()` already holds). Padding it unconditionally would have put the same ~24px back
above the toolbar in the middle of the page, which is the measurement the bar was cut down to
save in the first place.

**An installed Home Screen app caches the meta tags from when it was added**, so
`viewport-fit` does not reach an existing icon: it has to be deleted and re-added.

### 3.6c Settings, and the two actions that ask

Settings held three kinds of thing in one flat list: three doors to other panels, a bulk
action, and four preferences. A reader after the download had to know it lived under a gear
beside a voice picker. They are grouped now — **Your words**, then **This device only**, then
**Starting over** — and the middle line is the app's own, not a new one: words, marks and
corrections follow the account, while pictures, voice and speed are per-device on purpose.
The two actions there is no way back from sit together and last, standing open with
the rest.

**Keep a copy was removed on 2026-08-29,** and `download()` and `serialise()` with it —
nothing else called either. It offered a `words.json` and a `progress.json`, and it dated
from before accounts, when a download was how a word survived closing the tab. It is worth
naming what went with it: there is now no export at all, so a copy running with no Supabase
project behind it keeps words in the browser and has no way to get them out. Four messages
that pointed a reader at that button — the merge confirmation, the add-words hint, the
account hint and the accounts-are-not-set-up panel — were rewritten to stop promising it.
`automerge` looks like a preference but persists on the account through `/me`, so it stays
with the doors, under the one it changes.

**Empty this booklet** moved here out of the account panel. It acts on the booklet, not on
the account, and it now stands beside the other thing that acts on everything.

**Reset marks moved here out of the toolbar, and it asks.** It wore the same pill as Study
mode and fired on a single click — `done.clear()` and `store.clearDone()`, every tick gone
from every device — which made the cheapest gesture in the app the one that threw away every
decision in it. Removing a single word already asks twice. Now this asks too, and the
confirmation names the count, because "reset marks" does not say what you are about to lose
and "Reset 55 marks" does. The button is disabled
when nothing is marked, and `openPanel()` calls `resetIdle()` and `emptyIdle()` whenever
Settings opens, so neither confirmation is ever found half-open and the disabled state is
recomputed against a count that moves while you read.

**The panel is one grid, three columns wide.** `#settings` carries
`auto minmax(240px,1fr) minmax(180px,auto)`, and the groups and the rows are both
`display:contents`, so every row's three cells — name, reason, control — fall through into
the panel's own columns rather than into columns of their own. That is the whole of the
alignment: laid out row by row, each reason began wherever its title happened to end and no
two controls shared an edge; even a grid per group left three different title columns,
because a group can only measure its own rows.

Both columns that can flex carry a floor, and they need one each. The control column was
`auto` first: sized to the widest control in the panel — then Keep a copy's two buttons — it held
that width on a narrow screen too, and since the `1fr` reason column had a min of `0` it
absorbed every pixel of the shrinking and collapsed to 76px on an iPad held upright. With a
floor on each, the control column is what gives, and those two buttons stack, which is the
right row to sacrifice.

That held down to about 1024px and no further, which is not what this paragraph used to
claim. `152 + 240 + 180` and two gaps is 612px, and an iPad held upright leaves the panel
435 once the rail and the field index have taken theirs — so it overflowed by 132px and put
a horizontal scrollbar under the whole app. Floors stop a column collapsing; they cannot
make three columns fit in the width of two. Below 1024px the panel stops being a grid
entirely — see 3.6d.

That is also what fixed the confirmations. They live in the control cell and wrap inside it,
so a row grows downward while its right edge stays where every other right edge is — the two
bulk actions no longer need blocks of their own, and no longer start at the left margin while
eight other controls sit on the right.

**An empty cell is still a row.** Both bulk rows keep a `<p class="note">` for their
confirmation to speak on, and a childless `<p>` is a grid item like any other: its own bottom
margin claimed an 8px track under each of them, so those two rows sat 8px further apart than
every other pair in the panel. `:empty` takes them out of the grid until they have something
to say. The status line above the groups is a child of the grid too, and needs
`grid-column:1/-1` or it reports being offline down 152px of title column.

**The rows carry no hairline.** Three columns holding their line is structure enough; a rule
every forty pixels through ten rows is a fence around every word. Only the groups keep one —
and below 1024px, where there are no columns to hold the line, the rows do get one.

**The page under the bar is never shorter than the screen,** and that is what fixed the bar
drifting up an iPhone. `.views` carries `min-height:100dvh` on a phone. **You** is the one
destination whose content does not fill 844px, and it was the one the bar jumped on, while
Add — 83px taller, and so scrollable — was not. On a page that cannot scroll, WebKit lays a
`position:fixed` element out against the document rather than the viewport, and does not
re-lay it out until something scrolls: which is why the bar stayed up after walking back to
the book. Every destination is at least a screen tall now, and the fault has gone.

It measured perfectly in Chromium throughout — flush to the viewport bottom on every
destination, with no ancestor making a containing block for it — so it was found by
correlation rather than by measurement: the one destination that could not scroll was the one
that misbehaved.

**The bar is also opaque and carries no backdrop-filter,** which was the *first* guess and
was wrong: it shipped a deploy earlier and the bar went on moving. It stays removed on its
own merits — at `rgba(20,22,52,.97)` the blur was doing nothing anybody could see, and a
`backdrop-filter` promotes a fixed element into its own composited layer for no gain. The
safe-area inset is the bar's padding rather than an addition to it: it is already the height
of the home indicator, and Apple's own bars sit their labels directly on top of it.

**`.views` also ends above the bar** — a plain fault found while looking for the other one.
The page ended 30px below its last card while a 60px bar stood over it, so the last card in
the book could only be read by scrolling it underneath.

If a fixed bar ever misbehaves here again, the answer is to stop using `position:fixed` on a
phone at all: give `.shell` the viewport height and let `.views` be the scroller, so the bar
is a grid row that cannot move. That changes which element scrolls, which `keepStill()`, the
splash observer and every `window.scrollTo` in `openPanel()` are all written against — worth
doing only against a fault that has been reproduced.

### 3.6c2 Removing a word, and the booklet's first dialog

The confirmation used to be built inside the card, on the argument that this booklet asks
every question where you are standing and has no dialogs anywhere. The card turned out to be
the problem rather than the place: a message made of the card's own serif, the card's own
grey and a hairline exactly like the one under the Arabic reads as more entry however it is
worded. Three treatments that kept it in the card — its own recessed surface, a takeover, a
band bleeding past the margins — were all answers to *make it look less like the card*. A
sheet is not on the card at all.

**One dialog, at every width.** Below 720px it rises from the bottom edge, which is where a
thumb is; above, it stands in the middle, because a bottom edge two feet across is nowhere
near a mouse. Same ink, same words, same two answers — only where it sits changes. `.ask-row`
is one column on a phone and two on a desk: side by side on a phone, a thumb reaching across
for the safe answer passes over the destructive one on the way.

**The answers name outcomes.** *Remove the word* and *Keep it*, not Remove and Cancel —
Cancel names the mechanism, and on a question there is no way back from the safe answer
should read clearest. The safe one holds focus when it opens, the way emptying does.

**`askUp` is the state, not the class.** Opening waits a frame before adding `.up`, so the
browser has laid the sheet out at `translateY(102%)` and has something to transition from.
An Escape inside that frame closed a sheet which then opened itself when the frame arrived —
and stayed open, because the tidy-up 300ms later read the class, saw `.up`, and left it. One
flag both halves agree on.

**A failure keeps it up and speaks in it.** The card is behind a scrim and cannot be read, so
`cardFault()` alone would put the reason somewhere invisible — the same fault the status line
already had, one layer further out. `removeWord()` returns whether the word actually went,
and the sheet comes down only if it did.

**What it costs.** This is the first dialog in the booklet, and it brings what a dialog
brings: a focus trap on Tab, Escape at the head of the chain the rest of the app answers on,
`body.ask-on{overflow:hidden}` for the scroll, and a downward drag — the handle promises a
throw, so it has to be one. The drag is on the whole sheet rather than the 38px handle, since
a thumb aiming at a 38px bar is a thumb aiming at nothing, and the two answers are excluded
or pressing one would sometimes count as a drag.

### 3.6c3 Leaving

Until 2026-08-30 there was no way out of this booklet: no deletion, and since Keep a copy went,
no export either. Somebody who signed up was in for good. Both app stores require the door and
it should have been there without them asking.

**The browser cannot do it.** Removing a row from `auth.users` needs the service role, which
bypasses row level security entirely, so the work is in `supabase/functions/delete-account` and
the app only asks, calls, and forgets. Its README carries the deploy line and the by-hand
proof, because there is no automated test for this and cannot be one — it needs a real session
and the suite holds no credentials.

**`runs` is the one table that does not cascade,** and it is deleted explicitly by the
function. It lives in `gateway.sql` rather than `schema.sql` and `subject` is a bare `uuid`
with no foreign key, which is exactly why it was missed until somebody went looking table by
table.

**Nothing local is thrown away until the account is actually gone.** `deleteAccount()` returns
false and speaks in the dialog if the call refuses, the same rule removing a word follows. Only
on success does `forgetDevice()` run — and it takes the words, the marks, the caches and the
offline mirror while **leaving the voice, the speed, the pictures and the rail**.
Those are facts about a screen, not about an account, and wiping them would be a second
deletion nobody asked for. That distinction has the only test that matters here.

**A copy is offered on the way out,** which is the one place the removed Keep a copy earns its
return: leaving with no way to take your words is a harsher exit than it looks, and both stores
ask about portability. `takeCopy()` shares the file where sharing files is possible and
downloads where it is not — on a booklet added to the Home Screen, iOS answers an `<a download>`
by opening the file or by nothing at all.

**The dialog becomes the receipt**, and the reader decides when to leave the room. It was on
the gate first, put there by a flag in `sessionStorage` and read after a reload, and that was
the wrong place twice over: it arrived as something about signing in rather than about what had
just been done, and it sat over a form inviting you to make another account. `askOpen()` is
called again with `keep:null` — a statement rather than a question, one way on and nothing to
decline — and `deleteAccount()` returns false so the sheet is not closed under the receipt it
has just been given.

The wording matters more here than anywhere else in the app. *Nothing was kept* earns its
place — somebody who left for that reason wants to hear exactly that — but ending there leaves
a reader with no idea whether they are welcome back, so it says they can start again.

**No password is asked for.** Convention says otherwise, but this booklet offers Google and
Apple sign-in, so a reader who came in that way has no password to be asked for — re-auth would
need a whole second path for the people least able to use the first. The count on the button is
doing the work instead.

**The dialog is the one built for removing a word.** `askOpen()` takes a question rather than a
card: a title, one or two sentences, the two answers, and an optional aside. Two grave questions
sharing one door is the same argument that gave the phone and the desk one dialog rather than
two.

### 3.6c4 Three questions, one door

Emptying the booklet asked inside its own row — the button was replaced by two, a sentence
appeared beside them, and the row grew. Removing a word asked in a dialog. Leaving asked in a
dialog and then wrote a note on the gate. Three grave questions asked three different ways is
the same mistake as two confirmations for one, a level up. **They are one dialog now.**

**Reset marks is the exception, and stays inside its row.** It is the only one of the four you
can undo by simply doing it again — the words are untouched — so it does not need the screen
dimmed for it. That is also why it left the group of finals: a thing you can undo sitting in
the same list as two you cannot makes the list mean less, and makes the fold in front of it
mean less too. It has gone up to **Your words**, which is what it acts on, and the last group
is named **No way back** for what is actually left in it.

**The answers are stacked at every width.** On a desk they were briefly `1fr 1fr`, which is
`minmax(auto,1fr)` — floored by the longest label's min-content — so *Delete my account and 152
words* took 288px of a 420px dialog and the pair overflowed it by 35. One column everywhere is
both correct and less CSS.

**The scrim only takes clicks while it is up.** It fades over 260ms and is not hidden until
300, and in between it was invisible and still catching everything: press Cancel, tap the next
thing immediately, and nothing happens. A dead zone you cannot see is worse than a slow one.

### 3.6d You, where the panel is narrow

Below 1024px the same rows become what a phone settings screen is. This is one media query
and the markup those rows need; nothing above the breakpoint changes.

**1024 and not 719,** which is where the rest of the shell turns. The panel does not get the
whole screen: an iPad upright is 834px wide and leaves it 435, narrower than the phone the
layout is named after. The width is a question about the panel, not about the device.

**A card, then open groups.** The panel opens on `#youcard` — the account, whether it is saving,
and the tally with a bar. Those were three separate things: the tally floated above the list
in the smallest type on the page, attached to nothing, and the account was a row whose
control said **Signed in**, which is a state wearing a button's clothes. The card is also the
door to the account panel, which is where **Sign out** lives — the same place an iPhone keeps
it, behind the name at the top of Settings. `#tally2` and the Account row are hidden here;
they are what the desk uses instead.

**A row is one line:** name on the left, the answer on the right. The reason is hidden and
the control loses its pill — on a line already headed PICTURES, a button reading *Pictures
on* says the word twice and tells you nothing a plain **On** does not. Every control carries
both lengths on `data-long` / `data-short`; `ctlLabel()` writes them and `relabel()` swaps
them, including when a phone is turned sideways across the breakpoint.

**The reasons are hidden, not deleted.** `youDescribe()` gives each `.set-d` an id and points
its control at it with `aria-describedby`, so a row drawing only *Reading speed* is still
read out with *slower is easier to shadow aloud when a word is new* behind it. A referenced
element is announced even when it is `display:none`, which is the whole reason this works.

**The tap target is the row, not the chevron.** A chevron is 14px wide on a line 343px long,
so the click is forwarded in script — but only on rows with exactly one button to forward it
to, and never on the two that ask, where a stray thumb should not land. Those two keep their
own small target and an ellipsis on the label, which says *this one stops to ask* without
repeating the row's own name.

**While a bulk action asks, its row gives the confirmation a line of its own,** through an
`.asking` class set where the confirmation is built and cleared by `resetIdle()` /
`emptyIdle()`. Two pills and a sentence do not fit beside a name in 343px, and without it the
name is squeezed to nothing.

**Nothing folds.** The groups used to shut with remembered positions and counts on
their headings; they stand open on every width now, so there is nothing to count,
to open, or to remember. The headings are `<button>`s out of habit and leave the tab
order everywhere, the way they already did on a desk.

**The panel gives up its own frame.** `#settings` is a box in the same ink as the rows inside
it, so a card drawn on top read as a card inside a card and neither looked like either — and
the 24px it was holding is 13% of the width of a phone.

**`.set-t` and `.set-d` are scoped to `.panel` on purpose.** Unscoped they lose to `.panel p`
— and had been losing. A title asks for 12px, `--paper` and 5px beneath it, and was rendering
at 15px, dim, with 16px: the same grey as its own description, and three lines of air where
one was asked for. That single override was about a quarter of the panel's height.

### 3.7 Auth gate

One form, three modes (`in`, `up`, `reset`), sharing the email and password fields because
they are the same two questions asked for different reasons; only the heading, the button and
the submit handler change. `authText()` rewrites the five Supabase errors worth saying better.

The OAuth buttons are not hard-coded: the gate fetches `/auth/v1/settings` from the project
and renders one button per provider actually switched on, so there are never dead buttons and
nothing to keep in step by hand. Marks are drawn inline for Google, Apple, Microsoft
(`azure`) and GitHub; the rest get a labelled button.

Two providers hand back the account you used last without asking. That is right for a site
nobody leaves and wrong for a booklet somebody has just signed out of — signing out and
straight back in as the same person is not a sign-in, it is a stutter with no way past it. So
Google and `azure` are sent `prompt=select_account`, the providers' own parameter, passed
through `queryParams` untouched. The rest have no equivalent and are sent nothing.

Above 900px the sign-in page is two panes: the form on the left, where the reading starts,
and the cover on the right, introducing the booklet. That cover is a logo more than a cover,
so it drops the eyebrow — a reading of how many words and how many fields, taken off a
booklet the reader does not have yet — and carries the splash's strip of eight inks under
the wordmark instead, held still. The strip's shape is `.inks`, shared; only `.splash .inks
span` animates. It is a grid on `#app` under
`body.signed-out`, which by then holds nothing else — the bar, the book and the empty-search
line are all already hidden in that state. Below 900px it is the single column it always was.
The wordmark is sized for a whole page, so it is brought down to a half one there.

A password-reset link arrives as a perfectly valid session, which would otherwise drop the
user straight into the booklet and skip the form the link was sent to open. A dedicated
`PASSWORD_RECOVERY` listener sets a `recovering` flag that the main `onAuthStateChange`
handler checks and defers to.

---

## 4. Setup & execution

### Prerequisites

- A modern browser. Nothing else is required to read the code.
- Any static file server. **`file://` will not work** — the browser blocks `fetch` of
  `words.json`, and the app says so explicitly rather than failing blank.
- A Supabase project, if you want accounts. Without one the app still runs.

### Run it locally

```bash
python3 -m http.server 8001
```

Then open `http://localhost:8001`. Any static server does — `npx serve`, `php -S`, whatever
is already installed. Port 8001 is only a convention because it is the one the README tells
you to add to Supabase's redirect URLs.

### Configure accounts

Four places, all covered step by step in `README.md`:

1. `SUPABASE_URL` and `SUPABASE_ANON_KEY` at the top of the `<script>`. Both belong in the
   file and in git.
2. `supabase/schema.sql`, run **whole** in the SQL editor. It is idempotent, and it must
   be re-run after any change to it — `create table if not exists` leaves an existing table
   alone, so altered columns and new functions are stated separately at the foot of the file.
   The app recognises a project running an older schema and says so in plain words.
3. **Authentication → URL Configuration** — Site URL, plus `http://localhost:8001` in
   Redirect URLs for local work. Confirmation, reset and OAuth links all land on these, and
   a URL not listed is refused.
4. **Settings → Pages** → deploy from a branch, root.

### Test it

There is no test suite, no linter and no CI. This is a stated fact, not an oversight to be
inferred: nothing in the repo runs anything. The manual round-trip that exercises the most
code is worth knowing —

1. Sign in on a fresh account; confirm the pack's words appear and `profiles.seeded_at` is stamped.
2. Add a word list, check it, copy the prompt, paste a reply, merge.
3. Tick a card, reload, confirm the tick survived; open the same account elsewhere and
   confirm it is ticked there too.
4. Go offline, reload, confirm the booklet still opens and says it is showing a cached copy.
5. `Ctrl/Cmd+P` and confirm the print booklet reflows.
6. Tick two fields in the flash-card picker, confirm the start button's total is their sum,
   and run the deck to the end.
7. Narrow the window under 720px: the head should stay one row, the four destinations should
   move to a bar along the bottom, and the fields should be inside the filter, an icon beside
   the search box.
8. Open **You** and drag the window across 1024px in both directions. Under it: a card, three
   open groups, one-line rows, and short control names. Over it: three columns, every reason, the
   long names, no card — and no horizontal scrollbar on either side of the line, which is the
   fault the width was chosen for.
9. Empty the booklet from **You → Starting over**; the picker should come back, offering the
   packs and a way to leave it empty.

### Deploy

Commit and push. That is the whole deployment — GitHub Pages serves the four files that
matter. There is no build artefact and nothing to invalidate.

---

## 5. Key modules & file summary

### Files

| File | What it is |
|---|---|
| `index.html` | The booklet — markup, CSS and JavaScript in one file. Everything a reader touches. |
| `index.legacy.html` | The same file before the shell, kept whole: one sticky toolbar, panels dropping out of it, the ink strip on the cover. Nothing links to it and nothing serves it; it is there to diff against. |
| `admin.html` | The gateway console. One administrator's page: a row for each thing readers get (who runs each step, its switch and its settings), then providers, readers and problems. Never served to readers, and holds no secret of its own. |
| `tests/` | The harness. A Playwright suite run against `index.html` with the accounts blanked at run time — built each run, never a copy kept in the repo, because a copy goes stale and then passes while testing an app that no longer exists. |
| `words.json` | The starter pack — six fields and nineteen example words. Until 2026-11-14 it was the author's own booklet: 154 translated words, their register, their Arabic, handed to every new account and badged *Original*. A booklet a stranger is given on first run should demonstrate what a card is, not be somebody else's vocabulary — and at any scale worth publishing at, every gloss in it is one its author has to stand behind. The original is in the history at `4db55f8`. Kept at the root under its own name so a booklet can still trade files with it. |
| `packs/` | The other starter packs, same shape. A new one is a file; nothing in the app needs changing. |
| `supabase/schema.sql` | Four tables, four RLS policies, one index, one signup trigger, and three functions for the writes that must happen all at once. Idempotent. |
| `supabase/functions/speak/` | Spoken words. OpenAI text-to-speech, so the administrator's key never reaches a reader's browser. Reads the `speech` row of `app_capabilities`; writes only `tts_log`. |
| `supabase/gateway.sql` | The gateway's own tables — providers, their secrets, `app_config`, and `app_capabilities` — plus the migrations applied since. Four of them have no RLS policies at all: only the service role reads them, and it exists only inside the function. Idempotent, and the migrations that read columns a later migration drops are guarded so a second run does not fail at a line that has already done its work. |
| `supabase/functions/enrich/` | The Edge Function that holds the API key and calls the model, with the README that deploys and proves it. |
| `extension/` | The capture extension. Its own spec, its own storage; it adds words and never enriches. |
| `img/` | Drawings for the few words the booklet shipped with. A missing file removes the figure rather than showing a broken icon. |
| `manifest.json`, `icon.svg`, `icon-512.png`, `apple-touch-icon.png` | Make "Add to Home Screen" work. |
| `README.md` | Setup and use. |
| `ARCHITECTURE.md` | This file. |

### Logical modules inside `index.html`

The script is one scope with no module boundaries; these are the sections it is organised
into, in source order, each one carrying a banner comment of the same name.

This list used to carry line numbers. It stopped being true twice — once when the capture
queue was removed and once when enrichment grew a second path — which is the argument the
section next to it was already making: a line reference is wrong the moment anything above it
changes, and a banner comment is not. Search for the name.

| Module | Responsibility |
|---|---|
| **accounts** | The two Supabase constants, the `ACCOUNTS` flag, `FN_BASE`, the client, and the globals `FIELDS`, `W`, `SEED`, `CORRECTIONS`. |
| **faults** | `VERSION`, `fault()`, and the two window listeners. Writes what broke to the `faults` table: uncaught errors, unhandled rejections, the two sync failures the reader is already shown, and a booklet that would not open. Signed in only, twelve rows a session, deduplicated, and never a word of anybody's content. Never throws and never blocks: a reporter that can break the app is a second fault, not a first. |
| **speech** | Voice discovery and filtering, the remembered choice, rate, and `speak()`. `refreshVoices()` re-reads the list when the app returns to the front and when You opens — it was read twice in the life of a page, which is not enough on a phone that downloads voices and resumes rather than reloads. `pickVoice()` also has to call `showVoiceRow(true)`: the row only ever knew how to take itself away, and Chrome answers the first `getVoices()` with an empty list, so the row hid itself during load and stayed hidden for the life of the page while `refreshVoices()` refilled a `<select>` nobody could see. Degrades to nothing where `speechSynthesis` is absent. When the administrator enables the voice, `speak()` hands off to `speakCloud()`: audio through the `speak` function — a Realtime voice streamed and played piece by piece through Web Audio (`aiStream`), MP3 from `/audio/speech` played whole — cached in `tts-v3` per text, voice and rate with an `X-Play-Rate` mark saying whether it is already at speed, replayed on one shared `<audio>` element with the same toggle-and-`.speaking` contract, and the reader's OpenAI voice is their own choice kept in `vocab-voice-ai`. |
| **You, where the panel is narrow** | `isPhone()`, `ctlLabel()`, `relabel()`, `youCard()`, `youDescribe()`. Below 1024px the settings panel is a card and three open groups of one-line rows; the stylesheet draws it and this does the three things a stylesheet cannot — one control name in two lengths, the card's contents, and the hidden reasons kept reachable through `aria-describedby`. The width lives in `narrowQuery()` and must match the media query. |
| **render** | `esc()`, `posTags()`, `render()`, and the ink index. Rebuilds the whole book from `W`. |
| **what is on the page** | `applyFilters()`, `markFilter`, `fieldFilter`, and the `.seg` control. The single owner of card `display`: the search text, the ✓ filter and the chosen field, answered together. |
| **flash cards** | `fcOpen()`, `fcPool()`, `fcDraw()`, `fcNext()`. `fcSel` holds the ticked fields; `fcPool()` takes a set of them. A deck built on start and dropped on close; it marks through `setLearned()`, never its own store. `aloudStart()` and the `aloud…` functions after it are the spoken test; `testAloud` is its seam. |
| **holding the scroll still** | `keepStill()` and `topCard()`. Any toggle that changes a card's height goes through it. |
| **the card menu** | The `⋯` on a card — not the one in the bar, below. Filing and unfiling, the in-card removal confirm, and the delegated click handler covering speak / Arabic / ✓ / study-mode reveal. |
| **the shell** | `go()`, `openPanel()`, `renderIndex()`, `setField()`, and the View lens. Four destinations, the ink index that is also the filter, and the one function that decides what is on screen. |
| **resetting the marks** | `resetIdle()` and the `#resetrow` handler — the second of the two bulk actions, and the second to ask before it acts. |
| **data loading** | `norm`, `stem`, the ink palette, the `localStorage` accessors, `apply()` and `boot()`. |
| **the storage seam** | `localStore` — the device-only half, including the overrides and tombstones that let a committed file be edited around. |
| **the same seam, against an account** | `cloudStore` — `rowToWord`/`wordToRow`, the Supabase half, and the offline row mirror. |
| **stocking a new account** | `asError`, `errText`, `seedAccount()`. |
| **first run** | The pack list, `loadPack()`, `showFirstRun()` and the picker — offered again, as `restocking`, to a booklet that has just been emptied. |
| **back** | `histApply()`, `histSync()` and one `popstate` listener. Nothing was ever pushed, so the browser's back button left the site from wherever you were — blunt on a laptop, and in a Trusted Web Activity, where there is no browser chrome at all, it is the Android back gesture closing the app out of a half-typed word list. **One entry, not a stack**: opening a room from the book pushes it, moving between rooms keeps it, returning to the book spends it, so back is never more than one press from leaving. The lens, a card's menu and the confirmation sheet get no entry — they close on Escape or a tap away, they hold no work, and three presses to escape a booklet is its own kind of trap. It is driven off the state of the page rather than from the callers, because `go()` is not the only way in: the Add button, the three ← Settings buttons and the Fields button all call `openPanel()` directly. And it is deferred by a tick, because `go('add')` closes the deck and then opens a panel — a history call inside each step would push and pop in the same breath and leave the stack disagreeing with the screen. |
| **signed in, signed out** | `enter()`, `setAcctState()`, `syncNote()`. |
| **the sign-in gate** | The three-mode form, OAuth provider discovery, sign-out, `authText()`. |
| **fields** | `renderFields()`, the inline editor, the ink palette and the ten-field cap (`MAXFIELDS`, which `MAX_FIELDS` in `enrich/suggest.ts` has to equal; a test holds them together). `fieldsNow()` is the fields there are and the one about to be made. |
| **emptying the booklet** | The one bulk action, behind the same two-button confirmation Reset marks uses. It asked you to type the word `empty` until 2026-08-29; the count on the button does that work now. |
| **add words** | `check`, `renderReport()`, `artToSrc()`, and the panel plumbing. |
| **checking a list** | `examineList()` and `renderReport()`. It was `Check list`, a button, until 2026-11-14 — and with the gateway on it was a *mandatory* press whose only product was a sentence, because `setReady(true)` was reached from `renderReport()` and nowhere else, so `Enrich these` could not be enabled any other way. You pressed a button to be told what would be skipped, then pressed another to do it. The summary writes itself on every keystroke now; the press is gone and the manual prompt is built live with it, so `Copy prompt` needs no press either. Note what the check does **not** do: a near-match and a word already waiting for detail are both warnings, and both are still sent. Only an exact duplicate is withheld. The report lists all three under headings that read like exclusions, which is how that gets misread — it was misread while this change was being designed. The near-match test is also leakier than it looks: `stem()` strips the ending and leaves a doubled consonant, so `runs` matches `run` but `running`, `stopped` and `deferred` do not. |
| **the one press** | `paintEnrich()` owns the button alone. It used to be disabled by `setReady()` and hidden by `setEnrichMode()`, which between them left a dead grey `Enrich these` under an empty box on every visit — a control offering what it could not do. It is absent until there is a list, it says how many words it is about to spend, and it takes itself away while a list is being written (`SENT`) or waiting to be kept (`PENDING`), which is where the guard against paying twice for one list lives. `SENT` was missing until December 2026: the button was only disabled for the wait, this function enabled it again, and a list was sent and charged four times. |
| **automatic or by hand** | `GATEWAY`, `setEnrichMode()`, `showQuota()`. Every failure path returns to the manual loop with the reason written where the reader is already looking. `showQuota()` stopped showing the running count on 2026-11-14: a line reading *489 of your 500 words left this month* sat under a button on every load, inviting a reader who was in no danger of the ceiling to ration against it, and the ceiling is the administrator's number rather than theirs. What it still says is the one thing only it can say — that the month's words are gone, when they are, and that the manual loop is still there. The quota is enforced in `enrich`, as it always was, and is untouched by this. |
| **a model on this machine** | `localTarget()` and `askLocal()`. An Edge Function cannot dial your desk, so a provider on localhost is unreachable through the gateway however it is configured; this page calls it directly instead — but only from localhost, only for an administrator, and only when the provider in use is itself local. No key is involved, because a local endpoint has nobody to present one to. |
| **the prompt** | `promptText()` and `buildPrompt()`. The one place a prompt is assembled, so the button, the direct call and the gateway cannot disagree about what it says. |
| **what came back** | `previewProblems()`, `previewRow()`, the preview and its keep/discard. `paintTag()` and `paintSlot()` repaint one row's field and picture in place; `lookAhead()` is the search for pictures while the list is read; `anotherPic()` is the icon that changes one; `openOnly()` is which row is open. `addLeave()` leaves one word out and puts it back, and `paintCount()` is the line and the button that count what is left. `paintHome()` is the line under the list that finds a home for unfiled words; `findHome()` asks. |
| **the one press** | The `enrich` handler: the run, the fall back to manual, the quota. `askWords()` asks; `showWaiting()` is what stands in Step 2 until the answer. |
| **merging a reply** | `mergeArray()`, `mergeMsg()`, and the paste handler that unwraps and feeds it. |
| **turning a reply into an array** | `parseReply()`, and the search filter. |

---

### A job at a time

The gateway asked a model for one thing — turn a word list into definitions — so one column
answered "which provider", one switch answered "is it on", and the model name sat on the
provider because a model name only means anything to whoever serves it.

Asking the same gateway for **speech** breaks all three. The voice may come from a different
company than the words: Anthropic has no speech endpoint at all, so a booklet whose glosses
come from Claude cannot have its voice from the same key, the same endpoint, or the same
bill. And speech has to be able to be off while words keep working.

**`app_capabilities` is a row per job** — `translate` and `speech` today — carrying which
provider holds it, whether it is on, and when it last answered. A second pair of columns on
`app_config` would have carried this version and no more; a row makes the third job an
insert. What stays on `app_config` is the prompt and the ceilings, which are facts about the
app rather than about any one job.

*Corrected in December 2026:* there are eight jobs now, and the model is the job's own. See
*Each step chooses its own company and model*, below. The next paragraph is how it was.

**The model stayed on the provider**, as a second column rather than a second row:
`providers.model` for words, `providers.voice_model` for speech. One provider can hold both
jobs with one key and one endpoint, and `voice_model` being blank is itself the answer to
"can this one speak" — which is how the console knows not to offer Anthropic the voice
rather than offering it and having the function refuse.

Two rules exist because without them the console and the function come to disagree, which is
the failure this design is most prone to:

- **A job cannot be given a provider with no model for it.** Otherwise the console shows a
  provider while `/me` reports `unconfigured`.
- **Moving a job to another provider clears its tick and switches it off.** The previous test
  proved the *old* provider answered. Carrying that across is a claim nobody made.
  *Corrected in December 2026:* for the voice this was written down and never true. Only the
  capability row was cleared, and the gate readers pass reads `tts_tested_at`, so a voice given
  to a provider that had never spoken went straight to every reader. Moving the voice now clears
  that mark and `tts_enabled` too. It is not known to have happened to anybody; it was found by
  reading the code, when ElevenLabs made a second provider worth moving the voice to.

**Speech is its own function**, `supabase/functions/speak`, not a route on the gateway: it
answers with audio rather than JSON, bills in characters rather than words, and keeps an
allowlist of voice names the gateway has no use for. One route on it would have broken the
shape of every other route beside it. The gateway owns the speech *row* — that is where an
administrator sets it — and `speak` reads that row and never writes the choice.

It has two routes: `POST /test`, the administrator's own ears and how a voice earns its
mark, and `POST /`, the reader's, gated on spoken words being both on and tested. **Readers
do reach it**: `speakCloud()` in the booklet hands off to it whenever the voice is on,
falling back to the device's own `speechSynthesis` otherwise.

**Only the routing moved here, and that is the whole of the change.** `speak` resolved its
provider as `[tts_provider_id, provider_id]` — the one named for speech, falling back to
whichever provider was doing the words. That fallback was wrong in both directions: it walked
a key towards Anthropic, which has no `/audio/speech` at all, and it meant nobody could tell
by looking which provider was about to be charged. Which provider does which job is one
question with one answer now, and `tts_provider_id` retires into the speech row.

`tts_model` moves too, onto the provider as `voice_model`, because a model name only means
anything to whoever serves it and that is already where `model` lives.

**`tts_voice`, `tts_instructions`, `tts_enabled` and `tts_tested_at` stay exactly where they
are.** They describe how the voice sounds and whether it is on, which is not the same question
as who produces it, and readers depend on all four. An earlier draft of this migration
absorbed them into the capability row and dropped them, which would have taken the voice away
from every reader and emptied the console's Voice block. The table routes; it does not
describe the job.

**A note on class names.** *(The `.jobrow` block and the Text and Voice columns are gone
since December 2026 — see* One row a feature *below — and the lesson is not.)* The rows were `.jobrow`, which is clumsy, because `.job` was
already taken: `table.prov` uses `th.job` / `td.job` for the Text and Voice radio columns.
A bare `.job{display:grid}` added for this block turned every one of those table cells into
a three-column grid with a border on top, and the providers table rendered with its
headings and its radios stacked. Nothing errored, and it shipped — the block being worked on
looked right, and the table two sections above it was never looked at. That is the second
time a short class name has done this here; see `.bar` and the swatches. `tests/admin.spec.js`
now pins both the rendered table and the absence of a bare `.job` rule.

**What is on.** *(Replaced in December 2026 by* One row a feature*, below. What follows is why
there was a block at all, which still holds; where it lived and how its controls worked does not.)*
The console has two jobs it can turn on, and until 2026-11-14 they were
turned on by two different kinds of control in two different places: enrichment by an
**Enable** button at the foot of the page, the voice by a select labelled *Engine* offering
"Device voices" or "OpenAI voice", buried among the voice settings. Giving them the same
shape was the first attempt and it was not enough — the two buttons ended up **823px apart**,
with Template and Limits between them, so on a 1100×900 window there was no scroll position
that showed both. A console that cannot answer "what is on?" in one look is not telling you
what it is for.

Both now live in a **What is on** block directly under the providers table, one row each:
the job's name, whether it is on, who is about to be billed and on which model, how it last
went, and the test that earns the switch beside it. Choosing who does a job and seeing
whether that job is running are the same question asked twice, so they are next to each
other. Both rows are drawn by one function — the moment two controls answering the same
question are drawn by different code they start answering it differently.

**The word under test folds away.** *(No longer: the row it was in now folds away instead,
so the word stands open inside it.)* An input asking which word to say sat permanently in
the Voice row, posing a question nobody had yet decided to ask, and — being an input among
buttons — it pushed that row's controls left of the text row's, so the two rows never lined
up. Test voice opens a panel under the row instead: the word, then the press that spends the
money, which is the press that should have to be aimed at. The switches carry a 112px floor,
wide enough for the longest thing one ever says, so a button does not resize under the
cursor mid-press and the button beside it lands in the same column on both rows.

Three things follow. *(Save settings itself is gone since December 2026; see below.)* **Save settings can no longer turn the voice on by accident**:
`tts_enabled` used to ride along in `configFromForm()` with the voice and the instructions,
so changing the delivery note and pressing Save could switch the engine with it. A switch is
written on its own click. **The voice's settings stay editable while it is off** — they
greyed out with it, which made setting it up a loop, since you could not choose a voice until
it was on and turning it on untested is what the test exists to prevent. **Each row reports
on its own line** rather than into the page's shared one, so two jobs cannot overwrite each
other; the shared line moved up with the block, and the template test, which used to report
from the foot of the page 1,300px from the button that caused it, got a line of its own.

Where the two answers live is still not symmetrical, and deliberately so. Enrichment's is
`app_capabilities.translate.enabled`; the voice's is `app_config.tts_enabled`, because that
is the flag `speak` reads on every call and the one `tts-voice.sql` created. Moving it would
be a migration run purely to make two column names match, against a schema that had just been
deployed. `/admin/capability` refuses `enabled` for the `speech` job rather than accepting it
into a second flag nothing reads, which is how you end up with two answers to "is the voice
on" and someone finding them disagreeing. The row does not care which it reads.

**Live settings never worked.** The booklet has subscribed to `app_config` since live
settings were written, and the comment above that subscription called Realtime "the instant
path". It was not: Supabase only delivers `postgres_changes` for tables inside the
`supabase_realtime` publication, and no table here had ever been added to it. The channel
connected, reported subscribed, and received nothing — so an administrator turning the voice
on reached an open booklet only when its reader closed the app and opened it again, which
reads like a caching bug and is not one. Fixed in the *live settings* block at the end of
`gateway.sql`, which must be run; without it the client code is decoration. Both tables are
published, because both carry switches — `app_config` holds whether the voice is on,
`app_capabilities` whether the words are, and watching only the first left the enrichment
switch exactly as silent. The client watches `*` rather than UPDATE, since a capability row
is *inserted* the first time a job is given a provider, and that insert is a job being
switched on for the first time.

**Readers.** `GET /admin/readers` and the table under it. The dashboard had said "3 readers"
since the gateway existed and could never say which three, since when, or which of them was
spending the budget. `auth.users` is reachable from the Edge Function and from nowhere else
— it is not in the public schema and no policy can expose it — which is why this is a route
rather than a query in the console. It **counts and does not read**: a head count per reader
for the size of their booklet, the month's `runs` summed for what they have spent, and not
one word, definition or gloss. A test reads the route's source and fails if it ever selects
a column that holds what somebody wrote. The administrator appears in the list like everyone
else and is marked rather than hidden, because their own usage comes out of the same budget.
Filtering is the browser's job: the list costs a `listUsers` call and one head count per
reader, so a search that re-fetched on every keystroke would pay that over and over.

**The console is never served from the worker.** `sw.js` has the whole origin for scope, so
it cached `admin.html` like anything else and handed back a version behind — a page whose
entire job is to show the live state of the providers, the switches and the budget. It is
also useless offline, since every control on it is a call to the gateway. `isConsole()`
excludes it, and `activate` evicts any copy an earlier worker left behind.

**One row a feature (December 2026).** The console had grown to 3,742px on a phone and
2,909 on a laptop, in sections named after the gateway's parts: providers, what is on,
enrichment, voice, video, a strip of stat tiles, an error log. Finding out which model a
spoken test used meant reading the providers table against the What is on block against the
voice section, and for the video call's own models it was not on the page at all. It is now
one row for each thing readers get — Words, Natural voice, Spoken tests, Video call — then
Providers, Readers and Problems under *Behind it*. Closed, a row names who runs it and
whether it is on; open, its settings. Closed, the page is 744px on a phone and 643 on a
laptop, measured on the trial gateway (`.claude/adminTrial.mjs`, *today*), plus 120px or so
when the stopped banner shows. Three options were mocked (by feature with who-does-it inside,
by company, and a who-does-what table) and this was the one chosen.

- **Who does it** is a list of steps in each row — *Says the question*, *Writes the answer
  down*, *Judges the answer*; for Anam *Draws the face* and *Listens, thinks, marks and speaks*
  — each with its company and model, and the key it is missing said in the step with a way to
  add it. The steps are also what the rest of the page is worked out from: a provider's *Used
  by*, the companies in a row's summary, and what deleting a provider would stop. One list
  rather than three, because the old page kept each of those separately and they disagreed.
  Models the gateway fixes rather than the administrator (Anam's
  `cara-4.1-express` and GPT-6 Luna, Tavus's `tavus-gemma` and `sparrow-2`) are named in
  `FIXED` and a test reads them out of `speak/` so the page cannot go on naming a model the
  call has stopped using. Who does a step is chosen by a select in it, which replaced the Text and
  Voice dots in the providers table.
- **Each step chooses its own company and model (December 2026).** There were two choices, who
  writes and who reads aloud, and the rest was worked out from them: a spoken test was said and
  written down by whichever OpenAI provider could, and judged by the one that writes. Then one
  Google key could write, speak and listen, and there was nowhere to say so. Three layouts were
  mocked: choose in the job, choose on the company, and a grid of both. The administrator chose the first.
  - *A row each* (`job-steps.sql`): `ask`, `hear` and `judge` for a spoken test, `call_ask`,
    `call_hear` and `call_judge` for a call with Simli's face, beside `translate` and `speech`. An
    empty one is the same as the step it follows and moves with it: the questions follow Natural
    voice, judging follows Words, a call's listening follows the spoken test's. So the page starts
    with as few choices as it had, and what readers hear does not change when it is deployed.
  - *The model went from the provider to the step.* One key was one model for words and one for the
    voice, so judging could not use a different one from writing. The provider's two columns remain
    as what a step without a model uses, and as what a new company starts with.
  - *Every step is tried on its own,* and moving one, or only its model, takes its mark away. Until
    it is tried the spoken tests stop, and the page says which step they wait for. Writing down and
    judging are tried by the gateway with an answer it knows (`/test/step`), and marked only if they
    get it right. A call's voice is marked by the test call, since a voice that speaks may move no face.
  - *What a company can do is known here* (`_shared/steps.ts`), and another added by its address is
    ticked for it. The console has the same rules in its own words, because it cannot import them;
    `tests/steps.test.ts` runs both over the same cases.
  - *Google is not offered the lines of a call.* Simli's face is moved by a live voice, and Google's,
    tried on 26 December 2026, read out its own instructions once in eight and fell silent once.
  - *No prices and no comments beside a model,* at the administrator's word: they keep changing.
    The short list is by name, and *another model…* asks the company for the rest or takes a typed one.
  - *What it costs:* six more controls, three of them in the video call. A step moved stops the tests
    for every reader until somebody presses *Try it*. And the gateway keeps who does a step for up to a
    minute, so one just moved may be done by the old company for that long.
  - **Verified** offline: the SQL run twice on an empty Postgres, and both functions' routes over it
    with stand-ins for the companies; and Google's speaking, listening and judging with a real key
    through this code, outside the gateway. **Not verified:** any of it on the live project, or a real
    person's voice written down by Google.
- **Nothing typed is lost to a repaint.** Every press that repainted — a switch, the manner,
  a provider saved — wrote the saved values back over every box, so a limit or the
  instructions typed and not yet saved went back with nothing said. `fill()` paints a box only
  while it still holds what was last painted. **Save settings is gone**: it kept everything in
  one press, said so, and did not keep the instructions, which had a button of their own. Each
  group of boxes (limits, fine tuning, how the voice sounds, the instructions) now gets Save
  and Undo beside it once something in it is typed, and sends only itself; a closed row says
  *Not saved yet*. Choices (a voice, a manner, a switch, who does a step) are kept as made.
- **The switches are Off and On**, both visible, rather than a button naming what pressing it
  would do; a feature on and missing something is *Stopped*, and a banner above the rows names
  what stopped, with a way to it.
- **Problems are grouped.** The log held each failure in the provider's own words, newest
  first, in a box that scrolled inside the page, so one bad evening was the same line fifty
  times. Now the page fetches the most the route gives (100 of each kind), keeps the last 30
  days, says each in a sentence (*claude-haiku-5-5 was too busy to answer. A list was not
  written.*) by matching the provider's words against a short list, and counts repeats into
  one line. Five kinds show, then ten more at a time; *When* opens the times and the original
  words. A message no pattern fits keeps its own words.
- **Deleting a provider** says what it would stop in the form beside the button, from the
  steps, instead of a browser dialog.
- **The providers table says only what differs.** Three ways were mocked on the real page
  (the same table with less in it; the table for what runs now and a line for the rest; a list
  in place of a table) and measured; the first was chosen, because it keeps the table, which
  had been preferred to a list once already. The company's own address is no longer under every
  name, only a local or typed one. The Key column is gone: it said *•••• AAAA* in every row
  while the line above said each had its key, and a missing key looked much like a present one.
  A key is said in the provider's cell only when there is something to say — *No key*, or *No
  key needed: it runs on this computer* — and its last four are in its form. A face provider's
  role is said in words rather than set in the model's code type, where *the face* read as a
  model. What is in use comes first and the rest sit under one *Not used now* heading, which was
  written into each of their rows; *used* means given a feature, on or off. The whole row opens
  its form, and the column of six *Edit* buttons became the arrow the rows above use, turning
  when the form is open. It stays a button, named for whose form it opens (*Edit Anthropic*,
  *Add a key for Tavus*), because a table row cannot be reached by Tab and without it the form
  had no way in from the keyboard. It is no taller than the button it replaced: at 36px it set
  every row's height and the table grew from 452px to 514 on a tablet. On a phone it is 44px.
  The red *Add key* went with the button; the cell says *No key: add it* instead. Opened, 919px became 694 on a phone and 567 became 452 on a tablet; on a laptop
  482 became 452, and with a key gone and a local model it is no shorter (539 and 540), since
  saying those takes the room the column gave back. Its gain there is in reading, not height.
  What it cost: the last four of each key at a glance; and it is still a table on a laptop and
  a block per provider on a phone.

What it costs. A row has to be opened before anything in it can be changed: one more press for
every setting, and nothing on the page can be compared with something in another row. *Problems*
is the page's own view of what the gateway gives, so the 30 days are a filter over at most 100
failures of each kind, not a promise that a month is kept: a month with more than 100 is cut
short, silently, and the plain sentences are a guess from the provider's wording that a new
wording will fall through. The page is longer for having the steps written out — the opened
Spoken tests row went from 306px to 545 on a phone. And the sweep of `admin.html` was one
change (about 1,700 lines), so the test file was rewritten with it; every rewritten case still
names the fault it stood for, and each new one was run against the fault put back.

**There are no character ceilings.** `tts_log` records what each call cost and whether it
worked, which is what a quota would bill when one is wanted; a failure row is also how a
broken provider is found. Nothing enforces a limit today, and the text cap in `speak` —
sentences, not chapters — is what currently bounds one call's spending.

**The voice moved to a Realtime model (December 2026).** OpenAI shuts off `tts-1`,
`tts-1-hd` and `gpt-4o-mini-tts` on 6 January 2027 and names `gpt-realtime-2.1-mini` in
their place, which is not served on `/audio/speech` at all — only over a Realtime
connection. So for a Realtime model `speak` no longer makes one request: `readAloud.ts`
opens a WebSocket, sends the session settings and the text, collects the audio as it
streams, and closes. What that cost, and what was decided:

- **The instructions stopped being optional.** The old models could only read; a Realtime
  model is built to converse, and given *Why would anyone wait?* it is built to answer. A
  fixed rule — read exactly, never answer — is written into `readAloud.ts` and always goes
  first; `tts_instructions` from the console follows it as delivery only. Keeping the rule in
  the editable box would have let one careless edit turn the reader into a chatbot. Tested
  23 times on 2026-12-08: 13 reads with the console's seeded "English teacher" text, 3 with
  none, and 7 from an earlier draft of the rule. A question and an instruction were among
  them, and every read was word for word by the model's own transcript. That is a sample,
  not a guarantee; a slip once in hundreds would not have shown.
- **Streamed, not whole (December 2026).** This section first said `speak` collects the
  audio and sends a WAV, and that design was the pause the owner heard before every new
  word: the gateway waited for the whole sentence, then the booklet waited for the whole
  file, while OpenAI's own demo started speaking at once. Now `speak` answers at OpenAI's
  first piece of sound (`firstSound` in `readAloud.ts`) and passes each piece on as bare
  PCM (`audio/pcm;rate=24000`); the booklet plays them through the Web Audio API as they
  come, each scheduled where the last ends, and keeps the whole as a WAV once it has ended.
  The gateway's three start-up lookups (who is asking, settings, key) also run together now,
  where they were five round trips in a row. What this costs:
  - *Speed moved to OpenAI.* Web Audio can only slow a stream by lowering its pitch, so the
    reader's speed (0.6, 0.75, 0.9 or 1; anything else is 1) is sent and asked of OpenAI as
    `session.audio.output.speed`, which its own type definitions call a post-processing
    adjustment. A word made that way is kept marked `X-Play-Rate: 1`; words kept before
    have no mark and are still slowed on the device, so nothing already heard is fetched
    again. **Not verified:** how OpenAI's slowing sounds. Its documentation says nothing
    about pitch, and readers default to 0.9.
  - *A cut-off answer is now half heard.* The old rule — a sentence cut short is worse than
    the device reading all of it — holds only until the first piece. A failure before then
    is still a refusal and the device reads the word; after it the stream breaks, the voice
    stops short, nothing is kept, and the device does not start again from the top.
  - *iPhone.* The AudioContext is woken inside the tap, because Safari will not start one
    later. **Not verified on a device:** that, and whether the ring/silent switch mutes
    Web Audio where it did not mute the old `<audio>` element.
  - A reader who taps away mid-word stops the sound, but the gateway's connection to
    OpenAI runs on to the end of the word; it is paid for either way.
  - *Wrong, and found in the real booklet: "publish first, then deploy" was not enough.* The
    reasoning was that the new booklet would reach readers before the new gateway. It does
    not: the service worker answers with the copy it has and fetches the new one for next
    time, so every reader's first open after any publish runs the previous booklet. For
    about an hour that booklet was sent bare sound it could not play, read new words with
    the device voice, and stored the bare sound, which kept those words on the device voice
    for good. Found by tapping words in the published booklet, not by any test, because the
    tests run one booklet against one gateway. Now the gateway streams only to a page that
    sends `stream: true` (`wantsStream`); anything else gets one whole WAV, as before.
    The booklet gives a stored bare sound its header and plays it at the reader's speed.
    The rule for any future change to what the gateway sends: the previous booklet must
    still work with the new gateway, because readers run it once after every publish.
  - The console's Test voice reads the stream whole and says how soon a reader would have
    heard it, split by `Server-Timing` into ours and the voice's. **Not measured yet:**
    the wait before and after; that line is how to measure it.
- **Measured, and the streaming bullet above corrected (2026-12-09).** Streaming was built
  on the reasoning that the wait was the whole-file wait. For a single word that was wrong:
  the owner's first test after the deploy showed 6.3 s to the first sound, of which only
  0.8 s came after it. `speak` now reports each step in `Server-Timing`, and five warm
  presses of the console's test (five, not more, because each one costs) gave 3.3 to 4.1 s
  to the first sound. Ours was 1.1 to 2.0 s of that: the key alone took 0.85 to 1.7 s, as
  three lookups in a row of about 0.3 s each. OpenAI took about 0.9 s to connect and 0.9 s
  more to the first sound. The 6.3 s was the gateway's first request after a deploy.
  So the gateway now keeps the settings and the key for a minute between taps (`keep.ts`),
  and checks a reader's token against the project's published ES256 key with `getClaims`
  instead of asking the sign-in service. Six words on the readers' route afterwards: ours
  was 324 ms on the first (fetching the signing key once), then 1 to 4 ms. First sound was
  1.9 to 2.8 s, and one outlier at 3.5 s spent its extra time outside both of ours and
  OpenAI's. What it costs: a change in the console reaches readers up to a minute late;
  a signed-out token stays good here until it expires; a cold gateway still pays the full
  lookups once. Running the gateway in the database's region (Stockholm) was tried with
  `forceFunctionRegion` and made no difference, because it did not take effect: asked for
  Stockholm, Mumbai answers (seen on 25 December in `x-sb-edge-region`). Frankfurt does take
  effect, and since that day every request goes there, `speak` included; what it saves the
  voice has not been measured. What is left is OpenAI's: about 0.9 s to connect, which only a held connection
  removes, and about 0.9 s to the first sound.
- **A held connection (2026-12-09).** The gateway now keeps its connection to OpenAI open for
  a minute between taps (`Line` and `linePool` in `readAloud.ts`), one per voice, because
  OpenAI will not change the voice of a connection that has spoken. Each text goes as an
  out-of-band reply (`conversation: 'none'`, the text as its `input`), so nothing joins the
  conversation and later words do not pay for earlier ones. Speed and delivery are sent
  only when they change. Nobody knew in advance whether Supabase's runtime would keep a
  socket open after its request was answered; it does. Twelve words, two seconds apart:
  nine reused the connection (connecting 0 ms) and were first heard after 0.9 to 1.2 s,
  with one outlier at 2.4 s. Three, the first and two that landed on another copy of the
  gateway with nothing kept, paid everything at 3.0 to 4.4 s. So a reader tapping through
  cards mostly hears a word in about a second, and sometimes waits three or four.
  What it costs:
  - A held line that has been closed without our noticing is tried once more on a fresh
    one before any sound, so the reader pays the old 0.9 s rather than the device voice.
  - A line that fails mid-answer is never used again, since it may still be sending the
    end of the last word.
  - Up to three lines per voice and key are held; a fourth word arriving at once gets a
    line of its own, which is then closed.
  - An idle line costs nothing that has been measured. OpenAI bills Realtime by tokens,
    and an idle line sends none; that is OpenAI's pricing model, not a measurement.
- **WAV, not MP3.** Realtime gives 16-bit PCM at 24 kHz and nothing compressed, so the
  booklet keeps it in a WAV header as `audio/wav`. About 48 KB a second against roughly 8 for
  the MP3 it replaces. The booklet and the console now take the type from the response
  rather than assuming MP3, and the booklet's store moved to `tts-v3` (clearing `tts-v2`) so a
  reader does not hear the old voice on words already played and the new one on the rest.
- **Ten voices, not thirteen.** `fable`, `onyx` and `nova` are refused by name by the
  Realtime model, checked with `scripts/voiceCheck.ts`. They came off all three lists. A
  booklet loaded before that still sends them; `speak` swaps in the administrator's default
  (`_shared/voices.ts`) rather than refusing, because a refusal sent the reader to the device voice
  with no word as to why.
- **`/audio/speech` stays, for anything that is not a Realtime model.** The choice is made by
  the model's name. That is not a flag kept for the old design: an OpenAI-shaped provider
  other than OpenAI may still serve `/audio/speech`, and the console's Voice column is how one
  would be chosen. If none ever is, that branch is what to delete.
- **ElevenLabs can read the cards (December 2026).** It was tried first as a video call and lost
  to Anam, but its voice was worth having. It is a provider like the others, chosen with the
  Voice dot, and OpenAI keeps the voice until somebody moves it.
  - *It reads the cards and nothing else.* One provider had done three things: read the cards,
    run the spoken test, and make the sound that moves Simli's face. Moving the voice would have
    moved all three, and the last two cannot go: an answer has to be written down, and the face
    needs a Realtime voice. So when the provider holding the voice is not OpenAI-shaped,
    `testsProvider` (`_shared/eleven.ts`) gave the tests to the first that is, with a voice
    model and a key. *Replaced later that month:* who says the questions is chosen, and `testsProvider` is gone. The gateway works this out and tells the console
    (`tests_provider_id`) and the booklet, so neither can reach a different answer.
  - *What that costs:* two voices, one on the cards and another in the test, and two companies to
    pay. ElevenLabs could speak the test's lines too, with OpenAI only writing down the answers.
    Not done: the test's manner is directions the OpenAI voice follows, and ElevenLabs takes none;
    and a test makes many lines, some never said, at two to five times the price.
  - *Two marks* (each step has its own now, and `aloud_tested_at` is no longer read). `aloud_tested_at` was the tests' own (`eleven-voice.sql`). On one mark, moving
    the cards would have stopped tests that still worked. It is cleared only when whoever runs the
    tests changes, and earned by the same Test voice when OpenAI is the one answering.
  - *The voices are told to the booklet* (`tts.voices`) rather than listed in it, and a reader's
    choice of one company's is kept apart from a choice of the other's. A booklet opened before
    the move still sends an OpenAI name and gets the administrator's choice.
  - *Two addresses.* Eleven v4 is documented for Text to Dialogue, with one voice in it; Flash is
    asked on Text to Speech. The sound comes whole, as MP3, at ordinary speed, and the booklet
    slows it, so a new word waits for all of itself. Streaming it was left until that wait is heard.
  - *Voice instructions do nothing for it,* and the test has its manner instead, so the box is
    hidden while ElevenLabs reads the cards. The mockup had kept it, marked for the tests; that was wrong.
  - **Not verified:** any sound from ElevenLabs through this code. The key it was built with could
    not make speech. The requests follow its documentation and are tested against a stand-in, so
    how it reads one word alone, and how long it takes, are not known.
- **Google is a provider for either job, and holds neither (December 2026).** The administrator
  asked for it to be there to choose, not to be used. It is the one provider besides OpenAI that can
  write the words or read the cards.
  - *Its own adapter and not Custom.* Google serves the OpenAI shape for words, so a Custom row could
    already write them. It does not serve `/audio/speech`: asked there, it answered 404. The row keeps
    the words' address, and `speak/google.ts` works out the voice's from it.
  - *What reads the cards is asked in one place* (`_shared/cardVoices.ts`), now that two companies
    have voices of their own. The spoken tests stayed with OpenAI under either, until each step was chosen.
  - *What it costs, measured on 26 December 2026:* 2.4 to 2.9 seconds for a short sentence, whole and not
    streamed; and billing, because a key without it was refused the fourth word in a minute. The form
    said so, and what an ElevenLabs key must allow, until the administrator had both notes taken out: a key that
    is refused says why when its step is tried. *How it sounds* is hidden: Google takes directions in the same text as the words to be read.
  - *A choice of one company's voices is still kept in one place on the reader's device*
    (`vocab-voice-ai-2`), so a reader who chose under ElevenLabs and again under Google keeps the later.
  - *Its refusals come inside a list.* Read as an object they said nothing, and a setting it refused was
    never dropped and asked again without. `whyRefused` (`_shared/model.ts`) reads both.
  - **Verified** with a real key, outside the gateway: all three voice models and one meaning through this
    code. **Not verified:** a whole card written with the booklet's own instructions, or either job
    through the deployed gateway. One Arabic sentence tried on `gemini-3.5-flash-lite` had a mistake in it.
- **A voice is heard before it is chosen (December 2026).** The console's voices were a
  `<select>`, and choosing one saved it at once as every new reader's first voice; *Say it* spoke
  only the voice saved. So the only way to hear Ash was to make Ash everyone's voice, listen, and
  put Cedar back. Three ways were mocked: a list of our own over the page with a ▶ on each voice,
  the browser's list with a *Keep / Back to* bar after a choice, and every voice laid out. The
  administrator chose the third, folded: a box the size of the old list shows the voice chosen
  (*Bella · Bright, American*), and pressed, every voice opens in place under it, each with a ▶.
  ▶ plays and chooses nothing; a name chooses, saves as before, and folds the list.
  - *Why in place and not over the page:* the list over the page ran off a small phone unless it
    opened upward, needed the keys and screen-reader behaviour of a list built by hand, and in
    the mockup shut under a press of its own ▶, because swapping the ▶ for a ■ took the pressed
    element out of the page and the list read the click as one outside it. Here both marks are
    drawn and CSS shows one, and the voices are ordinary buttons.
  - *What ▶ says:* the word in *Try it*, or *fealty*, through the same `/test` as *Say it*
    (`sayWord`), so voices are compared on the word being tried. Each press is one word on our key,
    and a word that comes through marks the voice tested, as *Say it* does.
  - *Each list from its own provider.* When somebody other than the cards' reader says the questions,
    their voices sit under *Says the question*. `/test` always used the cards' provider, so an
    OpenAI voice tried there went to ElevenLabs, which spoke its own default under the name asked
    for. `/test` now takes `for: 'aloud'`, as a spoken line does, and then earns only the tests'
    mark: the cards' provider was not asked.
  - *What it costs:* opened, a list pushes the page down: ElevenLabs' seven, with what each is
    like, take 262px on a tablet or laptop and 526px on a 375px phone; OpenAI's ten in the tests'
    row 254px on a laptop and 397px on a phone. Folded it is the old list's height. Choosing folds
    it, so comparing again means opening it again. The booklet's *Reading voice* keeps its
    `<select>`, which plays a voice as it is chosen: a device can hold thirty voices, too many to lay
    out, and a reader's choice is theirs alone, undone by choosing again. ElevenLabs offers a
    recorded sample of each voice that ▶ could play at no cost; not used, and not checked
    against our account.
  - *Kept samples (23 December).* Every ▶ on the same voice paid OpenAI or ElevenLabs for the
    same word again, and comparing voices means pressing them over and over; the administrator
    asked for each voice to be paid for once. Left blank, Try it now says *Welcome to Marginalia*
    instead of *fealty*, and that sentence alone is kept per voice in this browser's Cache Storage
    (`voice-samples-v1`), keyed by everything that changes the sound: the provider that answers, its
    voice model, the voice, and the saved *How it sounds*, which OpenAI is given and ElevenLabs is
    not. Typed words are asked every time, and so is *Say it*, which stays the test that marks a
    voice working. Kept in the browser rather than in the gateway's storage, so nothing had to be
    deployed. *What it costs:* another device, or clearing the site's data, hears each voice once
    more; a voice the provider changes under the same name is not noticed; and a kept sample does
    not mark a voice tested. The booklet's service worker deletes every cache but its own when a
    new version of it activates, which empties this store and the booklet's `tts-v3` alike, as each
    of its three versions since November has done.
- **Billing is in tokens now**, about twenty audio tokens a second at $20 a million, and a
  ceiling of 4,096 output tokens per call bounds a model that starts talking. `tts_log` still
  counts characters; a quota written against it would bill the wrong unit.
- **Measured:** 1.5–2.6 s to the first audio, a whole sentence done in 2–3 s, about $0.0004
  a word and $0.001–0.002 an example sentence, from a desktop on 2026-12-08. Not measured: the
  old model on the same texts, and anything from the deployed function — whether the edge
  runtime's outbound WebSocket behaves as Deno's does locally is known only once deployed.
  The key travels in the WebSocket subprotocol rather than a header for that reason.

**Tested aloud (December 2026).** The same Realtime model, used for what it is built for: a
conversation. In the flash-card picker, *Aloud* is a third way of being asked, beside *The
word* and *By ear*: the same fields, the same skip setting, the same Start. A voice asks about
up to eight of the ticked words, one at a time, listens to the answer, and marks each one
*Got it*, *With a hint* or *Missed*. Three designs were mocked — a free conversation, a
strict quiz, and an examiner who helps — and the third was chosen; the mock is not kept.

**The conversation was replaced (December 2026).** Most of what follows describes a live
call with a voice model, and that design is gone. The entries it made wrong are marked
*Replaced*; the reasoning is kept, because it is why the new design looks the way it does.

- **What failed.** A reader asked for a hint. The examiner said "Got it, let me think about a
  helpful hint for the meaning", and then said nothing. Each earlier fix in this section had
  taken one more decision away from the model: the order, the timing, the kind of question,
  the hint's words. Each fix was right, and each left the model fewer chances to go wrong.
  This one could not be fixed that way. Saying the hint needed the model to call a tool,
  wait, and read out what came back, and here it ended its turn instead. The cause is **not
  verified**: `speak` was deployed a minute after the commit that added `give_hint`, so a
  missing tool is ruled out, and a model ending its turn early is the likely reading.
- **Three designs were mocked side by side, and the first was chosen.** (1) The booklet says
  every line itself, and AI only writes down the answer and judges it. (2) The same live call,
  with its words fixed by the booklet. (3) No voice at all: written answers, judged.
  (2) keeps the fault's cause, a model deciding when to speak. (3) gives up being asked
  aloud, which was the point. (1) gives up a voice that can reply to anything: it only knows
  how to say the lines the booklet has.
- **The booklet asks.** Each question, hint and answer is a fixed line built from the card
  (`aloudQuestion`, `aloudHint`, `aloudAnswer`). Since December 2026 the hint ends with the
  words the reader linked as close in meaning — *"…It is close in meaning to “gelded”."* —
  three at most, because it is said aloud (`aloudNear`). The reader asked for this in Aloud
  and Video only; the card test has no hint, and a Hint button mocked there was dropped. It
  never names the word being asked, so it serves both kinds of question. Sound-alikes are
  left out: they are a clue to the sound, which the reader has, and a trap for the meaning.
  The video call is given the same hint text, so it says the same. It is said in the OpenAI voice, in the
  reader's chosen voice or else the console's default, whether or not the natural voice is
  on. (While ElevenLabs reads the cards the reader's choice is one of its voices, so the test
  uses the console's *Voice for spoken tests*.) The lines are sent to `speak`'s `POST /` marked `for: 'aloud'`, which checks the tests'
  switch instead of the natural voice's. So spoken tests no longer need a model that can hold a
  conversation. *Corrected 23 December:* this said "the device reads a line only when the
  gateway cannot be reached". A reader then heard the test's voice and the phone's own reading the
  same sentence together, on a phone. Which timing did it was not found: on a desktop browser,
  with the gateway made slow (a first sound at 12 s), refused, cut off before any sound and cut
  after, the two never overlapped. But every way the phone's voice could start in a test was that
  fallback in `speakCloud()` (and the empty line said in the tap to unlock it, on iPhone), so the
  fallback is gone for a test's lines rather than raced. A line the voice cannot say is only
  written, and the turn comes as it would. **What it costs:** with the voice down a test is
  silent and has to be read; the answers go to the same gateway, so a test that cannot be heard
  could rarely be checked either. Cards still fall back to the device. **Not verified:** that
  this was the cause on the reader's phone; only that no path to the phone's voice is left.
  *Corrected the same day:* the rebuild first used the reading voice: the natural voice if
  it was on, otherwise the device's. That broke the reason the tests have their own switch.
  The natural voice is for a card's word and sentence only. With it off, the test fell back
  to the device's voice, and the administrator heard a machine reading a form. A line that never
  ends (a voice that drops its end event) hands over the turn after time enough to say it
  slowly. If its real end arrives later, during another line, it is ignored. *Corrected 23
  December:* that time was counted from when the line was asked for, so a voice slow to begin
  spent its saying time arriving and was cut by the next line as it began (with a first sound at
  twelve seconds, the hello was heard as "Hi, it's—"). It is counted from the line's first sound
  (`began`, told by `speakCloud()`); a line whose sound never comes is given up after
  `AL_START_MS`, twenty seconds, so a dead voice still cannot hold the test. A line said by a
  face is still timed from when it is asked for: Simli says nothing of when its sound starts. The verdict's
  reason is written on the card and never spoken. *Corrected later in December:* this ended
  "what is spoken is only ever what the booklet wrote", which is now true of the question, the
  hint and the answer and not of the talk around them; see *The test holds a conversation*.
- **The reader just answers, and a pause sends it.** *Replaced later in December:* this said the
  reader answers by holding a button, "so a TV in the room is never heard". An Anam call listens
  by itself and had a small *Mute me*, so the three ways of being asked worked in two different
  ways. Now all three have one microphone, in the same place. It is on unless it is pressed, and
  it says which: *Mic on · press to mute*.
  - *It listens only on the reader's turn,* never while a line is being said. 1.5 seconds of quiet
    ends an answer. Something said while a line is still being said is not heard. Until 23
    December nothing said so: the dock read *Mic on · press to mute* throughout, and a reader who
    answered as soon as they knew was not heard and not told (a candidate for a report from a
    phone that "it did not hear me", not a confirmed cause). While a line is said it now reads
    *Wait for your turn · then just speak*, and *Mic on* again on the turn; not on a call Anam or
    Tavus runs, whose person can be interrupted. Letting the reader interrupt the booklet is a
    separate proposal and is not built.
  - *A microphone that has stopped says so* (23 December). Sound comes from it about fifty times
    a second, quiet or not, while it works. When none has come for two seconds on the reader's
    turn, or its track has ended or been muted, the test says *The microphone has stopped working.
    Tap the screen to start it again.*, and a tap anywhere wakes the sound (iPhone Safari wakes it
    only inside a tap) and, if the track has ended, asks for the microphone again. Before, the
    reader saw *Your turn. Just speak* and a ring that did not move. `aiAudioCtx()` also wakes a
    context that is `interrupted`, as iPhone Safari leaves it, not only `suspended`. A tap on the
    microphone itself, the likeliest place, wakes it and does not mute: at first it did both.
    **Not verified:** that a phone stops it this way; the tests stop it by hand.
  - *What counts as talking* is judged against the room, two and a half times its usual level.
    Less than 0.22 seconds of it is a knock and is not sent. A sound that never dips, like a fan,
    is learned as the room.
  - *It keeps listening while the answer is checked.* Somebody who stopped to think was marked on
    half an answer. If they carry on, that check is given up and the whole answer is sent, which
    pays for the first check too.
  - *The booklet makes the sound file itself,* a WAV at half the microphone's rate. The browser's
    recorder cannot give a complete file while it is still running, and OpenAI refuses one that is
    not complete.
  - *Muting straight after an answer sends it at once.* Holding the button, as it used to be held,
    mutes nothing and says *No need to hold*.
  - **What it costs:** a TV or another person is taken for the reader if they are loud enough on
    the reader's turn. Muting is the way round it, and nothing else is. Each such answer is also
    one of the day's 160.
  - *Who had read the old notice is told again, once,* because agreeing to a button that is held
    is not agreeing to a microphone that is on.
  - **Not verified:** a real person in a real room, and any phone. The limits above were set with
    recorded answers and made-up noise.
  *Say it again*, *Hint* and *Tell me* are buttons too, so the commonest requests never depend on
  being understood.
- **The gateway writes the answer down, then judges it.** `speak`'s `POST /aloud/answer`
  takes the recording and the card. Whoever is chosen for it writes it down, in English
  (`gpt-transcribe` until another is). The words' provider, or another chosen for it, then judges it, through the same
  `modelCaller` the enrichment uses (moved to `_shared/model.ts`). The judge gets the card,
  the question and what was heard, and must answer with one of six verdicts: *right*,
  *half*, *wrong*, or *help*, *repeat*, *other* for when the reader asked for something
  instead of answering. Anything else counts as a failure, not as a guess. The transcriber is
  deliberately not given the answer as a keyword: primed with the word, it would hear the
  word.
- **A failure marks nothing.** If the writing down or the judging fails, the word stays
  unmarked and the reader is asked to say it again. A word is never marked missed because
  the gateway broke.
- **What it needs, in the console:** somebody to say the questions, somebody to write an answer
  down and somebody to judge it, each tried once, and the words on if it is they who judge. `/me`
  reports `tts.aloud` on the same rule. The examiner's instructions box and
  `app_config.aloud_instructions` and `aloud_hold` are no longer read. The columns are
  left in place, because dropping them is not undone by a republish.
- **What bounds the spend now:** 160 answers a reader a day, counted from `tts_log`
  rows of kind `aloud`. Each recording is at most 5 MB and one minute. With no session
  there is nothing to bill while nobody speaks. **Not measured:** the time from the end of an
  answer to the verdict on a real phone (the reply carries `Server-Timing` for *hear* and *judge*, so the
  first real answer will say); how `gpt-transcribe` copes with a one-word answer; how often
  the judge agrees with a person; and whether an iPhone plays the next line, which starts
  outside a tap. The test's first, silent line is said inside the Start tap for that reason.
- **The test holds a conversation, and is still the booklet's (December 2026).** Fixing every
  line cured the silences and made a machine: no hello, the same "that is right" eight times,
  and a remark answered with one fixed line back to the word. The reader's words were that the
  voice was natural and the behaviour robotic. Going back to a live call would have brought
  back the fault above, so the talk is split by what it can break. *What is tested is the
  booklet's, word for word:* the question, the hint, the answer. *What is around it has
  character:* the openers come from a list in each manner (`AL_SAYS`), never the same one
  twice running, and five moments may have a line written for them by the words' provider
  (`speak`'s `POST /aloud/line`): the hello, a reply to a remark, a reaction to a right
  answer, something to remember a missed word by, and the goodbye. After a wrong answer that
  still has a try left nothing is written by AI, because that is where a line gives the answer
  away. A written line is wanted and never waited for long: the test falls back to its own
  line, or to none, so a slow or broken provider costs the talk and not the test. Written
  lines are bounded at 200 a reader a day.
  The question stays on the screen until its word is marked. It was replaced by whatever was
  said last, so a reader who asked something could no longer see what they had been asked.
  *The hint has a place of its own too* (23 December). It was written into the talk: *Of course,
  here you go. Here it is in a sentence: “…” It is close in meaning to …*, one paragraph in one
  type, and the reader, who needed to look hard at the sentence, had to find it inside what the
  voice said around it. A reply after it then took its place, just as a second try needed it.
  Three ways were mocked at phone and laptop size: a block of its own; the same talk with the
  sentence set apart on a line of its own, which still moved or went when she said something
  else; and no talk on the screen at all, which left anyone who could not hear her without the
  conversation. The reader chose the block: a small label (*In a sentence*, *With the word left out*, *Hint*), the
  sentence alone in larger type with the word in the card's ink or a gap where it goes, and the
  linked words under it, on the card's rule. It stays until the word is marked, whatever is said
  besides it (`aloudClue()` holds its parts, so the voice and the screen say the same hint). What
  it costs is height. A picture 240 high under it put the microphone and *Tell me* under the
  foot of a 375×812 phone, and *Finish here* under a 1280×800 laptop's, so on a screen 860 high
  or less the picture is held to 180 (200, proposed with the mockup, still failed the phone by a
  pixel). With the longest hint the phone's *Finish here* is then 20 under the foot, to scroll
  to, and the laptop has nothing to scroll with nothing to spare. On a phone held sideways on a
  call, the half beside the face is 315 high and was already full; there the block runs on as
  one paragraph, label first, and takes 53 where the talk's line took 50. Sideways without a
  call, a hint with a picture already scrolled and still does.
- **The manner is *Warm*, *Playful* or *Strict*, and belongs to the test.**
  `app_config.aloud_manner`, on the *Spoken tests* row and not in the video call's set-up,
  because both are the same test. Three and not a box to write in: the instructions box above
  is what that was, and every edit to it could break the test.
- **The same test as a video call (December 2026).** A fourth way of being asked. Two kinds of
  service were tried: one that sells a whole person, who listens and thinks and talks, and
  one that only draws a face to fit sound it is given. The second was chosen first (Simli), though
  the first looked better, because the first is the live call again: a model deciding when to
  speak, with a face on it. So the voice is OpenAI's, the words are the booklet's, and the face
  adds nothing to what can go wrong but its own absence. If it does not arrive, or drops out,
  the test goes on as *Aloud* and says so. `face.js` holds the call and nothing about the
  test; the booklet and the console both load it, and only when a call begins.
  - *The browser talks to Simli directly,* with a pass for one call from `speak`'s
    `POST /aloud/face`; the key stays on the server. Simli is sent the sound of what the face
    says. It is not sent the reader's voice, and the camera is never asked for. The reader is
    told this, and that the face is made by AI, before their first call.
  - *A call is paid for by the minute*, so every way out of it hangs up, and Simli is told to
    end it after ten minutes, or two of silence, in case none of them ran. **There is no limit
    on minutes yet,** per reader or in all; it was set aside on purpose. Each call begun is a
    `tts_log` row of kind `face`, which is what a limit would count.
  - *Leaving the app ends the test* (23 December), any test, with a call or without: the app
    minimised, the phone locked, another tab (`visibilitychange` to hidden, and `pagehide`). It
    ends as *Finish here* does: the microphone let go, any call hung up, what was marked kept,
    and the reader comes back to *The test stopped when you left it* and how it went. Before, only
    `pagehide` hung up a call, and minimising does not send it. So a hidden Anam or Tavus call ran
    on to the limit it was opened with (178, 298 or 598 s), and a Simli face to its ten minutes or
    two of silence. (Read from the code, not watched on a phone: a phone may also drop a hidden
    page's call itself.) A test without a call only stopped
    listening: the microphone stayed open, the next word came up after the pause and was said
    to nobody, with up to a dozen of its lines made on the way, and the test then waited until
    its fifteen-minute clock ended it. Not while the microphone is being asked for: on Android
    the first ask may be the phone's own screen, which would hide the page (a precaution, not seen). Paused rather than ended
    was weighed: the microphone would have to be asked for again and the call joined again, and
    a phone stops a hidden page's clocks, so a pause could not be timed out. **What it costs:** a
    glance at a message ends the test. A word on screen and not yet marked is listed as *Not
    asked*, as it is after *Finish here*.
  - *What a spoken test without a call holds open at the gateway:* nothing a reader pays for by
    the minute. Each line is one request to `speak` (a Realtime reply streamed back, at most 30 s),
    each answer one request to `/aloud/answer`. `speak` keeps up to three connections to OpenAI
    open between lines for a minute (`KEEP_MS`), which costs nothing idle: Realtime is paid by
    the token.
  - *Off, Only me, Everyone* (`app_config.video_for`), not a switch: the administrator needs
    to take a real call in the booklet before readers see it. It cannot be turned on until one
    test call has worked (`video_tested_at`), and deleting the Simli key turns it off and
    forgets the test.
  - *Eight faces, each with a voice that suits it.* The face and its voice belong to the call;
    *Aloud* keeps the reader's own chosen voice, which on a face could be a man with a
    woman's. The booklet tells the gateway which face it is calling. The gateway first looked
    it up itself, in settings kept for a minute, and Hank introduced himself as Anna.
  - *What was seen working:* the real routes, run on this machine against a pretend database
    with the real OpenAI and Simli: a whole test of two words in each form, and a test call
    from the console. The face began in about five seconds. **Not verified:** a real phone;
    how well the lips match, or how it sounds, which needs a person; and what a call costs.
- **Or the call is run by Anam (December 2026).** The first kind of service after all, as a
  second choice beside the booklet's and not instead of it: `app_config.video_by`, *Provider* in
  the call's set-up, Simli or Anam. The setting says `booklet` for Simli, because with it the
  booklet decides every line. The administrator tried one on a page of its own and found it far more
  like a person, which is what had been missed. The objection to it stands: a model decides when
  to speak and whether an answer is right. What changed is how much of the test is still ours.
  - *The booklet keeps the place.* Anam's person may ask, listen, judge and talk. Which word it
    is, the hint, the record and the end are in `anam.js`, reached by two tools, `give_hint` and
    `mark_word`. The words come one at a time, so one cannot be given away before its turn; a mark
    for any other word is refused; a right answer after a hint is never recorded as right first
    time.
  - *The answer comes with the mark.* In the first call a person made she told them what "blunt"
    means, never marked it, and asked them to explain it again, and the word was lost. The answer
    is now given to her by `mark_word` itself. She still has it in her notes, because she has to
    judge; if she says it unmarked she is asked once for the mark, and then the word is missed.
    That last part has only been seen working with a stand-in: the real calls since have not
    needed it.
  - *The instructions stay on the server* (`speak/anam.ts`, `POST /aloud/call`), with the key.
    The page sends its cards and gets back a pass and what she is to be told about each.
  - *It costs the reader's privacy something, and they are told.* Anam gets the sound of their
    voice and the words of the test. We ask it to keep no recording and no transcript. The notice
    is read once, apart from the other call's, and says what happens if the call is lost, because
    the voice then goes to OpenAI instead.
  - *If the call does not come, or drops,* the spoken test takes over at the same word, in the
    reader's own voice, and a reader who was muted stays muted. What was marked stays marked and a hint already
    had still counts. The call is given a copy of the microphone for this, so that hanging up does
    not close the one the test needs.
  - *Minutes decide the words.* Anam's plan ends a call after 3, 5 or 10 minutes, so a call takes
    3, 5 or 8 words (`_shared/anam.ts`). Three took about a minute and a half. Five and eight are
    worked out from that and have not been timed.
  - ***Everyone* is refused while Anam runs the call,** by the console, the gateway and the
    database, until there is a limit on minutes. Choosing Anam while it was for everyone leaves
    it for the administrator.
  - *Each way keeps its own face, voice and test call,* so one that works says nothing about the
    other and going back loses nothing. Anam's pictures are kept here (`faces/`), because the
    addresses it gives for them stop working.
  - *It ends with her goodbye, and not with the first thing she says after the last mark.* The mark
    arrives before her reaction is heard, the other way round from what was first written here. Her
    reaction was then taken for the goodbye, and a pause of two seconds after it put the results up
    just as she began to speak about the last answer. Now a turn with a goodbye in it has to finish;
    or, if she never says one, there have to be twelve seconds of silence. The order was read from
    three real calls; the long pause itself was not caught in one, and is a test with a stand-in.
  - *What was seen working:* the booklet, with the real Anam and recorded answers: three words, a
    wrong answer, a hint, an answer in two pieces, muted straight after an answer, the goodbye and
    the hanging up, in 1:15. And one test call from the console. Anam accepted all eight faces
    with their voices, and all three manners. **Not verified:** a real phone; anybody talking over
    her; the other seven faces and *Playful* as they look and sound; a call of five or eight
    words; and what a call costs.
- **Or by Tavus (December 2026).** A third choice, kept beside the other two until the
  administrator settles on one. Tried on a page of its own first, they found it better than Simli
  and not as good as Anam. It is the same kind of call as Anam's, so it has no rules of its own:
  `tavus.js` makes Tavus answer to the names `anam.js` already uses, and the instructions, the two
  tools and the notes are the same ones, less the tags that only Anam's voices know.
  - *The adapter was chosen over a second `anam.js`.* What keeps it a test is two hundred lines in
    which every "once" was a fault in a real call, and two copies of that would drift. The cost is
    that a file called `anam.js` now runs both, and that Tavus is bent to fit Anam's way of
    sending words.
  - *The order things are sent in is where it went wrong.* Tavus sends the mark a moment before the
    words that go with it. Answered at once, the booklet told her to react when she already had,
    and in the first real call she said "That is exactly right" twice. The answer to a tool is now
    held for 150 ms. It also sends all she is going to say as she begins, so her turn is taken to
    end when the sound does.
  - *Tavus keeps the instructions in its account, as a character.* The gateway looks for it by a
    name that has a mark of its contents in it, and makes it if it is not there. Nothing is stored
    on our side, and a change to the instructions reaches the next call. The cost is one more
    request before each call, and an old character left behind at each change.
  - *It costs the reader more privacy than Anam does, and they are told.* We ask for no recording,
    but the whole of what was said in a real call was found kept in writing in the Tavus account,
    and no setting for that was found in its documentation. The notice says so.
  - *Nobody is let in but the administrator,* for Anam's reason. The rule is now that only the
    booklet's own call can be opened to everyone, so a company added later is shut until somebody
    decides otherwise.
  - *What was seen working:* on the page of its own, a whole call of three words with the real Tavus
    and recorded answers, in 1:37. **Not verified:** the real Tavus from the booklet or the console,
    through the gateway; whether she still says a thing twice; that leaving the room ends the call
    within five seconds, as Tavus was asked; a real phone; and the cost. The free plan has 25
    minutes a month and puts Tavus's name on the picture.

- **The browser talks to OpenAI directly, over WebRTC.** *Replaced: no call; each answer is a recording sent to `speak`.* Audio both ways through an Edge
  Function would be a long-lived relay the platform is not built for. Instead `speak`'s
  `POST /aloud` mints a *pass* — an OpenAI client secret that lasts 60 seconds — with the
  administrator's key, carrying a session whose rules are assembled in `aloud.ts` from the
  console's examiner instructions and the fixed rules that run the test. The key never
  reaches the browser, and neither does the power to change the rules: the pass fixes them.
  A session already connected outlives the pass.
- **The rules were fixed, as the reading rule is.** *Superseded in December 2026: the
  teaching is now the console's to edit, and only the test's machinery stays fixed; see
  below.* English only; vary the kind of question;
  judge the meaning, not the English; a wrong answer gets one hint from the card's example
  or note and a second try; the Arabic is said only after the second miss. *Never ask a
  question whose answer is the Arabic* is there because it was asked for by name: the first
  mock asked "what is this in Arabic?" and the reader did not want it. `tts_instructions`
  goes last, as delivery only, as it does for reading.
- **The examiner's teaching is the console's to edit; the test's machinery is not (December
  2026).** *Replaced: there is no examiner to instruct; the box is gone.* The rules were fixed in `aloud.ts`, on the reasoning that the console's box is
  for how the voice sounds and not for what it does. A real session showed that reasoning
  went too far. The examiner asked "Can you explain what 'reveling in mediocrity' means —
  loving being average, content with low standards?", so the question carried its own
  answer, and it judged answers against the card's exact words. Both are matters of teaching
  that the administrator wanted to tune without a deploy. A fix that only added rules in code
  (`c7183a3`) was published and reverted three minutes later (`55a564a`), with no reason
  recorded. The editable box arrived instead. The brief is now three parts in a fixed order:
  the examiner's role; the text in `app_config.aloud_instructions` (`EXAMINER_DEFAULT` when
  empty, capped at 4,000 characters); and `EXAMINER_FIXED`, which keeps the test running:
  test only the word the last result named, call `mark_word` with one of three results, say
  nothing until its result arrives. The fixed part comes last, so an edit that says "ignore
  the rules below" has nothing below it to ignore. An edit can make the examiner teach worse,
  but it cannot make the booklet lose its place.
  The default carries what the session showed. Never put the answer in the question. If told
  a question gave it away, ask a different kind. Treat the card's meaning as one right
  answer, not the only one. `aloud-instructions.sql` seeds the column with exactly
  `EXAMINER_DEFAULT`, and a test holds them equal. A mockup with a *Back to the original*
  button and a list of the fixed rules was cut on the administrator's word: one box is
  enough. The box is hidden until the column exists, because a save naming a missing column
  fails every setting in the save. **Not verified:** that the model keeps the new rules. Only
  a real session shows that.
- **Still slipping (December 2026) — the rule below was replaced the same month.** The
  spoken test now uses the card test's Slipping pile (§3.6b): a word goes in when it was
  ticked and is then missed, and comes out after right answers on two different days. Two
  meanings of "slipping" on two screens was the reason. What the change gave up: a word never
  ticked but missed again and again is no longer called slipping; it is in *Not yet*. The
  button stays, reading from the pile. The original rule, for the record: the words that were not right first time in two of
  their last three tests, from any field, worst first. One bad test is a bad day; two in three
  is a pattern. Results are written once per test, when it ends, and a word never asked gets
  nothing, so finishing early does not make words nobody was tested on look slipping. It was
  first a list on the end screen; it is now a button, *Test the N still slipping again*,
  because each word on the end screen shows its own last three results (next entry), which is
  what the list was there to show. The button hangs up the finished test first: a test that
  reached its last word is still saying goodbye, and that goodbye would otherwise arrive as the
  new test's first words.
- **Against last time, and results with the account (December 2026).** The end of a test
  says how it compares with the last time the same words were asked ("5 of 8 right first
  time, up from 3 when you last tested these") and shows each word's last three results as
  squares, this test's outlined, with *learned* or *slipped* where it changed. Three options
  were mocked on the real end screen: this one; a line of the score across the last ten tests;
  and each tested field as a bar of known, slipping and still to go. The bar was recommended
  first; measured, it pushed half the words below the fold on a phone (178px against this
  one's 59), and this one explains the words just answered, where the reader is looking. The
  line was rejected because different words on different days make its low points mean
  nothing. Only words that had a last time are compared, and the headline says how many when
  that is not all of them: counting a new word as "last time wrong" made a test of new words
  read as a great improvement. The comparison is with the results *before* this test, kept on
  the test as it is recorded; read afterwards, "last time" is this time.
  The results were kept on the device, which was right while they fed one list and wrong as
  soon as they meant "last time": a reader testing on a phone and a laptop would have two
  halves of one history, and each device would compare with the wrong test. They now live on
  the word's own row (`words.tested`, from `aloud-results.sql`): covered by the "own words"
  policy already, they follow the reader, and they go when the word goes. A table of its own
  was the alternative, and would only have repeated the word's key. The booklet uses the
  column only once the rows carry it, so a publish before the SQL keeps working, on the device.
  The first test after the move carries what the device had for words the account has no
  results for, then lets the device copy go, and only once the account has the results: a
  failed save keeps it. Signed out, results stay on the device as before. Known gap:
  `merge_words()` replaces a re-enriched word with a new row and carries only its tick, so a
  re-enriched word starts its results again.
- **The booklet decides the order and the timing, not the model.** *Replaced, and taken to its end: the booklet now decides everything that is said.* The model reports each
  verdict by calling `mark_word` (its other tool, `give_hint`, is the next entry's). The booklet holds back the answer to that call
  while the reader looks at the card — four seconds, or as long as they like with *Stay on
  this card* — and the answer names the next word. So the move on is automatic and can be
  held, the model cannot skip or repeat a word, and a mark it sends always lands on the word
  on screen whatever word it names. There is no swipe: in the deck a swipe is the reader's
  verdict, and here the verdict is the examiner's.
- **The booklet chooses the question and writes the hint (December 2026).** Told in general
  to vary its questions and never put the answer in them, the examiner chose a kind and broke
  the rule that kind needed: "Final word: sycophantic. Which word means flattering the
  powerful excessively to gain something?" So each word goes with its kind of question and
  that kind's one rule (`aloudAsk`). There were three kinds; the third, a sentence of the
  reader's own, went on the reader's word: the booklet is for knowing what a word means, and a
  reader who does not know it has no honest sentence to give. Now the kinds alternate, *what
  does it mean* and *which word is it*. Every third word with a note was also asked against
  "the near word in its note", and that went the same week: most notes name no near word (the
  enrichment rules allow a register, a stress or spelling trap, a false friend, a near-synonym
  or the other meaning), so the examiner had nothing to compare and passed the instruction on,
  and the reader was asked about "near words in the note", a note they cannot see. Having the
  booklet pick the near word out of the note's prose, and telling the examiner never to mention
  the note, were the alternatives; the first misreads free text, the second trusts the model
  with exactly what it had just failed at. Fill-the-blank and *is this used correctly* were tried against the
  model as replacements: the first read its own instructions aloud and said "an blank", the
  second made up broken sentences ("I'll join the team, stipulation to arrive early").
  The hint was the examiner's, "one hint from the card's example or note", and it gave the
  meaning in other words: for stipulation, "a condition someone insists on before agreeing to
  something". It is the booklet's now. The examiner calls `give_hint`; the booklet answers with
  the example sentence, or for *which word* the sentence with the word (marked in asterisks,
  so in any form) left out, and the examiner says it word for word. Simulated against the
  model, the same cards and answers 108 times each: today's rules gave the meaning away 39
  times; the hint written into each word's instructions, 3; with "say it, then wait" added, 1;
  as a tool, none, and the sentence was said word for word 103 times in 106. The simulation is
  text, not voice, and the voice model's own behaviour is **not verified**.
  The simulation found a second fault: the examiner promising a hint and marking the word in
  the same breath, so the reader moved on without it (10 times in 108 today, 5 with the tool).
  The booklet can refuse that now that it sees the hint given and the reader's turns
  (`input_audio_buffer.committed`): a word missed or got-with-a-hint before any hint, or a mark
  after the hint before the reader has spoken, is answered "not yet", twice at most a word so
  an examiner that will not comply cannot hold the test still.
  The card's picture comes with the hint, large under the examiner's words; a thumbnail to tap
  and a written hint slip were mocked and turned down. *Corrected 23 December:* that slip was one
  of three ways of showing the picture with the hint. The hint's words now have a block of their
  own, under the talk and above the picture; see *The test holds a conversation*. Not on a card with two meanings
  ("…As a verb: …", "…Also, …"): loom's picture is a weaving loom and its sentence "Dark clouds
  loomed over the mountains", and incense's picture is smoke and its sentence anger. Asking a
  model which meaning each picture shows was the precise alternative; the reader chose the
  certain rule, which costs only those cards' pictures in a hint.
- **The end of a test waits for the examiner to say it is over (December 2026).** *Replaced: the summary opens once the last line has been said.* The last
  word first waited out the card's four-second pause, and the reader sat in front of a
  finished test. It was then sent straight to the results, which was wrong in a way the
  first fix did not see: the examiner comments on the last answer and calls `mark_word` in
  the same turn, the call arrives with the words, seconds before the voice has said them, and
  the summary took the screen mid-sentence. Now the last card stays, marked, the examiner is
  told the test is over and says so ("the test is finished and here is your summary"), and the
  summary opens when its voice stops (`output_audio_buffer.stopped`, which WebRTC sends). A
  *See how it went* button was mocked and turned down. Ten seconds is the most it waits for
  the voice to stop, and twenty for the closing words to come at all. The timing on a real
  call is **not verified**.
  One fault found on the way: a turn can arrive in parts, and the parts were joined as they
  came ("from the example.Hint: it's a condition"); a new part gets its space. And the screen,
  taller than a phone with the examiner's words, the card and now a picture, was centred past
  its height so its top ran under the count and Close; it scrolls from the top once it does
  not fit, as the picker does.
- **Nothing is ticked unless asked.** The results list every word with its mark and the
  examiner's reason; *Tick the N I got* ticks only the first-time answers, through
  `setLearned()`. A hint is not a ✓.
  *The end screen's balance (23 December).* A reader's screenshot of a test that ended before
  any word was asked showed four faults: the count under the heading stood left of it (a box
  44ch wide, its text centred, pinned to the column's left edge); a greyed-out *Nothing to
  tick*, a block of green that could not be pressed, was the heaviest thing on the screen; the
  slipping test was a half-width button alone above Back and Tick side by side, so the three
  read as a row with one missing; and eight rows said *Not asked* under a count that said it
  once already and a heading, *How it went*, over a test that had not happened. Three ways
  were mocked with both states at phone and laptop size: one axis with one filled button; the
  list's left edge with two buttons and the slipping test as a link; each action under a
  sentence giving its reason. The reader chose the first. The count is centred; the actions
  are one column as wide as the list, the next thing to do first and the only one filled
  (*Tick the N I got* when there is one, otherwise the slipping test), then the slipping test,
  then Back; what cannot be done is not shown. With no word asked the heading is *No word was
  asked* (unless the line dropped, the time ran out or the reader left, which say so), with
  *The test ended before the first one.* and no list. The cost, measured: after a full result
  on a 375×812 phone, Back comes last and was 15 under the foot, a short scroll; before, the
  filled button was the one under the foot (in the mockup; not measured in the app).
- **How long the test is: said, and a square a word (December 2026).** A reader asked: the
  test began at once, and they did not know how many words there were or how long it would
  last. Only the first-run notice said the count, and the bar at the top said how far, thinly.
  The AI's half of the greeting (`lines.ts`) is told the count but not asked to say it, and is
  not said when it comes late, so the count was heard only sometimes. Now the booklet says it
  with the opener, in the manner's own words (`aloudCount`: *We have eight words today.*,
  *Eight words today. Let's see what you've got.*, *Eight words.*), and the AI's line is sent
  that opener as already said. A call Anam or Tavus runs already had its person say it
  (`opening()` in `speak/anam.ts`). And the bar gives way, for the spoken test only, to a
  square a word (`.fc-steps`, `aloudSteps`): the word being asked outlined, each marked one in
  the end screen's colours for got it, with a hint and missed, so the two screens mean the
  same thing. The deck keeps its bar; it can be fifty cards. A list or timeline of the words
  themselves was not offered, because it would show the words before they are asked. The
  mockup ran the real app beside today's, at four sizes.

  Measured: the top row is 32px high at 320, 375, 834 and 1280px, as before. Eight squares
  take 138px. On a 320px phone the bar has 94, and at 12px in the mockup they ran 28px under
  Close; they shrink there, square still, to 8.3px, 16px clear. On a laptop the row sits at
  the left, where the bar ran 1,054px.

  What it costs: four or five more words before the first question (not timed). A missed word
  stays red at the top for the rest of the test, which some readers may find discouraging.
  The squares are for the eyes; a screen reader still hears *4 / 8*. And they hold only so
  many: about twelve stay readable on a phone. *Corrected below:* this said eight was fixed and
  not set from the console; the next entry made it a setting, up to twelve.
- **How many words a test asks is set in the console (December 2026, correcting the above).**
  Eight was set with the first spoken test, as a bound on spend when a live voice was paid by
  the second; that design is gone, and eight stayed, in the booklet (`ALOUD_MAX`) and in the
  gateway's daily allowance (`PER_DAY`, 160, worked out from it by hand). Asked why, and
  whether it could be set, the answer was that nothing but habit held it. Now the Spoken tests
  row has *Length · Words in one test* (`aloud-words.sql`: `aloud_words`, 1 to 12, eight by
  default), `/me` sends it as `tts.words`, and `perDay` in `speak/aloud.ts` works the allowance
  out from it: two answers a word, ten tests. The note under the box says the allowance as it
  is typed, and the closed row says the length beside the manner. A Simli call asks the same
  number; a call Anam or Tavus runs keeps its own, from its minutes. A limit on video minutes
  was mocked with it (three ways: a cap per reader, a monthly pot, both) and set aside while
  the call's provider is still being chosen.

  Why words and not minutes, as a call has: the booklet runs this test word by word, and what
  it spends is answers judged, which follow the words. Why twelve: twelve squares on a 320px
  phone are 4.1px wide, so past eight they stop being square and stay 8px tall, a bar in
  segments, 16px clear of Close; the colours still tell apart, and past twelve they would not.
  Eight are as before. The booklet keeps eight for a gateway that does not send a length, and
  refuses one outside 1 to 12, as the gateway and the database do (`aloudCount.spec.js`
  checks the four agree).

  Measured: the setting adds 182px to the open row on a 375px phone and 130px on a tablet and
  a laptop, the mockup's numbers. What it costs: a longer test is a longer allowance, set by
  someone who may not think of it as spend; the note says the number for that reason. And
  nothing has measured what an answer costs on a real bill, so 20 a word a day is still a
  guess, now one the console multiplies.
- **The wait before the first question is a circle that wakes.** *Replaced: there is no call to connect; the first question is said straight after Start.* It was one word,
  *Connecting*, which hid the one wait the reader controls: the phone asking for the
  microphone. A list of three ticked steps replaced it and was itself replaced the same day as
  plain. Now one line under a circle in the field's ink names the step, a ring fills a third
  per step, and *Your phone is asking* shows only after 600 ms on that step. Once the
  microphone is open the circle moves with what it hears, so a muted or wrong microphone is
  seen before the examiner waits on it. The reader is not asked to speak, because anything
  said as the call connects is answered instead of word 1. When the voice starts, the circle
  flies into the *Speaking* bars. The microphone level is tested with a silent stream; whether
  it moves well with a real voice has only been seen with a test tone.
- **Hold to answer, a switch in the console (December 2026).** *Replaced twice: holding became the only way to answer, and then was dropped for a microphone that is on unless muted; see* The reader just answers *above. The switch is gone.* With the microphone open
  through the whole test, a TV or another person in the room was heard as an answer. No
  setting of the voice's own listening can tell their voice from the reader's, so the fix is
  not to listen: under *Voice → Answering in spoken tests*, *Hold to answer* mints the session
  with no turn detection, and the booklet gives the call a copy of the microphone that is
  silent unless the button (or the space bar) is held. Press clears what the call heard;
  release, after a 250 ms tail for the last syllable, commits it and asks for the reply — the
  steps OpenAI documents for answering by button. A press under 400 ms is a slip and is not
  sent. The button waits for the reader's turn rather than interrupting the examiner, and
  leaving the page mid-hold lets go. *Just speak* is the default and is exactly the old
  behaviour. Three designs were weighed: a pause rule or a filter (OpenAI's near-field noise
  reduction) reduces the problem but a TV voice is still speech, and tap-to-start /
  tap-to-send leaves the microphone open if the second tap is forgotten. The filter was not
  added: its documentation could only be partly confirmed. The setting goes back to the
  booklet with the pass, so a switch flipped mid-test cannot leave a button the session does
  not listen to. **Not verified:** a real call with the button. That OpenAI still writes down
  what was said after a manual commit is documented; whether a long press opens a menu on a
  real iPhone or Android despite the blocks is known only on the device.
- **The reader is told once, before the microphone is asked for,** that their voice and those
  cards go to OpenAI. One sentence and *Not now*; remembered per device.
- **Offered only where it can work.** *Replaced: the device needs `AudioWorkletNode`, not WebRTC, and the rule is the one in* What it needs *above.* `/me` reports `tts.aloud` — spoken tests are switched
  on, the voice has passed its test, and its model has *realtime* in the name — and the device
  must have WebRTC and a microphone.
- **Spoken tests have their own switch (December 2026).** This bullet used to say "the voice
  is on", and that was the mistake: tests rode on the natural voice's switch, so turning the
  voice off to let the device read the cards — the obvious way to save on reading — took the
  tests away too. They share the voice's provider, model and test, not its decision. Now
  `app_config.aloud_enabled` (`aloud-switch.sql`, seeded from `tts_enabled` so nothing
  changed the day it ran) is checked by `speak /aloud`, by `/me`, and by the console, which
  refuses to turn it on before the voice has passed its test on a model that can hold a
  conversation (*since replaced: see* What it needs *above*). `speak /` alone checks `tts_enabled`. The console row is *Spoken tests*
  under *What is on*, and the voice's row is called *Natural voice*: with it off the cards
  are still read aloud, by the device, so "reading aloud" named the wrong thing. Separate
  providers for reading and tests were considered and not built: after 6 January both run
  on the same Realtime model and no other provider here can hold a conversation. A
  different model for tests is the one reason that might change. **Not verified:** the
  gateway halves of this have no automated test (the routes are not unit-tested); they were
  checked by type-checking and by reading, and need one real test with the voice off.
- **What bounds the spend:** *Replaced; see* What bounds the spend now *above.* eight words a session, a 60-second pass, a 15-minute cap in the
  booklet, `max_output_tokens` of 1,024 a turn, and ten sessions a reader a day, counted
  from `tts_log` rows of `kind = 'aloud'` (`aloud.sql`). Ten is provisional. **Not
  measured:** what a session costs. By the token rates (audio in at $10 a million, out at $20,
  about 20 tokens a second out and 10 in) a five-minute session with the voice speaking half
  the time would be in the order of $0.05–0.10, but no real session has been run and billed,
  and the instructions are re-read as input on every turn, which this estimate leaves out.
- **Not verified anywhere but on paper:** the WebRTC call itself. *Replaced: there is no call. The booklet is tested with a stand-in for the voice and the gateway (`tests/aloud.spec.js`), the checks and the judge's prompt with Deno (`tests/aloud.test.ts`).* The page's side is tested
  with a stand-in transport (`tests/aloud.spec.js`) and the brief with Deno
  (`tests/aloud.test.ts`); whether the model follows the brief — asks in English, holds the
  Arabic back, waits for the tool's answer — is known only once a person has been tested by it.

### What exists, in one place

The reasoning for each of these is above; this is the index. Nothing here is a
second source of truth — if it disagrees with the SQL, the SQL is right and this
is stale.

**Tables.** `schema.sql` holds the booklet's own and every one of them is per
reader, behind row level security keyed on `user_id`:

| table | what it is |
|---|---|
| `words` | the booklet itself, one row per word |
| `fields` | the inks down the side of the page |
| `corrections` | a misspelling and what supersedes it |
| `profiles` | one row per reader; `seeded_at` and `auto_merge` |
| `faults` | writes that failed, so a card can say so where it failed |

`gateway.sql` holds the gateway's, and four of them carry **no RLS policy at
all** — row level security with zero policies denies everyone except the service
role, which exists only inside an Edge Function:

| table | what it is | readable by a reader |
|---|---|---|
| `providers` | endpoint, body shape, the models a step without one uses, what it can do, last four of the key | no |
| `provider_secrets` | the keys themselves, shared or per reader (F4) | no |
| `admins` | who may reach `/admin` | no |
| `app_config` | the prompt, the ceilings, and how the voice sounds | select only |
| `app_capabilities` | which provider does which step, with which model and voice | select only |
| `quota_overrides` | a raised monthly allowance for one reader | no |
| `runs` | quota accounting. Never prompts or replies | no |

`effort.sql` adds `providers.effort` (how hard Claude works at an answer; empty is not sent,
so the model's own default applies) and `runs.tokens_in` and `tokens_out`, what each request
was charged for. Until December 2026 the cost of a card was estimated from the length of the
reply, which leaves out the thinking, and that is paid for. It must run before `enrich` is
deployed: the counts go in the same update as `requested`, and a missing column refuses it all.
Effort is set in the table; the console has no control for it yet. `speak` does not send it:
its judge is allowed 300 tokens, and a high effort could spend them all before answering.

`tts-voice.sql` holds `tts_log` — what each synthesis cost and whether it
worked. No policies, same reasoning. `aloud.sql` gives it a `kind`, `read` or `aloud`, so the
day's spoken tests can be counted apart from words read out; `video-call.sql` adds `line`, a
line the test wrote for itself, and `face`, a video call begun (`voice` says whose, and starts
with *Anam* or *Tavus* when one of them runs it). `anam-call.sql` and `tavus-call.sql` add no kind, only
settings.

**Edge functions.** Three, each deployed separately:

| function | routes | who |
|---|---|---|
| `enrich` | `GET/POST /me`, `POST /run` | any reader |
| | `GET/POST /admin/config`, `POST /admin/capability`, `GET /admin/errors`, `POST /admin/provider/{delete,models,forget-key}` | administrators |
| `speak` | `POST /` — audio for a word or a sentence: streamed bare PCM from a Realtime model, at the reader's `rate`; MP3 from an `/audio/speech` one | any reader |
| | `POST /aloud/answer` — one spoken answer, written down and judged against its card | any reader |
| | `POST /aloud/line` — one line of talk for a spoken test, in its manner; empty when there is none to be had | any reader |
| | `POST /aloud/face` — a pass for one video call the booklet runs | any reader; an administrator's test call while it is off |
| | `POST /aloud/call` — a pass for one Anam or Tavus runs, and what its person is told of each word | administrators, until there is a limit on minutes |
| | `POST /test` — the same as `POST /`, and marks the voice tested | administrators |
| `delete-account` | the one irreversible thing a reader can do to themselves | the reader |

**Everything else is a file.** No build step, no bundler: `index.html` is the
booklet, `admin.html` is the console, `words.json` is the starter pack, and
`packs/` holds the others. The test harness in `tests/` is the only thing npm is
used for.

## 6. Data shape

A word, in all three of its homes:

```json
{
  "w": "fealty",  "f": 1,          "p": "noun",
  "d": "A sworn oath of loyalty, especially from a vassal to a lord.",
  "e": "The knight knelt and pledged *fealty* to the new king.",
  "a": "وَلاء",   "n": null,       "i": "img/loom.png"
}
```

| Key | Column | Meaning |
|---|---|---|
| `w` | `w` | The word, base form, lowercase unless a proper noun. |
| `f` | `f` | Field id, matching `fields[]` in `words.json` — or `null` for a word with no field. |
| `p` | `p` | Part of speech. A slashed pair like `"noun / verb"` renders as two pills. |
| `d` | `d` | One plain sentence. Its absence is what makes a word "waiting for detail". |
| `e` | `e` | An example sentence, with the inflected target word in `*asterisks*`. |
| `a` | `a` | Modern Standard Arabic for that specific sense. |
| `n` | `n` | A caution, only where one is earned. Usually absent. |
| `i` | `i` | A picture — a path in `img/`, a `data:` URI produced by `artToSrc()`, or a photograph as JSON `{src, by, lic, page}` from Wikimedia Commons, read by `picOf()`. |
| — | `norm` | `norm(w)`. Carries the uniqueness constraint. Never leaves the database. |
| — | `done` | The ✓ mark. Per account, which is what makes a tick on the iPad show on the laptop. |
| — | `tested` | The last three spoken-test results, oldest first: `got`, `hint` or `missed`. From `aloud-results.sql`. |
| — | `slip` | In Slipping: `{since, right, last}`, or `null`. From `slipping.sql`; until it has run, on the device. |
| — | `checked` | The day it was last answered in any test, for Check again. From `check-again.sql`; until it has run, on the device. |
| — | *(table `links`)* | Not a column: one row a link, `(user_id, a, b, kind)`, `a`/`b` the two words' `norm`, `kind` `means` or `sounds`. From `links.sql`; until it has run, on the device. |
| `t` | `created_at` | When it was added, for the book by date. Read only: `wordToRow` never sends it, and the copy offered on leaving is made without it. |
| — | `id`, `user_id` | Bookkeeping. Dropped by `rowToWord`. |

Two conventions are worth knowing because code depends on them:

- **`n` and `i` are absent rather than `null` in the file.** `rowToWord()` enforces this so
  an export from an account is byte-for-byte the format the original single-user booklet
  wrote, and the two versions can still trade files.
- **Key order is fixed** — `w`, `f`, `[i]`, `p`, `d`, `e`, `a`, `[n]` — for the same reason.

`serialise()` held the single definition of what a `words.json` is, so an export and a commit
could never disagree. It went with Keep a copy — the booklet only reads that format now, it
does not write it.
