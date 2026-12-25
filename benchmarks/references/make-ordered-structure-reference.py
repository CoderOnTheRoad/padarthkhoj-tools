"""Reference counts for "Make ordered structure": every arrangement is built and grouped with pymatgen's StructureMatcher.

Independent of the app: no symmetry operations are used, only the comparison of finished crystals.
Run: python3 make-ordered-structure-reference.py   (pymatgen)
"""
import itertools, json, pathlib, warnings
import pymatgen.core as mg
from pymatgen.core import Lattice, Structure, PeriodicSite
from pymatgen.analysis.structure_matcher import StructureMatcher, ElementComparator
from pymatgen.io.cif import CifWriter
warnings.filterwarnings('ignore')
out = pathlib.Path(__file__).resolve().parent.parent / 'fixtures' / 'ordered-structures'
sg = Structure.from_spacegroup
CASES = {
    'CuAu_fcc': (sg('Fm-3m', Lattice.cubic(3.87), [{'Cu': .5, 'Au': .5}], [[0, 0, 0]]), [(1, 1, 1), (2, 1, 1), (3, 1, 1), (1, 2, 1)]),
    'Cu3Au_fcc': (sg('Fm-3m', Lattice.cubic(3.75), [{'Cu': .75, 'Au': .25}], [[0, 0, 0]]), [(1, 1, 1), (2, 1, 1), (3, 1, 1)]),
    'FeCr_bcc': (sg('Im-3m', Lattice.cubic(2.87), [{'Fe': .5, 'Cr': .5}], [[0, 0, 0]]), [(1, 1, 1), (2, 1, 1), (2, 2, 1), (3, 1, 1)]),
    'NaCl_vacancy': (sg('Fm-3m', Lattice.cubic(5.64), ['Na', {'Cl': .75}], [[0, 0, 0], [.5, .5, .5]]), [(1, 1, 1), (2, 1, 1)]),
    'TiO2_rutile_vacancy': (sg('P4_2/mnm', Lattice.tetragonal(4.594, 2.959), ['Ti', {'O': .75}], [[0, 0, 0], [.305, .305, 0]]), [(1, 1, 1), (1, 1, 2), (2, 1, 1)]),
    'ZnMgO_wurtzite': (sg('P6_3mc', Lattice.hexagonal(3.25, 5.207), [{'Zn': .5, 'Mg': .5}, 'O'], [[1/3, 2/3, 0], [1/3, 2/3, .382]]), [(1, 1, 1), (2, 1, 1), (2, 2, 1)]),
    'ternary_fcc': (sg('Fm-3m', Lattice.cubic(3.6), [{'Cu': .5, 'Ni': .25, 'Zn': .25}], [[0, 0, 0]]), [(1, 1, 1), (2, 1, 1)]),
}
match = StructureMatcher(ltol=.01, stol=.02, angle_tol=.5, primitive_cell=True, scale=False, attempt_supercell=False, comparator=ElementComparator())


def multiset_permutations(counts):
    """All ways to write a list with counts[v] entries of value v."""
    if not any(counts):
        yield ()
        return
    for v, c in enumerate(counts):
        if c:
            rest = list(counts); rest[v] -= 1
            for tail in multiset_permutations(rest):
                yield (v,) + tail


ref = {'generator': f'pymatgen {__import__("importlib.metadata").metadata.version("pymatgen")} StructureMatcher', 'cases': []}
for name, (s, cells) in CASES.items():
    CifWriter(s, symprec=.01).write_file(str(out / f'{name}.cif'))
    for n in cells:
        big = s.copy(); big.make_supercell(n)
        partial = [i for i, x in enumerate(big) if not x.is_ordered]
        sp = big[partial[0]].species
        parts = [(el, sp[el]) for el in sp] + ([(None, 1 - sum(sp.values()))] if sum(sp.values()) < .999 else [])
        counts = [round(o * len(partial)) for _, o in parts]
        assert sum(counts) == len(partial), (name, n, counts)
        groups, total = [], 0
        for fill in multiset_permutations(counts):
            total += 1
            pick = dict(zip(partial, fill))
            t = Structure.from_sites([PeriodicSite(parts[pick[i]][0], x.frac_coords, big.lattice) if i in pick else x for i, x in enumerate(big) if i not in pick or parts[pick[i]][0] is not None])
            for g in groups:
                if match.fit(g[0], t): g[1] += 1; break
            else: groups.append([t, 1])
        ref['cases'].append({'file': f'{name}.cif', 'supercell': n, 'ways': total, 'distinct': len(groups), 'multiplicities': sorted(g[1] for g in groups)})
        print(ref['cases'][-1], flush=True)
(out / 'reference.json').write_text(json.dumps(ref, indent=1) + '\n')
