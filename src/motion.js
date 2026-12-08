// Small motion helpers shared by the app and the Moments screens.

export const reducedMotion = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

// Slide the page in the direction of travel. Uses the View Transitions API when the browser has it
// (old page slides out while the new one slides in), otherwise just slides the new page in.
// Returns a promise that settles when the animation is over.
export function pageTransition(update, dir) {
  const root = document.documentElement;
  if (reducedMotion()) { update(); return Promise.resolve(); }
  root.dataset.dir = dir;
  if (document.startViewTransition) {
    try {
      const vt = document.startViewTransition(update);
      vt.finished.finally(() => { if (root.dataset.dir === dir) delete root.dataset.dir; });
      return vt.finished.catch(() => {});
    } catch { /* fall through */ }
  }
  update();
  const v = document.getElementById('view');
  v.classList.remove('page-in');
  void v.offsetWidth; // restart the animation
  v.classList.add('page-in');
  clearTimeout(pageTransition.t);
  pageTransition.t = setTimeout(() => { v.classList.remove('page-in'); delete root.dataset.dir; }, 450);
  return new Promise((r) => setTimeout(r, 450));
}

// A change inside the page (a card turning over): the named parts glide to their new place and size.
// `kind` picks the names in CSS (html[data-vt="reveal"] ...).
export function morph(update, kind) {
  const root = document.documentElement;
  if (reducedMotion() || !document.startViewTransition || root.dataset.dir || root.dataset.vt) { update(); return; }
  root.dataset.vt = kind;
  try {
    const vt = document.startViewTransition(update);
    vt.finished.finally(() => { if (root.dataset.vt === kind) delete root.dataset.vt; });
  } catch { delete root.dataset.vt; update(); }
}

// A word that was just added flies down to the tab it went to, and the tab gives a little hop.
export function flyToTab(text, from, tabName) {
  const btn = document.querySelector(`.tabbar [data-tab="${tabName}"]`);
  if (!btn) return;
  const hop = () => { btn.classList.remove('hop'); void btn.offsetWidth; btn.classList.add('hop'); };
  const target = btn.querySelector('svg') || btn;
  const b = target.getBoundingClientRect();
  if (reducedMotion() || !from || !b.width || !Element.prototype.animate) { hop(); return; }
  const chip = document.createElement('div');
  chip.className = 'fly-chip';
  chip.textContent = text;
  chip.setAttribute('aria-hidden', 'true');
  document.body.appendChild(chip);
  const w = chip.offsetWidth, h = chip.offsetHeight;
  const x0 = from.x - w / 2, y0 = from.y - h / 2;
  const dx = b.left + b.width / 2 - from.x, dy = b.top + b.height / 2 - from.y;
  chip.style.left = x0 + 'px';
  chip.style.top = y0 + 'px';
  // a gentle arc: up a little first, then down into the tab
  chip.animate([
    { transform: 'translate(0, 0) scale(.6)', opacity: 0 },
    { transform: 'translate(0, -10px) scale(1)', opacity: 1, offset: 0.18 },
    { transform: `translate(${dx * 0.55}px, ${dy * 0.35 - 40}px) scale(.85)`, opacity: 1, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) scale(.25)`, opacity: 0.3 },
  ], { duration: 720, easing: 'cubic-bezier(.45, 0, .35, 1)' }).finished
    .then(() => { chip.remove(); hop(); }, () => chip.remove());
}

// Numbers that count up when a page opens (streak, words, ...). Keeps any text around the number.
export function countUp(root, ms = 700) {
  if (reducedMotion()) return;
  root.querySelectorAll('[data-count]').forEach((el) => {
    const to = Number(el.dataset.count);
    if (!Number.isFinite(to) || to <= 0) return;
    const node = [...el.childNodes].find((n) => n.nodeType === 3 && /\d/.test(n.textContent));
    if (!node) return;
    const tpl = node.textContent;
    const t0 = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - t0) / ms);
      const v = Math.round(to * (1 - Math.pow(1 - p, 3)));
      node.textContent = tpl.replace(/\d+/, v);
      if (p < 1 && el.isConnected) requestAnimationFrame(step);
    };
    node.textContent = tpl.replace(/\d+/, 0);
    requestAnimationFrame(step);
  });
}

// Play an element's closing animation (CSS `.closing`), then remove it.
export function closeOverlay(el, ms = 260) {
  if (!el || !el.isConnected) return;
  if (reducedMotion()) { el.remove(); return; }
  el.classList.add('closing');
  el.style.pointerEvents = 'none';
  setTimeout(() => el.remove(), ms);
}

// Fade out a toast-like element, then remove it.
export function fadeAway(el, ms = 300) {
  if (!el || !el.isConnected) return;
  el.classList.add('out');
  setTimeout(() => el.remove(), reducedMotion() ? 0 : ms);
}

export const SPEAKER_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
