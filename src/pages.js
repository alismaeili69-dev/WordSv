// Pages: short stories to read, on paper-coloured pages, on five shelves from A1 to C1. Bold words can
// be pressed (and held) to see the translation and add the word to your words. Any other word can be
// pressed and held too: it's looked up in the app's dictionary.

import { buildIndex, find, splitCompound, numberWord, withExtra, WORD_RE } from './lexicon.js';
import { levelPill } from './art.js';
import { flyToTab } from './motion.js';
import { t, tp, getLang } from './i18n.js';

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];
const ABOUT = {
  A1: 'Very short stories in simple Swedish: everyday words, short sentences, mostly the present tense.',
  A2: 'Short stories about everyday life, with the past tense and a few longer sentences.',
  B1: 'Stories with feelings, plans and opinions, in relaxed everyday Swedish.',
  B2: 'Longer stories in everyday Swedish, mostly B2 with some C1 words.',
  C1: 'Rich, longer stories with idioms, nuance and a mix of informal and formal Swedish.',
};
const RATE = { A1: 0.8, A2: 0.85, B1: 0.9, B2: 0.92, C1: 0.95 }; // read-aloud speed

let ctx = null;        // functions from app.js
const SHELVES = {};    // level -> stories, loaded the first time a shelf is opened
const loading = {};
let COUNTS = null;     // data/pages/index.json: how many stories each shelf has
let current = null;    // number of the open story, or null for the library
let topic = 'all';
let speaking = false;

export function initPages(c) {
  ctx = c;
  const view = document.getElementById('view');
  view?.addEventListener('scroll', () => notePlace(view), { passive: true });
}

// ---------- where you were: the open story and how far down, also after visiting another tab ----------
const PLACE_KEY = 'wordsv-pages-place';
let place = (() => { try { return JSON.parse(localStorage.getItem(PLACE_KEY)) || {}; } catch { return {}; } })();
let saveTimer = null;
function savePlace(now = false) {
  clearTimeout(saveTimer);
  const save = () => { try { localStorage.setItem(PLACE_KEY, JSON.stringify(place)); } catch { /* private mode */ } };
  if (now) save(); else saveTimer = setTimeout(save, 400);
}
function notePlace(view) {
  if (!ctx || ctx.currentTab() !== 'pages') return;
  const level = shelf();
  if (current != null && view.querySelector('.reader')) place.story = { level, n: current, top: Math.round(view.scrollTop) };
  else if (view.querySelector('.library')) (place.lib || (place.lib = {}))[level] = Math.round(view.scrollTop);
  else return;
  savePlace();
}

