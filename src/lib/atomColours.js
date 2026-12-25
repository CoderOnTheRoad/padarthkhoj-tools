import { ELEMENTS } from '../data/elements.js';

// ─────────────────────────────────────────────────────────────────────────────
// User atom colours and colour templates.
//
// Custom colours are written straight into the shared ELEMENTS table, so every
// viewer, atom list and legend in the app picks them up. The original palette
// is kept in DEFAULT_COLOURS for resets. Active colours persist in the browser
// (localStorage); templates can also be exported/imported as small JSON files,
// which works on GitHub Pages because nothing leaves the browser.
// ─────────────────────────────────────────────────────────────────────────────

export const TEMPLATE_FORMAT = 'padarthkhoj-atom-colours';
export const COLOUR_EVENT = 'pk-atom-colours-change';
const ACTIVE_KEY = 'pk-atom-colours';
const TEMPLATES_KEY = 'pk-atom-colour-templates';

export const DEFAULT_COLOURS = Object.freeze(Object.fromEntries(
  Object.entries(ELEMENTS).map(([symbol, data]) => [symbol, data.color])));

const overrides = {};

const storage = {
  read(key, fallback) {
    try { const raw = globalThis.localStorage?.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
  },
  write(key, value) {
    try { globalThis.localStorage?.setItem(key, JSON.stringify(value)); } catch { /* storage optional */ }
  },
};

/** Normalise '#abc', 'abc', '#AABBCC' → '#aabbcc'; anything else → null. */
export function normaliseHex(value) {
  if (typeof value !== 'string') return null;
  let hex = value.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(hex)) hex = hex.split('').map(ch => ch + ch).join('');
  return /^[0-9a-f]{6}$/.test(hex) ? `#${hex}` : null;
}

const notify = () => {
  storage.write(ACTIVE_KEY, overrides);
  globalThis.dispatchEvent?.(new CustomEvent(COLOUR_EVENT, { detail: { ...overrides } }));
};

function setRaw(symbol, hex) {
  if (!ELEMENTS[symbol]) return false;
  if (!hex || hex === DEFAULT_COLOURS[symbol]) { delete overrides[symbol]; ELEMENTS[symbol].color = DEFAULT_COLOURS[symbol]; }
  else { overrides[symbol] = hex; ELEMENTS[symbol].color = hex; }
  return true;
}

export const atomColour = symbol => ELEMENTS[symbol]?.color || '#aaaaaa';
export const isCustomColour = symbol => Object.hasOwn(overrides, symbol);
export const customColours = () => ({ ...overrides });

export function setAtomColour(symbol, value, { silent = false } = {}) {
  const hex = normaliseHex(value);
  if (!hex || !setRaw(symbol, hex)) return false;
  if (!silent) notify();
  return true;
}

export function resetAtomColour(symbol) {
  if (!setRaw(symbol, null)) return;
  notify();
}

export function resetAllColours() {
  Object.keys(overrides).forEach(symbol => setRaw(symbol, null));
  notify();
}

/** Parse and validate a template (object or JSON text). Throws a readable error. */
export function parseTemplate(input) {
  let data = input;
  if (typeof input === 'string') {
    try { data = JSON.parse(input); } catch { throw new Error('This file is not valid JSON.'); }
  }
  const source = data?.colours || data?.colors;
  if (!source || typeof source !== 'object') throw new Error('No "colours" table found in this template.');
  const colours = {}, skipped = [];
  for (const [symbol, value] of Object.entries(source)) {
    const hex = normaliseHex(value);
    if (ELEMENTS[symbol] && hex) colours[symbol] = hex; else skipped.push(symbol);
  }
  if (!Object.keys(colours).length) throw new Error('The template has no valid element colours.');
  const name = String(data.name || 'Imported template').slice(0, 60);
  return { name, colours, skipped };
}

/** Apply a template: its colours replace the current custom colours. */
export function applyTemplate(template) {
  const { colours } = parseTemplate(template);
  Object.keys(overrides).forEach(symbol => setRaw(symbol, null));
  Object.entries(colours).forEach(([symbol, hex]) => setRaw(symbol, hex));
  notify();
  return colours;
}

/** Template object for the current colours. `elements` adds the colours of
 *  those elements too (e.g. the open structure), so the file is complete. */
export function buildTemplate(name, elements = []) {
  const colours = { ...overrides };
  elements.forEach(symbol => { if (ELEMENTS[symbol] && !colours[symbol]) colours[symbol] = ELEMENTS[symbol].color; });
  return { format: TEMPLATE_FORMAT, version: 1, name: String(name || 'My colours').slice(0, 60), created: new Date().toISOString(), colours };
}

export const listTemplates = () => storage.read(TEMPLATES_KEY, {});

export function saveTemplate(name, elements = []) {
  const clean = String(name || '').trim().slice(0, 60);
  if (!clean) throw new Error('Give the template a name first.');
  const all = listTemplates();
  all[clean] = buildTemplate(clean, elements);
  storage.write(TEMPLATES_KEY, all);
  return all[clean];
}

export function storeTemplate(template) {
  const parsed = parseTemplate(template), all = listTemplates();
  all[parsed.name] = { format: TEMPLATE_FORMAT, version: 1, name: parsed.name, colours: parsed.colours };
  storage.write(TEMPLATES_KEY, all);
  return parsed;
}

export function deleteTemplate(name) {
  const all = listTemplates();
  delete all[name];
  storage.write(TEMPLATES_KEY, all);
}

export function downloadTemplate(template) {
  const blob = new Blob([JSON.stringify(template, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  const slug = template.name.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'atom_colours';
  link.href = url; link.download = `${slug}.atomcolours.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// Restore the colours the user had last time, before any page renders.
Object.entries(storage.read(ACTIVE_KEY, {})).forEach(([symbol, value]) => {
  const hex = normaliseHex(value);
  if (hex) setRaw(symbol, hex);
});
