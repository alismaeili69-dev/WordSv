# Learning design notes

What WordSv does to help words stick, and why. Written November 2026.

## What the research says

- **Retrieval practice** is the strongest single method: recalling a word from memory beats re-reading it, and it works for producing words as well as recognising them. Errors during practice don't hurt as long as **corrective feedback** follows straight away. (Review of laboratory studies of adult L2 vocabulary training, *Studies in Second Language Acquisition*.)
- **Spacing** beats massed practice; longer gaps give better long-term retention. (Carpenter et al., "The science of effective learning with spacing and retrieval practice", *Nature Reviews Psychology*, 2022.)
- **Recognition vs. recall**: recall formats build productive knowledge (spelling, form); recognition is easier and suits new words. Mixing receptive (Swedish → meaning) and productive (meaning → Swedish) practice covers both.
- **Context**: words met in informative sentences are remembered at least as well as with extra retrieval drills, and better when initial knowledge is weak. Learners should build solid first knowledge before harder retrieval. (Van den Broek et al., 2022, PMC9285746.)
- **Elaboration and self-generated responses** (e.g. writing your own sentence) work well; passive restudy alone does not.
- **Interleaving** different formats and words helps, and naturally adds spacing. (Weinstein, Madan & Sumeracki, *Cognitive Research*, 2018.)
- **Habit**: the biggest practical risk is people drifting away; streaks and gentle goals help.

## What the app does with it

| Research finding | In WordSv |
| --- | --- |
| Spacing | Fixed schedule 1, 2, 3, 5, 8, 14, 21, 31, 60, 90, 145, 180 days |
| Retrieval + feedback | Mixed practice: typed answers checked immediately, with the right swipe suggested |
| Build first knowledge, then harder retrieval | Stage 0: recognise. Stages 1–2: recognise, gap-fill, listen. 3–5: gap-fill, recall, listen. 6+: recall, gap-fill, listen |
| Context | Gap-fill in a sentence; informal + formal example pair; Swedish definition, usage note, idioms, compounds, particle verbs |
| Self-generated elaboration | Write your own sentence (shown first on the card, synced); suggested for tricky words |
| Interleaving | Shuffled daily review order; pack words mixed into Learn |
| Habit | Streak and this week's days on Me, daily goal, badges with the next two in reach |
| More everyday Swedish | Optional Swedish interface (Settings → Language): menus, buttons, messages and dates in Swedish; word meanings and story introductions stay English |

## Content

- Kelly list A1–C1 (6,930 words) with Folkets lexikon translations and context.
- Hand-written informal/formal example pairs for the first 200 content words of each level (1,000 words). Next step: extend batch by batch (`tools/examples/register_*.tsv`).
- 191 phrasal verbs and ~120 slang and everyday-speech words, each with a usage note and two labelled examples.
- Translations checked against Folkets lexikon (Dec 2026): about 1,000 corrected, mostly the everyday meaning moved first or added (sakna = miss, hinna = have time, mening = sentence, lösa = solve) and words spelled the same given their own meaning. About 300 words got an everyday example for their main meaning (330 new examples; 119 off-topic ones removed). Slang checked against Wiktionary and other web sources. Corrections: `tools/content_fixes*.txt`, applied by `tools/fix_content.py`.

## Pages (graded reading)

- Five shelves, A1–C1, 100 short stories each. Length, reading time and read-aloud speed grow with the level.
- Bold words are each story's key words: tap or press and hold for the meaning and an add button.
- Any other word can be pressed and held too. `src/lexicon.js` turns the word as written ("gick", "barnen", "skrivits") back into dictionary entries: the bank's listed forms, regular Swedish endings, a short list of irregular words, particle verbs from the words around it ("gav upp"), compounds split into known parts, and numbers written as one word ("trettioåtta" = 38).
- Every word in all 500 stories is in the dictionary: the bank plus `data/dict_extra.json` (about 5,400 words: everyday nouns, compounds, strong-verb forms, names and places, the odd English, German or Spanish word), built from `tools/dict/*.txt` with `tools/build_dict.py`. A test fails if a story word can't be found.
- Bold words fit each shelf's level (A1 words on A1, C1 words on C1). `tools/pages_rebold.mjs` keeps old bold words of the right level and picks the rest from the story; `tools/pages/rebold_en.txt` holds English fixes and words never to bold. `tools/pages_proofread.mjs` checks en/ett, possessives and doubled words.
- Adding a word adds the bank card when the word is in the bank, otherwise your own card with the story's sentence as the example.
- The open story and how far you've scrolled are remembered when you visit another tab, and after the app restarts.