function loadShelf(level) {
  if (SHELVES[level]) return Promise.resolve(SHELVES[level]);
  if (!loading[level]) {
    loading[level] = Promise.all([
      fetch(`data/pages/${level}.json`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      COUNTS ? COUNTS : fetch('data/pages/index.json').then((r) => r.json()).catch(() => ({})),
    ]).then(([d, counts]) => { COUNTS = counts; return (SHELVES[level] = d); })
      .catch((e) => { loading[level] = null; throw e; });
  }
  return loading[level];
}

// reading progress lives in settings (so it syncs): read keys are "A1-12", last is per shelf
const progress = () => {
  const s = ctx.state().settings;
  const p = s.pages || (s.pages = { read: {}, last: {}, size: 0 });
  // stories from before the shelves were all B2
  if (Object.keys(p.read || {}).some((k) => /^\d+$/.test(k))) {
    const read = {};
    Object.entries(p.read).forEach(([k, v]) => { read[/^\d+$/.test(k) ? `B2-${k}` : k] = v; });
    p.read = read;
    if (!p.level) p.level = 'B2';
  }
  if (!p.read) p.read = {};
  if (typeof p.last === 'number') p.last = { B2: p.last };
  if (!p.last || typeof p.last !== 'object') p.last = {};
  return p;
};
const key = (level, n) => `${level}-${n}`;
const readIn = (p, level) => Object.keys(p.read).filter((k) => k.startsWith(level + '-')).length;

// the shelf to show: the one used last, else the easiest level the learner has turned on
function shelf() {
  const p = progress();
  if (LEVELS.includes(p.level)) return p.level;
  const on = ctx.state().settings.levels || [];
  return LEVELS.find((l) => on.includes(l)) || 'A1';
}

export async function renderPages(view) {
  loadExtra(); // the rest of the story words, for looking up
  document.body.dataset.tab = 'pages';
  const level = shelf();
  if (!SHELVES[level]) {
    view.innerHTML = `<div class="paper-wrap"><p class="paper-loading">${t('Opening the book…')}</p></div>`;
    try { await loadShelf(level); } catch {
      view.innerHTML = `<div class="paper-wrap"><section class="empty"><h2>${t("Couldn't load the stories")}</h2>
        <p>${t('Check your connection and try again.')}</p><button class="btn primary" id="pagesRetry">${t('Try again')}</button></section></div>`;
      view.querySelector('#pagesRetry').onclick = () => renderPages(view);
      return;
    }
    if (ctx.currentTab() !== 'pages' || shelf() !== level) return;
  }
  // come back to the story you were reading, where you left it
  const open = place.story;
  if (current == null && open && open.level === level && SHELVES[level].some((s) => s.n === open.n)) current = open.n;
  if (current != null && SHELVES[level].find((s) => s.n === current)) {
    renderStory(view, current);
    view.scrollTop = open && open.n === current && open.level === level ? open.top || 0 : 0;
  } else {
    renderLibrary(view);
    view.scrollTop = place.lib?.[level] || 0;
  }
}

export function leavePages() {
  const view = document.getElementById('view');
  if (view) notePlace(view);
  savePlace(true);
  stopReading();
  closePop();
  delete document.body.dataset.tab;
}

async function switchShelf(view, level) {
  const p = progress();
  if (p.level === level && SHELVES[level]) return;
  p.level = level;
  topic = 'all';
  current = null;
  place.story = null;
  savePlace(true);
  ctx.persist();
  if (!SHELVES[level]) {
    view.querySelector('.lib-body')?.classList.add('dim');
    try { await loadShelf(level); } catch { ctx.toast(t("Couldn't load that shelf. Check your connection.")); return; }
    if (ctx.currentTab() !== 'pages' || shelf() !== level) return;
  }
  renderLibrary(view);
}

// ---------- library ----------
function shelfHTML(p, level) {
  // five spines on a shelf, each a little taller than the last
  return `<div class="shelf" role="tablist" aria-label="${t('Level')}">
    ${LEVELS.map((l) => {
      const total = COUNTS?.[l] || 0;
      const done = readIn(p, l);
      return `<button class="spine ${l === level ? 'on' : ''}" role="tab" aria-selected="${l === level}" data-level="${l}" ${total ? '' : 'disabled'}
        aria-label="${t('{l}, {done} of {total} read', { l, done, total })}">
        <b>${l}</b><span>${total ? `${done}/${total}` : t('soon')}</span>
      </button>`;
    }).join('')}
  </div>`;
}

function renderLibrary(view) {
  current = null;
  const { esc } = ctx;
  const p = progress();
  const level = shelf();
  const STORIES = SHELVES[level];
  const topics = [...new Set(STORIES.map((s) => s.topic))];
  const readCount = readIn(p, level);
  const isRead = (s) => p.read[key(level, s.n)];
  const list = STORIES.filter((s) => topic === 'all' || (topic === 'unread' ? !isRead(s) : s.topic === topic));
  const lastN = p.last[level];
  const last = lastN && STORIES.find((s) => s.n === lastN && !isRead(s));
  const next = last || STORIES.find((s) => !isRead(s));
  view.innerHTML = `
    <div class="paper-wrap library">
      <header class="lib-head">
        <h1>${t('Pages')}</h1>
        ${shelfHTML(p, level)}
        <p class="lib-about">${t("{about} Press and hold any word to look it up. The <b class=\"pw demo\">bold words</b> are the story's key words.", { about: esc(t(ABOUT[level])) })}</p>
        <div class="lib-meter" aria-label="${t('{n} of {total} read', { n: readCount, total: STORIES.length })}"><i style="width:${(readCount / STORIES.length) * 100}%"></i></div>
        <p class="lib-count">${t('{n} of {total} {l} stories read', { n: readCount, total: STORIES.length, l: level })}</p>
      </header>
      <div class="lib-body">
      ${next ? `
      <button class="continue" data-open="${next.n}">
        <span class="continue-label">${last ? t('Continue reading') : readCount ? t('Next story') : t('Start here')}</span>
        <span class="continue-title">${esc(next.title)}</span>
        <span class="continue-ctx" lang="en">${esc(next.context)}</span>
      </button>` : ''}
      <div class="chips scroll-chips lib-chips">
        ${['all', 'unread', ...topics].map((tc) => `<button class="chip ${topic === tc ? 'on' : ''}" data-topic="${esc(tc)}">${tc === 'all' ? t('All') : tc === 'unread' ? t('Unread') : esc(tc)}</button>`).join('')}
      </div>
      <ol class="toc">
        ${list.map((s) => `
          <li><button class="toc-item ${isRead(s) ? 'read' : ''}" data-open="${s.n}">
            <span class="toc-n">${s.n}</span>
            <span class="toc-main"><b>${esc(s.title)}</b><span class="toc-ctx" lang="en">${esc(s.context)}</span></span>
            <span class="toc-meta">${isRead(s) ? `<span class="toc-check" aria-label="${t('Read|story')}">✓</span>` : `${s.minutes} min`}</span>
          </button></li>`).join('') || `<li class="toc-empty">${t('Nothing here yet. You have read them all!')}</li>`}
      </ol>
      </div>
    </div>`;
  view.querySelectorAll('[data-level]').forEach((b) => b.onclick = () => switchShelf(view, b.dataset.level));
  view.querySelectorAll('[data-topic]').forEach((b) => b.onclick = () => { topic = b.dataset.topic; renderLibrary(view); });
  view.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => openStory(view, +b.dataset.open, b));
  // keep the chosen spine in view on narrow screens
  view.querySelector('.spine.on')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

function openStory(view, n, from) {
  current = n;
  progress().last[shelf()] = n;
  place.story = { level: shelf(), n, top: 0 };
  savePlace(true);
  ctx.persist();
  // the title travels from the list to the top of the page
  name(from?.querySelector('.toc-main b, .continue-title'));
  ctx.transition(() => { renderStory(view, n); view.scrollTop = 0; name(view.querySelector('.page-title')); }, 'fwd').then(unname);
}

// one element at a time carries the name "story-title" for the page transition
let named = [];
function name(el) { if (el) { el.style.viewTransitionName = 'story-title'; named.push(el); } }
function unname() { named.forEach((el) => { el.style.viewTransitionName = ''; }); named = []; }
const centre = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };

