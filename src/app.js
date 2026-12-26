import { INTERVALS, todayStr, newCard, learnedCard, isLearned, review, isDue, daysBetween, dayShuffleKey } from './srs.js';
import * as store from './storage.js';
import { makeSwipeable } from './swipe.js';
import { streakDays, bestStreak, lastDays, forecast, accuracy } from './stats.js';
import { mergeStates } from './merge.js';
import * as sync from './sync.js';
import { BADGES, newlyEarned, badgeById, wordOfDay } from './badges.js';
import { pageTransition, closeOverlay, fadeAway, SPEAKER_SVG, morph, flyToTab, countUp } from './motion.js';
import { levelPill, stageMeter, scene } from './art.js';
import { exerciseFor, gapFor, checkAnswer } from './practice.js';
import { initPages, renderPages, leavePages } from './pages.js';
import { moveAliased } from './aliases.js';
import { t, tp, setLang, getLang, locale } from './i18n.js';

const view = document.getElementById('view');
const statsEl = document.getElementById('stats');
const dueBadge = document.getElementById('dueBadge');

let state = store.load();
let bank = [];            // built-in words
let index = new Map();    // id -> word (built-in + custom)
let ALIASES = {};         // merged duplicate cards: old id -> the card it was merged into
let tab = 'review';
let session = { reviewedToday: 0, learnIndex: 0, wordsMode: 'mine', wordsQuery: '', revealId: null };
let undoTimer = null;
let syncStatus = { ...sync.status };
const settingsKey = () => JSON.stringify({ ...state.settings, t: 0 });
let lastSettings = settingsKey();

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];
const LEVEL_INFO = { A1: 'Beginner', A2: 'Elementary', B1: 'Intermediate', B2: 'Upper intermediate', C1: 'Advanced' };

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function persist() {
  // remember when settings changed, so the newest settings win when syncing devices
  const k = settingsKey();
  if (k !== lastSettings) { state.settings.t = Date.now(); lastSettings = settingsKey(); }
  store.save(state);
  updateChrome();
  sync.schedulePush();
  clearTimeout(badgeTimer);
  badgeTimer = setTimeout(checkBadges, 600);
}
let badgeTimer = null;

// ---------- badges, confetti, word of the day ----------
function counters() { return state.settings.counters || (state.settings.counters = {}); }
function bump(key, n = 1, max = false) {
  const c = counters();
  c[key] = max ? Math.max(c[key] || 0, n) : (c[key] || 0) + n;
}

function badgeContext() {
  const cards = Object.values(state.progress);
  const logs = Object.values(state.log);
  const levels = new Set(Object.keys(state.progress).map((id) => wordById(id)?.level).filter(Boolean));
  const c = counters();
  return {
    words: cards.length,
    mastered: cards.filter((x) => x.mastered).length,
    bestStreak: Math.max(streakDays(state.log), bestStreak(state.log)),
    reviews: logs.reduce((n, e) => n + (e.reviews || 0), 0),
    bestDay: logs.reduce((n, e) => Math.max(n, e.reviews || 0), 0),
    clearedToday: !!c.cleanSweep,
    levelsTouched: LEVELS.filter((l) => levels.has(l)).length,
    custom: ownWords().length,
    sentences: state.custom.filter((n) => n.note && !n.deleted && n.sv).length,
    phrasal: Object.keys(state.progress).filter((id) => wordById(id)?.pack === 'phrasal').length,
    slang: Object.keys(state.progress).filter((id) => wordById(id)?.pack === 'slang').length,
    wotdAdded: c.wotdAdded || 0,
    pagesRead: Object.keys((state.settings.pages || {}).read || {}).length,
  };
}

function checkBadges() {
  const fresh = newlyEarned(badgeContext(), state.badges);
  if (!fresh.length) return;
  const first = Object.keys(state.badges).length === 0;
  const d = todayStr();
  fresh.forEach((id) => { state.badges[id] = d; });
  store.save(state);
  sync.schedulePush();
  if (first && fresh.length > 2) {
    celebrate(t("🏅 You've earned {n} badges already! See them under Me.", { n: fresh.length }));
  } else {
    fresh.forEach((id, i) => setTimeout(() => { const b = badgeById(id); celebrate(t('{icon} Badge unlocked: {name}', { icon: b.icon, name: b.name })); }, i * 2200));
  }
  if (tab === 'me') renderMe();
}

function celebrate(msg) {
  confetti();
  const el = document.createElement('div');
  el.className = 'toast badge-toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => fadeAway(el), 2600);
}

function confetti() {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = document.createElement('div');
  box.className = 'confetti';
  const colors = ['#006AA7', '#FECC02', '#e8505b', '#1f9d55', '#ffffff'];
  for (let i = 0; i < 70; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = colors[i % colors.length];
    p.style.animationDelay = Math.random() * 0.4 + 's';
    p.style.animationDuration = 1.6 + Math.random() * 1.4 + 's';
    p.style.setProperty('--x', (Math.random() * 160 - 80) + 'px');
    p.style.setProperty('--r', Math.random() * 720 + 'deg');
    box.appendChild(p);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 3500);
}

function todaysWordOfDay() {
  const enabled = enabledLevels();
  const pool = allWords().filter((w) => enabled.includes(w.level) && !String(w.id).startsWith('custom-'));
  return wordOfDay(pool, todayStr());
}

function todaysWords() {
  const d = todayStr();
  return Object.entries(state.progress)
    .filter(([, c]) => c.added === d || c.last === d)
    .sort((a, b) => (b[1].t || 0) - (a[1].t || 0))
    .map(([id]) => wordById(id)).filter(Boolean);
}

// mark a word as changed now (or removed), for syncing between devices
function touch(id) {
  const now = Date.now();
  if (state.progress[id]) { state.progress[id].t = now; delete state.deleted[id]; }
  else state.deleted[id] = now;
}

// ---------- cloud sync glue ----------
function syncedState() {
  const { progress, custom, settings, skipped, skipPos, log, deleted, badges } = state;
  return { progress, custom, settings, skipped, skipPos, log, deleted, badges };
}

function applySynced(remoteMerged) {
  // merge again with the current local state, in case something changed during the sync
  const before = JSON.stringify([state.progress, state.custom, state.settings]);
  const m = mergeStates(syncedState(), remoteMerged);
  state = { ...state, ...m };
  if (moveAliased(state, ALIASES)) sync.schedulePush();
  lastSettings = settingsKey();
  store.save(state);
  reindex();
  if (state.settings.lang !== getLang()) { setLang(state.settings.lang); }
  updateChrome();
  const changed = before !== JSON.stringify([state.progress, state.custom, state.settings]);
  if (changed && !document.querySelector('.sheet-backdrop:not(.closing)') && !(tab === 'review' && view.querySelector('.card.revealed'))) go(tab);
}

function onSyncStatus(st) {
  syncStatus = st;
  updateChrome();
  const box = document.getElementById('account');
  if (box) renderAccount(box);
}

function reindex() {
  index = new Map();
  for (const w of bank) index.set(w.id, w);
  for (const w of state.custom) if (!w.deleted && !w.note) index.set(w.id, w);
}
function allWords() { return [...index.values()]; }
const isOwn = (w) => String(w.id).startsWith('custom-');
function ownWords() { return state.custom.filter((w) => !w.deleted && !w.note); }

// ---------- word packs, context and your own sentences ----------
const PACKS = { phrasal: 'Phrasal verbs', slang: 'Slang' };
const TAGS = { everyday: 'Everyday speech', slang: 'Slang', youth: 'Youth slang', swear: 'Swearing', greeting: 'Greeting', filler: 'Filler word' };
const REG = { i: 'Informal', f: 'Formal' };
function packsOn() { return { phrasal: true, slang: true, swear: false, ...(state.settings.packs || {}) }; }
// pack entries of their own (Kelly words can belong to a pack too; core pack words are always on)
const isPackWord = (w) => w.pack && !w.core && !String(w.id).startsWith('kelly-');
function packAllowed(w) {
  const p = packsOn();
  if (w.tag === 'swear' && !p.swear) return false;
  return !isPackWord(w) || p[w.pack];
}

let CTX = null; // word context from Folkets lexikon, loaded after start-up
function loadContext() {
  fetch('data/context.json').then((r) => r.json()).then((c) => {
    CTX = c;
    document.querySelectorAll('.ctx-slot:empty').forEach(fillContext);
  }).catch(() => {});
}
function fillContext(slot) {
  const w = wordById(slot.dataset.id);
  if (w) slot.innerHTML = contextHTML(w, { open: slot.dataset.open === '1' });
}

function mySentence(wordId) {
  return state.custom.find((n) => n.note && n.wordId === wordId && !n.deleted && n.sv);
}

const li = (items) => items.map(([sv, en]) => `<li><span class="sv" lang="sv">${esc(sv)}</span>${en ? ` <span class="muted">${esc(en)}</span>` : ''}</li>`).join('');
function contextHTML(w, { open = false } = {}) {
  const c = (CTX && CTX[w.id]) || {};
  const more = (w.examples || []).slice(shownExamples(w));
  const parts = [];
  if (c.s && c.s.length) parts.push(`<div class="ctx-block"><h5>${t('Similar words')}</h5><p class="ctx-syn">${c.s.map(esc).join(', ')}</p></div>`);
  if (c.pv && c.pv.length) parts.push(`<div class="ctx-block"><h5>${t('With particles')}</h5><ul class="ctx-list">${li(c.pv)}</ul></div>`);
  if (c.i && c.i.length) parts.push(`<div class="ctx-block"><h5>${t('Idioms and set phrases')}</h5><ul class="ctx-list">${li(c.i)}</ul></div>`);
  if (c.c && c.c.length) parts.push(`<div class="ctx-block"><h5>${t('Compounds')}</h5><ul class="ctx-list">${li(c.c)}</ul></div>`);
  if (more.length) parts.push(`<div class="ctx-block"><h5>${t('More examples')}</h5><ul class="ctx-list">${li(more.map((e) => [e.sv, e.en]))}</ul></div>`);
  const head = [
    w.note ? `<p class="ctx-note">${esc(w.note)}</p>` : '',
    c.d ? `<p class="ctx-def"><span class="ctx-label">På svenska:</span> ${esc(c.d)}${c.de ? `<span class="ctx-def-en">${esc(c.de)}</span>` : ''}</p>` : '',
    c.n && !w.note ? `<p class="ctx-use">${esc(c.n)}</p>` : '',
  ].join('');
  if (!head && !parts.length) return '';
  return `${head}${parts.length ? `<details class="ctx-more" ${open ? 'open' : ''}><summary>${t('Synonyms, idioms and related words')}</summary>${parts.join('')}</details>` : ''}`;
}

// the card shows the informal + formal pair when there is one; the rest go under "More examples"
const shownExamples = (w) => ((w.examples || []).some((e) => e.r) ? 2 : 3);
function exampleItems(w) {
  const mine = mySentence(w.id);
  const list = (w.examples || []).slice(0, shownExamples(w)).map((ex) => ({ ...ex }));
  if (mine) list.unshift({ sv: mine.sv, en: mine.en, mine: true });
  return list.map((ex) => `
      <li>
        ${ex.mine ? `<span class="reg reg-mine">${t('Your sentence')}</span>` : ex.r && REG[ex.r] ? `<span class="reg reg-${ex.r}">${t(REG[ex.r])}</span>` : ''}
        <div class="ex-sv" lang="sv">${esc(ex.sv)} <button class="speak mini" data-say="${esc(ex.sv)}" aria-label="${t('Listen')}">${SPEAKER_SVG}</button></div>
        ${ex.en ? `<div class="ex-en">${esc(ex.en)}</div>` : ''}
      </li>`).join('');
}

