import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { findBonds, looksIonic, renderBonds } from '../src/lib/bonding.js';
import { atomRadius, latticeAxes } from '../src/lib/vestaStyle.js';

const atom = (element, x, y = 0, z = 0) => ({ element, cart: { x, y, z } });

test('oxides default to hiding cation–cation bonds, metal slabs keep metal bonds', () => {
  const perovskite = [atom('Sr', 0), atom('Ti', 3.38), atom('O', 1.95), atom('O', 0, 1.95), atom('O', 0, 0, 1.95)];
  assert.equal(looksIonic(perovskite), true);
  const slab = [...Array(9)].map((_, i) => atom('Pt', i * 2.77)).concat([atom('O', 0, 0, 2), atom('H', 0, 0, 3)]);
  assert.equal(looksIonic(slab), false);
  const pair = [atom('Sr', 0), atom('Ti', 3.38)];
  assert.equal(findBonds(pair, null, {}).length, 1);
  assert.equal(findBonds(pair, null, { skipMetalMetal: true }).length, 0);
  // An explicit pair rule always wins over the automatic metal–metal filter.
  assert.equal(findBonds(pair, null, { skipMetalMetal: true, rules: [{ a: 'Sr', b: 'Ti', min: 0, max: 4 }] }).length, 1);
});

test('VESTA mode draws two-colour half-cylinders, wireframe uses coloured lines', () => {
  const viewer = { scene: new THREE.Scene(), chemicalBondObject: null, isLight: false,
    vesta: { style: 'ball' }, bondSettings: { visible: true, scale: 1.15, rules: [] },
    bondLattice: null, bondCentre: { x: 0, y: 0, z: 0 }, bondAtoms: [atom('C', 0), atom('O', 1.2)] };
  renderBonds(viewer);
  assert.ok(viewer.chemicalBondObject.isInstancedMesh);
  assert.equal(viewer.chemicalBondObject.count, 2);
  viewer.vesta.style = 'wire'; renderBonds(viewer);
  assert.ok(viewer.chemicalBondObject.isLineSegments);
  assert.equal(viewer.chemicalBondObject.geometry.attributes.color.count, 4);
  viewer.vesta.style = 'space'; renderBonds(viewer);
  assert.equal(viewer.chemicalBondObject, null);
});

test('style radii and lattice axes', () => {
  assert.equal(atomRadius('O', 'ball', .4), .4);
  assert.ok(atomRadius('Sr', 'space', .8) > 1.5);
  assert.equal(latticeAxes({ bondLattice: null }).length, 3);
  const axes = latticeAxes({ bondLattice: [[4, 1, 0], [0, 5, 0], [0, 0, 6]] });
  assert.deepEqual(axes[1].toArray(), [1, 5, 0]);
});

test('atom colour overrides, templates and import validation', async () => {
  const colours = await import('../src/lib/atomColours.js');
  const { ELEMENTS } = await import('../src/data/elements.js');
  const original = ELEMENTS.O.color;
  assert.equal(colours.normaliseHex('F0a'), '#ff00aa');
  assert.equal(colours.normaliseHex('red'), null);
  assert.ok(colours.setAtomColour('O', '#123456'));
  assert.equal(ELEMENTS.O.color, '#123456');
  const template = colours.buildTemplate('Paper figure', ['Ti']);
  assert.equal(template.format, colours.TEMPLATE_FORMAT);
  assert.deepEqual(template.colours, { O: '#123456', Ti: ELEMENTS.Ti.color });
  colours.resetAllColours();
  assert.equal(ELEMENTS.O.color, original);
  colours.applyTemplate(JSON.stringify(template));
  assert.equal(ELEMENTS.O.color, '#123456');
  const parsed = colours.parseTemplate({ colours: { O: '#00ff00', Xx: '#000000', N: 'blue' } });
  assert.deepEqual(parsed.skipped, ['Xx', 'N']);
  assert.throws(() => colours.parseTemplate('not json'), /valid JSON/);
  assert.throws(() => colours.parseTemplate({ colours: {} }), /no valid/);
  colours.resetAllColours();
});
