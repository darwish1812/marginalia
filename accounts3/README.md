# Marginalia — the accounts version

Words caught while watching, reading and playing — collected, translated and given context.
A single-page vocabulary reader, no build step and no bundler. Every word gets a definition,
an example sentence, an Arabic gloss, and pronunciation audio, and lives in a field of your
own choosing — or in none, until you know where it belongs.

This copy adds sign-in. Everyone who signs in gets their **own** booklet: their own words,
and their own fields, chosen at the start from a handful of starter packs or named
themselves as they go. Nothing is downloaded, nothing is committed by hand — a word is saved
the moment it is merged, and it is there on the other device too.

> The original single-user booklet lives on unchanged at
> [darwish1812/marginalia](https://github.com/darwish1812/marginalia). This is a separate copy,
> not a replacement — that one keeps working exactly as it did.

## Files

| File | What it is |
|---|---|
| `index.html` | The whole app. One dependency, loaded from a CDN: the Supabase client. |
| `index.legacy.html` | The booklet as it was before the shell — one sticky toolbar, panels dropping out of it, the ink strip on the cover. Kept as it was, and not served. |
| `words.json` | The starter pack — six fields and a handful of example words. Read once, to stock a new booklet. |
| `packs/` | The other starter packs. Same shape as `words.json`; add your own by dropping a file in. |
| `supabase/schema.sql` | Tables and the security policies that keep accounts apart, including the `faults` table the app reports into. |
| `img/` | Optional pictures for the few words that can have one. |
| `manifest.json`, `icon.svg` | Make "Add to Home Screen" work on iPad. |
| `ARCHITECTURE.md` | How it is put together inside, for whoever has to change it. |

## Setup — about ten minutes

**1. Make a Supabase project.** [supabase.com](https://supabase.com) → New project. The free
plan is enough; note the database password somewhere, though the app never uses it.

**2. Create the tables.** Dashboard → **SQL Editor** → New query → paste the whole of
`supabase/schema.sql` → **Run**. It is safe to run more than once.

**Run it again whenever the file changes.** `create table if not exists` leaves a table that
already exists exactly as it was, so altered columns and new functions are stated separately
at the foot of the file and only reach an older project when you re-run it. If you skip this
the app will tell you rather than failing obscurely — *"this Supabase project has not been
set up for this version of the booklet"* is what a missing function looks like.

**3. Point the app at the project.** Dashboard → **Settings → API**, then copy the two values
into the top of the `<script>` in `index.html`:

```js
const SUPABASE_URL      = 'https://YOURPROJECT.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGci…';
```

Both belong in the file and in git. The anon key names the project, not you — it is the
policies from step 2 that keep one person's words away from another's, and the key does
nothing without a signed-in session.

**4. Tell Supabase where the app lives.** Dashboard → **Authentication → URL Configuration**.
Set **Site URL** to your deployed address, and add `http://localhost:8001` to **Redirect URLs**
if you want to sign in while working on it locally. Confirmation, reset and social sign-in
links all land back on these; a URL that isn't listed here is refused.

**5. Put it online.** Same as before — a public repo, then
**Settings → Pages → Source: Deploy from a branch → `main` / `root`.**

Leave step 3 undone and the app still runs: no sign-in, and words kept in that browser.
That is the fallback the whole way down, not a broken state — but it is a one-way one. There
is no export any more, so words added without an account live in that browser and nowhere
else. Do step 3 if they are worth keeping.

## Signing in

An email and a password, or a social account if you switch one on. **Create an account**
takes an address and a password of at least six characters, sends one confirmation email,
and that is that. **Forgot password?** sends a reset link that brings you back here to
choose a new one.

The first sign-in asks one question — **what do you read?** — and stocks the booklet from
the pack you pick: six fields for reading and conversation with a few example words in
them, a set of fields fitted to business or to exam writing, or nothing at all if you would
rather name your own. After that everything in it is yours, and editing, filing, marking or removing
affects nobody else's copy. Nothing is chosen for you and every answer is a good one.

If you start blank, the prompt in step 2 changes: it asks the model to **propose** your
fields from your first batch of words and then file them, so you get a taxonomy drawn from
your own reading instead of having to invent eight categories before you own fifty words.

### Social sign-in

On a wide screen the sign-in page is two panes: the form on the left, the booklet
introducing itself on the right. On a phone or a tablet held upright it is one column, the
cover and then the form.

Signing in with **Google** or **Microsoft** asks which account you want every time, rather
than silently reusing the last one — signing out and being signed straight back in as the
same person is not a sign-in.

The gate reads the project's own settings and shows a button for **every provider you have
switched on** — nothing to edit in the code, and no dead buttons for providers you haven't
set up. Dashboard → **Authentication → Providers**, turn one on, fill in its client id and
secret, reload the page and its button is there.

What each one costs you in setup:

| Provider | What it needs |
|---|---|
| **Google** | A free Google Cloud project and an OAuth client. Half an hour, no money. Start here. |
| **GitHub** | A free OAuth app in your GitHub settings. Easiest of the lot. |
| **Microsoft** | An Azure app registration. Free, but Azure's console is a maze. Supabase calls this provider `azure`. |
| **Apple** | An Apple Developer account — **$99 a year**. Only worth it if your readers are iPhone-first. |
| **SSO / SAML** | A **paid Supabase plan**. Not available on free. |

Icons are drawn in the page for Google, Apple, Microsoft and GitHub; other providers get a
labelled button with no mark, which is fine and still works.

## Adding words — the loop

1. Collect English words as you meet them (Google Translate, notes app, anywhere).
2. Tap **Add** — the second of the four along the side, or along the bottom on a phone —
   paste the list, then **Check list**. Any format works —
   commas, new lines, numbered. Duplicates are dropped; near-matches are flagged so you can
   decide. Steps 2 and 3 stay greyed out until the list is checked.
3. Tap **Copy prompt**, paste it into a Claude chat, and copy the JSON reply.
4. Paste that into step 3 and tap **Validate & merge**. Bad input is rejected without changing
   anything.

That is the whole loop. **There is nothing to save at the end** — the words are already in
your account and already on your other devices.

A word that is checked but not yet enriched waits in a **"Waiting for detail"** section at
the top of the book — searchable and printable straight away, just bare. Enrich it later and
it moves to its proper field.

### Enriching without leaving the page

Steps 2 and 3 are the loop that always works, with no account and no keys. If an
administrator has configured the gateway, an **Enrich these** button appears instead and does
the same thing in one press — same prompt, same reply, same review before anything is kept.
Whenever it cannot (no key, a ceiling reached, the model unreachable) the page falls back to
the copy-and-paste loop and says why. See `supabase/functions/enrich/README.md`.

## Testing the booklet

```bash
npm install && npx playwright install chromium
npm test
```

Nineteen cases, about five seconds. Nearly every one is a fault that reached a reader in the
week the shell was built, written down so it cannot reach one twice — each says in a comment
which fault it stands for. The app itself still has no build step: all of this is tooling,
`index.html` opens in a browser exactly as it did, and none of it ships.

The suite runs against `index.html` as it is, with `SUPABASE_URL` blanked at run time — the
app's own no-account mode. **It cannot reach anything behind a sign-in**: sync, row-level
security in practice, stocking a new account, the offline mirror, the gate. That is not a
small gap, and it is where a real fault already hid. See `tests/README.md`.

## Testing yourself

**Study** covers the book with one word at a time. Choose how to be asked —
**the word**, or **by ear**, where it is spoken and the word itself is hidden — then tick as
many fields as you want in the deck; **All** and **None** are there for the two extremes. The
button underneath keeps a running count of what you have chosen, and starts when you press it.
Turn each card over and swipe: right if you had it, left to see it again. Buttons and the
arrow keys do the same thing. *I know it* ticks the same ✓ the card in
the book carries, so the tally and the **Not yet** filter follow along; *Again* puts the word
at the back of the pile. By default the deck leaves out the words you have already
ticked, which is the difference between a deck that shrinks and one that never ends.

Words already ticked can be hidden from the book itself with **All / Not yet / Learned**,
and **Study mode** shows each card as the word alone until you tap it, so you can work down the
page as well as through a deck. It is on to begin with; turn it off to read every meaning at
once, and this device remembers. **By date** puts the words you added last at the top, under the day
you added them. **By link** draws the words you have linked as small maps, a solid line for
close in meaning and a dashed one for sounds like; press a word and its card opens underneath.
All of them live under **View** at the top of the book, along with the
Arabic — one control for how the book is being read, rather than three loose buttons
competing with the navigation. The button says which filter is live, so a hidden word is
never a lost one.

## Filing, unfiling, removing

A word that fits none of your fields is left **unfiled** rather than pushed into whichever
one is least wrong — the prompt asks for that, and says why. Unfiled words sit in their own
section at the top of the book: searchable, printable, and perfectly fine to leave there.

Every card has a **⋯** button carrying the three things you can do to it: file it under any
field, send it back to Unfiled, or remove it. An unfiled card also grows a dashed
**File under** chip, which opens the same menu. Removing asks first — on a phone the
question rises from the bottom edge, on a laptop it stands in the middle, and either way it
is over the page rather than inside the card.

To change the fields themselves, **You → Edit fields**: rename them, give them a
different ink, add one, or remove one. Removing a field never removes its words — they go
to Unfiled, and the button says how many before you press it. Ten fields at most, and each
ink can only belong to one of them, because the ink index down the side is the index of
the whole book.

When five or more words have no field, the Add page offers to **find a home** for them. Press
it, and if several share a subject it suggests a new field, with a name you can change and any
word you can leave out. Nothing is made until you keep the words.

**You → No way back** holds the two that are exactly that — emptying the booklet and
deleting the account — standing open with the rest. **Reset marks** is not
one of them and sits up with your words: it puts every card back to unlearned and the words
stay, so you can simply do it again. **Delete my account** takes your words, your fields, your
corrections and the account itself, and this device forgets its copy. It offers a copy on the way out: one press writes a
`words.json` — through the share sheet on a phone, a download elsewhere — which is the same
file a new booklet can be stocked from. Signing up again with the same address starts empty.
**Reset marks** puts every card back to unlearned and asks first, naming the number it is about to clear; the words are untouched.
**Empty this booklet** clears every word at once. It asks first, and names how many are
about to go: the button reads **Empty 154 words** rather than **Empty it**, because a count
is harder to press without meaning it. What is left is the same empty booklet a new
account starts with, so you are asked the same question a new account is asked — **what do
you read?** — and can stock it from any of the packs, or leave it empty and go on with the
fields you already had.

## When something breaks

The booklet writes its own faults to a **`faults`** table in your project, so you find out
before anyone thinks to tell you. Read them in the Supabase dashboard — **Table Editor →
faults**, or:

```sql
select at, kind, message, build, screen from public.faults order by at desc limit 50;
```

Four kinds land there: `uncaught` and `promise` for a fault in the code itself, `sync` for a
word that would not move or would not be removed, and `boot` for a booklet that would not
open — which is how you learn your project has paused without waiting for an email.

**No word ever goes in it.** Not the word, not its meaning, not the Arabic. What is kept is
what a fix needs: what broke, where in the code, which build, and the size of the screen. A
session files twelve rows at most and never the same fault twice, because a table nobody
will read is the same as no table.

Two things it deliberately does not do. It writes **only for someone signed in** — the anon
key is public, and a table anyone may write to is a table anyone will fill — so a sign-in
that fails has nobody to file as, and faults at the gate are invisible to it. And `build` is
the **`VERSION`** constant at the top of the script, which has no build step behind it:
bump it by hand when you publish or every fault will claim to come from the same day.

## Notes

- **Everything you own follows you.** Words, corrections and the ✓ marks all live on your
  account, so a word ticked on the iPad is ticked on the laptop. Preferences — pictures,
  voice, speed — stay per-device on purpose: the iPad and the laptop want different voices.
- **Opening it** shows the wordmark while the booklet is fetched and your session is
  checked. It goes as soon as there is something to read, and it is there because that wait
  is real — a free Supabase project waking from a pause takes a few seconds, and a blank
  blue screen for that long reads as a broken app.
- **Offline** the booklet still opens: the last load is mirrored into the browser, so you can
  read, search, print and take the Arabic on a train with no signal. Saving needs a
  connection, and says so plainly rather than pretending.
- **A free Supabase project pauses after about a week of no use, and does not resume on its
  own.** Waiting and reloading will not bring it back: someone has to open the project in the
  [Supabase dashboard](https://supabase.com/dashboard) and press **Resume**, which takes a
  minute or two. The booklet links straight to your project's page from the message it shows
  when a load fails, including on the sign-in screen, since a paused project is the one fault
  you cannot sign in your way past. It is offered there, at the moment it means something,
  rather than standing in the account panel every other day of the week.
  Meanwhile the last cached copy still opens, so you can read; saving waits. A paid plan
  removes the pausing entirely and changes nothing else.
- **A voice downloaded while the booklet is open turns up on its own.** iOS publishes a new
  voice the moment you finish downloading it in Settings → Accessibility → Spoken Content →
  Voices, but a booklet on the Home Screen is usually *resumed* rather than reloaded, so
  closing and reopening it need not re-read anything. The list is re-read when the app comes
  back to the front and whenever **You** is opened, so a new voice appears without a reload.
  Siri's own voices are not among them on any device: Apple keeps those to itself and no web
  page can reach them.
- **The top of the booklet looks blurred on an iPhone.** An icon added to the Home Screen before
  27 December 2026 keeps the setting that caused it. Delete the icon, open the booklet in Safari,
  and add it again. Words and ticks are in your account; you may have to sign in and choose your
  voice again.
- **Audio** uses your device's built-in speech engine, so voices differ between iPad and
  laptop. Rare words are occasionally mispronounced — verify anything that sounds odd.
  If the administrator switches the voice on, readers hear OpenAI, ElevenLabs or Google voices instead
  (their own choice, in settings) and the device engine becomes the silent fallback.
  Single words cost fractions of a cent and repeats are served from the browser cache,
  never re-fetched; every synthesis is logged with its character count, so there is
  history to bill against if a quota is ever wanted.
- **Printing** (Ctrl/Cmd+P) reflows into a two-column paper booklet, one field per page.
  Whatever language mode is on prints with it.
- **Four places, and they do not move.** **Book**, **Add**, **Study**, **You** — a sidebar
  on a laptop, a narrower rail on a tablet, a bar along the bottom on a phone. Whatever you
  are doing, every one of them is one press away, and Add is no longer two rooms deep inside
  Settings.
- **The sidebar folds.** The chevron beside the wordmark takes it down to a rail of icons
  and the ink index as a strip of colour — the names go, the counts move to the tooltip, and
  the filter goes on working. Remembered per device, like the voice and the pictures: a
  laptop and an iPad want different amounts of rail. An iPad held upright folds too — there
  the column of field names gives way to a strip of chips under the head, so the index
  changes shape rather than going away. Only a phone has nothing to fold, its nav being a bar
  along the bottom already, and there the button is not shown at all.
- **The ink index stays on screen.** The eight fields and their counts used to sit on the
  cover, which meant the index of the whole booklet was gone on the first flick. It stands
  beside the book now — and it is the filter as well as the map: press a field to hold the
  book to it, press it again to let it out. On a phone the fields are inside the
  filter, the icon beside the search box, which stays at the top wherever you are in the booklet.
- **The head is one row on a phone.** The search box and the filter share it, and a dot on
  the filter's icon says you have chosen one field; the tally moves to
  **You**, since it is a reading rather than a control and a phone has no row to spare for one.
  On a laptop the tally stays in the head, where a row costs nothing.
- **You is a settings screen on anything narrow.** It opens on a card — who you are, whether
   it is saving, and how far along you are — then three open groups of one-line rows. Each
  row says its answer on the right rather than hiding it inside a button you have to press to
  read: **Pictures · On**, **Reading voice · Samantha**, **Reading speed · 0.9×**. Tapping the
  line opens it, and **Sign out** is behind the card. Below 1024px, so an iPad held upright
  gets it too — the panel there is 435px wide, narrower than a phone. On a laptop it stays
  three columns with every reason spelled out.
- **Nothing folds away on a phone.** There is no `⋯` sheet any more, because there is
  nothing left to hide in one: Study mode and العربية moved into **View**, Settings became a
  place of its own, and what is left above the book — the search box and that one button —
  fits a phone in a single row.
- **A card opens where it sits.** At rest it carries the word, what it is, what it means and
  its speaker; press it and the sentence, the Arabic and the picture unfold in place. The
  same press does the same thing on every screen. Hearing a word never goes behind a
  gesture, so the speaker is on the card at every size.
- **Sign-in is per browser.** Signing in on the iPad and on the laptop is two sign-ins, and
  signing out of one leaves the other alone.

## How the data is kept apart

All four tables — words, fields, corrections, profiles — have row level security on, with
one policy each: you can see and change a row only if its `user_id` is your own account. It
is enforced by Postgres, not by the app — a doctored copy of this page, or a hand-written
request with the anon key, gets exactly the same answer as the app does. The starter packs
are the one thing everybody shares, and they are read-only.

Three of the writes are several statements that are only correct together — stocking a new
booklet, merging a reply, removing a field — so each is a Postgres function, which makes it
one transaction. They run as **security invoker**, meaning the same policies apply to them
as to everything else: a function there is a way to be atomic inside the rules, never a way
around them.

`supabase/schema.sql` is the whole of it, comments included; it is worth reading once before
trusting it with anything.

## Data shape

A row and a card are deliberately the same shape, so a word travels from Postgres to the
screen without being translated on the way:

```json
{
  "w": "fealty",  "f": 1,          "p": "noun",
  "d": "A sworn oath of loyalty, especially from a vassal to a lord.",
  "e": "The knight knelt and pledged *fealty* to the new king.",
  "a": "وَلاء",   "n": null,       "i": "img/loom.png"
}
```

`f` is the field id — **or `null`** for a word you have not filed, which the booklet gathers
under "Unfiled" and leaves alone until you do. `n` is a caution shown only where one is
earned, `i` an optional picture: either a path in `img/` or a `data:` URI for a drawing that
came back with the reply.

This is the format the original booklet used, so a `words.json` written by hand or carried
over from that version still stocks this one — with one exception worth knowing. An unfiled
word is `"f": null`, and the original filters on a matching field id, so it would quietly
skip those cards.