// Write your own sentence with a word: saved with your words and synced, shown first on the card.
function openSentenceEditor(w, after) {
  const cur = mySentence(w.id);
  const dlg = document.createElement('div');
  dlg.className = 'sheet-backdrop';
  dlg.innerHTML = `
    <form class="sheet editor" novalidate aria-label="${t('Your sentence')}">
      <h2>${t('Your sentence with “{w}”', { w: esc(w.sv) })}</h2>
      <p class="small muted">${t('Make it about your own life. Sentences you write yourself are among the best ways to remember a word.')}</p>
      <label class="field"><span>${t('Swedish')}</span><textarea name="sv" rows="2" autocapitalize="sentences" placeholder="${t('Write a sentence that uses “{w}”', { w: esc(w.sv) })}">${esc(cur?.sv || '')}</textarea></label>
      <label class="field"><span>${t('English')} <em>${t('optional')}</em></span><input name="en" value="${esc(cur?.en || '')}" autocomplete="off"></label>
      <p class="small hint-word" hidden></p>
      <div class="actions">
        ${cur ? `<button type="button" class="btn ghost" data-x="delete">${t('Delete')}</button>` : `<button type="button" class="btn ghost" data-x="cancel">${t('Cancel')}</button>`}
        <button type="submit" class="btn primary">${t('Save sentence')}</button>
      </div>
    </form>`;
  document.body.appendChild(dlg);
  const form = dlg.querySelector('form');
  const close = () => closeOverlay(dlg);
  dlg.onclick = (e) => { if (e.target === dlg) close(); };
  dlg.querySelector('[data-x="cancel"]')?.addEventListener('click', close);
  setTimeout(() => form.sv.focus(), 60);
  const save = (fields) => {
    const id = 'note-' + w.id;
    const i = state.custom.findIndex((n) => n.id === id);
    const entry = { id, note: true, wordId: w.id, sv: '', en: '', ...(i >= 0 ? state.custom[i] : {}), ...fields, t: Date.now() };
    if (i >= 0) state.custom[i] = entry; else state.custom.push(entry);
    persist();
    close();
    if (after) after();
  };
  dlg.querySelector('[data-x="delete"]')?.addEventListener('click', () => { save({ sv: '', en: '', deleted: true }); toast(t('Sentence deleted')); });
  form.sv.oninput = () => {
    const hint = dlg.querySelector('.hint-word');
    const has = gapFor({ ...w, examples: [{ sv: form.sv.value + ' x x' }] }, '');
    hint.hidden = !form.sv.value.trim() || !!has;
    hint.textContent = t('Tip: use “{w}” (in any form) in your sentence.', { w: w.sv });
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const sv = form.sv.value.trim();
    if (!sv) { form.sv.focus(); return; }
    save({ sv, en: form.en.value.trim(), deleted: false });
    toast(t('Sentence saved ✍️'));
  };
}
function wordById(id) { return index.get(id) || index.get(ALIASES[id]); }

function logEvent(field, n = 1) {
  const d = todayStr();
  const e = state.log[d] || (state.log[d] = { reviews: 0, correct: 0, added: 0 });
  e[field] = Math.max(0, (e[field] || 0) + n);
}

function dueList() {
  const today = todayStr();
  return Object.entries(state.progress)
    .filter(([id, c]) => isDue(c, today) && index.has(id))
    .map(([id]) => [id, dayShuffleKey(today, id)])
    .sort((a, b) => a[1] - b[1]) // shuffled, in a new order every day
    .map(([id]) => id);
}

function enabledLevels() { return state.settings.levels && state.settings.levels.length ? state.settings.levels : LEVELS; }
function levelRank(l) { const i = LEVELS.indexOf(l); return i < 0 ? 99 : i; }

function learnList() {
  const enabled = enabledLevels();
  const lvl = enabled.includes(state.settings.level) ? state.settings.level : 'all';
  const chosen = state.settings.level || 'all';
  const packView = chosen.startsWith('pack:') ? chosen.slice(5) : null;
  const byLevel = (list) => list.map((w, i) => [w, i])
    .sort((a, b) => levelRank(a[0].level) - levelRank(b[0].level) || a[1] - b[1]) // easiest enabled level first
    .map(([w]) => w);
  const fits = (w) => !state.progress[w.id] && packAllowed(w) && (enabled.includes(w.level) || !LEVELS.includes(w.level));
  let fresh;
  if (packView) {
    fresh = byLevel(allWords().filter((w) => fits(w) && w.pack === packView));
  } else {
    const base = byLevel(allWords().filter((w) => fits(w) && !isPackWord(w) && (lvl === 'all' || w.level === lvl)));
    // phrasal verbs and slang are mixed in: one in every five new words, taking turns
    const streams = Object.keys(PACKS).filter((p) => packsOn()[p])
      .map((p) => byLevel(allWords().filter((w) => fits(w) && isPackWord(w) && w.pack === p && (lvl === 'all' || w.level === lvl))));
    fresh = [];
    let n = 0, turn = 0;
    while (base.length || streams.some((x) => x.length)) {
      const fromPack = (n % 5 === 4 || !base.length) && streams.some((x) => x.length);
      if (fromPack) {
        let tries = 0;
        while (!streams[turn % streams.length].length && tries++ < streams.length) turn++;
        fresh.push(streams[turn % streams.length].shift());
        turn++;
      } else fresh.push(base.shift());
      n++;
    }
  }
  // Skipped words are shuffled back in: each one waits a random number of new words, counting down
  // every time you add, know or skip a word, and then comes up again.
  const skipped = new Set(state.skipped);
  const out = fresh.filter((w) => !skipped.has(w.id));
  fresh.filter((w) => skipped.has(w.id))
    .map((w) => [w, skipPosOf(w.id)])
    .sort((a, b) => a[1] - b[1])
    .forEach(([w, pos]) => out.splice(Math.min(pos, out.length), 0, w));
  return out;
}

const SKIP_MIN = 3, SKIP_MAX = 20;
function skipPosOf(id) {
  const p = state.skipPos[id];
  if (Number.isFinite(p)) return p;
  let h = 0; // words skipped before this existed: a stable pseudo-random spot
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SKIP_MIN + (h % (SKIP_MAX - SKIP_MIN + 1));
}
// one new word has been dealt with: every skipped word comes one step closer
function advanceSkips() {
  for (const id of state.skipped) state.skipPos[id] = Math.max(0, skipPosOf(id) - 1);
}
function skipWord(id) {
  advanceSkips();
  if (!state.skipped.includes(id)) state.skipped.push(id);
  state.skipPos[id] = SKIP_MIN + Math.floor(Math.random() * (SKIP_MAX - SKIP_MIN + 1));
}

function updateChrome() {
  const due = dueList().length;
  dueBadge.hidden = due === 0;
  dueBadge.textContent = due > 99 ? '99+' : due;
  const total = Object.keys(state.progress).length;
  const streak = streakDays(state.log);
  const cloud = syncStatus.signedIn ? (syncStatus.syncing ? '⟳' : syncStatus.error ? '⚠︎' : '☁︎') : '';
  // header pills: kept in place, so only the one that changed moves
  const pills = [
    cloud && { k: 'cloud', cls: 'stat cloud', label: syncStatus.error ? t('Sync problem') : t('Synced'), text: cloud, go: 'settings' },
    streak && { k: 'streak', cls: 'stat streak', label: tp(streak, '{n} day in a row', '{n} days in a row'), text: `🔥 ${streak}`, go: 'me' },
    { k: 'count', cls: 'stat', label: t('{n} words, open My words', { n: total }), text: t('{n} words', { n: total }), go: 'words' },
  ].filter(Boolean);
  const keep = new Set(pills.map((p) => p.k));
  statsEl.querySelectorAll('[data-k]').forEach((el) => { if (!keep.has(el.dataset.k)) el.remove(); });
  pills.forEach((p, i) => {
    let el = statsEl.querySelector(`[data-k="${p.k}"]`);
    if (!el) {
      el = document.createElement('button');
      el.type = 'button'; el.dataset.k = p.k;
      el.onclick = () => { if (tab !== p.go) { hideUndo(); go(p.go); } };
    } else if (el.textContent !== p.text) {
      el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
    }
    el.className = p.cls + (el.classList.contains('bump') ? ' bump' : '');
    el.setAttribute('aria-label', p.label);
    el.textContent = p.text;
    if (statsEl.children[i] !== el) statsEl.insertBefore(el, statsEl.children[i] || null);
  });
  statsEl.title = syncStatus.signedIn ? (syncStatus.error || `Synced as ${syncStatus.user?.email || ''}`) : '';
  const active = tab === 'settings' ? 'me' : tab;
  document.querySelectorAll('.tabbar button').forEach((b, i) => {
    b.classList.toggle('active', b.dataset.tab === active);
    if (b.dataset.tab === active) document.querySelector('.tabbar').style.setProperty('--i', i);
  });
}

// ---------- speech ----------
let svVoice = null;
function pickVoice() {
  const voices = speechSynthesis.getVoices();
  svVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('sv')) || null;
}
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
function speak(text, btn) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  document.querySelectorAll('.speak.talking').forEach((b) => b.classList.remove('talking'));
  const u = new SpeechSynthesisUtterance(text);
  if (btn) {
    btn.classList.add('talking');
    const off = () => btn.classList.remove('talking');
    u.onend = off; u.onerror = off; setTimeout(off, 6000);
  }
  u.lang = 'sv-SE';
  if (svVoice) u.voice = svVoice;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}

// ---------- undo ----------
// Remembers how things were before the last swipe, so a mis-swipe can be taken back.
function snapshot(id) {
  const d = todayStr();
  return {
    id,
    card: state.progress[id] ? { ...state.progress[id] } : null,
    skipped: [...state.skipped],
    skipPos: { ...state.skipPos },
    log: state.log[d] ? { ...state.log[d] } : null,
    date: d,
    reviewedToday: session.reviewedToday,
    learnIndex: session.learnIndex,
  };
}

function offerUndo(snap, label) {
  hideUndo(true);
  const bar = document.createElement('div');
  bar.className = 'undo-bar';
  bar.innerHTML = `<span>${esc(label)}</span><button type="button">↶ ${t('Undo')}</button>`;
  bar.querySelector('button').onclick = () => undo(snap);
  document.body.appendChild(bar);
  document.body.classList.add('has-undo');
  session.undo = snap;
  undoTimer = setTimeout(hideUndo, 6000);
}

function hideUndo(instant = false) {
  clearTimeout(undoTimer);
  document.querySelectorAll('.undo-bar').forEach((b) => (instant ? b.remove() : fadeAway(b, 260)));
  if (!instant) document.body.classList.remove('has-undo');
  session.undo = null;
}

