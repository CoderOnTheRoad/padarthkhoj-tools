"""ASE reference for the Move tools (rotate about an axis through a point, align, flips, move along).

Reads two real structures (the VASP benchmark CONTCAR and POSCAR) with ASE 3.29, picks fixed random
subsets of atoms, transforms them, and writes benchmarks/fixtures/transform/reference.json with the
input positions, the operation and the expected positions.

  * rotate / 180° turn / drag angles: ase.Atoms.rotate(angle, axis, center=point)
  * align a bond with an axis:       ase.Atoms.rotate(bond_vector, axis, center=first_atom)
  * mirrors (ASE has none):          NumPy Householder reflection about a point
  * move along an axis:              NumPy

    python3 -m pip install ase==3.29.0
    python3 benchmarks/references/make-transform-reference.py
"""
import json
import pathlib

import ase
import numpy as np
from ase.io import read

root = pathlib.Path(__file__).resolve().parents[1]
sources = {
    'VASP-real-spin-001 (152 atoms)': root / 'fixtures/dos-pipeline/vasp-real/spin-001/CONTCAR',
    'VASP-real-nonspin-001 (18 atoms)': root / 'fixtures/dos-pipeline/vasp-real/nonspin-001/POSCAR',
}
rng = np.random.default_rng(20261117)


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def ase_rotate(pos, idx, angle, axis, center):
    sub = ase.Atoms('X' * len(idx), positions=pos[idx])
    sub.rotate(angle, axis, center=center)
    return sub.positions


def mirror(pos, idx, normal, point):
    n = unit(normal)
    rel = pos[idx] - point
    return pos[idx] - 2 * np.outer(rel @ n, n)


cases = []
structures = []
for name, path in sources.items():
    atoms = read(path)
    pos = atoms.get_positions()
    structures.append({'name': name, 'symbols': atoms.get_chemical_symbols(), 'positions': pos.tolist(), 'cell': atoms.cell.array.T.tolist()})
    s = len(structures) - 1
    n = len(pos)
    for k in range(12):
        idx = sorted(rng.choice(n, size=min(n, int(rng.integers(3, 25))), replace=False).tolist())
        axis = unit(rng.normal(size=3)).tolist()
        point = (pos[idx].mean(axis=0) + rng.normal(size=3)).tolist()
        angle = float(rng.uniform(-180, 180))
        kind = ['rotate', 'turn', 'mirror', 'perp', 'along', 'align'][k % 6]
        case = {'structure': s, 'kind': kind, 'indices': idx, 'axis': axis, 'point': point}
        if kind == 'rotate':
            case['angle'] = angle
            out = ase_rotate(pos, idx, angle, axis, point)
        elif kind == 'turn':
            out = ase_rotate(pos, idx, 180.0, axis, point)
        elif kind == 'mirror':
            in_plane = unit(rng.normal(size=3)).tolist()
            case['inPlane'] = in_plane
            out = mirror(pos, idx, np.cross(axis, in_plane), point)
        elif kind == 'perp':
            out = mirror(pos, idx, axis, point)
        elif kind == 'along':
            case['distance'] = float(rng.uniform(-3, 3))
            out = pos[idx] + case['distance'] * np.asarray(axis)
        else:
            i, j = idx[0], idx[1]
            case['bond'] = [i, j]
            out = ase_rotate(pos, idx, pos[j] - pos[i], axis, pos[i])
        case['expected'] = np.asarray(out).tolist()
        cases.append(case)

out = {'generator': f'ASE {ase.__version__}, NumPy {np.__version__}', 'structures': structures, 'cases': cases}
target = root / 'fixtures' / 'transform' / 'reference.json'
target.parent.mkdir(parents=True, exist_ok=True)
target.write_text(json.dumps(out, indent=1) + '\n')
print(len(cases), 'cases from', len(structures), 'structures')
