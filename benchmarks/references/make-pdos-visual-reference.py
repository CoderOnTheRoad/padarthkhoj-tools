"""References for the PDOS Analyzer's structure tools and band analysis (visual selection V1–V7).

Writes benchmarks/fixtures/pdos-visual/reference.json with:

  * neighbours  — for several cells (ASE-written crystals and slab, a real 152-atom VASP CONTCAR and a
                  strongly skewed synthetic triclinic cell), centre atoms and radii, the atoms within the
                  radius and their shortest periodic distance: ase.neighborlist.neighbor_list('ijd', …)
  * symmetry    — spglib 2.x get_symmetry_dataset(...).equivalent_atoms for ASE-written crystals and a slab
  * moments     — synthetic DOS curves (Gaussian mixtures, uneven grids, spin) and windows; the area, band
                  centre ∫Eρ/∫ρ, width √(∫(E−ε)²ρ/∫ρ) and the part below 0 eV, integrated with
                  scipy.integrate.trapezoid on the grid points inside the window plus the window ends
                  (values at the ends from numpy.interp)
  * doscar      — the same moments of the d band of every ion in the real non-spin VASP DOSCAR
                  (benchmarks/fixtures/dos-pipeline/vasp-real/nonspin-001), read here with NumPy alone

    python3 -m pip install ase==3.30.0 spglib==2.8.0 scipy numpy
    python3 benchmarks/references/make-pdos-visual-reference.py
"""
import json
import pathlib

import ase
import numpy as np
import scipy
import spglib
from ase import Atoms
from ase.io import read
from ase.neighborlist import neighbor_list
from scipy.integrate import trapezoid

root = pathlib.Path(__file__).resolve().parents[1]
out_dir = root / 'fixtures/pdos-visual'
rng = np.random.default_rng(20261129)


def atoms_json(atoms):
    return {'symbols': atoms.get_chemical_symbols(), 'cell': atoms.cell.array.tolist(), 'positions': atoms.positions.tolist()}


# ── neighbours ──────────────────────────────────────────────────────────────
cells = {
    'rutile (ASE .vasp)': read(root / 'fixtures/structure-formats/ase/rutile.vasp'),
    'corundum (ASE .vasp)': read(root / 'fixtures/structure-formats/ase/corundum.vasp'),
    'ZrO2 monoclinic (ASE .vasp)': read(root / 'fixtures/structure-formats/ase/ZrO2_mono.vasp'),
    'Pt(111) slab (ASE .vasp)': read(root / 'fixtures/structure-formats/ase/Pt111_slab.vasp'),
    'VASP-real-spin-001 CONTCAR (152 atoms)': read(root / 'fixtures/dos-pipeline/vasp-real/spin-001/CONTCAR'),
}
# A strongly skewed cell (γ ≈ 20°, tilted c): rounding fractional differences alone misses neighbours here.
a, b, c = 5.0, 5.0, 6.0
g = np.radians(20.0)
skew = np.array([[a, 0, 0], [b * np.cos(g), b * np.sin(g), 0], [0.7, 0.4, c]])
frac = rng.random((14, 3))
cells['skewed triclinic, γ = 20° (synthetic)'] = Atoms(symbols=list('CNOCNOCNOCNOCN'), scaled_positions=frac, cell=skew, pbc=True)

neighbours = []
for name, atoms in cells.items():
    n = len(atoms)
    queries = []
    centres = sorted(set(int(i) for i in rng.choice(n, size=min(4, n), replace=False)))
    for radius in (1.2, 2.1, 3.0, 4.6):
        i, j, d = neighbor_list('ijd', atoms, radius, self_interaction=False)
        for centre in centres:
            best = {}
            for jj, dd in zip(j[i == centre], d[i == centre]):
                if jj == centre:
                    continue                      # periodic images of the centre itself are not "other atoms"
                best[int(jj)] = min(best.get(int(jj), np.inf), float(dd))
            queries.append({'centre': centre + 1, 'radius': radius,
                            'expected': [[k + 1, best[k]] for k in sorted(best)]})
    neighbours.append({'name': name, **atoms_json(atoms), 'queries': queries})