function undo(snap = session.undo) {
  if (!snap) return;
  if (snap.card) state.progress[snap.id] = snap.card; else delete state.progress[snap.id];
  touch(snap.id);
  state.skipped = snap.skipped;
  state.skipPos = snap.skipPos || {};
  if (snap.log) state.log[snap.date] = snap.log; else delete state.log[snap.date];
  session.reviewedToday = snap.reviewedToday;
  session.learnIndex = snap.learnIndex;
  session.forceNext = snap.id; // show the same card again
  hideUndo();
  persist();
  go(tab);
}

// ---------- card markup ----------
const EX_LABEL = { gap: 'Fill the gap', recall: 'EN → SV', listen: 'Listening' };
function cardHTML(w, { revealed, mode, card, reverse = false, exercise = null, gap = null }) {
  const leftLabel = mode === 'learn' ? t('Skip') : t('Again');
  const rightLabel = mode === 'learn' ? t('Add') : t('Knew it');
  const stageInfo = !card ? '' : isLearned(card) ? `<span class="pill learned">✓ ${t('Learned')}</span>`
    : stageMeter(card.stage, INTERVALS.length);
  const tricky = card && !isLearned(card) && card.lapses >= 3;
  const examples = exampleItems(w);
  const ex = exercise || (reverse ? 'recall' : 'recognise');
  const typeBox = (ph) => `
      <form class="type-answer" autocomplete="off">
        <input name="a" placeholder="${ph}" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-label="${ph}">
        <button class="btn sm primary" type="submit">${t('Check')}</button>
      </form>
      <p class="type-result" hidden></p>`;
  const front = ex === 'gap' && gap ? `
      <div class="gap-prompt">
        <p class="gap-sv">${esc(gap.before)}<span class="gap-blank">___</span>${esc(gap.after)}</p>
        ${gap.en ? `<p class="gap-en">${esc(gap.en)}</p>` : ''}
        ${gap.phrasal ? `<p class="gap-hint">${t('Phrasal verb:')} <b>${esc(w.sv.split(' ')[0])} + ?</b></p>` : ''}
        ${typeBox(gap.phrasal ? t('Type the missing particle') : t('Type the missing word'))}
      </div>`
    : ex === 'listen' ? `
      <div class="listen-prompt">
        <button class="speak big" data-say="${esc(w.sv)}" aria-label="${t('Play the word')}">${SPEAKER_SVG}</button>
        <p class="muted">${t('Listen, then think of what it means.')}</p>
      </div>`
    : ex === 'recall' ? `${typeBox(t('Type the Swedish word'))}` : '';
  return `
    <div class="card ex-${ex} ${mode === 'learn' ? 'learn' : ''} ${revealed ? 'revealed' : ''} ${ex === 'recall' ? 'reverse' : ''}" data-id="${esc(w.id)}">
      <div class="hint hint-left">${leftLabel}</div>
      <div class="hint hint-right">${rightLabel}</div>
      <div class="card-top">
        ${isOwn(w) ? `<span class="pill own">✍️ ${t('Your word')}</span>` : ''}
        ${levelPill(w.level)}
        ${w.tag ? `<span class="pill tag tag-${esc(w.tag)}">${t(TAGS[w.tag]) || esc(w.tag)}</span>` : w.pos ? `<span class="pill">${esc(t(w.pos))}</span>` : ''}
        ${stageInfo}
        ${tricky ? `<span class="pill tricky" title="${t('You have forgotten this word a few times')}">${t('Tricky word')}</span>` : ''}
        ${EX_LABEL[ex] ? `<span class="pill dir">${t(EX_LABEL[ex])}</span>` : ''}
      </div>
      ${ex === 'recall' ? `<h1 class="word prompt-en">${esc(w.en)}</h1>` : ''}
      ${front}
      <div class="sv-part">
        <div class="word-row">
          <h1 class="word" lang="sv">${esc(w.sv)}</h1>
          <button class="speak" data-say="${esc(w.sv)}" aria-label="${t('Listen')}">${SPEAKER_SVG}</button>
        </div>
        ${w.forms ? `<div class="forms">${esc(w.forms)}</div>` : ''}
      </div>
      <div class="answer">
        ${ex === 'recall' ? '' : `<div class="en">${esc(w.en)}</div>`}
        ${examples ? `<ul class="examples">${examples}</ul>` : ''}
        <div class="ctx-slot" data-id="${esc(w.id)}" data-open="${tricky ? 1 : 0}">${CTX ? contextHTML(w, { open: tricky }) : ''}</div>
        <button type="button" class="link-btn write-own">✍️ ${mySentence(w.id) ? t('Edit your sentence') : t('Write your own sentence')}</button>
        ${tricky && !mySentence(w.id) ? `<p class="small muted tricky-tip">${t('Tricky word: writing your own sentence with it helps it stick.')}</p>` : ''}
      </div>
      <div class="tap-hint">${t({ gap: 'Type the answer, or tap to see it', recall: 'Type or say the Swedish word, then tap to check', listen: 'Tap to see the word' }[ex] || 'Tap to show the translation')}</div>
    </div>`;
}

function wireCard(container, { onLeft, onRight, revealOnTap, onReveal, answers = [], onRewrite }) {
  const el = container.querySelector('.card');
  el.querySelectorAll('.speak').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); speak(b.dataset.say, b); }));
  const w = wordById(el.dataset.id);
  el.querySelector('.write-own')?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (w) openSentenceEditor(w, onRewrite);
  });
  el.querySelector('.ctx-more')?.addEventListener('click', (e) => e.stopPropagation());
  const reveal = () => {
    if (!revealOnTap || el.classList.contains('revealed')) return;
    // the card grows open and the word glides up to make room for the answer
    morph(() => {
      el.classList.add('revealed');
      const slot = el.querySelector('.ctx-slot');
      if (slot && !slot.innerHTML.trim() && CTX) fillContext(slot);
    }, 'reveal');
    if (onReveal) onReveal();
  };
  // typed answers: check, give feedback straight away, then show the card and suggest a swipe
  const form = el.querySelector('.type-answer');
  if (form) {
    form.addEventListener('click', (e) => e.stopPropagation());
    form.onsubmit = (e) => {
      e.preventDefault();
      const res = checkAnswer(form.a.value, answers);
      const out = el.querySelector('.type-result');
      const shown = answers[0] || '';
      out.hidden = false;
      out.className = 'type-result ' + res;
      out.innerHTML = res === 'right' ? t('✓ Correct!')
        : res === 'close' ? t('Almost: <b>{w}</b>. Check the spelling.', { w: esc(shown) })
          : form.a.value.trim() ? t("Not quite. It's <b>{w}</b>.", { w: esc(shown) }) : t("It's <b>{w}</b>.", { w: esc(shown) });
      form.a.blur();
      form.querySelector('button').disabled = true;
      form.a.disabled = true;
      const gapBlank = el.querySelector('.gap-blank');
      if (gapBlank) { gapBlank.textContent = shown; gapBlank.classList.add('filled', res); }
      container.querySelectorAll('[data-act]').forEach((b) => b.classList.remove('suggest'));
      container.querySelector(res === 'wrong' ? '[data-act="left"]' : '[data-act="right"]')?.classList.add('suggest');
      reveal();
    };
  }
  const swipe = makeSwipeable(el, { onLeft, onRight, onTap: reveal });
  container.querySelector('[data-act="left"]')?.addEventListener('click', () => swipe.fly('left'));
  container.querySelector('[data-act="right"]')?.addEventListener('click', () => swipe.fly('right'));
  el.reveal = reveal;
  if (el.classList.contains('ex-listen') && !el.classList.contains('revealed') && w) setTimeout(() => speak(w.sv, el.querySelector('.speak.big')), 350);
  return el;
}

// ---------- Review tab ----------
function cardDirection(id) {
  const d = state.settings.direction || 'sv-en';
  if (d !== 'mixed') return d === 'en-sv';
  // stable per word and day, so re-rendering doesn't flip the card
  let h = 0;
  for (const ch of id + todayStr()) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return (h & 1) === 1;
}

function renderReview() {
  let due = dueList();
  const limit = state.settings.dailyLimit;
  const remainingToday = Math.max(0, limit - session.reviewedToday);

  if (session.forceNext && state.progress[session.forceNext]) {
    due = [session.forceNext, ...due.filter((d) => d !== session.forceNext)];
  }
  session.forceNext = null;

  if (due.length === 0 || remainingToday === 0) {
    const nextDue = Object.values(state.progress).map((c) => c.due).sort()[0];
    const total = Object.keys(state.progress).length;
    const today = lastDays(state.log, 1)[0];
    view.innerHTML = `
      <section class="empty">
        ${scene(total === 0 ? 'welcome' : 'done')}
        <h2>${total === 0 ? 'Välkommen!' : remainingToday === 0 && due.length ? t('Daily limit reached') : 'Allt klart för idag!'}</h2>
        <p>${total === 0
          ? t('Start in the <b>Learn</b> tab: swipe right to add words to your vocabulary. They come back here tomorrow.')
          : remainingToday === 0 && due.length
            ? t("{n} more due, but you've hit your daily limit of {limit}. Change it in Settings if you want more.", { n: due.length, limit })
            : `${today.reviews ? tp(today.reviews, 'You reviewed <b>{n}</b> word today. ', 'You reviewed <b>{n}</b> words today. ') : ''}${nextDue ? t('Next review: <b>{when}</b>.', { when: formatDue(nextDue) }) : ''}`}</p>
        <button class="btn primary" data-goto="learn">${t('Learn new words')}</button>
      </section>`;
    view.querySelector('[data-goto]').onclick = () => go('learn');
    return;
  }

  const id = due[0];
  const w = wordById(id);
  const card = state.progress[id];
  const today = todayStr();
  const smart = (state.settings.practice || 'smart') === 'smart';
  const gap = smart ? gapFor(w, today) : null;
  const exercise = smart
    ? exerciseFor(id, card.stage, today, { gap: !!gap, listen: 'speechSynthesis' in window })
    : (cardDirection(id) ? 'recall' : 'recognise');
  const reverse = exercise === 'recall';
  const answers = exercise === 'gap' ? [gap.answer] : [w.sv, ...String(w.forms || '').split(',').map((f) => f.trim())];
  const revealNow = session.revealId === id;
  session.revealId = null;
  const left = Math.min(due.length, remainingToday);
  const doneToday = lastDays(state.log, 1)[0].reviews || 0;
  const pct = Math.round((100 * doneToday) / Math.max(1, doneToday + left));
  const fromPct = session.meterPct ?? pct;
  session.meterPct = pct;
  view.innerHTML = `
    <div class="progress-line"><span>${t('{n} left today', { n: left })}</span>${doneToday ? `<span>${t('{n} done', { n: doneToday })}</span>` : ''}</div>
    <div class="review-meter" role="progressbar" aria-label="${t("Today's reviews")}" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="--from:${fromPct}%;width:${pct}%"></i></div>
    <div class="stack">${cardHTML(w, { revealed: revealNow, mode: 'review', card, exercise, gap })}</div>
    <div class="actions">
      <button class="btn bad" data-act="left">✗ ${t('Again')}</button>
      <button class="btn good" data-act="right">✓ ${t('Knew it')}</button>
    </div>
    <p class="legend">${t('Swipe right if you knew it, left to see it sooner.')}<span class="kbd-hint"> ${t('Keys: ← → space, U to undo.')}</span></p>`;
  if (state.settings.autoSpeak && exercise === 'recognise') speak(w.sv);
  const done = (knew) => {
    const snap = snapshot(id);
    state.progress[id] = review(state.progress[id], knew);
    touch(id);
    session.reviewedToday++;
    logEvent('reviews');
    if (knew) logEvent('correct');
    persist();
    const c = state.progress[id];
    offerUndo(snap, knew
      ? (c.mastered ? t('★ “{w}” mastered', { w: w.sv }) : t('“{w}” → {when}', { w: w.sv, when: formatDue(c.due) }))
      : t('“{w}” again tomorrow', { w: w.sv }));
    if (c.mastered && knew) confetti();
    if (dueList().length === 0) {
      confetti();
      if (!counters().cleanSweep) { bump('cleanSweep'); persist(); }
    }
    renderReview();
  };
  wireCard(view, {
    onLeft: () => done(false), onRight: () => done(true), revealOnTap: true, answers,
    onReveal: () => { if (state.settings.autoSpeak && exercise !== 'recognise') speak(w.sv); },
    onRewrite: () => { session.revealId = id; renderReview(); },
  });
}

