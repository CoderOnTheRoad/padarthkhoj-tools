"""SeeK-path reference for the band-path benchmark: pip install seekpath==2.2.2
Writes benchmarks/fixtures/band-paths/seekpath.json (paths in the basis of the listed input cell, HPKOT recipe,
time reversal on). Space-group cells: two general positions of every space group in its standard setting."""
import json, os
import numpy as np, seekpath, spglib

CASES = {}
def add(name, cell, pos, num):
    r = seekpath.get_path_orig_cell((np.array(cell).tolist(), np.array(pos).tolist(), list(map(int, num))))
    CASES[name] = dict(cell=np.round(cell, 10).tolist(), positions=np.round(pos, 10).tolist(), numbers=list(map(int, num)), bravais=r['bravais_lattice_extended'],
                       number=int(r['spacegroup_number']), path=[list(s) for s in r['path']], points={k: np.round(v, 10).tolist() for k, v in r['point_coords'].items()})
u = .305
add('TiO2 rutile (six atoms, response Table R7)', np.diag([4.6, 4.6, 3.]), [[0, 0, 0], [.5, .5, .5], [u, u, 0], [1-u, 1-u, 0], [.5+u, .5-u, .5], [.5-u, .5+u, .5]], [22, 22, 8, 8, 8, 8])
hexa = lambda a, c: [[a, 0, 0], [-a/2, a*3**.5/2, 0], [0, 0, c]]
add('primitive cubic', np.eye(3)*3, [[0, 0, 0]], [84]); add('primitive tetragonal', np.diag([3., 3, 5]), [[0, 0, 0]], [84])
add('primitive orthorhombic', np.diag([3., 4, 5]), [[0, 0, 0]], [84]); add('primitive hexagonal', hexa(3, 5), [[0, 0, 0]], [84])
add('fcc', [[0, 2, 2], [2, 0, 2], [2, 2, 0]], [[0, 0, 0]], [29]); add('bcc', [[-1.5, 1.5, 1.5], [1.5, -1.5, 1.5], [1.5, 1.5, -1.5]], [[0, 0, 0]], [26])
v = .385; S = np.array([[v, v, v], [.5-v, -v, .5+v], [-v, .5+v, .5-v], [.5+v, .5-v, -v]])
add('FeS2 pyrite (Pa-3)', np.eye(3)*5.418, np.vstack([[[0, 0, 0], [0, .5, .5], [.5, 0, .5], [.5, .5, 0]], S % 1, -S % 1]), [26]*4+[16]*8)

def system(n): return next(s for m, s in [(2, 'a'), (15, 'm'), (74, 'o'), (142, 't'), (194, 'h'), (230, 'c')] if n <= m)
seen = set(); groups = {}
for hall in range(1, 531):
    t = spglib.get_spacegroup_type(hall); n = t['number'] if isinstance(t, dict) else t.number
    if n in seen: continue
    symbol = t['international_short'] if isinstance(t, dict) else t.international_short
    choice = t['choice'] if isinstance(t, dict) else t.choice
    seen.add(n); s = system(n)
    if s in 'am': continue   # the standard path follows from the cell metric alone
    cell = {'o': np.diag([5., 6.1, 7.3]), 't': np.diag([5.2, 5.2, 7.7]), 'c': np.eye(3)*6., 'h': np.array(hexa(5.1, 7.9))}[s]
    ops = spglib.get_symmetry_from_database(hall)
    pos, num = [], []
    for z, x in ((14, [.127, .043, .219]), (8, [.311, .168, .087])):
        for R, tr in zip(ops['rotations'], ops['translations']):
            p = (R @ x + tr) % 1
            if not any(np.abs((p-q+.5) % 1-.5).max() < 1e-6 for q, zz in zip(pos, num) if zz == z): pos.append(p); num.append(z)
    prim = spglib.find_primitive((cell, pos, num), symprec=1e-5)
    r = seekpath.get_path_orig_cell((prim[0].tolist(), prim[1].tolist(), [int(z) for z in prim[2]]))
    if r['spacegroup_number'] != n: raise SystemExit(f'{symbol}: found {r["spacegroup_number"]}')
    groups[str(n)] = dict(symbol=symbol, bravais=r['bravais_lattice_extended'], cell=np.round(prim[0], 10).tolist(), extended=any(k in r['point_coords'] for k in ('X_1', 'W_2', 'H_2')) and r['bravais_lattice_extended'] in ('cP1', 'cF1', 'hP1'),
                          rotations=[np.array(R).tolist() for R in {str(R.tolist()): R for R in spglib.get_symmetry(prim, symprec=1e-5)['rotations']}.values()])
out = dict(provenance=dict(generator=f'SeeK-path {seekpath.__version__} / spglib {spglib.__version__}', recipe='HPKOT', api='get_path_orig_cell', settings=dict(with_time_reversal=True, symprec=1e-5, threshold=1e-7),
           publication='https://doi.org/10.1016/j.commatsci.2016.10.015'), cases=CASES, spaceGroups=groups)
here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, '../fixtures/band-paths/seekpath.json'), 'w') as f: json.dump(out, f, separators=(',', ':')); f.write('\n')
print(len(CASES), 'cases,', len(groups), 'space groups')