// ---------- reader ----------
const SIZES = [17, 19, 21, 23];

// every plain word sits in its own span so it can be pressed and looked up; bold words stay as they are
export function wrapWords(text, esc = ctx.esc) {
  // initials like "A. Zorn" stay plain
  const marked = text.replace(WORD_RE, (w) => (/^[A-ZÅÄÖ]$/.test(w) ? w : `\u0001${w}\u0002`));
  return esc(marked).replace(/\u0001/g, '<span class="tw">').replace(/\u0002/g, '</span>');
}

function storyHTML(s) {
  const { esc } = ctx;
  return s.paras.map((para) => {
    const html = para.split(/(\*\*.+?\*\*)/).map((part) => {
      if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) {
        const w = part.slice(2, -2);
        return `<b class="pw" data-w="${esc(w.toLowerCase())}" tabindex="0" role="button">${esc(w)}</b>`;
      }
      return wrapWords(part);
    }).join('').replace(/\*([^*]+?)\*/g, '<i>$1</i>'); // notes, letters and signs
    return `<p${para.startsWith('–') ? ' class="line"' : ''}>${html}</p>`;
  }).join('');
}

function renderStory(view, n) {
  const { esc } = ctx;
  const level = shelf();
  const STORIES = SHELVES[level];
  const s = STORIES.find((x) => x.n === n);
  const i = STORIES.indexOf(s);
  const nextStory = STORIES[i + 1];
  const nextShelf = !nextStory && LEVELS[LEVELS.indexOf(level) + 1];
  const p = progress();
  const size = SIZES[p.size || 0] ? p.size || 0 : 0;
  view.innerHTML = `
    <div class="paper-wrap reader" lang="sv" style="--read-size:${SIZES[size]}px">
      <div class="reader-bar">
        <button class="link-btn back-pages" aria-label="${t('Back to all pages')}" lang="${getLang()}">‹ ${t('Pages')}</button>
        <div class="reader-tools">
          <button class="icon-btn paper-btn" data-size="-1" aria-label="${t('Smaller text')}">A−</button>
          <button class="icon-btn paper-btn" data-size="1" aria-label="${t('Larger text')}">A+</button>
          <button class="icon-btn paper-btn listen-story" aria-label="${t('Read the story aloud')}">${ctx.SPEAKER_SVG}</button>
        </div>
      </div>
      <article class="page" lang="sv">
        <p class="page-meta" lang="${getLang()}">${t('{l} story {n}, {topic}, about {m} min', { l: level, n: s.n, topic: esc(s.topic), m: s.minutes })}</p>
        <h1 class="page-title">${esc(s.title)}</h1>
        <p class="page-context" lang="en">${esc(s.context)}</p>
        <div class="page-text">${storyHTML(s)}</div>
        <p class="page-end" aria-hidden="true">❦</p>
        <section class="page-words" lang="${getLang()}">
          <h2>${t('Words in this story')}</h2>
          <ul class="word-list">${Object.values(s.gloss).map((g) => wordRow(g)).join('')}</ul>
          <button class="btn ghost wide add-all">${t('Add all new words')}</button>
        </section>
        <div class="page-actions" lang="${getLang()}">
          ${nextStory ? `<button class="btn primary wide next-story">${t('Next story: {title}', { title: esc(nextStory.title) })}</button>` : nextShelf && COUNTS?.[nextShelf] ? `<button class="btn primary wide next-shelf">${t('On to the {l} shelf', { l: nextShelf })}</button>` : ''}
          <button class="btn ghost wide back-pages">${t('All pages')}</button>
        </div>
      </article>
    </div>`;

  view.querySelectorAll('.back-pages').forEach((b) => b.onclick = () => {
    stopReading();
    current = null;
    place.story = null;
    savePlace(true);
    // back to the list where you left it
    const top = view.querySelector('.page-title');
    const visible = top && top.getBoundingClientRect().bottom > view.getBoundingClientRect().top;
    if (visible) name(top);
    ctx.transition(() => {
      renderLibrary(view); view.scrollTop = place.lib?.[level] || 0;
      // back into the story's line in the list, if that line is on screen
      const row = visible && view.querySelector(`.toc-item[data-open="${n}"] b`);
      const vr = view.getBoundingClientRect(), rr = row && row.getBoundingClientRect();
      if (rr && rr.top > vr.top && rr.bottom < vr.bottom) name(row); else unname();
    }, 'back').then(unname);
  });
  view.querySelectorAll('[data-size]').forEach((b) => b.onclick = () => {
    p.size = Math.max(0, Math.min(SIZES.length - 1, size + +b.dataset.size));
    ctx.persist();
    view.querySelector('.reader').style.setProperty('--read-size', SIZES[p.size] + 'px');
    renderStoryKeepScroll(view, n);
  });
  view.querySelector('.listen-story').onclick = (e) => toggleReading(s, e.currentTarget);
  const next = view.querySelector('.next-story');
  if (next) next.onclick = () => { stopReading(); openStory(view, nextStory.n); };
  const up = view.querySelector('.next-shelf');
  if (up) up.onclick = async () => { stopReading(); current = null; place.story = null; await switchShelf(view, nextShelf); view.scrollTop = 0; };
  view.querySelector('.add-all').onclick = () => {
    const added = Object.values(s.gloss).filter((g) => !ctx.hasWord(g)).map((g) => addGlossWord(s, g, true)).filter(Boolean).length;
    ctx.toast(added ? tp(added, 'Added {n} word to your words', 'Added {n} words to your words') : t('You already have all these words'));
    refreshRows(view, s);
  };
  view.querySelectorAll('.word-list [data-add]').forEach((b) => b.onclick = () => {
    addGlossWord(s, s.gloss[b.dataset.add]);
    refreshRows(view, s);
  });
  view.querySelectorAll('.word-list [data-say]').forEach((b) => b.onclick = () => ctx.speak(b.dataset.say, b));
  wireWords(view, s);
  // mark as read once the end of the story has been on screen (also when scrolled quickly past it)
  const end = view.querySelector('.page-end');
  const checkEnd = () => {
    if (current !== s.n || !end.isConnected) { view.removeEventListener('scroll', checkEnd); return; }
    if (end.getBoundingClientRect().top < view.getBoundingClientRect().bottom - 40) {
      view.removeEventListener('scroll', checkEnd);
      const k = key(level, s.n);
      if (!p.read[k]) { p.read[k] = ctx.today(); ctx.persist(); ctx.onRead(Object.keys(p.read).length); }
    }
  };
  view.addEventListener('scroll', checkEnd, { passive: true });
}

