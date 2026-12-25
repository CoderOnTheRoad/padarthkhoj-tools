// ✦ Assistant — what the Structure Image Studio tool lets the assistant change (spec) and how it is applied (apply).
import { STYLES as STUDIO_STYLES } from '../../studioModel.js';
import { opt, num, yes, enumOf, finish } from './common.js';

// ═══ Structure Image Studio ═════════════════════════════════════════════════
const IS_META = {
  style: ['Atoms & bonds', ['style', 'ball', 'stick', 'space', 'filling', 'wireframe', 'look'], 'ball and stick style'],
  atomSize: ['Atoms & bonds', ['atom', 'atoms', 'size', 'bigger', 'smaller', 'scale', 'radius'], 'atoms 20 % bigger'],
  bonds: ['Atoms & bonds', ['bonds', 'bond', 'thickness', 'radius', 'hide'], 'thinner bonds'],
  finish: ['Look', ['finish', 'glossy', 'matte', 'flat', 'cartoon', 'shiny'], 'matte finish'],
  outline: ['Look', ['outline', 'edge', 'border', 'black'], 'black outline'],
  light: ['Look', ['light', 'lighting', 'studio', 'soft', 'dramatic', 'print'], 'soft light'],
  background: ['Look', ['background', 'white', 'black', 'transparent'], 'transparent background'],
  projection: ['View', ['perspective', 'orthographic', 'projection', 'camera'], 'perspective view'],
  view: ['View', ['view', 'along', 'axis', 'a', 'b', 'c', 'top', 'side', 'orientation'], 'view along c'],
  cell: ['Cell', ['cell', 'unit', 'box', 'lattice', 'dashed'], 'dashed cell lines'],
  repeat: ['Cell', ['supercell', 'repeat', 'cells', 'periodic', 'images'], '2 × 2 × 1 supercell'],
  triad: ['Labels', ['axes', 'triad', 'abc', 'xyz', 'orientation'], 'hide the axis triad'],
  scaleBar: ['Labels', ['scale', 'bar', 'ångström', 'length'], 'scale bar of 5 Å'],
  elementKey: ['Labels', ['element', 'key', 'legend', 'symbols', 'balls'], 'add the element key'],
};
export const imageStudioTool = {
  spec(page) {
    if (!page.structure) return { actions: [], state: { note: 'Open a structure first.' } };
    const g = page.state.global;
    const actions = [
      { id: 'style', label: 'Drawing style', params: [{ ...enumOf('style', STUDIO_STYLES, 'style'), options: enumOf('style', STUDIO_STYLES).options.map(o => ({ ...o, aliases: [...o.aliases, ...({ ball: ['ball and stick', 'ball-and-stick', 'balls and sticks'], space: ['space filling', 'cpk', 'spacefill'], stick: ['sticks', 'licorice'], wire: ['wire', 'lines'] }[o.value] || [])] })) }] },
      { id: 'atomSize', label: 'Atom size', params: [num('scale', 'size ×', { min: 0.1, max: 3 })] },
      { id: 'bonds', label: 'Bonds', params: [opt(yes('show', 'show')), opt(num('radius', 'thickness (Å)', { min: 0.02, max: 0.6 }))] },
      { id: 'finish', label: 'Finish', params: [{ name: 'finish', type: 'enum', options: [{ value: 'glossy', aliases: ['shiny'] }, { value: 'matte' }, { value: 'flat', aliases: ['cartoon'] }] }] },
      { id: 'outline', label: 'Outline', params: [yes(), opt({ name: 'colour', type: 'colour' }), opt(num('width', 'width', { min: 0.2, max: 6 }))] },
      { id: 'light', label: 'Lighting', params: [{ name: 'light', type: 'enum', options: [{ value: 'studio' }, { value: 'soft' }, { value: 'dramatic' }, { value: 'flat', aliases: ['print', 'flat (print)'] }] }] },
      { id: 'background', label: 'Background', params: [{ name: 'background', type: 'enum', options: [{ value: 'white' }, { value: 'transparent', aliases: ['none'] }, { value: 'black' }, { value: 'custom', aliases: ['colour', 'color'] }] }, opt({ name: 'colour', type: 'colour' })] },
      { id: 'projection', label: 'Projection', params: [{ name: 'projection', type: 'enum', options: [{ value: 'ortho', aliases: ['orthographic', 'parallel'] }, { value: 'persp', aliases: ['perspective'] }] }] },
      { id: 'view', label: 'View along an axis', params: [{ name: 'axis', type: 'enum', options: [{ value: 'a' }, { value: 'b' }, { value: 'c', aliases: ['top'] }] }] },
      { id: 'cell', label: 'Unit cell lines', params: [yes('show', 'show'), opt(yes('dashed', 'dashed')), opt({ name: 'colour', type: 'colour' })] },
      { id: 'repeat', label: 'Supercell (repeat)', params: [{ name: 'a', type: 'integer', min: 1, max: 10 }, { name: 'b', type: 'integer', min: 1, max: 10 }, { name: 'c', type: 'integer', min: 1, max: 10 }] },
      { id: 'triad', label: 'Axis triad', params: [yes('show', 'show'), opt({ name: 'corner', type: 'enum', options: [{ value: 'bl', aliases: ['bottom left'] }, { value: 'br', aliases: ['bottom right'] }, { value: 'tl', aliases: ['top left'] }, { value: 'tr', aliases: ['top right'] }] })] },
      { id: 'scaleBar', label: 'Scale bar', params: [yes('show', 'show'), opt(num('length', 'length', { unit: 'Å', min: 0.5, max: 200 }))] },
      ...(typeof page._keyAddAll === 'function' ? [{ id: 'elementKey', label: 'Element key (balls + symbols)', params: [{ name: 'do', type: 'enum', options: [{ value: 'add', aliases: ['show', 'add all'] }, { value: 'remove', aliases: ['hide', 'clear'] }] }] }] : []),
    ];
    const cur = { style: { style: g.style }, atomSize: { scale: g.atomScale }, bonds: { show: g.bondsVisible, radius: g.bondRadius }, finish: { finish: g.finish }, outline: { on: g.outline?.on, colour: g.outline?.colour, width: g.outline?.width }, light: { light: g.light },
      background: { background: g.background, colour: g.backgroundColour }, projection: { projection: g.projection }, cell: { show: g.cell?.show, dashed: g.cell?.dashed, colour: g.cell?.colour }, repeat: { a: g.repeat?.[0], b: g.repeat?.[1], c: g.repeat?.[2] }, triad: { show: g.triad?.show, corner: g.triad?.corner }, scaleBar: { show: g.scaleBar?.show, length: g.scaleBar?.length } };
    return { actions: finish(actions, IS_META, cur), state: { structure: page.structure.name, atoms: page.structure.atoms.length, elements: [...new Set(page.structure.atoms.map(x => x.el))] } };
  },
  apply(page, changes) {
    const g = page.state.global; let view = null, key = null;
    for (const { id, args: a } of changes) {
      switch (id) {
        case 'style': g.style = a.style; break;
        case 'atomSize': g.atomScale = a.scale; break;
        case 'bonds': if (a.show !== undefined) g.bondsVisible = a.show; if (a.radius !== undefined) g.bondRadius = a.radius; break;
        case 'finish': g.finish = a.finish; break;
        case 'outline': g.outline = { ...g.outline, on: a.on, ...(a.colour ? { colour: a.colour } : {}), ...(a.width !== undefined ? { width: a.width } : {}) }; break;
        case 'light': g.light = a.light; break;
        case 'background': g.background = a.colour && a.background !== 'transparent' ? 'custom' : a.background; if (a.colour) g.backgroundColour = a.colour; break;
        case 'projection': g.projection = a.projection; break;
        case 'view': view = a.axis; break;
        case 'cell': g.cell = { ...g.cell, show: a.show, ...(a.dashed !== undefined ? { dashed: a.dashed } : {}), ...(a.colour ? { colour: a.colour } : {}) }; break;
        case 'repeat': g.repeat = [a.a, a.b, a.c]; break;
        case 'triad': g.triad = { ...g.triad, show: a.show, ...(a.corner ? { corner: a.corner } : {}) }; break;
        case 'scaleBar': g.scaleBar = { ...g.scaleBar, show: a.show, ...(a.length !== undefined ? { length: a.length } : {}) }; break;
        case 'elementKey': key = a.do; break;
        default: break;
      }
    }
    page._rebuild(); page._syncAll();
    if (key === 'add') page._keyAddAll(); else if (key === 'remove') { page.state.annotations.key = []; page._renderKey?.(); page._redraw(); }
    if (view) { page._viewAxis(view); page._fit?.(); }
    page._commit();
    return '';
  },
};
