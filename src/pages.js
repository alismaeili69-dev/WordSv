// Pages: short stories to read, on paper-coloured pages. Bold words can be pressed (and held) to see
// the translation and add the word to your words.

let ctx = null;        // functions from app.js
let STORIES = null;    // data/pages.json, loaded the first time the tab opens
let loading = null;
let current = null;    // number of the open story, or null for the library
let topic = 'all';
let speaking = false;

export function initPages(c) { ctx = c; }

function load() {
  if (STORIES) return Promise.resolve(STORIES);
  if (!loading) {
    loading = fetch('data/pages.json').then((r) => r.json()).then((d) => (STORIES = d))
      .catch((e) => { loading = null; throw e; });
  }
  return loading;
}

const progress = () => {
  const s = ctx.state().settings;
  return s.pages || (s.pages = { read: {}, last: null, size: 0 });
};

export async function renderPages(view) {
  document.body.dataset.tab = 'pages';
  if (!STORIES) {
    view.innerHTML = '<div class="paper-wrap"><p class="paper-loading">Opening the book…</p></div>';
    try { await load(); } catch {
      view.innerHTML = `<div class="paper-wrap"><section class="empty"><h2>Couldn't load the stories</h2>
        <p>Check your connection and try again.</p><button class="btn primary" id="pagesRetry">Try again</button></section></div>`;
      view.querySelector('#pagesRetry').onclick = () => renderPages(view);
      return;
    }
    if (ctx.currentTab() !== 'pages') return;
  }
  if (current != null && STORIES.find((s) => s.n === current)) renderStory(view, current);
  else renderLibrary(view);
}

export function leavePages() {
  stopReading();
  closePop();
  delete document.body.dataset.tab;
}

// ---------- library ----------
function renderLibrary(view) {
  current = null;
  const { esc } = ctx;
  const p = progress();
  const topics = [...new Set(STORIES.map((s) => s.topic))];
  const readCount = Object.keys(p.read).length;
  const list = STORIES.filter((s) => topic === 'all' || (topic === 'unread' ? !p.read[s.n] : s.topic === topic));
  const last = p.last && STORIES.find((s) => s.n === p.last && !p.read[s.n]);
  const next = last || STORIES.find((s) => !p.read[s.n]);
  view.innerHTML = `
    <div class="paper-wrap library">
      <header class="lib-head">
        <h1>Pages</h1>
        <p>${STORIES.length} short stories in everyday Swedish, mostly B2 with some C1 words. Press and hold a <b class="pw demo">bold word</b> to see what it means.</p>
        <div class="lib-meter" aria-label="${readCount} of ${STORIES.length} read"><i style="width:${(readCount / STORIES.length) * 100}%"></i></div>
        <p class="lib-count">${readCount} of ${STORIES.length} read</p>
      </header>
      ${next ? `
      <button class="continue" data-open="${next.n}">
        <span class="continue-label">${last ? 'Continue reading' : readCount ? 'Next story' : 'Start here'}</span>
        <span class="continue-title">${esc(next.title)}</span>
        <span class="continue-ctx">${esc(next.context)}</span>
      </button>` : ''}
      <div class="chips scroll-chips lib-chips">
        ${['all', 'unread', ...topics].map((t) => `<button class="chip ${topic === t ? 'on' : ''}" data-topic="${esc(t)}">${t === 'all' ? 'All' : t === 'unread' ? 'Unread' : esc(t)}</button>`).join('')}
      </div>
      <ol class="toc">
        ${list.map((s) => `
          <li><button class="toc-item ${p.read[s.n] ? 'read' : ''}" data-open="${s.n}">
            <span class="toc-n">${s.n}</span>
            <span class="toc-main"><b>${esc(s.title)}</b><span class="toc-ctx">${esc(s.context)}</span></span>
            <span class="toc-meta">${p.read[s.n] ? '<span class="toc-check" aria-label="Read">✓</span>' : `${s.minutes} min`}</span>
          </button></li>`).join('') || '<li class="toc-empty">Nothing here yet. You have read them all!</li>'}
      </ol>
    </div>`;
  view.querySelectorAll('[data-topic]').forEach((b) => b.onclick = () => { topic = b.dataset.topic; renderLibrary(view); });
  view.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => openStory(view, +b.dataset.open));
}