function renderStoryKeepScroll(view, n) {
  const ratio = view.scrollTop / Math.max(1, view.scrollHeight);
  renderStory(view, n);
  view.scrollTop = ratio * view.scrollHeight;
}

function wordRow(g) {
  const { esc } = ctx;
  const has = ctx.hasWord(g);
  return `<li>
    <button class="speak mini" data-say="${esc(g.l)}" aria-label="${t('Listen')}">${ctx.SPEAKER_SVG}</button>
    <span class="wl-sv">${esc(g.l)}</span>
    <span class="wl-en">${esc(g.en)}</span>
    ${has ? `<span class="wl-has" aria-label="${t('In your words')}">✓</span>` : `<button class="mini-add" data-add="${esc(g.f.toLowerCase())}">+ ${t('Add')}</button>`}
  </li>`;
}

function refreshRows(view, s) {
  view.querySelector('.word-list').innerHTML = Object.values(s.gloss).map((g) => wordRow(g)).join('');
  view.querySelectorAll('.word-list [data-add]').forEach((b) => b.onclick = () => { addGlossWord(s, s.gloss[b.dataset.add]); refreshRows(view, s); });
  view.querySelectorAll('.word-list [data-say]').forEach((b) => b.onclick = () => ctx.speak(b.dataset.say, b));
}

