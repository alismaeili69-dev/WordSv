# WordSv 🇸🇪

A WordUp-style app for learning Swedish vocabulary at every level (A1–C1) with spaced repetition. It runs in the browser and installs on iPhone as a home-screen app (PWA), with no build step and no backend.

## How it works

- **Learn**: on first launch you pick the CEFR levels you want (A1–C1). New words come from those levels, easiest first, with phrasal verbs and slang mixed in (one in every five). Swipe right (or tap *Add*) to add a word. Swipe left to skip it: it comes back a few words later. *I know it* saves a word to your Learned words without reviews. *Add your own word* sits at the top.
- **Word packs**: 191 phrasal verbs (partikelverb: ge upp, hålla med, komma på …) and about 120 slang and everyday-speech words (tjena, typ, orka, fett, wallah …, swear words off by default). Each has a usage note, an informal and a formal (or neutral) example. Packs have their own chips in Learn and can be turned off in Settings.
- **Richer cards**: examples are labelled *Informal* or *Formal* (hand-written pairs for the first 1,000 content words of A1–C1 and for every pack word). Most words also show a definition in simple Swedish, a usage note, and under *Synonyms, idioms and related words*: synonyms, idioms, compounds, particle verbs built on the word and more examples (from Folkets lexikon).
- **Write your own sentence** with any word; it shows first on the card and syncs. Words you keep forgetting are marked *Tricky* and suggest it.
- **Review**: words come back on this schedule (days): `1, 2, 3, 5, 8, 14, 21, 31, 60, 90, 145, 180`.
  - Swipe right: the word moves to the next step.
  - Swipe left: the word goes 2 steps back and comes up again tomorrow.
  - After the 180-day step, the word is marked as mastered.
  - **Mixed practice** (default): the exercise changes as a word gets stronger. New words are recognised (Swedish → meaning); then you fill the word into a sentence, type it from the English meaning, or recognise it by ear. Typed answers are checked straight away (small typos and missing å/ä/ö dots count as “almost”), and the app suggests which way to swipe. *Flashcards only* in Settings brings back the plain cards.
  - Each day's reviews come in a shuffled order.
