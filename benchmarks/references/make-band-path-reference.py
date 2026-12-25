"""ASE reference for the band-path benchmark.

Reads benchmarks/fixtures/band-paths/cells.json (made by band-path-cells.mjs) and writes
reference.json with ASE's Bravais lattice, variant, special points (fractions of each cell's own
reciprocal vectors) and path for every cell. ASE follows Setyawan & Curtarolo (2010).

    pip install ase==3.29.0
    node benchmarks/references/band-path-cells.mjs
    python3 benchmarks/references/make-band-path-reference.py
"""
import json
import pathlib

import ase
from ase.cell import Cell

folder = pathlib.Path(__file__).resolve().parents[1] / 'fixtures' / 'band-paths'
cells = json.loads((folder / 'cells.json').read_text())
out = []
for c in cells:
    cell = Cell(c['cell'])
    lat = cell.get_bravais_lattice(eps=2e-4)
    bp = cell.bandpath(npoints=0, eps=2e-4)
    out.append({'name': c['name'], 'lattice': lat.name, 'variant': lat.variant, 'path': bp.path,
                'points': {k: [float(x) for x in v] for k, v in bp.special_points.items()}})
(folder / 'reference.json').write_text(json.dumps({'generator': f'ASE {ase.__version__}', 'cells': out}, indent=1) + '\n')
print(len(out), 'cells')