// the sentence from the story that contains the word, used as the example on a new card
function sentenceWith(s, form) {
  const mark = `**${form.toLowerCase()}**`;
  for (const para of s.paras) {
    if (!para.toLowerCase().includes(mark)) continue; // the place where the word is bolded
    const parts = para.replace(/^–\s*/, '').split(/(?<=[.!?…])\s+/);
    const hit = parts.find((x) => x.toLowerCase().includes(mark)) || para;
    return hit.replace(/\*/g, '').trim();
  }
  return '';
}

function addGlossWord(s, g, quiet = false) {
  if (!g || ctx.hasWord(g)) return false;
  const ok = ctx.addFromStory({ lemma: g.l, en: g.en, id: g.id, level: g.lv, sentence: sentenceWith(s, g.f), story: s.title });
  if (ok && !quiet) ctx.toast(t('“{w}” added to your words', { w: g.l }));
  return ok;
}

// ---------- the word pop-up ----------
// bold words: a tap or a press and hold. Any other word: press and hold, and it's looked up.
let pop = null;
let popTimer = null;
function closePop() {
  clearTimeout(popTimer);
  if (pop) { pop.remove(); pop = null; }
  document.querySelectorAll('.pw.active, .tw.active').forEach((x) => x.classList.remove('active'));
}

// put the pop-up above the word, or below it if there's no room
function showPop(el, html, cls = '') {
  closePop();
  el.classList.add('active');
  pop = document.createElement('div');
  pop.className = 'word-pop' + (cls ? ' ' + cls : '');
  pop.setAttribute('role', 'dialog');
  pop.innerHTML = `<div class="wp-body">${html}</div>`;
  const reader = el.closest('.paper-wrap');
  reader.appendChild(pop);
  const r = el.getClientRects()[0] || el.getBoundingClientRect(); // a word split over two lines: its first part
  const box = reader.getBoundingClientRect();
  const pw = Math.min(310, box.width - 24);
  pop.style.width = pw + 'px';
  let left = r.left - box.left + r.width / 2 - pw / 2;
  left = Math.max(12, Math.min(box.width - pw - 12, left));
  pop.style.left = left + 'px';
  // the room on screen between the reader's top bar and the tab bar
  const vb = document.getElementById('view')?.getBoundingClientRect() || { top: 0, bottom: innerHeight };
  const barBottom = reader.querySelector('.reader-bar')?.getBoundingClientRect().bottom || vb.top;
  // the tab bar only limits the room when it runs along the bottom (not in the sidebar or the side rail)
  const tb = document.querySelector('.tabbar')?.getBoundingClientRect();
  const tabTop = tb && tb.width > innerWidth / 2 && tb.top > (vb.top + vb.bottom) / 2 ? tb.top : vb.bottom;
  const roomAbove = r.top - 12 - Math.max(vb.top, barBottom) - 8;
  const roomBelow = Math.min(vb.bottom, tabTop) - 8 - (r.bottom + 12);
  let ph = pop.offsetHeight;
  const above = ph <= roomAbove || (ph > roomBelow && roomAbove > roomBelow);
  const room = above ? roomAbove : roomBelow;
  if (ph > room) {
    // too tall for the space: the inside scrolls
    const body = pop.querySelector('.wp-body');
    body.style.maxHeight = Math.max(150, room - (ph - body.offsetHeight)) + 'px';
    ph = pop.offsetHeight;
  }
  pop.style.top = (above ? r.top - box.top - ph - 10 : r.bottom - box.top + 10) + reader.scrollTop + 'px';
  pop.classList.add(above ? 'above' : 'below');
  pop.style.setProperty('--arrow', r.left - box.left + r.width / 2 - left + 'px');
  pop._top = document.getElementById('view')?.scrollTop ?? 0;
  if (navigator.vibrate) navigator.vibrate(8);
  return pop;
}

