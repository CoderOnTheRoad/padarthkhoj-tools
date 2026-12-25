"""Frozen external reference for the structure-format benchmark.

Run once with ASE (the Atomic Simulation Environment) to (re)create
benchmarks/fixtures/structure-formats/ase/: files written by ASE's own writers
and the values ASE reads back from them (cell, positions, elements, fixed atoms, forces),
plus ASE's reading of the three real Quantum ESPRESSO outputs.

    pip install ase==3.29.0
    python3 benchmarks/references/make-structure-format-fixtures.py
"""
import hashlib
import json
import pathlib

import numpy as np
import ase
from ase.io import read, write
from ase.build import fcc111, molecule
from ase.constraints import FixAtoms, FixCartesian, FixScaled
from ase.calculators.singlepoint import SinglePointCalculator

root = pathlib.Path(__file__).resolve().parents[1]
out = root / 'fixtures' / 'structure-formats' / 'ase'
out.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(20261115)


def move_flags(atoms):
    """True = free to move, per atom and Cartesian direction (ASE constraints)."""
    free = np.ones((len(atoms), 3), bool)
    for c in atoms.constraints:
        if isinstance(c, FixAtoms):
            free[c.index] = False
        elif isinstance(c, (FixCartesian, FixScaled)):   # FixScaled: along the lattice vectors (POSCAR)
            for i in np.atleast_1d(c.index):
                free[i] &= ~np.asarray(c.mask, bool)
    return free.tolist()


structures = {}
# Crystals from the XRD fixtures (ASE expands the CIF symmetry itself)
for name in ['rutile', 'corundum', 'ZrO2_mono']:
    structures[name] = read(root / 'fixtures' / 'xrd' / f'{name}.cif')
# A random triclinic cell with four elements
cell = np.array([[5.1, 0, 0], [1.3, 6.2, 0], [-0.9, 1.1, 7.4]])
structures['triclinic'] = ase.Atoms('FeOSiN', cell=cell, pbc=True, scaled_positions=rng.uniform(0.05, 0.95, (4, 3)))
# A Pt(111) slab: bottom two layers fixed, one top atom fixed only in z, with forces
slab = fcc111('Pt', size=(2, 2, 4), vacuum=7.5)
slab.set_constraint([FixAtoms(indices=[a.index for a in slab if a.tag >= 3]), FixCartesian(12, mask=(False, False, True))])
slab.calc = SinglePointCalculator(slab, energy=-1.0, forces=rng.normal(0, 0.05, (len(slab), 3)))
structures['Pt111_slab'] = slab
# Molecules without a cell
structures['ethanol'] = molecule('CH3CH2OH')
structures['benzene'] = molecule('C6H6')

files = []


def record(atoms, path, fmt, **kw):
    """Write with ASE, then take the reference values from ASE reading its own file back."""
    write(out / path, atoms, format=fmt, **kw)
    back = read(out / path, format=fmt)
    entry = {
        'file': path, 'aseFormat': fmt,
        'symbols': back.get_chemical_symbols(),
        'cell': back.cell.tolist() if back.cell.rank == 3 else None,
        'positions': back.positions.tolist(),
        'move': move_flags(back),
    }
    if back.calc is not None and 'forces' in back.calc.results:
        entry['forces'] = back.calc.results['forces'].tolist()
    files.append(entry)


for name, atoms in structures.items():
    if atoms.cell.rank == 3:
        record(atoms, f'{name}.vasp', 'vasp', direct=True)
        record(atoms, f'{name}.pwi', 'espresso-in', pseudopotentials={s: f'{s}.UPF' for s in set(atoms.get_chemical_symbols())},
               crystal_coordinates=(name != 'Pt111_slab'))
        record(atoms, f'{name}.xsf', 'xsf')
        record(atoms, f'{name}.extxyz', 'extxyz')
        record(atoms, f'{name}.cif', 'cif')
    else:
        record(atoms, f'{name}.xyz', 'xyz')
        record(atoms, f'{name}.xsf', 'xsf')
        record(atoms, f'{name}_ext.extxyz', 'extxyz')

# ASE's reading of the real pw.x outputs (last image)
outputs = []
for name in ['full_scf.out', 'full_relax.out', '2NCB_Ag_vcrelax.out']:
    a = read(root / 'fixtures' / 'qe-output' / 'real' / name, index=-1)
    forces = None
    try:
        forces = a.get_forces().tolist()
    except Exception:  # an scf run without forces
        pass
    outputs.append({'file': f'qe-output/real/{name}', 'symbols': a.get_chemical_symbols(), 'cell': a.cell.tolist(),
                    'positions': a.positions.tolist(), 'forces': forces})

sha = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(out.iterdir()) if p.name != 'reference.json'}
(out / 'reference.json').write_text(json.dumps({'generator': f'ASE {ase.__version__}', 'files': files, 'qeOutputs': outputs, 'sha256': sha}, indent=1) + '\n')
print(f'{len(files)} files written by ASE {ase.__version__}; {len(outputs)} QE outputs read')
