import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUP_COLOURS, drawGroupLegend, groupAtoms, groupKeys, legendEntries, legendLayout, removeGroup, tidyGroups, ungroupAtoms } from '../src/lib/highlightGroups.js';
import { applyTemplate, buildTemplate, createState, parseProject, resolveAtom } from '../src/lib/studioModel.js';

const atom = (key, el = 'O') => ({ key, el, index: 0 });

test('each new group gets the next colour, and earlier groups stay as they are', () => {
  const st = createState(), a = groupAtoms(st, ['a', 'b']), b = groupAtoms(st, ['c']);
  assert.deepEqual([a.name, b.name], ['Group 1', 'Group 2']); assert.deepEqual([a.haloColour, b.haloColour], GROUP_COLOURS.slice(0, 2));
  assert.equal(resolveAtom(atom('a'), st).halo, GROUP_COLOURS[0]); assert.equal(resolveAtom(atom('c'), st).halo, GROUP_COLOURS[1]); assert.equal(resolveAtom(atom('d'), st).halo, null);
  assert.equal(groupAtoms(st, ['b', 'a']), a); assert.equal(st.groups.length, 2);   // the same atoms again
  for (let i = 0; i < 10; i++) groupAtoms(st, [`x${i}`]);
  assert.equal(new Set(st.groups.slice(0, 8).map(g => g.haloColour)).size, 8); assert.equal(new Set(st.groups.map(g => g.id)).size, 12);
});
test('an atom is in one group; empty groups disappear; other styles of the atom stay', () => {
  const st = createState(); st.atoms.a = { scale: 2 };
  const one = groupAtoms(st, ['a', 'b']), two = groupAtoms(st, ['b', 'c']);
  assert.deepEqual(groupKeys(st, one.id), ['a']); assert.deepEqual(groupKeys(st, two.id).sort(), ['b', 'c']);
  groupAtoms(st, ['a'], two.id); assert.deepEqual(st.groups, [two]);
  ungroupAtoms(st, ['b']); assert.equal(st.atoms.b, undefined); removeGroup(st, two.id);
  assert.deepEqual(st.groups, []); assert.deepEqual(st.atoms, { a: { scale: 2 } });
});
test('halo and atom colour are separate; without the atom colour the earlier colour returns', () => {
  const st = createState(); st.elements.O = { colour: '#00ff00' }; st.atoms.a = { colour: '#123456' };
  const g = groupAtoms(st, ['a', 'b']); g.colour = '#ff00ff';
  assert.equal(resolveAtom(atom('a'), st).colour, '#123456'); assert.equal(resolveAtom(atom('b'), st).colour, '#00ff00');
  Object.assign(g, { paint: true, halo: false });
  for (const key of ['a', 'b']) { const l = resolveAtom(atom(key), st); assert.equal(l.colour, '#ff00ff'); assert.equal(l.halo, null); }
  st.global.colourBy.mode = 'z'; assert.equal(resolveAtom(atom('b'), st, Object.assign([1], { norm: () => 1 })).colour, '#ff00ff');
  st.global.focus = { on: true, fade: 0.2 }; assert.equal(resolveAtom(atom('b'), st).opacity, 1); assert.equal(resolveAtom(atom('c'), st).opacity, 0.2);
});
test('older projects and templates: their highlighted atoms become one group in the old colour', () => {
  const structure = { atoms: [{}, {}] }, state = { global: { highlight: { colour: '#00aaff' } }, atoms: { a: { highlight: true }, b: { highlight: true, scale: 2 } } };
  const [item] = parseProject({ format: 'padarthkhoj-image-studio', structure, state }).items;
  assert.equal(item.state.groups.length, 1); assert.equal(resolveAtom(atom('b'), item.state).halo, '#00aaff'); assert.equal(item.state.groups[0].paint, false); assert.equal(item.state.global.groupLegend.show, false);
  const again = parseProject(JSON.parse(JSON.stringify({ format: 'padarthkhoj-image-studio', version: 2, items: [item] }))).items[0];
  assert.deepEqual(again.state.groups, item.state.groups);
  const st = createState(); groupAtoms(st, ['a']).name = 'Active site'; groupAtoms(st, ['b']);
  assert.deepEqual(applyTemplate(createState(), buildTemplate('t', st, { includeAtoms: 2 }), 2).groups, st.groups);
  const kept = applyTemplate(st, buildTemplate('look only', createState()), 2); assert.deepEqual(kept.groups, st.groups);
  const damaged = tidyGroups({ ...createState(), atoms: { a: { highlight: 7 } } }); assert.equal(damaged.groups.length, 1);
});
test('the legend names visible groups that change something', () => {
  const st = createState(), a = groupAtoms(st, ['a']), b = groupAtoms(st, ['b']), c = groupAtoms(st, ['c']); groupAtoms(st, ['d']);
  a.name = ' Active site '; Object.assign(b, { paint: true, colour: '#111111' }); c.halo = false;
  assert.deepEqual(legendEntries(st, new Set([a.id, b.id, c.id])), [{ text: 'Active site', colour: a.haloColour, ring: null }, { text: 'Group 2', colour: '#111111', ring: b.haloColour }]);
});
test('the legend: column or row, a long row continues below, always inside the picture and the same at any size', () => {
  const col = legendLayout([50, 80], 'column', 16, 900), row = legendLayout([50, 80], 'row', 16, 900), wrapped = legendLayout([50, 80], 'row', 16, 120);
  assert.equal(col.places[0].x, col.places[1].x); assert.equal(row.places[0].y, row.places[1].y); assert.ok(wrapped.places[1].y > wrapped.places[0].y && wrapped.w <= 120);
  const ctx = new Proxy({ font: '', measureText(t) { return { width: t.length * parseFloat(/([\d.]+)px/.exec(this.font)[1]) * 0.5 }; }, createRadialGradient: () => ({ addColorStop() {} }) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const draw = (w, x, y) => drawGroupLegend(ctx, { x: 10, y: 0, w, h: w / 2 }, { entries: [{ text: 'Neighbours', colour: '#e53935', ring: '#ffcc00' }], layout: 'column', textSize: 16, x, y }, { finish: 'glossy', outline: null, text() {}, fontStack: 'Arial' });
  const small = draw(1000, 0.98, 0.99), big = draw(3000, 0.98, 0.99);
  assert.ok(Math.abs(small.x1 - 1010) < 1e-6 && Math.abs(small.y1 - 500) < 1e-6); assert.ok(Math.abs((big.x0 - 10) / 3 - (small.x0 - 10)) < 0.05);
});
