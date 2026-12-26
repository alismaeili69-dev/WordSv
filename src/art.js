// Small pictures and marks drawn in the app's own colours (inline SVG and markup, no image files).
import { t } from './i18n.js';

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];

// Level mark: five bars that grow from A1 to C1, like the book spines on the Pages shelf.
export function levelBars(level) {
  const k = LEVELS.indexOf(level);
  if (k < 0) return '';
  return `<i class="lv-bars" aria-hidden="true">${LEVELS.map((_, i) => `<i${i <= k ? ' class="on"' : ''}></i>`).join('')}</i>`;
}

export function levelPill(level, extra = '') {
  if (!level) return '';
  const safe = LEVELS.includes(level) ? level : String(level).replace(/[<>&"]/g, '');
  return `<span class="pill level ${extra}" title="${t('Level {l}', { l: safe })}">${levelBars(level)}${safe}</span>`;
}

// Where a word is in the review schedule: one dot per step, the current one bigger.
export function stageMeter(stage, total) {
  const dots = Array.from({ length: total }, (_, i) => `<i${i < stage ? ' class="done"' : i === stage ? ' class="now"' : ''}></i>`).join('');
  return `<span class="pill stage" role="img" aria-label="${t('Step {n} of {total}', { n: stage + 1, total })}"><i class="stage-dots" aria-hidden="true">${dots}</i>${stage + 1}/${total}</span>`;
}

// Scenes for empty and finished screens: the west-coast archipelago, and a shelf of books.
//   'done'    a red cottage on a granite island, flag up, sun high: nothing left to review
//   'welcome' a small boat setting out, sun just rising: no words yet
//   'books'   five books growing from A1 to C1: every word here is added
export function scene(kind) {
  if (kind === 'books') return books();
  const welcome = kind === 'welcome';
  const sun = welcome
    ? '<circle class="a-sun" cx="160" cy="101" r="16"/>'
    : '<g class="a-sun-g"><circle class="a-sun" cx="150" cy="50" r="14"/><g class="a-rays">' +
      Array.from({ length: 8 }, (_, i) => `<rect x="148.5" y="26" width="3" height="6" rx="1.5" transform="rotate(${i * 45} 150 50)"/>`).join('') + '</g></g>';
  const cottage = welcome ? '' : `
      <g class="a-house">
        <path class="a-roof" d="M82 79 99 66 116 79z"/>
        <rect class="a-wall" x="86" y="78" width="26" height="20"/>
        <rect class="a-trim" x="86" y="78" width="2" height="20"/><rect class="a-trim" x="110" y="78" width="2" height="20"/>
        <rect class="a-trim" x="92" y="83" width="7" height="7" rx="1"/><rect class="a-door" x="102" y="85" width="6" height="13" rx="1"/>
      </g>
      <g class="a-flag"><rect class="a-pole" x="127" y="66" width="1.6" height="32"/>
        <rect class="a-flag-b" x="128.6" y="66" width="13" height="8.5"/><rect class="a-flag-y" x="132.2" y="66" width="2.4" height="8.5"/><rect class="a-flag-y" x="128.6" y="69.1" width="13" height="2.3"/></g>`;
  const boat = welcome ? `
      <g class="a-boat"><path class="a-sail" d="M126 101V72l17 26z"/><path class="a-sail b" d="M124 101V80l-11 18z"/>
        <path class="a-hull" d="M108 102h40l-6 7h-28z"/></g>` : '';
  return `
    <svg class="art" viewBox="0 0 240 150" role="img" aria-hidden="true">
      <defs><clipPath id="art-${kind}"><circle cx="120" cy="78" r="70"/></clipPath></defs>
      <g clip-path="url(#art-${kind})">
        <rect class="a-sky" x="40" y="0" width="160" height="160"/>
        ${sun}
        <path class="a-rock far" d="M40 104c18-9 30-12 44-10l16 10z"/>
        <path class="a-rock" d="${welcome ? 'M44 106c10-10 22-13 34-8 6-5 14-5 20 4z' : 'M62 106c8-12 20-18 34-18 14 0 26 6 40 18z'}"/>
        ${cottage}
        <rect class="a-sea" x="40" y="104" width="160" height="60"/>
        <g class="a-waves"><path d="M30 118q10-4 20 0t20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0"/><path d="M40 132q10-4 20 0t20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0"/></g>
        ${boat}
      </g>
    </svg>`;
}

function books() {
  const spines = LEVELS.map((l, i) => {
    const h = 46 + i * 9, x = 64 + i * 23;
    return `<g class="a-book b${i}"><rect x="${x}" y="${118 - h}" width="20" height="${h}" rx="3"/>
      <rect class="a-band" x="${x + 4}" y="${126 - h}" width="12" height="2" rx="1"/><rect class="a-band" x="${x + 4}" y="${131 - h}" width="12" height="2" rx="1"/>
      <text x="${x + 10}" y="112" text-anchor="middle">${l}</text></g>`;
  }).join('');
  return `
    <svg class="art" viewBox="0 0 240 150" role="img" aria-hidden="true">
      <circle class="a-sky" cx="120" cy="78" r="70"/>
      ${spines}
      <rect class="a-shelf" x="54" y="118" width="132" height="6" rx="2"/>
    </svg>`;
}
