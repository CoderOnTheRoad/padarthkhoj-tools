"""pymatgen ZSLGenerator (Zur & McGill) reference: the smallest coincidence cell for pairs of 2D lattices."""
import json, os
import numpy as np
from pymatgen.analysis.interfaces.zsl import ZSLGenerator
import pymatgen
here = os.path.dirname(__file__)

def hexagonal(a):
    return [[a, 0, 0], [-a / 2, a * np.sqrt(3) / 2, 0]]
def rect(a, b):
    return [[a, 0, 0], [0, b, 0]]
# in-plane lattices (Å): graphene 2.464, h-BN 2.504, MoS2 3.160, Ni(111) 3.524/√2, Cu(111) 3.615/√2, Pt(111) 3.924/√2,
# Au(111) 4.078/√2, Si(100)-(1×1) 5.431/√2 square, SrTiO3(001) 3.905 square, rutile TiO2(110) 2.959 × 6.497
PAIRS = {
    'graphene/hBN': (hexagonal(2.464), hexagonal(2.504)),
    'Ni(111)/graphene': (hexagonal(3.524 / np.sqrt(2)), hexagonal(2.464)),
    'Cu(111)/graphene': (hexagonal(3.615 / np.sqrt(2)), hexagonal(2.464)),
    'MoS2/graphene': (hexagonal(3.160), hexagonal(2.464)),
    'Pt(111)/MoS2': (hexagonal(3.924 / np.sqrt(2)), hexagonal(3.160)),
    'Au(111)/MoS2': (hexagonal(4.078 / np.sqrt(2)), hexagonal(3.160)),
    'SrTiO3(001)/Si(001)': (rect(3.905, 3.905), rect(5.431 / np.sqrt(2), 5.431 / np.sqrt(2))),
    'TiO2(110)/SrTiO3(001)': (rect(2.959, 6.497), rect(3.905, 3.905)),
}
gen = ZSLGenerator(max_area_ratio_tol=0.09, max_area=150, max_length_tol=0.03, max_angle_tol=0.01, bidirectional=False)
out = []
for name, (sub, film) in PAIRS.items():
    matches = list(gen(film_vectors=np.array(film), substrate_vectors=np.array(sub)))
    best = min(matches, key=lambda m: m.match_area) if matches else None
    area_sub = float(np.linalg.norm(np.cross(sub[0], sub[1])))
    out.append({'pair': name, 'substrate': sub, 'film': film, 'found': bool(best),
                'area': float(best.match_area) if best else None,
                'nSubstrate': round(best.match_area / area_sub) if best else None,
                'substrateVectors': np.array(best.substrate_sl_vectors).tolist() if best else None,
                'filmVectors': np.array(best.film_sl_vectors).tolist() if best else None})
    print(name, out[-1]['area'], out[-1]['nSubstrate'])
json.dump({'generator': 'pymatgen %s ZSLGenerator(max_area_ratio_tol=0.09, max_area=150, max_length_tol=0.03, max_angle_tol=0.01)' % pymatgen.core.__version__, 'cases': out}, open(os.path.join(here, '..', 'fixtures', 'builder', 'hetero-reference.json'), 'w'), indent=1)