function openPop(el, s) {
  const { esc } = ctx;
  const g = s.gloss[el.dataset.w];
  if (!g) return;
  const has = ctx.hasWord(g);
  const box = showPop(el, `
    <div class="wp-head">
      <b class="wp-lemma" lang="sv">${esc(g.l)}</b>
      ${levelPill(g.lv)}
      <button class="speak mini" aria-label="${t('Listen')}">${ctx.SPEAKER_SVG}</button>
    </div>
    ${g.f.toLowerCase() !== g.l.toLowerCase() ? `<p class="wp-form">${t('In the text:')} <i lang="sv">${esc(el.textContent)}</i></p>` : ''}
    <p class="wp-en">${esc(g.en)}</p>
    ${has ? `<p class="wp-has">✓ ${t('In your words')}</p>` : `<button class="btn primary wide wp-add">+ ${t('Add to my words')}</button>`}`);
  box.querySelector('.speak').onclick = (e) => ctx.speak(g.l, e.currentTarget);
  const add = box.querySelector('.wp-add');
  if (add) add.onclick = () => {
    if (addGlossWord(s, g)) {
      flyToTab(g.l, centre(add), 'words');
      add.outerHTML = `<p class="wp-has">✓ ${t('Added to your words')}</p>`;
      const row = document.querySelector(`.word-list [data-add="${CSS.escape(g.f.toLowerCase())}"]`);
      if (row) row.outerHTML = `<span class="wl-has" aria-label="${t('In your words')}">✓</span>`;
    }
  };
}

// ---------- looking up any word ----------
// data/dict_extra.json: every other word in the stories (made with tools/build_dict.py)
let EXTRA = null, extraLoading = null;
function loadExtra() {
  if (!extraLoading) {
    extraLoading = fetch('data/dict_extra.json').then((r) => r.json()).then((d) => { EXTRA = d; LEX = null; })
      .catch(() => { extraLoading = null; });
  }
  return extraLoading;
}
let LEX = null, lexSize = -1;
function lexicon() {
  const words = ctx.words();
  if (!LEX || words.length !== lexSize) { LEX = buildIndex(withExtra(words, EXTRA)); lexSize = words.length; }
  return LEX;
}
const shelfLex = {}; // level -> form -> gloss line, from every story on the shelf
function shelfGloss(level) {
  if (!shelfLex[level] && SHELVES[level]) {
    const m = new Map();
    SHELVES[level].forEach((st) => Object.entries(st.gloss).forEach(([f, g]) => { if (!m.has(f)) m.set(f, g); }));
    shelfLex[level] = m;
  }
  return shelfLex[level] || new Map();
}

// the next or previous word, if only a space is between them ("gav upp", "i dag")
function near(el, dir) {
  let n = dir > 0 ? el.nextSibling : el.previousSibling;
  if (n && n.nodeType === 3 && /^[  ]+$/.test(n.textContent)) n = dir > 0 ? n.nextSibling : n.previousSibling;
  return n && n.nodeType === 1 && n.classList.contains('tw') ? n : null;
}

function lookup(el, s) {
  const idx = lexicon();
  const sg = shelfGloss(shelf());
  const word = el.textContent;
  const low = word.toLowerCase();
  const out = [];
  const seen = new Set();
  const fromGloss = (g) => {
    const k = g.id || `${g.l}|${g.en}`;
    if (seen.has(k) || seen.has(`${g.l}|${g.en}`)) return;
    seen.add(k); seen.add(`${g.l}|${g.en}`);
    out.push({ lemma: g.l, en: g.en, id: g.id, level: g.lv, pos: '' });
  };
  const fromBank = (w) => {
    if (seen.has(w.id) || seen.has(`${w.sv}|${w.en}`)) return;
    seen.add(w.id); seen.add(`${w.sv}|${w.en}`);
    out.push({ lemma: w.sv, en: w.en, id: w.id, level: w.level, pos: w.pos || '' });
  };
  // phrases first: particle verbs and fixed expressions around the word
  const p1 = near(el, -1), p2 = p1 && near(p1, -1), n1 = near(el, 1), n2 = n1 && near(n1, 1);
  const join = (...els) => (els.every(Boolean) ? els.map((e) => e.textContent.toLowerCase()).join(' ') : null);
  [join(p2, p1, el), join(p1, el, n1), join(el, n1, n2), join(p1, el), join(el, n1)].filter(Boolean).forEach((ph) => {
    if (s.gloss[ph]) fromGloss(s.gloss[ph]);
    (idx.get(ph) || []).filter((w) => w.sv.includes(' ')).forEach(fromBank);
    if (sg.get(ph)) fromGloss(sg.get(ph));
  });
  // then the word itself: this story's word list, the dictionary, the other stories' word lists
  if (s.gloss[low]) fromGloss(s.gloss[low]);
  (find(idx, word) || []).forEach(fromBank);
  if (sg.get(low)) fromGloss(sg.get(low));
  if (!out.length) { const num = numberWord(word); if (num) out.push({ lemma: num.lemma, en: num.en, id: 'x-num-' + low, level: '', pos: num.pos }); }
  return out.slice(0, 4);
}

