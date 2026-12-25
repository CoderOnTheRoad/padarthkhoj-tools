// ✦ Assistant — what the Figure Maker tool lets the assistant change (spec) and how it is applied (apply).
import { LETTER_STYLES, PAGE_PRESETS as FIG_PAGES, PANEL_LAYOUTS, applyLayout, newObject } from '../../figureModel.js';
import { SHAPES, SHAPE_CATS, newScience } from '../../figureShapes.js';
import { elementKeyObjects, parseElementList } from '../../figureElementKey.js';
import { opt, num, yes, finish } from './common.js';

/** The building blocks as choices: their name without the bracketed note or symbols (ids are not matched as words). */
const BLOCK_OPTIONS = SHAPES.map(x => {
  const clean = x.name.replace(/\s*\([^)]*\)/g, '').replace(/[^\p{L}\p{N}\s/–-]+/gu, ' ').split('/').map(t => t.replace(/\s+/g, ' ').trim().toLowerCase()).filter(t => t.length > 2);
  return { value: x.id, exactOnly: true, aliases: [...new Set(clean)] };
});

// ═══ Figure Maker ═══════════════════════════════════════════════════════════
const FM_META = {
  page: ['Page', ['page', 'size', 'column', 'single', 'double', 'a4', 'slide', 'width', 'height'], 'double column page size'],
  pageSize: ['Page', ['size', 'width', 'height', 'cm', 'custom'], 'page 17.8 × 10 cm'],
  background: ['Page', ['background', 'white', 'transparent', 'colour'], 'transparent background'],
  layout: ['Panels', ['layout', 'panels', 'grid', '2x2', 'rows', 'columns', 'side by side'], '2 × 2 panels'],
  letters: ['Panels', ['letters', 'labels', '(a)', 'abc', 'panel'], 'panel letters (a), (b)'],
  grid: ['Page', ['grid', 'snap', 'guides'], 'show the grid and snap to it'],
  addText: ['Add', ['text', 'label', 'write', 'caption'], 'add text “Fe–N₄” at 2, 3 cm'],
  addArrow: ['Add', ['arrow', 'pointer', 'line'], 'arrow from (2, 2) to (5, 2) cm'],
  addShape: ['Add', ['shape', 'box', 'rectangle', 'circle', 'ellipse', 'rounded'], 'a rounded box at 1, 1 cm, 4 × 2 cm'],
  font: ['Page', ['font', 'family', 'arial', 'helvetica', 'times'], 'font Helvetica'],
  addBlock: ['Add', ['building block', 'icon', 'drawing', 'symbol', 'beaker', 'flask', 'electrode', 'orbital', 'molecule', 'battery'], 'add a beaker'],
  elementKey: ['Add', ['element key', 'elements', 'legend', 'balls', 'atoms key'], 'element key for "Fe N C"'],
};
export const figureMakerTool = {
  spec(page) {
    const d = page.doc; if (!d) return { actions: [], state: { note: 'Not ready yet.' } };
    const cm = (n, l, extra = {}) => num(n, l, { unit: 'cm', min: -5, max: 100, ...extra });
    const actions = [
      { id: 'page', label: 'Page preset', params: [{ name: 'preset', type: 'enum', options: Object.entries(FIG_PAGES).filter(([k]) => k !== 'custom').map(([value, p]) => ({ value, aliases: [p.label] })) }] },
      { id: 'pageSize', label: 'Page size', params: [cm('width', 'width', { min: 1 }), cm('height', 'height', { min: 1 })] },
      { id: 'background', label: 'Page background', params: [opt(yes('transparent', 'transparent')), opt({ name: 'colour', type: 'colour' })] },
      { id: 'layout', label: 'Panel layout', help: 'replaces the current panels (pictures and graphs stay)', params: [{ name: 'layout', type: 'enum', options: Object.entries(PANEL_LAYOUTS).map(([value, l]) => ({ value, aliases: [l.label, value.replace('x', ' x '), value.replace('x', '×')] })) }] },
      { id: 'letters', label: 'Panel letters', params: [yes('show', 'show'), opt({ name: 'style', type: 'enum', options: Object.entries(LETTER_STYLES).map(([value, l]) => ({ value, aliases: [l] })) }), opt(num('size', 'size (pt)', { min: 4, max: 40 }))] },
      { id: 'grid', label: 'Grid', params: [yes('show', 'show'), opt(yes('snap', 'snap to grid')), opt(num('step', 'step', { unit: 'cm', min: 0.05, max: 5 }))] },
      { id: 'addText', label: 'Add text', params: [{ name: 'text', type: 'string' }, opt(cm('x', 'x')), opt(cm('y', 'y')), opt(num('size', 'size (pt)', { min: 3, max: 72 })), opt({ name: 'colour', type: 'colour' })] },
      { id: 'addArrow', label: 'Add arrow', params: [cm('x1', 'from x'), cm('y1', 'from y'), cm('x2', 'to x'), cm('y2', 'to y'), opt({ name: 'colour', type: 'colour' }), opt(num('width', 'width (pt)', { min: 0.2, max: 10 }))] },
      { id: 'addShape', label: 'Add shape', params: [{ name: 'shape', type: 'enum', options: [{ value: 'rect', aliases: ['rectangle', 'box'] }, { value: 'roundrect', aliases: ['rounded box', 'rounded'] }, { value: 'ellipse', aliases: ['circle', 'oval'] }] }, opt(cm('x', 'x')), opt(cm('y', 'y')), opt(cm('w', 'width', { min: 0.1 })), opt(cm('h', 'height', { min: 0.1 })), opt({ name: 'fill', type: 'colour' }), opt({ name: 'stroke', type: 'colour', label: 'line colour' })] },
      { id: 'addBlock', label: 'Add a building block (icon)', help: `one of ${SHAPES.length} drawings: ${Object.values(SHAPE_CATS).join(', ').toLowerCase()}`, params: [{ name: 'block', type: 'enum', options: BLOCK_OPTIONS }, opt(cm('x', 'x')), opt(cm('y', 'y'))] },
      { id: 'elementKey', label: 'Add an element key', help: 'a ball and symbol per element, as one group', params: [{ name: 'elements', type: 'string', describe: 'element symbols, e.g. "Fe N C"' }, opt({ name: 'layout', type: 'enum', options: [{ value: 'row', aliases: ['in a row', 'horizontal'] }, { value: 'column', aliases: ['in a column', 'vertical'] }] })] },
      { id: 'font', label: 'Default font', params: [{ name: 'family', type: 'enum', options: ['Arial', 'Helvetica', 'Times New Roman', 'Calibri', 'Cambria'] }] },
    ];
    const cur = { page: { preset: d.page.preset }, pageSize: { width: d.page.w, height: d.page.h }, background: { transparent: d.page.transparent, colour: d.page.background }, letters: { show: d.letters?.show, style: d.letters?.style, size: d.letters?.size }, grid: { show: d.grid?.show, snap: d.grid?.snap, step: d.grid?.step }, font: { family: d.font }, addText: { x: 1, y: 1, size: 9 }, addShape: { x: 1, y: 1, w: 3, h: 2 } };
    return { actions: finish(actions, FM_META, cur), state: { page: `${d.page.w} × ${d.page.h} cm`, objects: d.objects.length, panels: d.objects.filter(o => o.type === 'panel').length } };
  },
  apply(page, changes) {
    page._record();
    const d = page.doc;
    for (const { id, args: a } of changes) {
      switch (id) {
        case 'page': { const p = FIG_PAGES[a.preset]; Object.assign(d.page, { preset: a.preset, w: p.w, h: p.h }); break; }
        case 'pageSize': Object.assign(d.page, { preset: 'custom', w: a.width, h: a.height }); break;
        case 'background': if (a.transparent !== undefined) d.page.transparent = a.transparent; if (a.colour) { d.page.background = a.colour; d.page.transparent = false; } break;
        case 'layout': applyLayout(d, a.layout); break;
        case 'letters': d.letters = { ...d.letters, show: a.show, ...(a.style ? { style: a.style } : {}), ...(a.size !== undefined ? { size: a.size } : {}) }; break;
        case 'grid': d.grid = { ...d.grid, show: a.show, ...(a.snap !== undefined ? { snap: a.snap } : {}), ...(a.step !== undefined ? { step: a.step } : {}) }; break;
        case 'addText': d.objects.push(newObject('text', { text: a.text, x: a.x ?? 1, y: a.y ?? 1, size: a.size, color: a.colour })); break;
        case 'addArrow': d.objects.push({ ...newObject('arrow', { points: [[a.x1, a.y1], [a.x2, a.y2]] }), ...(a.colour ? { stroke: a.colour } : {}), ...(a.width !== undefined ? { width: a.width } : {}) }); break;
        case 'addShape': d.objects.push({ ...newObject(a.shape, { x: a.x ?? 1, y: a.y ?? 1, w: a.w, h: a.h }), ...(a.fill ? { fill: a.fill } : {}), ...(a.stroke ? { stroke: a.stroke } : {}) }); break;
        case 'font': d.font = a.family; break;
        case 'addBlock': {
          const def = SHAPES.find(x => x.id === a.block); if (!def) break;
          const [cx, cy] = a.x !== undefined && a.y !== undefined ? [a.x + def.w / 2, a.y + def.h / 2] : (page._dropCentre?.() || [d.page.w / 2, d.page.h / 2]);
          d.objects.push(newScience(a.block, +(cx - def.w / 2).toFixed(3), +(cy - def.h / 2).toFixed(3))); break;
        }
        case 'elementKey': {
          const els = parseElementList(a.elements); if (!els.length) break;
          const [cx, cy] = page._dropCentre?.() || [d.page.w / 2, d.page.h / 2];
          const objs = elementKeyObjects(els, { layout: a.layout || 'row', x: cx - 1.5, y: cy - 0.3 }); d.objects.push(...objs); break;
        }
        default: break;
      }
    }
    page._changed();
    return '';
  },
};
