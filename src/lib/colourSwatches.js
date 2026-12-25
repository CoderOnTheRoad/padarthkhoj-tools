// Every colour picker in the app (<input type="color">) opens a small panel of
// the shared palettes first; "Custom colour…" still opens the browser's full
// picker. Choosing a swatch fires the input's normal input/change events, so
// each tool reacts exactly as if the colour had been picked by hand.

import { FIGURE_PALETTES, PALETTE_NAMES } from './figurePalettes.js';

let panel = null, target = null;

function close() {
  panel?.remove(); panel = null; target = null;
  document.removeEventListener('pointerdown', onOutside, true);
  document.removeEventListener('keydown', onKey, true);
}
function onOutside(event) { if (panel && !panel.contains(event.target) && event.target !== target) close(); }
function onKey(event) { if (event.key === 'Escape') { event.stopPropagation(); close(); } }

function choose(input, hex) {
  input.value = hex;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function openCustom(input) {
  input.dataset.pkNative = '1';
  try { if (input.showPicker) input.showPicker(); else input.click(); }
  catch { input.click(); }
  setTimeout(() => { delete input.dataset.pkNative; }, 400);
}

function open(input) {
  close();
  target = input;
  const current = (input.value || '').toUpperCase();
  panel = document.createElement('div');
  panel.className = 'pk-swatch-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Choose a colour');
  panel.innerHTML = `
    ${PALETTE_NAMES.map(name => `
      <div class="pk-swatch-row">
        <span class="pk-swatch-name">${FIGURE_PALETTES[name].label}</span>
        <div class="pk-swatch-set">${FIGURE_PALETTES[name].colours.map(hex => `<button type="button" class="pk-swatch${hex.toUpperCase() === current ? ' current' : ''}" style="background:${hex}" data-hex="${hex}" title="${hex}" aria-label="${hex}"></button>`).join('')}</div>
      </div>`).join('')}
    <div class="pk-swatch-foot">
      <span class="pk-swatch-now"><i style="background:${input.value}"></i>${current}</span>
      <button type="button" class="pk-swatch-custom">Custom colour…</button>
    </div>`;
  document.body.appendChild(panel);

  const rect = input.getBoundingClientRect(), w = panel.offsetWidth, h = panel.offsetHeight;
  let left = rect.left, top = rect.bottom + 6;
  if (left + w > innerWidth - 8) left = Math.max(8, innerWidth - w - 8);
  if (top + h > innerHeight - 8) top = Math.max(8, rect.top - h - 6);
  panel.style.left = `${left}px`; panel.style.top = `${top}px`;

  panel.addEventListener('click', event => {
    const swatch = event.target.closest('[data-hex]');
    if (swatch) { choose(input, swatch.dataset.hex); close(); return; }
    if (event.target.closest('.pk-swatch-custom')) { const field = input; close(); openCustom(field); }
  });
  setTimeout(() => {
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
  });
  panel.querySelector('.pk-swatch.current, .pk-swatch')?.focus({ preventScroll: true });
}

export function installColourSwatches(root = document) {
  root.addEventListener('click', event => {
    const input = event.target.closest?.('input[type="color"]');
    if (!input || input.disabled || input.dataset.pkNative === '1' || input.dataset.noSwatches !== undefined) return;
    event.preventDefault(); // keep the browser picker closed; show the palettes first
    if (target === input) close(); else open(input);
  }, true);
}