// the sentence the word is in, used as the example on a card of your own
function sentenceAround(el) {
  const text = el.closest('p').textContent.replace(/^–\s*/, '');
  const parts = text.split(/(?<=[.!?…])\s+/);
  const w = el.textContent.toLowerCase();
  return (parts.find((x) => x.toLowerCase().split(/[^\p{L}-]+/u).includes(w)) || text).trim();
}

const POS = { 'aux verb': 'verb', 'phrasal verb': 'particle verb', particip: 'participle', conj: 'conjunction' };

function senseHTML(r, i, big) {
  const { esc } = ctx;
  const has = ctx.hasWord({ id: r.id, l: r.lemma });
  const info = r.pos === 'name' || String(r.id).startsWith('x-num-'); // names and numbers: just what it means
  const pos = r.pos ? `<span class="wp-pos">${esc(t(POS[r.pos] || r.pos))}</span>` : '';
  const head = `<div class="wp-head">
      <b class="wp-lemma" lang="sv">${esc(r.lemma)}</b>${pos}
      ${levelPill(r.level)}
      <button class="speak mini" data-say="${esc(r.lemma)}" aria-label="${t('Listen to {w}', { w: esc(r.lemma) })}">${ctx.SPEAKER_SVG}</button>
    </div>`;
  if (big) {
    return `<div class="wp-sense">${head}<p class="wp-en">${esc(r.en)}</p>
      ${info ? '' : has ? `<p class="wp-has">✓ ${t('In your words')}</p>` : `<button class="btn primary wide wp-add" data-i="${i}">+ ${t('Add to my words')}</button>`}</div>`;
  }
  // several meanings: each one compact, with its own small add button
  return `<div class="wp-sense">${head}<div class="wp-line"><p class="wp-en">${esc(r.en)}</p>
    ${info ? '' : has ? `<span class="wp-has">✓ ${t('In your words')}</span>` : `<button class="wp-add-mini" data-i="${i}" aria-label="${t('Add {w} to my words', { w: esc(r.lemma) })}">+ ${t('Add')}</button>`}</div></div>`;
}

async function openLookup(el, s, view) {
  const { esc } = ctx;
  if (!EXTRA) await loadExtra();
  const word = el.textContent;
  let results = lookup(el, s);
  let note = '';
  if (!results.length) {
    // a compound the dictionary doesn't have as one word: show its parts
    const c = splitCompound(lexicon(), word);
    if (c) {
      const pick = (ws) => ws.slice(0, 1).map((w) => ({ lemma: w.sv, en: w.en, id: w.id, level: w.level, pos: w.pos || '' }));
      results = [...pick(c.headWords), ...pick(c.tailWords)];
      note = `<p class="wp-form">${t("Not in the dictionary as one word. It's made of {a} + {b}:", { a: `<i lang="sv">${esc(c.split[0])}</i>`, b: `<i lang="sv">${esc(c.split[1])}</i>` })}</p>`;
    }
  }
  if (!results.length) {
    showPop(el, `<p class="wp-none">${t("{w} isn't in the app's dictionary{name}.", { w: `<b lang="sv">${esc(word)}</b>`, name: /^[A-ZÅÄÖ]/.test(word) ? t(' (it may be a name)') : '' })}</p>`, 'small');
    popTimer = setTimeout(closePop, 2600);
    return;
  }
  const differs = !note && results.every((r) => r.lemma.toLowerCase() !== word.toLowerCase());
  const head = note || (differs ? `<p class="wp-form">${t('In the text:')} <i lang="sv">${esc(word)}</i></p>` : '');
  const big = results.length === 1;
  const box = showPop(el, `${head}<div class="wp-senses">${results.map((r, i) => senseHTML(r, i, big)).join('')}</div>`, big ? '' : 'many');
  box.querySelectorAll('[data-say]').forEach((b) => b.onclick = () => ctx.speak(b.dataset.say, b));
  box.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => {
    const r = results[+b.dataset.i];
    if (ctx.hasWord({ id: r.id, l: r.lemma })) return;
    const ok = ctx.addFromStory({ lemma: r.lemma, en: r.en, id: r.id, level: r.level, sentence: sentenceAround(el), story: s.title });
    if (!ok) return;
    flyToTab(r.lemma, centre(b), 'words');
    ctx.toast(t('“{w}” added to your words', { w: r.lemma }));
    b.outerHTML = b.classList.contains('wp-add-mini') ? `<span class="wp-has">✓ ${t('Added')}</span>` : `<p class="wp-has">✓ ${t('Added to your words')}</p>`;
    if (view.querySelector('.word-list')) refreshRows(view, s);
  });
}

