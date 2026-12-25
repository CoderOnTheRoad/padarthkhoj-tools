"""ASE reference for the measure tool: distances, angles and dihedrals with the minimum-image convention (mic=True).
Structures: 2×2×1 supercells of the builder crystals, atoms displaced at random by ~0.08 Å so the nearest image is never a tie."""
import json, os, random
import numpy as np
from ase.io import read
import ase
here = os.path.dirname(__file__)
bulk_dir = os.path.join(here, '..', 'fixtures', 'builder', 'bulk')
random.seed(20261116)
cases = []
for name in sorted(os.listdir(bulk_dir)):
    atoms = read(os.path.join(bulk_dir, name)) * (2, 2, 1)          # supercell: enough atoms for four-atom picks
    atoms.rattle(stdev=0.08, seed=7)                                 # no two images at exactly the same distance (no ties)
    n = len(atoms)
    entry = {'bulk': name[:-4], 'cell': atoms.cell.array.tolist(), 'symbols': atoms.get_chemical_symbols(), 'positions': atoms.positions.tolist(), 'distances': [], 'angles': [], 'dihedrals': []}
    for _ in range(12):
        i, j = random.sample(range(n), 2)
        entry['distances'].append([i, j, float(atoms.get_distance(i, j, mic=True)), float(atoms.get_distance(i, j, mic=False))])
    tries = 0
    while len(entry['angles']) < 8 and tries < 200:
        tries += 1
        i, j, k = random.sample(range(n), 3)
        a = float(atoms.get_angle(i, j, k, mic=True))
        if np.isfinite(a): entry['angles'].append([i, j, k, a])
    tries = 0
    while len(entry['dihedrals']) < 8 and tries < 400:
        tries += 1
        i, j, k, l = random.sample(range(n), 4)
        a1, a2 = atoms.get_angle(i, j, k, mic=True), atoms.get_angle(j, k, l, mic=True)
        if not (5 < a1 < 175 and 5 < a2 < 175): continue           # undefined for collinear atoms
        entry['dihedrals'].append([i, j, k, l, float(atoms.get_dihedral(i, j, k, l, mic=True))])
    cases.append(entry)
json.dump({'generator': 'ASE %s get_distance / get_angle / get_dihedral (mic=True)' % ase.__version__, 'cases': cases}, open(os.path.join(here, '..', 'fixtures', 'builder', 'measurement-reference.json'), 'w'))
print(len(cases), 'structures', sum(len(c['distances']) + len(c['angles']) + len(c['dihedrals']) for c in cases), 'values')
