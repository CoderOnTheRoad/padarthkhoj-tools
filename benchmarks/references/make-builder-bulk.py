"""Bulk crystals for the Structure Builder benchmark, written as CIF with ASE (lattice constants: experimental, rounded)."""
import os
from ase.build import bulk
from ase.spacegroup import crystal
from ase.io import write

out = os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'builder', 'bulk')
os.makedirs(out, exist_ok=True)
S = {
    'Cu_fcc': bulk('Cu', 'fcc', a=3.615, cubic=True),
    'Pt_fcc': bulk('Pt', 'fcc', a=3.924, cubic=True),
    'Au_fcc': bulk('Au', 'fcc', a=4.078, cubic=True),
    'Ni_fcc': bulk('Ni', 'fcc', a=3.524, cubic=True),
    'Fe_bcc': bulk('Fe', 'bcc', a=2.8665, cubic=True),
    'Mg_hcp': bulk('Mg', 'hcp', a=3.209, c=5.211),
    'Ru_hcp': bulk('Ru', 'hcp', a=2.706, c=4.282),
    'Si_diamond': bulk('Si', 'diamond', a=5.431, cubic=True),
    'Ge_diamond': bulk('Ge', 'diamond', a=5.658, cubic=True),
    'C_diamond': bulk('C', 'diamond', a=3.567, cubic=True),
    'GaAs_zb': bulk('GaAs', 'zincblende', a=5.653, cubic=True),
    'NaCl_rs': bulk('NaCl', 'rocksalt', a=5.640, cubic=True),
    'MgO_rs': bulk('MgO', 'rocksalt', a=4.212, cubic=True),
    'ZnO_wz': bulk('ZnO', 'wurtzite', a=3.250, c=5.207, u=0.382),
    'CeO2_fluorite': bulk('CeO2', 'fluorite', a=5.411, cubic=True),
    'SrTiO3_perov': crystal(['Sr', 'Ti', 'O'], [(0, 0, 0), (0.5, 0.5, 0.5), (0.5, 0.5, 0)], spacegroup=221, cellpar=[3.905, 3.905, 3.905, 90, 90, 90]),
    'TiO2_rutile': crystal(['Ti', 'O'], [(0, 0, 0), (0.3048, 0.3048, 0)], spacegroup=136, cellpar=[4.594, 4.594, 2.959, 90, 90, 90]),
    'TiO2_anatase': crystal(['Ti', 'O'], [(0, 0, 0), (0, 0, 0.2081)], spacegroup=141, cellpar=[3.785, 3.785, 9.514, 90, 90, 90]),
    'Al2O3_corundum': crystal(['Al', 'O'], [(0, 0, 0.35216), (0.30624, 0, 0.25)], spacegroup=167, cellpar=[4.759, 4.759, 12.991, 90, 90, 120]),
    'graphite': crystal(['C', 'C'], [(0, 0, 0.25), (1/3, 2/3, 0.25)], spacegroup=194, cellpar=[2.464, 2.464, 6.711, 90, 90, 120]),
    'MoS2_2H': crystal(['Mo', 'S'], [(1/3, 2/3, 0.25), (1/3, 2/3, 0.621)], spacegroup=194, cellpar=[3.160, 3.160, 12.294, 90, 90, 120]),
    'hBN': crystal(['B', 'N'], [(1/3, 2/3, 0.25), (2/3, 1/3, 0.25)], spacegroup=194, cellpar=[2.504, 2.504, 6.661, 90, 90, 120]),
    'Cu2O_cuprite': crystal(['Cu', 'O'], [(0, 0, 0), (0.25, 0.25, 0.25)], spacegroup=224, setting=2, cellpar=[4.27, 4.27, 4.27, 90, 90, 90]),
    'CaF2_fluorite': bulk('CaF2', 'fluorite', a=5.463, cubic=True),
}
for name, atoms in S.items():
    write(os.path.join(out, name + '.cif'), atoms)
    print(name, len(atoms))