function wireWords(view, s) {
  const text = view.querySelector('.page-text');
  let timer = null, startX = 0, startY = 0, opened = false;
  text.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.pw, .tw');
    if (!el || e.button > 0) return;
    startX = e.clientX; startY = e.clientY; opened = false;
    el.classList.add('pressing');
    const bold = el.classList.contains('pw');
    timer = setTimeout(() => {
      opened = true;
      el.classList.remove('pressing');
      if (bold) openPop(el, s); else openLookup(el, s, view);
    }, bold ? 380 : 450);
  });
  const cancel = () => { clearTimeout(timer); text.querySelectorAll('.pressing').forEach((x) => x.classList.remove('pressing')); };
  text.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) cancel(); });
  text.addEventListener('pointercancel', cancel);
  text.addEventListener('pointerleave', cancel);
  text.addEventListener('pointerup', (e) => {
    const el = e.target.closest('.pw');
    const moved = Math.hypot(e.clientX - startX, e.clientY - startY) > 10;
    cancel();
    if (el && !opened && !moved) openPop(el, s); // a short tap opens a bold word too
  });
  text.addEventListener('contextmenu', (e) => { if (e.target.closest('.pw, .tw')) e.preventDefault(); });
  text.addEventListener('keydown', (e) => {
    const el = e.target.closest('.pw');
    if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openPop(el, s); }
  });
  if (view._popWired) return; // the view stays the same element from story to story
  view._popWired = true;
  view.addEventListener('pointerdown', (e) => { if (pop && !e.target.closest('.word-pop, .pw')) closePop(); }, { capture: true });
  // the popup sits inside the page and moves with the text, so small layout nudges
  // (a toast, the header updating) shouldn't close it; scrolling away does
  view.addEventListener('scroll', () => { if (pop && Math.abs(view.scrollTop - (pop._top ?? view.scrollTop)) > 90) closePop(); }, { passive: true });
}

// ---------- read aloud ----------
function stopReading() {
  if (speaking && 'speechSynthesis' in window) speechSynthesis.cancel();
  speaking = false;
  document.querySelectorAll('.listen-story.talking').forEach((b) => b.classList.remove('talking'));
  document.querySelectorAll('.page-text p.reading').forEach((x) => x.classList.remove('reading'));
}

function toggleReading(s, btn) {
  if (!('speechSynthesis' in window)) { ctx.toast(t('Reading aloud is not available in this browser')); return; }
  if (speaking) { stopReading(); return; }
  speaking = true;
  btn.classList.add('talking');
  const paras = [...document.querySelectorAll('.page-text p')];
  const voice = speechSynthesis.getVoices().find((v) => v.lang && v.lang.toLowerCase().startsWith('sv'));
  let i = 0;
  const next = () => {
    paras.forEach((x) => x.classList.remove('reading'));
    if (!speaking || i >= paras.length) { stopReading(); return; }
    const para = paras[i++];
    para.classList.add('reading');
    const u = new SpeechSynthesisUtterance(para.textContent.replace(/^–\s*/, ''));
    u.lang = 'sv-SE';
    if (voice) u.voice = voice;
    u.rate = RATE[shelf()] || 0.92;
    u.onend = next;
    u.onerror = () => stopReading();
    speechSynthesis.speak(u);
  };
  speechSynthesis.cancel();
  next();
}