- **My words**: search your words and see each word's progress and next review date. Switch to **All words** to search the whole bank (Swedish or English) and add words directly.
- **Dagens ord**: a word of the day from your levels, in Learn.
- **Me**: a staircase from A1 to C1 that fills as you add words (with a flag on the level you're working on), this week's streak and today's numbers, how well you know your words, the reviews coming up, an activity map, the words that keep slipping (tap one to look at it again) and badges: the ones you've earned, the next two within reach, and all 20 folded away. Settings are under Me → ⚙︎.
- **Undo**: every swipe can be taken back for a few seconds (handy after a mis-swipe). While the undo bar is up, the answer buttons glide up above it, so it never covers them.
- **My words** has three lists: Learning, Learned and All words.
- **Keyboard** (web on a computer): ← / → to swipe, space to reveal, K = I know it, U = undo.
- **Settings**: interface language, review style, word packs, levels for Learn, daily review limit, auto-read aloud, export/import a backup.
- **Language**: the app is in English by default. Settings → Language (or the switch on the welcome screen) turns buttons, menus, messages and dates into Swedish. Word meanings, English example translations and story introductions stay in English, because the word bank only has English translations. The choice syncs with your other devices.

### Why it works this way

The learning design follows research on vocabulary learning: retrieving a word beats re-reading it, especially with immediate feedback; spacing reviews out beats cramming; mixing formats (recognise, recall, in context, by ear) builds fuller word knowledge; rich context and sentences you write yourself help words stick. See `docs/learning-design.md`.

Progress is stored in your browser on that device (`localStorage`). Optionally, **sign in with Apple or Google** (Settings → Account & sync, or on the welcome screen) to back up your progress and sync it between devices. See [PRIVACY.md](PRIVACY.md).

## Sign-in & sync (Firebase)

- Apple and Google sign-in use Firebase Authentication (Apple needs a Services ID and key from an Apple Developer account, set up under Firebase → Authentication → Sign-in method → Apple); progress is stored in Cloud Firestore, one document per user at `users/{uid}`.
- `src/firebase-config.js` holds the public web config. `firestore.rules` holds the security rules (paste them into Firebase console → Firestore Database → Rules → Publish).
- Sync merges instead of overwriting: every word has a change time, removals leave a tombstone, and the newest change wins per word (`src/merge.js`, tested in `tests/merge.test.js`). Syncs run a few seconds after changes, when the app opens or comes back to the foreground, and on “Sync now”.
- Moments (word stories with friends) were removed in December 2026. Data the old feature stored (`usernames/{name}`, `profiles/{uid}`, `friendships/{uidA_uidB}`, `moments/{id}`) is still covered by `firestore.rules` and is deleted with the account (`src/social.js`).
- The Firebase SDK is loaded from Google's CDN only when someone signs in, so the app stays light for everyone else.

## Install on iPhone

1. Open the GitHub Pages URL in **Safari**.
2. Tap **Share → Add to Home Screen**.
3. Always open WordSv from the home-screen icon. It keeps its own storage, separate from Safari tabs.

## Word lists

- `data/words.json`: hand-picked B2/C1 words with example sentences written for this app.
- `data/everyday.json`: about 180 everyday words the Kelly list leaves out or ranks too high (finnas, ännu, varsågod, diskmaskin, kanelbulle, tvättstuga, vabba …), written for this app from `tools/packs/everyday.txt`. They are always on, not a pack.
- `data/kelly.json`: all A1–C1 words from the **Swedish Kelly list** (6,930 words, ordered by level and frequency), with English translations, inflections and example phrases from **Folkets lexikon**. It is generated by `tools/build_kelly.py`. Translations for the ~270 words Folkets lacks are in `tools/kelly_extra_translations.json`. Every word has example sentences: for about 2,900 words they were written for this app (`tools/examples/*.tsv`, which also correct a few dictionary translations), and the rest come from Folkets lexikon.

Sources and licences:
- Swedish Kelly list: Volodina & Johansson Kokkinakis (2012), Språkbanken Text, University of Gothenburg. CC BY 4.0. https://spraakbanken.gu.se/en/resources/kelly
- Folkets lexikon (The People's Dictionary), KTH. CC BY-SA 2.5. https://folkets-lexikon.csc.kth.se/folkets/
- Bricolage Grotesque typeface by Mathieu Triay, SIL Open Font License 1.1 (`fonts/OFL.txt`). Subset in `fonts/bricolage.woff2`.

Because they include Folkets lexikon content, `data/kelly.json` and `data/context.json` are shared under **CC BY-SA 2.5**. The phrasal verb and slang packs and the labelled example pairs were written for this app.

### Build pipeline

```
python tools/build_kelly.py sv.csv folkets_sv_en_public.xml data/kelly.json   # Kelly list + Folkets
python tools/build_packs.py        # tools/packs/* -> data/phrasal.json, data/slang.json, data/everyday.json
python tools/enrich_bank.py        # tools/examples/register_*.tsv -> labelled pairs in kelly.json; merge duplicates
python3 tools/fix_content.py      # tools/content_fixes*.txt -> hand-checked translations, examples and levels
python3 tools/dedupe_bank.py      # tools/merges.txt -> one card per word; data/aliases.json (run last)
python tools/build_context.py folkets_sv_en_public.xml data/context.json data/kelly.json data/words.json data/everyday.json data/phrasal.json data/slang.json
```

`data/context.json` (definitions, notes, synonyms, idioms, compounds, particle verbs) is loaded in the background after start-up.

### Duplicates and levels

- **Duplicates**: the Kelly list files some words once per word class (*upp* as a particle and as an adverb, *exakt* as an adjective and an adverb, *hel* and *hela*), and some words were in two lists (*komma överens* in the main list and in the phrasal verbs). `tools/merges.txt` lists 128 such pairs; `tools/dedupe_bank.py` folds each into one card (examples from both, the lower level) and writes `data/aliases.json`, so the app moves any progress on an old card to the merged one (`src/aliases.js`, tested in `tests/aliases.test.js`). `python3 tools/dedupe_bank.py --report` lists the words that still share a spelling; the rest are real homographs (*lag* law / team, *vår* our / spring).
- **Levels**: Kelly ranks words by how often they appear in web text, so words of daily life ended up far too high (*kylskåp*, *banan* and *handduk* were C1). `tools/content_fixes_levels.txt` moves about 230 of them to the level a learner meets them at, checked against the most frequent words in Swedish subtitles. `tools/check/missing_common.mjs` lists frequent words that no card covers.

### Checking the content

The translations were checked against Folkets lexikon, word by word for A1–A2 and by automatic comparison for the rest (`tools/check/compare_en.py`; index the dictionary first with `tools/check/folkets_index.py`). Corrections live in `tools/content_fixes*.txt`: words spelled the same with different meanings (om = if / about, lag = law / team, fast = firm / though) now each have their own translation and examples, the everyday meaning comes first, and words whose examples only showed a set phrase or a rare sense got an everyday example. `tools/fix_content.py` also tidies dictionary leftovers ([US] spellings, brackets, repeated meanings). `tests/content.test.js` fails if a rebuild drops the fixes. `node tools/pages_proofread.mjs --examples` checks en/ett agreement and doubled words in every example sentence.

## Adding words

Edit `data/words.json`. Each entry looks like this:

```json
{
  "id": "unique-id",
  "sv": "ord",
  "en": "word",
  "pos": "noun",
  "forms": "ett ord, -et, -",
  "level": "B2",
  "examples": [{ "sv": "Ett svenskt exempel.", "en": "An English translation." }]
}
```

`id` must be unique and must never change (your progress is linked to it). You can also add words from inside the app, in Settings.

## Tests

```bash
npm test   # Node 18+; tests the review schedule and stats logic
```

To add a text to the interface, wrap it in `t('…')` (or `tp(n, 'one', 'many')` for counts) and add its Swedish to `SV` in `src/i18n.js`; the tests fail if a text has no Swedish or its `{placeholders}` don't match.

The GitHub Pages workflow runs the tests before every deploy.

## Run locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Deploy (GitHub Pages)

Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**. After that, every push to `main` publishes the app automatically (see `.github/workflows/deploy.yml`). The workflow also generates the PNG icons with `tools/make_icons.py`.

## Structure

```
index.html            app shell
styles.css            styles (light + dark mode)
manifest.webmanifest  PWA metadata
sw.js                 service worker (offline)
src/app.js            views: Learn, Review, My words, Me, Settings
src/srs.js            spaced-repetition logic
src/storage.js        save / export (share sheet) / import
src/stats.js          streaks, forecast, accuracy (pure functions)
src/merge.js          merging progress between devices (pure functions)
src/sync.js           Apple/Google sign-in and Firestore sync
src/social.js         deletes data of the old Moments feature with the account
src/aliases.js        moves progress from merged duplicate cards (pure function)
src/i18n.js           interface language: t() and the Swedish texts (tests/i18n.test.js checks none is missing)
src/badges.js         badges and word of the day (pure functions)
src/firebase-config.js Firebase project config (public)
firestore.rules       database security rules
tests/                unit tests (node --test)
src/swipe.js          swipe gestures
data/words.json       word bank
icons/                app icons
```
