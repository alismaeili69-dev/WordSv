// Duplicate cards that were merged into one (tools/merges.txt, data/aliases.json): progress on an
// old id moves to the card it was merged into. Pure function, unit-tested.

const strength = (c) => (c.mastered ? 100 : 0) + (c.stage || 0) * 2 + (c.reviews || 0) / 1000;

// Returns true if anything moved. Leaves a tombstone for the old id, so other devices drop it too.
export function moveAliased(state, aliases, now = Date.now()) {
  let moved = false;
  const to = (id) => aliases[id] || id;
  for (const [old, kept] of Object.entries(aliases)) {
    const card = state.progress[old];
    if (!card) continue;
    const have = state.progress[kept];
    // keep whichever card is further along; the other one's history is the same word anyway
    const best = !have || strength(card) > strength(have) ? card : have;
    state.progress[kept] = { ...best, added: [card.added, have?.added].filter(Boolean).sort()[0] || best.added, t: now };
    delete state.progress[old];
    state.deleted[old] = now;
    delete state.deleted[kept];
    moved = true;
  }
  const skipped = [...new Set((state.skipped || []).map(to))].filter((id) => !state.progress[id]);
  if (skipped.length !== (state.skipped || []).length || skipped.some((id, i) => id !== state.skipped[i])) { state.skipped = skipped; moved = true; }
  for (const [id, pos] of Object.entries(state.skipPos || {})) {
    if (aliases[id]) { delete state.skipPos[id]; if (state.skipPos[aliases[id]] == null) state.skipPos[aliases[id]] = pos; moved = true; }
  }
  // your own sentences hang on a word id
  for (const n of state.custom || []) if (n.note && aliases[n.wordId]) { n.wordId = aliases[n.wordId]; n.t = now; moved = true; }
  return moved;
}
