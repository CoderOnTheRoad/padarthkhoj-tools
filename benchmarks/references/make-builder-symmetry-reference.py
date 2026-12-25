"""spglib 2.x space groups (symprec 1e-3 Å) of every CIF used by the builder and XRD benchmarks, read with ASE."""
import glob, json, os
import spglib
from ase.io import read
here = os.path.dirname(__file__)
root = os.path.join(here, '..', 'fixtures')
files = sorted(glob.glob(os.path.join(root, 'builder', 'bulk', '*.cif')) + glob.glob(os.path.join(root, 'xrd', '*.cif')) + glob.glob(os.path.join(root, 'band-paths', 'centred', '*.cif')))
out = []
for f in files:
    try:
        a = read(f)
    except Exception as e:  # partial occupancies etc.
        print('skip', f, e); continue
    if len(set(a.get_chemical_symbols())) and any(o < 1 for o in (a.info.get('occupancy') or {}).values() if isinstance(o, float)):
        continue
    ds = spglib.get_symmetry_dataset((a.cell.array, a.get_scaled_positions(), a.numbers), symprec=1e-3)
    out.append({'file': os.path.relpath(f, root), 'number': int(ds.number), 'international': ds.international, 'nops': len(ds.rotations)})
json.dump({'generator': 'spglib %s' % spglib.__version__, 'symprec': 1e-3, 'cases': out}, open(os.path.join(root, 'builder', 'symmetry-reference.json'), 'w'), indent=1)
print(len(out), 'structures')