// ---------- Learn tab ----------
function levelToggles(selected) {
  const counts = {};
  allWords().forEach((w) => { counts[w.level] = (counts[w.level] || 0) + 1; });
  return `<div class="level-grid">${LEVELS.map((l) => `
      <button type="button" class="level-toggle ${selected.includes(l) ? 'on' : ''}" data-toggle-level="${l}" aria-pressed="${selected.includes(l)}">
        <b>${l}</b><span>${t(LEVEL_INFO[l])}</span><small>${t('{n} words', { n: counts[l] || 0 })}</small>
      </button>`).join('')}</div>`;
}

function wireLevelToggles(root, selected, onChange) {
  root.querySelectorAll('[data-toggle-level]').forEach((b) => b.onclick = () => {
    const l = b.dataset.toggleLevel;
    const i = selected.indexOf(l);
    if (i >= 0) selected.splice(i, 1); else selected.push(l);
    selected.sort((a, c) => levelRank(a) - levelRank(c));
    onChange(selected);
  });
}

function renderLevelPicker() {
  const selected = [...(state.settings.levels || [])];
  const draw = () => {
    view.innerHTML = `
      <section class="panel picker">
        <div class="picker-lang">${langSwitch('pickerLang')}</div>
        <h2>Välkommen till WordSv! 🇸🇪</h2>
        <p class="muted">${t('Which levels do you want to learn? Tap to choose one or more. You can change this any time in Settings.')}</p>
        ${levelToggles(selected)}
        <button class="btn primary wide" id="startLearning" ${selected.length ? '' : 'disabled'}>${t('Start learning')}</button>
        <div class="or"><span>${t('or')}</span></div>
        <p class="small muted center">${t('Already use WordSv on another device?')}</p>
        ${signInButtons('pickerSignIn')}
        ${syncStatus.error ? `<p class="small error center">${esc(syncStatus.error)}</p>` : ''}
      </section>`;
    wireLevelToggles(view, selected, draw);
    wireLangSwitch(view, draw);
    wireSignIn(view, (ok) => { if (!ok) draw(); });
    view.querySelector('#startLearning').onclick = () => {
      state.settings.levels = selected;
      state.settings.level = 'all';
      session.learnIndex = 0;
      persist();
      renderLearn();
    };
  };
  draw();
}

// known = true: "I know it", straight to Learned words and never reviewed
function addWord(w, known = false) {
  state.progress[w.id] = known ? learnedCard() : newCard();
  touch(w.id);
  state.skipped = state.skipped.filter((s) => s !== w.id);
  delete state.skipPos[w.id];
  advanceSkips();
  if (!known) logEvent('added');
}

function renderLearn() {
  if (!state.settings.levels) return renderLevelPicker();
  let list = learnList();
  if (session.forceNext) {
    const w = list.find((x) => x.id === session.forceNext);
    if (w) list = [w, ...list.filter((x) => x !== w)];
    session.forceNext = null;
  }
  const enabled = enabledLevels();
  const chosen = state.settings.level || 'all';
  const lvl = enabled.includes(chosen) || chosen.startsWith('pack:') ? chosen : 'all';
  const levelChips = (enabled.length > 1 ? ['all', ...enabled] : enabled).map((l) =>
    `<button class="chip ${lvl === l || (enabled.length === 1 && lvl === 'all') ? 'on' : ''}" data-level="${l}">${l === 'all' ? t('All') : l}</button>`).join('')
    + Object.entries(PACKS).filter(([p]) => packsOn()[p]).map(([p, label]) =>
      `<button class="chip pack-chip ${lvl === 'pack:' + p ? 'on' : ''}" data-level="pack:${p}">${t(label)}</button>`).join('');
  const addedToday = lastDays(state.log, 1)[0].added;

  if (list.length === 0) {
    view.innerHTML = `
      <div class="chips">${levelChips}</div>
      <section class="empty">${scene('books')}<h2>${t('No new words here')}</h2>
      <p>${t("You've added every word{where}. Turn on more levels in Settings, or add words from your own life.", { where: lvl === 'all' ? t(' in your levels') : lvl.startsWith('pack:') ? t(' in this pack at your levels') : t(' at {lvl}', { lvl }) })}</p>
      <button class="btn primary" id="addOwnEmpty">✍️ ${t('Add your own word')}</button></section>`;
    wireLevelChips();
    view.querySelector('#addOwnEmpty').onclick = () => openWordEditor();
    return;
  }

  const w = list[0];
  const wotd = todaysWordOfDay();
  const wotdBanner = wotd && !state.progress[wotd.id]
    ? `<button class="wotd-mini" data-wotd="${esc(wotd.id)}"><span>☀️ Dagens ord</span><b>${esc(wotd.sv)}</b><span class="muted">${esc(wotd.en.split(',')[0])}</span><span class="arrow">›</span></button>` : '';
  view.innerHTML = `
    ${ownWordButton()}
    ${wotdBanner}
    <div class="chips scroll-chips">${levelChips}</div>
    <p class="learn-count muted small">${t('{n} new words, {added} added today', { n: list.length, added: addedToday })}</p>
    <div class="stack">${cardHTML(w, { revealed: true, mode: 'learn' })}</div>
    <div class="actions three">
      <button class="btn ghost" data-act="left">${t('Skip')}</button>
      <button class="btn ghost" data-act="known" title="${t('Already know it: save it to Learned words, no reviews')}">✓ ${t('I know it')}</button>
      <button class="btn primary" data-act="right">+ ${t('Add')}</button>
    </div>
    <p class="legend">${t('Swipe right to add, left to skip for now; skipped words come back a little later. “I know it” saves the word to Learned words, with no reviews.')}</p>`;
  if (state.settings.autoSpeak) speak(w.sv);
  wireLevelChips();
  view.querySelector('#addOwn').onclick = () => openWordEditor();
  const wb = view.querySelector('[data-wotd]');
  if (wb) wb.onclick = () => openWord(wb.dataset.wotd, { wotd: true });
  // where the added word starts its flight: the word on the card, before the card flies off
  // (measured from the layout, not the screen, so it ignores the card's swipe tilt)
  const flyFrom = () => {
    const wEl = view.querySelector('.card .word'), st = view.querySelector('.stack');
    if (!wEl || !st) return null;
    const r = st.getBoundingClientRect(), card = wEl.closest('.card');
    let x = r.left, y = r.top;
    for (let n = wEl; n && n !== st; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; if (n === card) break; }
    return { x: x + Math.min(wEl.offsetWidth, 160) / 2, y: y + wEl.offsetHeight / 2 };
  };
  const el = wireCard(view, {
    onRewrite: () => renderLearn(),
    onRight: () => {
      const snap = snapshot(w.id);
      addWord(w);
      persist();
      offerUndo(snap, t('“{w}” added — first review tomorrow', { w: w.sv }));
      flyToTab(w.sv, flyFrom(), 'words');
      renderLearn();
    },
    onLeft: () => {
      const snap = snapshot(w.id);
      skipWord(w.id);
      persist();
      offerUndo(snap, t('Skipped “{w}” for now', { w: w.sv }));
      renderLearn();
    },
  });
  view.querySelector('[data-act="known"]').onclick = () => {
    const snap = snapshot(w.id);
    addWord(w, true);
    persist();
    flyToTab(w.sv, flyFrom(), 'words');
    el.style.transition = 'opacity .2s'; el.style.opacity = '0';
    offerUndo(snap, t('“{w}” saved to Learned words', { w: w.sv }));
    setTimeout(renderLearn, 180);
  };
}

function wireLevelChips() {
  view.querySelectorAll('[data-level]').forEach((b) => b.onclick = () => {
    state.settings.level = b.dataset.level;
    session.learnIndex = 0;
    persist();
    renderLearn();
  });
}

// ---------- your own words ----------
function ownWordButton() {
  const n = ownWords().length;
  return `
    <button class="own-cta" id="addOwn">
      <span class="own-icon" aria-hidden="true">✍️</span>
      <span class="own-text"><b>${t('Add your own word')}</b><small>${n ? tp(n, "You've added {n} word of your own. Keep going!", "You've added {n} words of your own. Keep going!") : t('Words from your own life stick best.')}</small></span>
      <span class="own-plus" aria-hidden="true">+</span>
    </button>`;
}

const stripArticle = (s) => norm(s.trim()).replace(/^(en|ett|att)\s+/, '');
function bankMatch(sv) {
  const n = stripArticle(sv);
  if (n.length < 2) return null;
  for (const w of bank) if (stripArticle(w.sv) === n) return w;
  return null;
}