function openStory(view, n) {
  current = n;
  progress().last = n;
  ctx.persist();
  ctx.transition(() => { renderStory(view, n); view.scrollTop = 0; }, 'fwd');
}

// ---------- reader ----------
const SIZES = [17, 19, 21, 23];

function storyHTML(s) {
  const { esc } = ctx;
  return s.paras.map((para) => {
    const html = esc(para).replace(/\*\*(.+?)\*\*/g, (_, w) => `<b class="pw" data-w="${w.toLowerCase()}" tabindex="0" role="button">${w}</b>`)
      .replace(/\*([^*]+?)\*/g, '<i>$1</i>'); // notes, letters and signs
    return `<p${para.startsWith('–') ? ' class="line"' : ''}>${html}</p>`;
  }).join('');
}

function renderStory(view, n) {
  const { esc } = ctx;
  const s = STORIES.find((x) => x.n === n);
  const i = STORIES.indexOf(s);
  const nextStory = STORIES[i + 1];
  const p = progress();
  const size = SIZES[p.size || 0] ? p.size || 0 : 0;
  view.innerHTML = `
    <div class="paper-wrap reader" lang="sv" style="--read-size:${SIZES[size]}px">
      <div class="reader-bar">
        <button class="link-btn back-pages" aria-label="Back to all pages">‹ Pages</button>
        <div class="reader-tools">
          <button class="icon-btn paper-btn" data-size="-1" aria-label="Smaller text">A−</button>
          <button class="icon-btn paper-btn" data-size="1" aria-label="Larger text">A+</button>
          <button class="icon-btn paper-btn listen-story" aria-label="Read the story aloud">${ctx.SPEAKER_SVG}</button>
        </div>
      </div>
      <article class="page">
        <p class="page-meta">Story ${s.n}, ${esc(s.topic)}, about ${s.minutes} min</p>
        <h1 class="page-title">${esc(s.title)}</h1>
        <p class="page-context" lang="en">${esc(s.context)}</p>
        <div class="page-text">${storyHTML(s)}</div>
        <p class="page-end" aria-hidden="true">❦</p>
        <section class="page-words" lang="en">
          <h2>Words in this story</h2>
          <ul class="word-list">${Object.values(s.gloss).map((g) => wordRow(g)).join('')}</ul>
          <button class="btn ghost wide add-all">Add all new words</button>
        </section>
        <div class="page-actions" lang="en">
          ${nextStory ? `<button class="btn primary wide next-story">Next story: ${esc(nextStory.title)}</button>` : ''}
          <button class="btn ghost wide back-pages">All pages</button>
        </div>
      </article>
    </div>`;

  view.querySelectorAll('.back-pages').forEach((b) => b.onclick = () => {
    stopReading();
    current = null;
    ctx.transition(() => { renderLibrary(view); view.scrollTop = 0; }, 'back');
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
  view.querySelector('.add-all').onclick = () => {
    const added = Object.values(s.gloss).filter((g) => !ctx.hasWord(g)).map((g) => addGlossWord(s, g, true)).filter(Boolean).length;
    ctx.toast(added ? `Added ${added} words to your words` : 'You already have all these words');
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
      if (!p.read[s.n]) { p.read[s.n] = ctx.today(); ctx.persist(); ctx.onRead(Object.keys(p.read).length); }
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
    <button class="speak mini" data-say="${esc(g.l)}" aria-label="Listen">${ctx.SPEAKER_SVG}</button>
    <span class="wl-sv">${esc(g.l)}</span>
    <span class="wl-en">${esc(g.en)}</span>
    ${has ? '<span class="wl-has" aria-label="In your words">✓</span>' : `<button class="mini-add" data-add="${esc(g.f.toLowerCase())}">+ Add</button>`}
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
  if (ok && !quiet) ctx.toast(`“${g.l}” added to your words`);
  return ok;
}

// ---------- the word pop-up: press and hold (a tap works too) ----------
let pop = null;
function closePop() {
  if (pop) { pop.remove(); pop = null; }
  document.querySelectorAll('.pw.active').forEach((x) => x.classList.remove('active'));
}

function openPop(el, s) {
  closePop();
  const { esc } = ctx;
  const g = s.gloss[el.dataset.w];
  if (!g) return;
  el.classList.add('active');
  const has = ctx.hasWord(g);
  pop = document.createElement('div');
  pop.className = 'word-pop';
  pop.setAttribute('role', 'dialog');
  pop.innerHTML = `
    <div class="wp-head">
      <b class="wp-lemma" lang="sv">${esc(g.l)}</b>
      ${g.lv ? `<span class="pill level">${esc(g.lv)}</span>` : ''}
      <button class="speak mini" aria-label="Listen">${ctx.SPEAKER_SVG}</button>
    </div>
    ${g.f.toLowerCase() !== g.l.toLowerCase() ? `<p class="wp-form">In the text: <i lang="sv">${esc(el.textContent)}</i></p>` : ''}
    <p class="wp-en">${esc(g.en)}</p>
    ${has ? '<p class="wp-has">✓ In your words</p>' : '<button class="btn primary wide wp-add">+ Add to my words</button>'}`;
  const reader = el.closest('.paper-wrap');
  reader.appendChild(pop);
  // place it above the word, or below if there's no room
  const r = el.getBoundingClientRect();
  const box = reader.getBoundingClientRect();
  const pw = Math.min(300, box.width - 24);
  pop.style.width = pw + 'px';
  let left = r.left - box.left + r.width / 2 - pw / 2;
  left = Math.max(12, Math.min(box.width - pw - 12, left));
  pop.style.left = left + 'px';
  const ph = pop.offsetHeight;
  const above = r.top - ph - 12 > 70;
  pop.style.top = (above ? r.top - box.top - ph - 10 : r.bottom - box.top + 10) + reader.scrollTop + 'px';
  pop.classList.add(above ? 'above' : 'below');
  pop.style.setProperty('--arrow', r.left - box.left + r.width / 2 - left + 'px');
  pop.querySelector('.speak').onclick = (e) => ctx.speak(g.l, e.currentTarget);
  const add = pop.querySelector('.wp-add');
  if (add) add.onclick = () => {
    if (addGlossWord(s, g)) {
      add.outerHTML = '<p class="wp-has">✓ Added to your words</p>';
      const row = document.querySelector(`.word-list [data-add="${CSS.escape(g.f.toLowerCase())}"]`);
      if (row) row.outerHTML = '<span class="wl-has" aria-label="In your words">✓</span>';
    }
  };
  pop._top = document.getElementById('view')?.scrollTop ?? 0;
  if (navigator.vibrate) navigator.vibrate(8);
}

function wireWords(view, s) {
  const text = view.querySelector('.page-text');
  let timer = null, startX = 0, startY = 0, opened = false;
  text.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.pw');
    if (!el) return;
    startX = e.clientX; startY = e.clientY; opened = false;
    el.classList.add('pressing');
    timer = setTimeout(() => { opened = true; el.classList.remove('pressing'); openPop(el, s); }, 380);
  });
  const cancel = () => { clearTimeout(timer); text.querySelectorAll('.pressing').forEach((x) => x.classList.remove('pressing')); };
  text.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) cancel(); });
  text.addEventListener('pointercancel', cancel);
  text.addEventListener('pointerup', (e) => {
    const el = e.target.closest('.pw');
    const moved = Math.hypot(e.clientX - startX, e.clientY - startY) > 10;
    cancel();
    if (el && !opened && !moved) openPop(el, s); // a short tap opens it too
  });
  text.addEventListener('contextmenu', (e) => { if (e.target.closest('.pw')) e.preventDefault(); });
  text.addEventListener('keydown', (e) => {
    const el = e.target.closest('.pw');
    if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openPop(el, s); }
  });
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
  if (!('speechSynthesis' in window)) { ctx.toast('Reading aloud is not available in this browser'); return; }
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
    u.rate = 0.92;
    u.onend = next;
    u.onerror = () => stopReading();
    speechSynthesis.speak(u);
  };
  speechSynthesis.cancel();
  next();
}
