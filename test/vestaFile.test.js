// VESTA project files: structure (via the CIF reader, symmetry included) and the figure's look.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVesta, vestaToCif, vestaLook, symopText, isVesta } from '../src/lib/vestaFile.js';
import { loadStructure } from '../src/lib/structureLoader.js';
import { ballRadius } from '../src/lib/studioModel.js';

const NACL = `#VESTA_FORMAT_VERSION 3.5.4

CRYSTAL

TITLE
NACL

GROUP
225 1 F m -3 m
SYMOP
 0.000000  0.000000  0.000000  1  0  0   0  1  0   0  0  1   1
 0.000000  0.500000  0.500000  1  0  0   0  1  0   0  0  1   1
 0.500000  0.000000  0.500000  1  0  0   0  1  0   0  0  1   1
 0.500000  0.500000  0.000000  1  0  0   0  1  0   0  0  1   1
 -1.0 -1.0 -1.0  0 0 0  0 0 0  0 0 0
CELLP
  5.640000   5.640000   5.640000  90.000000  90.000000  90.000000
  0.000000   0.000000   0.000000   0.000000   0.000000   0.000000
STRUC
  1 Na         Na1  1.0000   0.000000   0.000000   0.000000    4a       m-3m
                            0.000000   0.000000   0.000000  0.00
  2 Cl         Cl1  1.0000   0.500000   0.500000   0.500000    4b       m-3m
                            0.000000   0.000000   0.000000  0.00
  3 Cl         Cl2  1.0000   0.250000   0.250000   0.250000    8c       -43m
                            0.000000   0.000000   0.000000  0.00
  0 0 0 0 0 0 0
SBOND
  1    Na    Cl    0.00000    3.00000  0  1  1  0  1  0.250  2.000 127 127 127
  0 0 0 0
SITET
  1        Na1  1.0000 249 220  60 249 220  60 204  0
  2        Cl1  1.0000  49 252   2  49 252   2 204  0
  3        Cl2  1.0000 200  10  10 200  10  10 204  0
  0 0 0 0 0 0
SCENE
 0.000000  1.000000  0.000000  0.000000
 0.000000  0.000000  1.000000  0.000000
 1.000000  0.000000  0.000000  0.000000
 0.000000  0.000000  0.000000  1.000000
ATOMT
  1         Na  1.8600 249 220  60 249 220  60 204
  2         Cl  1.0700  49 252   2  49 252   2 204
  0 0 0 0 0 0
`;

test('.vesta: sections, a capital title is not a keyword, colours 0–255 → hex', () => {
  const v = parseVesta(NACL);
  assert.equal(v.title, 'NACL'); assert.equal(v.symops.length, 4); assert.equal(v.sites.length, 3);
  assert.deepEqual(v.cell, { a: 5.64, b: 5.64, c: 5.64, alpha: 90, beta: 90, gamma: 90 });
  assert.deepEqual(v.elements.Na, { radius: 1.86, colour: '#f9dc3c' });
  assert.equal(v.siteLooks.Cl2.colour, '#c80a0a');
  assert.deepEqual(v.bonds[0], { a: 'Na', b: 'Cl', min: 0, max: 3, radius: 0.25, width: 2, colour: '#7f7f7f' });
  assert.ok(isVesta('x.vesta', '') && isVesta('x', NACL) && !isVesta('x.cif', 'data_x'));
  assert.throws(() => parseVesta('#VESTA_FORMAT_VERSION 3\nCELLP\n 1 1 1 90 90 90\nSTRUC\n 0 0 0 0 0 0 0\n'), /no atoms/);
});
test('.vesta: symmetry operations become CIF xyz text; the structure expands like a CIF', () => {
  assert.equal(symopText({ t: [0, 0.5, 0.5], R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }), 'x,y+1/2,z+1/2');
  assert.equal(symopText({ t: [0.5, 0, 0.5], R: [[0, -1, 0], [1, -1, 0], [0, 0, 1]] }), '-y+1/2,x-y,z+1/2');
  assert.match(vestaToCif(parseVesta(NACL)), /_symmetry_equiv_pos_as_xyz/);
  const r = loadStructure('nacl.vesta', NACL);
  assert.equal(r.format, 'vesta');
  assert.equal(r.cifData.atoms.length, 4 + 4 + 4);   // F-centring: 4 × 3 sites (Cl2 at ¼¼¼ gives 4 in this test cell)
  assert.ok(Math.abs(r.cifData.cell.a - 5.64) < 1e-9);
});
test('.vesta look: element colours, relative ball sizes, site colours that differ, bond rules, view', () => {
  const v = parseVesta(NACL), L = vestaLook(v, ballRadius);
  assert.equal(L.elements.Na.colour, '#f9dc3c'); assert.equal(L.elements.Cl.colour, '#31fc02');
  // sizes keep VESTA's ratio
  const ratio = (L.elements.Na.scale * ballRadius('Na')) / (L.elements.Cl.scale * ballRadius('Cl'));
  assert.ok(Math.abs(ratio - 1.86 / 1.07) < 0.01);
  assert.deepEqual(L.siteColours, { Cl2: '#c80a0a' });   // Cl1 has the element colour: no override
  assert.deepEqual(L.pairs['Cl|Na'], { min: 0, max: 3 });
  assert.deepEqual(L.orientation, { dir: [-1, 0, 0], up: [0, 0, 1] });   // third row = towards the viewer
});