// Add a word of your own, or edit one (pass it as `edit`). New words go straight into My words.
function openWordEditor({ edit = null, prefill = '' } = {}) {
  const w = edit || {};
  const ex = w.examples || [];
  const levels = enabledLevels();
  const level = w.level || levels[0] || 'B1';
  const dlg = document.createElement('div');
  dlg.className = 'sheet-backdrop';
  dlg.innerHTML = `
    <form class="sheet editor" novalidate aria-label="${edit ? t('Edit your word') : t('Add your own word')}">
      <h2>${edit ? t('Edit your word') : t('Add your own word')}</h2>
      ${edit ? '' : `<p class="small muted">${t('It goes straight into your words and comes up in Review tomorrow.')}</p>`}
      <label class="field"><span>${t('Swedish')}</span>
        <input name="sv" value="${esc(w.sv || prefill)}" placeholder="en kanelbulle" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="next"></label>
      <div class="bank-hint" hidden></div>
      <label class="field"><span>${t('English')}</span>
        <input name="en" value="${esc(w.en || '')}" placeholder="a cinnamon bun" autocomplete="off" enterkeyhint="next"></label>
      <label class="field"><span>${t('Example sentence')} <em>${t('optional')}</em></span>
        <input name="ex1" value="${esc(ex[0]?.sv || '')}" placeholder="Vi åt en kanelbulle till kaffet." autocomplete="off" autocapitalize="sentences">
        <input name="ex1en" value="${esc(ex[0]?.en || '')}" placeholder="${t('Its English translation')}" autocomplete="off"></label>
      <label class="field ex2" ${ex[1] ? '' : 'hidden'}><span>${t('Another example')}</span>
        <input name="ex2" value="${esc(ex[1]?.sv || '')}" placeholder="En mening till på svenska" autocomplete="off" autocapitalize="sentences">
        <input name="ex2en" value="${esc(ex[1]?.en || '')}" placeholder="${t('Its English translation')}" autocomplete="off"></label>
      ${ex[1] ? '' : `<button type="button" class="link-btn" id="moreEx">+ ${t('Another example')}</button>`}
      <details class="more" ${w.forms || w.pos ? 'open' : ''}><summary>${t('Word type, forms and level')}</summary>
        <div class="more-grid">
          <label class="field"><span>${t('Word type')}</span><select name="pos">
            ${['', 'noun', 'verb', 'adjective', 'adverb', 'expression'].map((p) => `<option value="${p}" ${w.pos === p ? 'selected' : ''}>${p ? t(p) : t('Not set')}</option>`).join('')}
          </select></label>
          <label class="field"><span>${t('Level')}</span><select name="level">${LEVELS.map((l) => `<option ${l === level ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        </div>
        <label class="field"><span>${t('Forms')}</span><input name="forms" value="${esc(w.forms || '')}" placeholder="kanelbullen, kanelbullar" autocomplete="off" autocapitalize="off"></label>
      </details>
      <p class="small error form-error" hidden></p>
      <div class="actions">
        <button type="button" class="btn ghost" data-x="cancel">${t('Cancel')}</button>
        <button type="submit" class="btn primary">${edit ? t('Save changes') : t('Add to my words')}</button>
      </div>
    </form>`;
  document.body.appendChild(dlg);
  const form = dlg.querySelector('form');
  const close = () => { closeOverlay(dlg); document.removeEventListener('keydown', esc_); };
  const esc_ = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esc_);
  dlg.onclick = (e) => { if (e.target === dlg) close(); };
  dlg.querySelector('[data-x="cancel"]').onclick = close;
  const more = dlg.querySelector('#moreEx');
  if (more) more.onclick = () => { dlg.querySelector('.ex2').hidden = false; more.remove(); form.ex2.focus(); };
  if (!edit) setTimeout(() => form.sv.focus(), 60);

  // Already in the word bank? Offer the ready-made card with its example sentences.
  const hint = dlg.querySelector('.bank-hint');
  const checkBank = () => {
    const m = !edit && bankMatch(form.sv.value);
    hint.hidden = !m;
    if (!m) return;
    const has = !!state.progress[m.id];
    hint.innerHTML = has
      ? `<span>${t('<b>{w}</b> is already in your words ({en}).', { w: esc(m.sv), en: esc(m.en.split(',')[0]) })}</span>`
      : `<span>${t('<b>{w}</b> is in the word bank: {en}, with example sentences.', { w: esc(m.sv), en: esc(m.en.split(',')[0]) })}</span><button type="button" class="btn sm primary" id="useBank">${t('Add that one')}</button>`;
    const use = hint.querySelector('#useBank');
    if (use) use.onclick = () => {
      const snap = snapshot(m.id);
      addWord(m);
      persist();
      close();
      offerUndo(snap, t('“{w}” added — first review tomorrow', { w: m.sv }));
      go(tab);
    };
  };
  form.sv.oninput = checkBank;
  form.oninput = () => { dlg.querySelector('.form-error').hidden = true; };
  checkBank();

  form.onsubmit = (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const sv = (f.sv || '').trim(), en = (f.en || '').trim();
    const err = dlg.querySelector('.form-error');
    if (!sv || !en) {
      err.textContent = !sv ? t('Write the Swedish word.') : t('Write what it means in English.');
      err.hidden = false;
      (sv ? form.en : form.sv).focus();
      return;
    }
    const examples = [[f.ex1, f.ex1en], [f.ex2, f.ex2en]].filter(([a]) => a && a.trim()).map(([a, b]) => ({ sv: a.trim(), en: (b || '').trim() }));
    const fields = { sv, en, forms: (f.forms || '').trim(), pos: f.pos || '', level: f.level || level, examples, t: Date.now() };
    if (edit) {
      Object.assign(edit, fields);
      reindex();
      persist();
      close();
      toast(t('“{w}” saved', { w: sv }));
    } else {
      const id = 'custom-' + sv.toLowerCase().replace(/\s+/g, '-').slice(0, 40) + '-' + Date.now().toString(36);
      const nw = { id, ...fields };
      state.custom.push(nw);
      reindex();
      addWord(nw);
      persist();
      close();
      toast(t('“{w}” added to your words ✍️', { w: sv }));
    }
    go(tab);
  };
}

// ---------- My words tab ----------
function fmtDate(d) {
  if (!d) return '';
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: y === new Date().getFullYear() ? undefined : 'numeric' });
}

function formatDue(due) {
  const d = daysBetween(todayStr(), due);
  if (d <= 0) return t('today');
  if (d === 1) return t('tomorrow');
  return t('in {n} days', { n: d });
}

const norm = (s) => s.toLowerCase().normalize('NFC');

function searchBank(q) {
  const n = norm(q.trim());
  if (n.length < 2) return [];
  const starts = [], contains = [];
  for (const w of index.values()) {
    const sv = norm(w.sv), en = norm(w.en);
    if (sv.startsWith(n)) starts.push(w);
    else if (sv.includes(n) || en.includes(n)) contains.push(w);
    if (starts.length >= 60) break;
  }
  return [...starts, ...contains].slice(0, 60);
}

function renderWords() {
  const mode = session.wordsMode;
  const q = session.wordsQuery;
  let rows = '';
  let empty = '';

  if (mode === 'mine' || mode === 'learned') {
    const list = Object.entries(state.progress)
      .map(([id, c]) => ({ w: wordById(id), c }))
      .filter((r) => r.w && isLearned(r.c) === (mode === 'learned'))
      .filter((r) => !q || norm(r.w.sv + ' ' + r.w.en).includes(norm(q)))
      .sort((a, b) => a.w.sv.localeCompare(b.w.sv, 'sv'));
    if (!list.length) empty = q ? t('No matches here. Try “All words”.')
      : mode === 'learned' ? t('Words you mark “I know it” in Learn are saved here. They are not reviewed.')
        : t('No words yet. Add some in Learn, or write your own.');
    rows = list.map(({ w, c }) => mode === 'learned' ? `
        <li data-id="${esc(w.id)}">
          <div class="wl-main"><b lang="sv">${esc(w.sv)}${isOwn(w) ? ` <span class="own-mark" title="${t('Your word')}">✍️</span>` : ''}</b><span class="muted">${esc(w.en)}</span></div>
          <div class="wl-meta"><span class="small learned-mark">✓ ${t('Learned')}</span><span class="small muted">${esc(fmtDate(c.added))}</span></div>
        </li>` : `
        <li data-id="${esc(w.id)}">
          <div class="wl-main"><b lang="sv">${esc(w.sv)}${isOwn(w) ? ` <span class="own-mark" title="${t('Your word')}">✍️</span>` : ''}</b><span class="muted">${esc(w.en)}</span></div>
          <div class="wl-meta">
            <div class="steps" aria-label="${t('Step {n} of {total}', { n: c.stage + 1, total: INTERVALS.length })}">${INTERVALS.map((_, i) => `<i class="${i <= c.stage ? 'on' : ''}"></i>`).join('')}</div>
            <span class="small ${isDue(c) ? 'due' : 'muted'}">${c.mastered ? `★ ${t('mastered')} · ` : ''}${formatDue(c.due)}</span>
          </div>
        </li>`).join('');
  } else {
    const list = searchBank(q);
    if (!q || q.trim().length < 2) empty = t('Search all {n} words in Swedish or English.', { n: index.size.toLocaleString('sv-SE') });
    else if (!list.length) empty = t('No words found.');
    rows = list.map((w) => {
      const has = !!state.progress[w.id];
      return `
        <li data-id="${esc(w.id)}">
          <div class="wl-main"><b lang="sv">${esc(w.sv)}</b><span class="muted">${esc(w.en)}</span></div>
          <div class="wl-meta">
            ${levelPill(w.level, 'small-pill')}
            ${has ? `<span class="small muted">${isLearned(state.progress[w.id]) ? '✓ ' + t('learned') : '✓ ' + t('in my words')}</span>` : `<button class="mini-add" data-add="${esc(w.id)}">+ ${t('Add')}</button>`}
          </div>
        </li>`;
    }).join('');
  }

  const cards = Object.values(state.progress);
  const nLearned = cards.filter(isLearned).length;
  const seg = (m, label) => `<button role="tab" data-mode="${m}" aria-selected="${mode === m}" class="${mode === m ? 'on' : ''}">${label}</button>`;
  view.innerHTML = `
    <div class="segmented" role="tablist">
      ${seg('mine', t('Learning ({n})', { n: cards.length - nLearned }))}
      ${seg('learned', t('Learned ({n})', { n: nLearned }))}
      ${seg('all', t('All words'))}
    </div>
    <input class="search" type="search" placeholder="${mode === 'all' ? t('Search Swedish or English…') : t('Search your words…')}" value="${esc(q)}" autocomplete="off" autocapitalize="off">
    ${empty ? `<p class="muted center">${empty}</p>` : ''}
    <ul class="wordlist">${rows}</ul>`;

  const input = view.querySelector('.search');
  input.oninput = () => {
    session.wordsQuery = input.value;
    renderWords();
    const i = view.querySelector('.search');
    i.focus();
    i.setSelectionRange(i.value.length, i.value.length);
  };
  view.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { session.wordsMode = b.dataset.mode; renderWords(); });
  view.querySelectorAll('[data-add]').forEach((b) => b.onclick = (e) => {
    e.stopPropagation();
    const w = wordById(b.dataset.add);
    const snap = snapshot(w.id);
    addWord(w);
    persist();
    offerUndo(snap, t('“{w}” added — first review tomorrow', { w: w.sv }));
    renderWords();
  });
  view.querySelectorAll('.wordlist li').forEach((li) => li.onclick = () => openWord(li.dataset.id));
}

function openWord(id, { wotd = false } = {}) {
  const w = wordById(id);
  const c = state.progress[id];
  const dlg = document.createElement('div');
  dlg.className = 'sheet-backdrop';
  dlg.innerHTML = `
    <div class="sheet" role="dialog" aria-label="${esc(w.sv)}">
      ${cardHTML(w, { revealed: true, mode: 'review', card: c }).replace('class="card revealed', 'class="card static revealed')}
      ${c ? (isLearned(c)
        ? `<p class="small muted center">${t('In your learned words since {date}. It is not reviewed.', { date: esc(fmtDate(c.added)) })}</p>`
        : `<p class="small muted center">${t('Added {date}, reviewed {r}×, forgotten {l}×. Next review {when}.', { date: esc(fmtDate(c.added)), r: c.reviews, l: c.lapses, when: formatDue(c.due) })}</p>`) : ''}
      ${isOwn(w) ? `<div class="actions own-actions"><button class="btn ghost" data-x="edit">✏️ ${t('Edit')}</button><button class="btn ghost" data-x="delete">${t('Delete')}</button></div>` : ''}
      ${c && isLearned(c) ? `<div class="actions own-actions"><button class="btn ghost wide" data-x="relearn">↺ ${t('Practise it again')}</button></div>` : ''}
      <div class="actions">
        ${c && !isOwn(w) ? `<button class="btn ghost" data-x="remove">${t('Remove word')}</button>`
          : c ? ''
            : `<button class="btn ghost" data-x="known">✓ ${t('I know it')}</button><button class="btn primary" data-x="add">+ ${t('Add to my words')}</button>`}
        <button class="btn ${c ? 'primary' : 'ghost'}" data-x="close">${t('Close')}</button>
      </div>
    </div>`;
  document.body.appendChild(dlg);
  dlg.querySelectorAll('.speak').forEach((b) => b.onclick = () => speak(b.dataset.say, b));
  const close = () => { closeOverlay(dlg); document.removeEventListener('keydown', esc_); };
  const esc_ = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esc_);
  dlg.onclick = (e) => { if (e.target === dlg) close(); };
  dlg.querySelector('[data-x="close"]').onclick = close;
  const addBtn = dlg.querySelector('[data-x="add"]');
  const knownBtn = dlg.querySelector('[data-x="known"]');
  const doAdd = (known) => {
    addWord(w, known);
    if (wotd || (todaysWordOfDay() || {}).id === w.id) bump('wotdAdded');
    persist(); close(); toast(known ? t('“{w}” saved to Learned words', { w: w.sv }) : t('“{w}” added', { w: w.sv })); go(tab);
  };
  const relearn = dlg.querySelector('[data-x="relearn"]');
  if (relearn) relearn.onclick = () => {
    state.progress[id] = newCard();
    touch(id);
    persist(); close(); toast(t('“{w}” is back in your reviews, starting tomorrow', { w: w.sv })); go(tab);
  };
  if (addBtn) addBtn.onclick = () => doAdd(false);
  if (knownBtn) knownBtn.onclick = () => doAdd(true);
  const ed = dlg.querySelector('[data-x="edit"]');
  if (ed) ed.onclick = () => { close(); openWordEditor({ edit: w }); };
  const del = dlg.querySelector('[data-x="delete"]');
  if (del) del.onclick = () => {
    if (!confirm(t('Delete your word “{w}”? It disappears from your words on all your devices.', { w: w.sv }))) return;
    Object.assign(w, { deleted: true, t: Date.now() });
    if (state.progress[id]) { delete state.progress[id]; touch(id); }
    reindex();
    persist(); close(); toast(t('“{w}” deleted', { w: w.sv })); go(tab);
  };
  const rm = dlg.querySelector('[data-x="remove"]');
  if (rm) rm.onclick = () => {
    if (!confirm(t('Remove “{w}”? Its progress will be lost.', { w: w.sv }))) return;
    delete state.progress[id];
    touch(id);
    persist(); close(); go(tab);
  };
}

// ---------- Stats tab ----------
function shortDay(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(locale(), { weekday: 'short' });
}

function barChart(items, { value, label, tip, title, caption }) {
  const max = Math.max(1, ...items.map(value));
  return `
    <figure class="chart">
      <figcaption><b>${title}</b>${caption ? `<span class="muted small">${caption}</span>` : ''}</figcaption>
      <div class="bars" style="--n:${items.length}">
        ${items.map((it) => {
          const v = value(it);
          return `<div class="bar-col" title="${esc(tip(it))}" tabindex="0" aria-label="${esc(tip(it))}">
            <div class="bar-val">${v || ''}</div>
            <div class="bar" style="height:${v ? Math.max(4, (v / max) * 100) : 0}%"></div>
            <div class="bar-label">${label(it)}</div>
          </div>`;
        }).join('')}
      </div>
    </figure>`;
}

// how far along each badge is, for "next up" (badges without a count are left out)
const BADGE_GOALS = {
  'words-25': ['words', 25], 'words-100': ['words', 100], 'words-500': ['words', 500],
  'streak-3': ['bestStreak', 3], 'streak-7': ['bestStreak', 7], 'streak-30': ['bestStreak', 30],
  'reviews-100': ['reviews', 100], 'reviews-1000': ['reviews', 1000], 'day-50': ['bestDay', 50],
  'pages-1': ['pagesRead', 1], 'pages-10': ['pagesRead', 10], 'sentences-5': ['sentences', 5],
  'phrasal-10': ['phrasal', 10], 'slang-10': ['slang', 10], 'polyglot': ['levelsTouched', 5],
};
const STEP_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 22V3"/><path d="M7 3.5h12l-3 4.25 3 4.25H7z"/></svg>';

// the level you're working on: where most of your recent words come from
function workingLevel() {
  const recent = Object.entries(state.progress).sort((a, b) => String(b[1].added).localeCompare(String(a[1].added))).slice(0, 25);
  const n = {};
  for (const [id] of recent) { const l = wordById(id)?.level; if (LEVELS.includes(l)) n[l] = (n[l] || 0) + 1; }
  const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : enabledLevels()[0];
}

function renderMe() {
  const cards = Object.entries(state.progress).map(([id, c]) => ({ id, c, w: wordById(id) })).filter((x) => x.w);
  const today = todayStr();
  const streak = streakDays(state.log);
  const best = Math.max(streak, bestStreak(state.log));
  const acc = accuracy(lastDays(state.log, 14));
  const totalReviews = Object.values(state.log).reduce((n, e) => n + (e.reviews || 0), 0);
  const fc = forecast(cards.map((x) => x.c), 7);
  const todayLog = state.log[today] || {};
  const due = dueList().length;
  const ctxB = badgeContext();
  const got = BADGES.filter((b) => state.badges[b.id]);
  const here = workingLevel();

  // --- the staircase: one step per level, filled by how much of that level you have
  const per = {};
  for (const l of LEVELS) per[l] = { total: 0, have: 0, strong: 0 };
  for (const w of allWords()) if (per[w.level]) per[w.level].total++;
  for (const { c, w } of cards) {
    const p = per[w.level]; if (!p) continue;
    p.have++;
    if (isLearned(c) || c.stage >= 8) p.strong++;
  }
  const steps = LEVELS.map((l, i) => {
    const p = per[l];
    const share = p.total ? p.have / p.total : 0;
    const fill = p.have ? Math.max(0.06, share) : 0;
    const known = p.have ? (p.strong / p.have) * fill : 0;
    return `
      <li class="step${l === here ? ' here' : ''}" style="--h:${0.36 + i * 0.16};--fill:${fill.toFixed(3)};--known:${known.toFixed(3)};--i:${i}">
        ${l === here ? `<span class="step-flag">${STEP_SVG}</span>` : ''}
        <div class="step-block" role="img" aria-label="${t('{l}: {have} of {total} words, {strong} known well', { l, have: p.have, total: p.total, strong: p.strong })}">
          <i class="step-have"></i><i class="step-known"></i>
        </div>
        <b>${l}</b><small><span data-count="${p.have}">${p.have}</span> / ${p.total.toLocaleString('sv-SE')}</small>
      </li>`;
  }).join('');
  const hp = per[here];
  const left = Math.max(0, hp.total - hp.have);

  // --- this week: a dot per day, Monday first
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = todayStr(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i));
    const e = state.log[d] || {};
    const on = (e.reviews || 0) + (e.added || 0) > 0;
    return `<li class="${on ? 'on' : ''}${d === today ? ' today' : ''}${d > today ? ' later' : ''}" title="${d}"><span>${t('MTWTFSS')[i]}</span><i></i></li>`;
  }).join('');

  // --- memory: one bar, split by how strong the words are
  const studying = cards.filter((x) => !isLearned(x.c));
  const groups = [
    { k: 'new', name: t('New|memory'), hint: t('steps {a}–{b}', { a: 1, b: 4 }), n: studying.filter((x) => x.c.stage <= 3).length },
    { k: 'grow', name: t('Growing|memory'), hint: t('steps {a}–{b}', { a: 5, b: 8 }), n: studying.filter((x) => x.c.stage >= 4 && x.c.stage <= 7).length },
    { k: 'strong', name: t('Strong|memory'), hint: t('steps {a}–{b}', { a: 9, b: 12 }), n: studying.filter((x) => x.c.stage >= 8).length },
    { k: 'learned', name: t('Learned|memory'), hint: t('not reviewed'), n: cards.filter((x) => isLearned(x.c)).length },
  ];
  const all = Math.max(1, cards.length);

  // --- words that keep slipping
  const slipping = studying.filter((x) => (x.c.lapses || 0) >= 2)
    .sort((a, b) => (b.c.lapses - a.c.lapses) || (a.c.stage - b.c.stage)).slice(0, 5);

  // --- badges: earned ones, and the next ones within reach
  const next = BADGES.filter((b) => !state.badges[b.id] && BADGE_GOALS[b.id])
    .map((b) => { const [k, goal] = BADGE_GOALS[b.id]; const v = Math.min(goal, ctxB[k] || 0); return { b, v, goal, r: v / goal }; })
    .sort((a, b) => b.r - a.r).slice(0, 2);

  view.innerHTML = `
    <div class="me-head">
      <div><b>${syncStatus.signedIn ? esc(syncStatus.user?.name || t('Me')) : t('Me')}</b>
        <span class="small muted">${t('{n} words · {m} badges', { n: cards.length.toLocaleString('sv-SE'), m: got.length })}</span></div>
      <button class="btn ghost sm" id="openSettings">⚙︎ ${t('Settings')}</button>
    </div>

    <section class="panel me-climb">
      <div class="climb-text">
        <h3>${cards.length ? t('Working on {l}', { l: here }) : t('Your way to C1')}</h3>
        <p class="small muted">${cards.length
          ? t('{info} · {n} {l} words still to meet', { info: t(LEVEL_INFO[here]), n: left.toLocaleString('sv-SE'), l: here })
          : t('Add words in Learn and watch each level fill up.')}</p>
      </div>
      <ol class="climb">${steps}</ol>
      <p class="climb-key small muted" aria-hidden="true"><i class="k-have"></i> ${t('in your words')} <i class="k-known"></i> ${t('known well')}</p>
    </section>

    <section class="panel me-week">
      <div class="week-top">
        <div class="streak-big"><b data-count="${streak}">${streak}</b><span>${tp(streak, 'day in a row', 'days in a row')}${best > streak ? `<br><small class="muted">${t('best {n}', { n: best })}</small>` : ''}</span></div>
        <ol class="week-dots" aria-label="${t('This week')}">${week}</ol>
      </div>
      <dl class="today-row">
        <div><dt>${t('Reviewed today')}</dt><dd data-count="${todayLog.reviews || 0}">${todayLog.reviews || 0}</dd></div>
        <div><dt>${t('Still due')}</dt><dd data-count="${due}">${due}</dd></div>
        <div><dt>${t('New today')}</dt><dd data-count="${todayLog.added || 0}">${todayLog.added || 0}</dd></div>
      </dl>
    </section>

    <section class="panel me-memory">
      <h3>${t('How well you know them')}</h3>
      <div class="mem-bar" role="img" aria-label="${groups.map((g) => `${g.name}: ${g.n}`).join(', ')}">
        ${groups.filter((g) => g.n).map((g) => `<i class="m-${g.k}" style="flex:${g.n}" title="${g.name}: ${g.n}"></i>`).join('') || '<i class="m-empty" style="flex:1"></i>'}
      </div>
      <ul class="mem-key">
        ${groups.map((g) => `<li><i class="m-${g.k}"></i><span>${g.name} <small class="muted">${g.hint}</small></span><b>${g.n}</b><small class="muted">${Math.round((100 * g.n) / all)}%</small></li>`).join('')}
      </ul>
      <p class="small muted mem-foot">${acc === null ? t('Review a few words to see how much you remember.') : t('You remembered <b>{acc}%</b> of your reviews in the last 14 days', { acc })} · ${t('{n} reviews in all', { n: totalReviews.toLocaleString('sv-SE') })}</p>
    </section>

    <section class="panel me-coming">
      ${barChart(fc, {
        title: t('Coming up'), caption: t('reviews due'),
        value: (d) => d.count,
        label: (d) => (d.date === today ? t('Today') : shortDay(d.date)),
        tip: (d) => t('{d}: {n} due', { d: d.date === today ? t('Today') : d.date, n: d.count }),
      })}
    </section>

    <section class="panel activity-panel">${activityMap(state.log)}</section>

    ${slipping.length ? `
    <section class="panel me-slipping">
      <h3>${t('Words that keep slipping')}</h3>
      <p class="small muted">${t('Forgotten most often. Tap one to look at it again.')}</p>
      <ul class="slip-list">
        ${slipping.map(({ id, c, w }) => `
          <li><button type="button" data-word="${esc(id)}">
            <span class="slip-sv" lang="sv">${esc(w.sv)}</span><span class="slip-en muted">${esc(String(w.en).split(';')[0])}</span>
            <span class="slip-n" title="${t('Forgotten {n} times', { n: c.lapses })}">${c.lapses}×</span>
          </button></li>`).join('')}
      </ul>
    </section>` : ''}

    <section class="panel me-badges">
      <h3>${t('Badges')} <small class="muted">${t('{n} of {total}', { n: got.length, total: BADGES.length })}</small></h3>
      ${got.length ? `<ul class="badge-row">${got.map((b) => `<li title="${esc(t(b.desc))} · ${state.badges[b.id]}"><span>${b.icon}</span><b>${esc(b.name)}</b></li>`).join('')}</ul>` : ''}
      ${next.length ? `<div class="next-badges">${next.map(({ b, v, goal }) => `
        <div class="next-badge"><span class="nb-icon">${b.icon}</span>
          <div><b>${esc(b.name)}</b><small class="muted">${esc(t(b.desc))}</small>
            <div class="meter"><i style="width:${(100 * v) / goal}%"></i></div></div>
          <small class="nb-count">${v} / ${goal}</small></div>`).join('')}</div>` : ''}
      <details class="all-badges"><summary>${t('All badges')}</summary>
        <div class="badge-grid">
          ${BADGES.map((b) => {
            const on = !!state.badges[b.id];
            return `<div class="badge-item ${on ? 'on' : ''}" title="${esc(t(b.desc))}${on ? ' · ' + state.badges[b.id] : ''}">
              <span class="badge-icon">${b.icon}${on ? '' : `<i class="badge-lock" aria-label="${t('Locked')}"></i>`}</span><b>${esc(b.name)}</b><small>${esc(t(b.desc))}</small></div>`;
          }).join('')}
        </div>
      </details>
    </section>`;

  view.querySelector('#openSettings').onclick = () => go('settings');
  view.querySelectorAll('[data-word]').forEach((b) => b.onclick = () => openWord(b.dataset.word));
  // as many weeks as fit with squares about 21px wide
  const act = view.querySelector('.activity-panel');
  const weeks = Math.max(14, Math.min(26, Math.floor((act.clientWidth - 36) / 21)));
  if (weeks !== 18) act.innerHTML = activityMap(state.log, weeks);
  countUp(view);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Activity over the last 18 weeks: one square per day (reviews + new words), darker = busier.
function activityMap(log, weeks = 18) {
  const today = todayStr();
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - (weeks - 1) * 7);
  const days = [];
  for (let i = 0; i < weeks * 7; i++) {
    const d = todayStr(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    const e = log[d] || {};
    days.push({ d, n: (e.reviews || 0) + (e.added || 0), future: d > today });
  }
  const vals = days.filter((x) => x.n > 0).map((x) => x.n).sort((a, b) => a - b);
  const q = (f) => vals[Math.min(vals.length - 1, Math.floor(f * vals.length))] || 1;
  const cut = [q(0.25), q(0.5), q(0.75)];
  const lvl = (n) => (n <= 0 ? 0 : n <= cut[0] ? 1 : n <= cut[1] ? 2 : n <= cut[2] ? 3 : 4);
  const active = days.filter((x) => x.n > 0).length;
  const months = [];
  for (let w = 0; w < weeks; w++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7);
    if (w === 0 || d.getDate() <= 7) months.push(`<span style="grid-column:${w + 1}">${t(MONTHS[d.getMonth()])}</span>`);
  }
  return `
    <figure class="chart activity">
      <figcaption><b>${t('Activity')}</b><span class="muted small">${tp(active, '{n} active day in {w} weeks', '{n} active days in {w} weeks', { w: weeks })}</span></figcaption>
      <div class="act-months" style="--w:${weeks}" aria-hidden="true">${months.join('')}</div>
      <div class="act-grid" style="--w:${weeks}" role="img" aria-label="${t('{n} active days in the last {w} weeks', { n: active, w: weeks })}">
        ${days.map((x, i) => `<i class="l${x.future ? 'f' : lvl(x.n)}${x.d === today ? ' today' : ''}" style="--k:${Math.floor(i / 7)}" title="${x.future ? '' : `${x.d}: ${x.n}`}"></i>`).join('')}
      </div>
      <div class="act-key muted small" aria-hidden="true">${t('Less')} <i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> ${t('More')}</div>
    </figure>`;
}

// ---------- Account (sign in & sync) ----------
function appleIcon() {
  return '<svg class="a-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>';
}

// "Sign in with Apple" and "Sign in with Google", side by side in weight (Apple asks for that).
function signInButtons(googleId) {
  return `<div class="auth-buttons">
      <button class="btn wide apple-btn" data-provider="apple">${appleIcon()} ${t('Sign in with Apple')}</button>
      <button class="btn ghost wide google-btn" data-provider="google" id="${googleId}">${googleIcon()} ${t('Sign in with Google')}</button>
    </div>`;
}
function wireSignIn(root, after) {
  root.querySelectorAll('[data-provider]').forEach((b) => b.onclick = async () => {
    root.querySelectorAll('[data-provider]').forEach((x) => (x.disabled = true));
    const ok = await sync.signIn(b.dataset.provider);
    root.querySelectorAll('[data-provider]').forEach((x) => (x.disabled = false));
    if (after) after(ok);
  });
}

function googleIcon() {
  return '<svg class="g-icon" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.2-8.5 2.2-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>';
}

function agoText(ts) {
  if (!ts) return t('not yet');
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return t('just now');
  const m = Math.round(s / 60);
  if (m < 60) return t('{n} min ago', { n: m });
  return new Date(ts).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' });
}

function renderAccount(box) {
  const st = syncStatus;
  if (!st.signedIn) {
    box.innerHTML = `
      <h3>${t('Account &amp; sync')}</h3>
      <p class="small muted">${t('Sign in to back up your progress and use it on all your devices. WordSv still works without an account.')}</p>
      ${signInButtons('signIn')}
      ${st.error ? `<p class="small error">${esc(st.error)}</p>` : ''}
      <details class="privacy"><summary>${t('What is stored?')}</summary>
        <p class="small muted">${t('If you sign in, WordSv stores the name and email address you share through Apple or Google and your learning progress (your words, review schedule, settings and daily activity) in Google Firebase in the EU. Nothing is shared or sold. You can delete everything at any time under “Delete my account and data”.')}</p>
      </details>`;
    wireSignIn(box);
    return;
  }
  const u = st.user || {};
  box.innerHTML = `
    <h3>${t('Account &amp; sync')}</h3>
    <div class="who">
      ${u.photo ? `<img src="${esc(u.photo)}" alt="" referrerpolicy="no-referrer">` : `<div class="avatar">${esc((u.name || u.email || '?')[0].toUpperCase())}</div>`}
      <div><b>${esc(u.name || t('Signed in'))}</b><span class="small muted">${esc(u.email)}</span><span class="small muted">${t('Signed in with {p}', { p: u.provider === 'apple' ? 'Apple' : 'Google' })}</span></div>
    </div>
    <p class="small ${st.error ? 'error' : 'muted'}">${st.syncing ? t('⟳ Syncing…') : st.error ? esc(st.error) : t('☁︎ Progress synced {ago}', { ago: agoText(st.lastSync) })}</p>
    <div class="actions">
      <button class="btn ghost" id="syncNow" ${st.syncing ? 'disabled' : ''}>${t('Sync now')}</button>
      <button class="btn ghost" id="signOut">${t('Sign out')}</button>
    </div>
    <details class="privacy"><summary>${t('Delete my account and data')}</summary>
      <p class="small muted">${t('Removes your progress from the cloud and deletes your WordSv account. Progress on this device stays until you reset it below.')}</p>
      <button class="btn danger" id="deleteAccount">${t('Delete my account and data')}</button>
    </details>`;
  box.querySelector('#syncNow').onclick = () => sync.syncNow();
  box.querySelector('#signOut').onclick = async () => {
    if (!confirm(t('Sign out? Your progress stays on this device and in the cloud.'))) return;
    await sync.signOut();
    toast(t('Signed out'));
  };
  box.querySelector('#deleteAccount').onclick = async () => {
    if (!confirm(t('Permanently delete your WordSv account and the progress stored in the cloud?'))) return;
    if (await sync.deleteAccount()) toast(t('Account and cloud data deleted'));
  };
}

// ---------- Settings tab ----------
function renderSettings() {
  const s = state.settings;
  const dir = s.direction || 'sv-en';
  const practice = s.practice || 'smart';
  const packs = packsOn();
  const packCount = (p) => allWords().filter((w) => w.pack === p && (p !== 'slang' || packs.swear || w.tag !== 'swear')).length;
  view.innerHTML = `
    <button class="link-btn back-btn" id="backToMe">‹ ${t('Me')}</button>
    <section class="panel lang-panel">
      <h3>${t('Language')}</h3>
      ${langSwitch('settingsLang')}
      <p class="small muted">${t('Buttons, menus and messages. Word meanings stay in English.')}</p>
    </section>
    <section class="panel" id="account"></section>

    <section class="panel">
      <h3>${t('Practice')}</h3>
      <label class="row">${t('Daily review limit')}
        <input type="number" id="limit" min="5" max="500" value="${s.dailyLimit}"></label>
      <label class="row">${t('Read words aloud automatically')}
        <input type="checkbox" id="autospeak" ${s.autoSpeak ? 'checked' : ''}></label>
      <div class="row-block">
        <span>${t('Review style')}</span>
        <div class="segmented small-seg" id="practice">
          <button data-practice="smart" class="${practice === 'smart' ? 'on' : ''}">${t('Mixed practice')}</button>
          <button data-practice="classic" class="${practice === 'classic' ? 'on' : ''}">${t('Flashcards only')}</button>
        </div>
        <p class="small muted">${t('Mixed practice changes the exercise as a word gets stronger: first you recognise it, then fill it into a sentence, type it from the English and recognise it by ear. Typed answers are checked straight away.')}</p>
      </div>
      <div class="row-block" id="directionBlock" ${practice === 'smart' ? 'hidden' : ''}>
        <span>${t('Flashcard direction')}</span>
        <div class="segmented small-seg" id="direction">
          <button data-dir="sv-en" class="${dir === 'sv-en' ? 'on' : ''}">SV → EN</button>
          <button data-dir="en-sv" class="${dir === 'en-sv' ? 'on' : ''}">EN → SV</button>
          <button data-dir="mixed" class="${dir === 'mixed' ? 'on' : ''}">${t('Mixed')}</button>
        </div>
        <p class="small muted">${t('EN → SV shows the English meaning first: say the Swedish word, then tap to check.')}</p>
      </div>
      <p class="small muted">${t('Sequence (days): {seq}. Swipe left sends a word 2 steps back. “I know it” moves a word straight to Learned words.', { seq: INTERVALS.join(', ') })}</p>
    </section>

    <section class="panel">
      <h3>${t('Word packs')}</h3>
      <p class="small muted">${t('Packs are mixed into Learn (one in every five new words) and have their own chips there.')}</p>
      <label class="row">${t('Phrasal verbs')} <span class="muted small">(ge upp, hålla med …) ${t('{n} words', { n: packCount('phrasal') })}</span>
        <input type="checkbox" data-pack="phrasal" ${packs.phrasal ? 'checked' : ''}></label>
      <label class="row">${t('Slang and everyday speech')} <span class="muted small">${t('{n} words', { n: packCount('slang') })}</span>
        <input type="checkbox" data-pack="slang" ${packs.slang ? 'checked' : ''}></label>
      <label class="row">${t('Include swear words')} <span class="muted small">fan, skit, jävligt …</span>
        <input type="checkbox" data-pack="swear" ${packs.swear ? 'checked' : ''}></label>
    </section>

    <section class="panel">
      <h3>${t('Levels in Learn')}</h3>
      <p class="small muted">${t("New words come from the levels you turn on, easiest first. Words you've already added keep coming up in Review.")}</p>
      <div id="levelSettings">${levelToggles(enabledLevels())}</div>
    </section>

    <section class="panel">
      <h3>${t('Backup')}</h3>
      <p class="small muted">${t('Your progress is saved on this device only. Export a backup now and then: on iPhone, choose “Save to Files”. Import it on another device to continue there.')}</p>
      <div class="actions">
        <button class="btn ghost" id="export">${t('Export backup')}</button>
        <label class="btn ghost">${t('Import backup')}<input type="file" id="import" accept="application/json,.json" hidden></label>
      </div>
      <button class="btn danger" id="reset">${t('Reset everything')}</button>
    </section>
    <p class="small muted center">${t('WordSv · {n} words in the bank', { n: index.size.toLocaleString('sv-SE') })}<br>
      ${t('Word list:')} <a href="https://spraakbanken.gu.se/en/resources/kelly" target="_blank" rel="noopener">${t('Swedish Kelly list')}</a> (Språkbanken Text, CC BY 4.0).
      ${t('Translations &amp; examples:')} <a href="https://folkets-lexikon.csc.kth.se/folkets/" target="_blank" rel="noopener">Folkets lexikon</a> (CC BY-SA 2.5).</p>`;

  renderAccount(view.querySelector('#account'));
  wireLangSwitch(view, () => renderSettings());
  view.querySelector('#backToMe').onclick = () => go('me');
  const levelBox = view.querySelector('#levelSettings');
  const chosen = [...enabledLevels()];
  const redrawLevels = (sel) => {
    if (!sel.length) { sel.push(...enabledLevels()); toast(t('Keep at least one level on')); }
    state.settings.levels = [...sel];
    session.learnIndex = 0;
    persist();
    levelBox.innerHTML = levelToggles(sel);
    wireLevelToggles(levelBox, sel, redrawLevels);
  };
  wireLevelToggles(levelBox, chosen, redrawLevels);

  view.querySelectorAll('[data-practice]').forEach((b) => b.onclick = () => {
    s.practice = b.dataset.practice;
    persist();
    view.querySelectorAll('[data-practice]').forEach((x) => x.classList.toggle('on', x === b));
    view.querySelector('#directionBlock').hidden = s.practice === 'smart';
  });
  view.querySelectorAll('[data-pack]').forEach((c) => c.onchange = () => {
    s.packs = { ...packsOn(), [c.dataset.pack]: c.checked };
    if (s.level && s.level === 'pack:' + c.dataset.pack && !c.checked) s.level = 'all';
    persist();
  });
  view.querySelectorAll('[data-dir]').forEach((b) => b.onclick = () => {
    s.direction = b.dataset.dir;
    persist();
    view.querySelectorAll('[data-dir]').forEach((x) => x.classList.toggle('on', x === b));
  });
  view.querySelector('#limit').onchange = (e) => { s.dailyLimit = Math.max(5, Number(e.target.value) || 50); persist(); };
  view.querySelector('#autospeak').onchange = (e) => { s.autoSpeak = e.target.checked; persist(); };
  view.querySelector('#export').onclick = async () => {
    const r = await store.exportFile(state);
    if (r === 'downloaded') toast(t('Backup downloaded'));
  };
  view.querySelector('#import').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { state = await store.importFile(f); setLang(state.settings.lang); reindex(); persist(); toast(t('Backup restored')); renderSettings(); }
    catch (err) { alert(t('Import failed: {err}', { err: err.message })); }
  };
  view.querySelector('#reset').onclick = async () => {
    const msg = syncStatus.signedIn
      ? t('Delete all progress on this device? You will be signed out; your copy in the cloud stays (use “Delete my account and data” to remove it).')
      : t('Delete all progress and custom words on this device?');
    if (!confirm(msg)) return;
    if (syncStatus.signedIn) await sync.signOut();
    const keepLang = getLang(); store.reset(); state = store.load(); state.settings.lang = keepLang; reindex(); lastSettings = settingsKey(); store.save(state); updateChrome(); toast(t('Reset done')); renderSettings();
  };
}

// ---------- shell ----------
function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => fadeAway(el), 1900);
}

const TAB_ORDER = ['learn', 'review', 'pages', 'words', 'me', 'settings'];
function go(next) {
  let t_ = next === 'stats' || next === 'moments' ? 'me' : next;
  const from = TAB_ORDER.indexOf(tab), to = TAB_ORDER.indexOf(t_);
  const switching = from !== to && view.childElementCount > 0;
  const render = () => {
    if (tab === 'pages' && t_ !== 'pages') leavePages();
    tab = t_;
    document.body.dataset.tab = t_ === 'settings' ? 'me' : t_;
    updateChrome();
    view.scrollTop = 0;
    ({ learn: renderLearn, review: renderReview, pages: () => renderPages(view), words: renderWords, me: renderMe, settings: renderSettings })[t_]();
    // the page itself slides in, so the card shouldn't also rise from the deck
    if (switching) view.querySelectorAll('.stack').forEach((s) => s.classList.add('settled'));
  };
  if (switching) pageTransition(render, to > from ? 'fwd' : 'back');
  else render();
}

document.querySelectorAll('.tabbar button').forEach((b) => b.addEventListener('click', () => { if (b.dataset.tab !== tab) hideUndo(); go(b.dataset.tab); }));

// Keyboard shortcuts (web on a computer): ← again/skip, → knew it/add, space reveal, K I know it, U undo
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, select, textarea') || e.metaKey && e.key !== 'z' || e.altKey) return;
  if (document.querySelector('.sheet-backdrop:not(.closing)')) return;
  const click = (sel) => { const b = view.querySelector(sel); if (b) { e.preventDefault(); b.click(); } };
  if (e.key === 'ArrowRight') click('[data-act="right"]');
  else if (e.key === 'ArrowLeft') click('[data-act="left"]');
  else if (e.key === 'k' || e.key === 'K') click('[data-act="known"]');
  else if (e.key === ' ' || e.key === 'Enter') {
    const card = view.querySelector('.card');
    if (card && card.reveal && !card.classList.contains('revealed')) { e.preventDefault(); card.reveal(); }
  } else if ((e.key === 'u' || e.key === 'U' || (e.key === 'z' && (e.metaKey || e.ctrlKey))) && session.undo) {
    e.preventDefault();
    undo();
  }
});

// ---------- interface language ----------
// The switch shows each language in its own name, so it reads the same in both.
function langSwitch(id) {
  const l = getLang();
  return `<div class="segmented small-seg lang-switch" id="${id}" role="group" aria-label="Language / Språk">
      <button type="button" data-lang="en" lang="en" class="${l === 'en' ? 'on' : ''}" aria-pressed="${l === 'en'}">English</button>
      <button type="button" data-lang="sv" lang="sv" class="${l === 'sv' ? 'on' : ''}" aria-pressed="${l === 'sv'}">Svenska</button>
    </div>`;
}
function wireLangSwitch(root, redraw) {
  root.querySelectorAll('[data-lang]').forEach((b) => b.onclick = () => {
    if (b.dataset.lang === getLang()) return;
    state.settings.lang = b.dataset.lang;
    setLang(b.dataset.lang);
    persist();
    hideUndo(true);
    document.body.classList.remove('has-undo');
    if (redraw) redraw(); else go(tab);
  });
}

async function init() {
  setLang(state.settings.lang);
  try {
    const files = ['data/words.json', 'data/kelly.json', 'data/everyday.json', 'data/phrasal.json', 'data/slang.json'];
    const lists = await Promise.all(files.map((f) => fetch(f).then((r) => r.json()).catch(() => [])));
    const seen = new Set();
    bank = lists.flat().filter((w) => (seen.has(w.id) ? false : seen.add(w.id)));
    ALIASES = await fetch('data/aliases.json').then((r) => r.json()).catch(() => ({}));
  } catch {
    bank = [];
  }
  reindex();
  if (moveAliased(state, ALIASES)) store.save(state);
  loadContext();
  // Count reviews already done today (so the daily limit survives reloads)
  const today = todayStr();
  session.reviewedToday = Object.values(state.progress).filter((c) => c.last === today).length;
  initPages({
    state: () => state, persist, esc, speak, toast, SPEAKER_SVG, today: todayStr,
    currentTab: () => tab,
    transition: (fn, dir) => pageTransition(fn, dir),
    words: () => allWords(), // the dictionary the story words are looked up in
    hasWord: (g) => {
      if (g.id && state.progress[g.id]) return true;
      const own = ownWords().find((w) => w.sv.toLowerCase() === g.l.toLowerCase());
      return !!(own && state.progress[own.id]);
    },
    // add a word from a story: the bank card when the word is in the bank, otherwise your own card
    // with the story's sentence as its example
    addFromStory: ({ lemma, en, id, level, sentence, story }) => {
      const bankWord = id && wordById(id);
      if (bankWord) {
        if (!state.progress[id]) addWord(bankWord);
      } else {
        const nid = 'custom-' + lemma.toLowerCase().replace(/\s+/g, '-').slice(0, 40) + '-' + Date.now().toString(36);
        const w = { id: nid, sv: lemma, en, pos: '', forms: '', level: level || 'B2', source: 'pages',
          examples: sentence ? [{ sv: sentence, en: t('From the story “{s}”', { s: story }) }] : [], t: Date.now() };
        state.custom.push(w);
        reindex();
        addWord(w);
      }
      persist();
      updateChrome();
      return true;
    },
    onRead: () => {},
  });
  // old Moments data (usernames, friends, stories) goes with the account
  sync.onDeleteAccount(() => import('./social.js').then((m) => m.deleteSocialData()));
  go(Object.keys(state.progress).length ? 'review' : 'learn');
  setTimeout(checkBadges, 1500);
  sync.initSync({ getState: syncedState, applyState: applySynced, onStatus: onSyncStatus });
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

init();
