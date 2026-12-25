"""ASE 3.29 reference for the slab cutter: surface cell, spacing and atoms of one oriented cell (ase.build.surface, layers=1; positions from periodic=False)."""
import glob, json, os
import numpy as np
from ase.io import read
from ase.build import surface

here = os.path.dirname(__file__)
bulk_dir = os.path.join(here, '..', 'fixtures', 'builder', 'bulk')
CASES = {
    'Cu_fcc': ['100', '110', '111', '211', '310', '321', '210'], 'Pt_fcc': ['111', '100', '533'], 'Au_fcc': ['111', '110'], 'Ni_fcc': ['111', '311'],
    'Fe_bcc': ['100', '110', '111', '211', '310'], 'Mg_hcp': ['001', '100', '101', '102', '110', '1-12'], 'Ru_hcp': ['001', '10-1', '112'],
    'Si_diamond': ['100', '110', '111', '311', '211'], 'Ge_diamond': ['111'], 'C_diamond': ['111', '100'], 'GaAs_zb': ['110', '100', '111', '-1-1-1'],
    'NaCl_rs': ['100', '110', '111'], 'MgO_rs': ['100', '111'], 'ZnO_wz': ['001', '100', '110', '101'], 'CeO2_fluorite': ['111', '110', '100'],
    'SrTiO3_perov': ['001', '110', '111'], 'TiO2_rutile': ['110', '100', '001', '101', '011'], 'TiO2_anatase': ['101', '001', '100'],
    'Al2O3_corundum': ['001', '012', '110', '104'], 'graphite': ['001', '100'], 'MoS2_2H': ['001', '100'], 'hBN': ['001'],
    'Cu2O_cuprite': ['111', '100', '110'], 'CaF2_fluorite': ['111', '110'],
}

def miller(s):
    out, i = [], 0
    while i < len(s):
        if s[i] == '-': out.append(-int(s[i + 1])); i += 2
        else: out.append(int(s[i])); i += 1
    return out

def oriented_basis(atoms, hkl):
    # the surface basis c1, c2, c3 of ase.build.general_surface.surface, times the bulk cell
    from ase.build.general_surface import ext_gcd
    from math import gcd
    h, k, l = hkl
    h0, k0, l0 = (h == 0, k == 0, l == 0)
    if h0 and k0 or h0 and l0 or k0 and l0:
        if not h0: c1, c2, c3 = [(0, 1, 0), (0, 0, 1), (1, 0, 0)]
        if not k0: c1, c2, c3 = [(0, 0, 1), (1, 0, 0), (0, 1, 0)]
        if not l0: c1, c2, c3 = [(1, 0, 0), (0, 1, 0), (0, 0, 1)]
    else:
        p, q = ext_gcd(k, l)
        a1, a2, a3 = atoms.cell
        k1 = np.dot(p * (k * a1 - h * a2) + q * (l * a1 - h * a3), l * a2 - k * a3)
        k2 = np.dot(l * (k * a1 - h * a2) - k * (l * a1 - h * a3), l * a2 - k * a3)
        if abs(k2) > 1e-10:
            i = -int(round(k1 / k2)); p, q = p + i * l, q - i * k
        a, b = ext_gcd(p * k + q * l, h)
        c1 = (p * k + q * l, -p * h, -q * h); c2 = np.array((0, l, -k)) // abs(gcd(l, k)); c3 = (b, a * p, a * q)
    return np.dot(np.array([c1, c2, c3]), atoms.cell.array)

ref = []
for name, hkls in CASES.items():
    atoms = read(os.path.join(bulk_dir, name + '.cif'))
    for s in hkls:
        hkl = miller(s)
        cell = surface(atoms, hkl, 1, periodic=True).cell.array      # cell with the spacing d as c
        slab = surface(atoms, hkl, 1, periodic=False)               # positions (periodic=True wraps along the perpendicular c, which is not a lattice vector)
        # leftHanded: ASE's final set_cell(..., scale_atoms=True) onto a right-handed cell mirrors the atoms (z → −z);
        # the site keeps the crystal's handedness instead (it reverses c3), so the benchmark compares with the mirror image
        ref.append({
            'bulk': name, 'hkl': hkl, 'natoms': len(slab),
            'a': float(np.linalg.norm(cell[0])), 'b': float(np.linalg.norm(cell[1])),
            'gamma': float(np.degrees(np.arccos(np.dot(cell[0], cell[1]) / np.linalg.norm(cell[0]) / np.linalg.norm(cell[1])))),
            'd': float(cell[2][2]), 'cell': cell.tolist(), 'leftHanded': bool(np.linalg.det(oriented_basis(atoms, hkl)) < 0),
            'atoms': [[sym, *map(float, p)] for sym, p in zip(slab.get_chemical_symbols(), slab.positions)],
            # three stacked repeats, to check the stacking sequence of thicker slabs
            'slab3': [[sym, *map(float, p)] for sym, p in zip(*(lambda t: (t.get_chemical_symbols(), t.positions))(surface(atoms, hkl, 3, periodic=False)))],
        })
json.dump({'generator': 'ase.build.surface (ASE %s)' % __import__('ase').__version__, 'cases': ref}, open(os.path.join(here, '..', 'fixtures', 'builder', 'slab-reference.json'), 'w'), indent=1)
print(len(ref), 'cases')
