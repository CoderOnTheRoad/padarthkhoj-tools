"""Reference for the Free Energy batch benchmark: final energies and atoms of real pw.x outputs and
two example OUTCARs, read by ASE.

Run from the project folder with ASE 3.29 or newer:
    python3 benchmarks/references/make-free-energy-batch-reference.py

ASE reads the final "!    total energy" line (with smearing this is F = E - TS, the value pw.x prints
and the tool uses). Its pw.x reader converts with the CODATA 2006 Rydberg, so the energies are divided
by that same constant and stored in Ry, as printed by pw.x: the Ry-to-eV constant does not enter the
comparison.
"""
import collections
import json
import pathlib

import ase
from ase.io import read
from ase.units import create_units

RY = create_units('2006')['Ry']

root = pathlib.Path(__file__).resolve().parents[1]
files = ['full_scf.out', 'full_relax.out', '2NCB_Ag_vcrelax.out']
out = {'ase': ase.__version__, 'note': 'energy_ry is the final "! total energy" as read by ASE', 'files': {}}
for name in files:
    atoms = read(root / 'fixtures/qe-output/real' / name, index=-1, format='espresso-out')
    out['files'][name] = {
        'energy_ry': round(atoms.get_potential_energy() / RY, 9),
        'atoms': dict(sorted(collections.Counter(atoms.get_chemical_symbols()).items())),
    }
# Two made-up OUTCARs in VASP's layout (make-example-outcars.py): a clean slab whose relaxation finished, and the
# same slab with one O atom, stopped at NSW.
out['vasp'] = {}
for name, converged in [('OUTCAR_example_slab', True), ('OUTCAR_example_O', False)]:
    vasp = read(root / 'fixtures/free-energy-batch' / name, index=-1, format='vasp-out')
    out['vasp'][name] = {
        'energy_ev': round(vasp.get_potential_energy(), 8),
        'atoms': dict(sorted(collections.Counter(vasp.get_chemical_symbols()).items())),
        'converged': converged,
    }
target = root / 'fixtures/free-energy-batch/energy-reference.json'
target.parent.mkdir(parents=True, exist_ok=True)
target.write_text(json.dumps(out, indent=1) + '\n')
print(target, len(out['files']), 'files')