# ── symmetry ────────────────────────────────────────────────────────────────
symmetry = []
for name in ('rutile', 'corundum', 'ZrO2_mono', 'Pt111_slab'):
    atoms = read(root / f'fixtures/structure-formats/ase/{name}.vasp')
    cell = (atoms.cell.array, atoms.get_scaled_positions(), atoms.numbers)
    ds = spglib.get_symmetry_dataset(cell, symprec=1e-2)
    symmetry.append({'name': f'{name} (ASE .vasp)', **atoms_json(atoms), 'symprec': 1e-2,
                     'spaceGroup': int(ds.number), 'international': ds.international,
                     'equivalentAtoms': [int(x) for x in ds.equivalent_atoms]})


# ── band moments ────────────────────────────────────────────────────────────
def moments(energy, values, e_min=-np.inf, e_max=np.inf):
    v = np.abs(np.asarray(values, float))
    e = np.asarray(energy, float)
    lo, hi = max(min(e_min, e_max), e[0]), min(max(e_min, e_max), e[-1])

    def window(a, b):
        if not b > a:
            return np.array([]), np.array([])
        inside = (e > a) & (e < b)
        x = np.concatenate([[a], e[inside], [b]])
        return x, np.interp(x, e, v)

    x, y = window(lo, hi)
    if x.size < 2:
        return {'area': 0.0, 'centre': None, 'width': None, 'below': 0.0}
    area = trapezoid(y, x)
    centre = trapezoid(x * y, x) / area if abs(area) > 1e-14 else None
    width = float(np.sqrt(max(0.0, trapezoid((x - centre) ** 2 * y, x) / area))) if centre is not None else None
    xb, yb = window(lo, min(hi, 0.0))
    below = trapezoid(yb, xb) if xb.size >= 2 else 0.0
    return {'area': float(area), 'centre': None if centre is None else float(centre), 'width': width, 'below': float(below)}


curves = []
for k in range(8):
    n = int(rng.integers(300, 2500))
    energy = np.sort(rng.uniform(-18, 8, n)) if k % 3 == 2 else np.linspace(-18, 8, n)   # some uneven grids
    values = np.zeros(n)
    for _ in range(int(rng.integers(1, 5))):
        mu, sig, amp = rng.uniform(-12, 3), rng.uniform(0.2, 2.0), rng.uniform(0.5, 6)
        values += amp * np.exp(-((energy - mu) ** 2) / (2 * sig * sig)) / (sig * np.sqrt(2 * np.pi))
    if k % 4 == 3:
        values = -values                                                                  # mirrored spin-down
    windows = [[None, None], [None, 0.0], [-8.0, 2.0], [float(rng.uniform(-15, -5)), float(rng.uniform(-4, 6))]]
    results = [moments(energy, values, -np.inf if w[0] is None else w[0], np.inf if w[1] is None else w[1]) for w in windows]
    curves.append({'energy': energy.tolist(), 'values': values.tolist(), 'windows': windows, 'expected': results})

# ── real DOSCAR: d band of every ion (NumPy reading only) ─────────────────────
doscar_path = root / 'fixtures/dos-pipeline/vasp-real/nonspin-001/DOSCAR'
lines = doscar_path.read_text().splitlines()
ions = int(lines[0].split()[0])
nedos, efermi = int(float(lines[5].split()[2])), float(lines[5].split()[3])
cursor = 6 + nedos
dband = []
for ion in range(1, ions + 1):
    cursor += 1
    block = np.array([[float(t) for t in lines[cursor + p].split()] for p in range(nedos)])
    cursor += nedos
    e = block[:, 0] - efermi
    width = block.shape[1]
    d = block[:, 3] if width in (4, 5) else block[:, 5:10].sum(axis=1)                     # l- or lm-resolved
    dband.append({'ion': ion, 'full': moments(e, d), 'occupied': moments(e, d, -np.inf, 0.0), 'window': moments(e, d, -6.0, 3.0)})

reference = {
    'generator': f'ASE {ase.__version__}, spglib {spglib.__version__}, SciPy {scipy.__version__}, NumPy {np.__version__}',
    'seed': 20261129,
    'neighbours': neighbours,
    'symmetry': symmetry,
    'moments': curves,
    'doscar': {'file': 'dos-pipeline/vasp-real/nonspin-001/DOSCAR', 'fermiEnergy': efermi, 'ions': ions, 'dBand': dband},
}
out_dir.mkdir(parents=True, exist_ok=True)
(out_dir / 'reference.json').write_text(json.dumps(reference, indent=1) + '\n')
print(f"wrote {out_dir / 'reference.json'}: {sum(len(c['queries']) for c in neighbours)} neighbour queries on {len(neighbours)} cells, "
      f"{len(symmetry)} symmetry cells, {len(curves)} curves × 4 windows, {ions} DOSCAR ions")
