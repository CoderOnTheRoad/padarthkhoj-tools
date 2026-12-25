// Element key for the Figure Maker: a ball (the "Atom" building block) and its symbol per element,
// grouped as ordinary objects so every part can be changed. Colours follow the structure tools.
import { newObject } from './figureModel.js';
import { newScience } from './figureShapes.js';
import { atomColour } from './atomColours.js';
import { ELEMENTS } from '../data/elements.js';

/** "Fe, n c  Xx" → ['Fe', 'N', 'C'] (known elements only, in order, no repeats). */
export function parseElementList(text) {
  const out = [];
  for (const raw of String(text || '').split(/[\s,;/]+/)) {
    const t = raw.trim(); if (!t) continue;
    const sym = t[0].toUpperCase() + t.slice(1).toLowerCase();
    if (ELEMENTS[sym] && !out.includes(sym)) out.push(sym);
  }
  return out;
}

/**
 * Objects for a key at (x, y) cm (top-left): one group of atom + text pairs.
 * opts: { layout: 'row' | 'column', ball (cm), size (pt), gap (cm), colourOf(el) }.
 */
export function elementKeyObjects(elements, { x = 1, y = 1, layout = 'row', ball = 0.5, size = 9, gap = 0.3, colourOf = atomColour } = {}) {
  const children = [], textW = el => el.length * size * 0.0215 + 0.1;   // ~cm per pt per letter (bold sans)
  let cx = x, cy = y;
  elements.forEach(el => {
    const atom = newScience('atom', +cx.toFixed(3), +cy.toFixed(3), { colour: colourOf(el), label: '', shade: true });
    Object.assign(atom, { w: ball, h: ball, name: `${el} ball` });
    const text = newObject('text', { x: +(cx + ball + 0.12).toFixed(3), y: +(cy + ball / 2 - size * 0.0176).toFixed(3), text: el, size, bold: true, name: `${el} symbol` });
    children.push(atom, text);
    if (layout === 'column') cy += ball + gap; else cx += ball + 0.12 + textW(el) + gap;
  });
  return children.length ? [newObject('group', { name: 'Element key', children })] : [];
}
