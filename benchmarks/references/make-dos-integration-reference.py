"""NumPy / SciPy / pymatgen reference for DOS window integration and display smoothing.

Reads the real VASP DOSCAR fixtures in benchmarks/fixtures/dos-pipeline/vasp-real and writes
integration-reference.json next to their manifest with, for each dataset:
  * VASP's own integrated DOS (DOSCAR column) interpolated at E_F  → number of valence electrons
  * numpy.trapezoid of the total DOS up to E_F (end point interpolated)
  * numpy window integrals (spin up, |down|, sum) for fixed windows around E_F
  * pymatgen Dos.get_smeared_densities (Gaussian, σ = 0.1 eV) sampled on the grid
  * pymatgen Dos.get_cbm_vbm / get_gap with an absolute DOS tolerance
  * SciPy savgol_filter (mode='interp') and uniform_filter1d (adjacent averaging), sampled on the grid

    python3 -m pip install numpy scipy pymatgen
    python3 benchmarks/references/make-dos-integration-reference.py
"""
import json
import pathlib

import numpy as np
import pymatgen
import scipy
from scipy.ndimage import uniform_filter1d
from scipy.signal import savgol_filter
from pymatgen.electronic_structure.core import Spin
from pymatgen.electronic_structure.dos import Dos

folder = pathlib.Path(__file__).resolve().parents[1] / 'fixtures' / 'dos-pipeline' / 'vasp-real'
manifest = json.loads((folder / 'manifest.json').read_text())
SIGMA = 0.1
SG_WINDOW, SG_ORDER, AVG_WINDOW = 11, 3, 11
GAP_TOL = 1e-3


def trapz_window(e, y, a, b):
    """∫_a^b y dE with linear interpolation at the window ends (same rule as the app)."""
    a, b = max(a, e[0]), min(b, e[-1])
    if b <= a:
        return 0.0
    inside = (e > a) & (e < b)
    x = np.concatenate(([a], e[inside], [b]))
    v = np.concatenate(([np.interp(a, e, y)], y[inside], [np.interp(b, e, y)]))
    return float(np.trapezoid(v, x))


def read_total(path):
    lines = [line for line in path.read_text().splitlines() if line.strip()]
    header = lines[5].split()
    nedos, efermi = int(float(header[2])), float(header[3])
    rows = np.array([[float(v) for v in line.split()] for line in lines[6:6 + nedos]])
    return efermi, rows


out = []
for ds in manifest['datasets']:
    efermi, rows = read_total(folder / ds['directory'] / ds['doscar'])
    e = rows[:, 0]
    spin = rows.shape[1] == 5
    up = rows[:, 1]
    down = rows[:, 2] if spin else None
    total = up + np.abs(down) if spin else up
    idos = rows[:, 3] + rows[:, 4] if spin else rows[:, 2]

    windows = [[float(e[0]), efermi], [efermi - 1.0, efermi + 1.0], [efermi - 5.0, efermi], [efermi, efermi + 3.0]]
    integrals = []
    for a, b in windows:
        item = {'eMin': a, 'eMax': b, 'total': trapz_window(e, total, a, b)}
        if spin:
            item['up'] = trapz_window(e, up, a, b)
            item['down'] = abs(trapz_window(e, down, a, b))
        integrals.append(item)

    densities = {Spin.up: up}
    if spin:
        densities[Spin.down] = np.abs(down)
    dos = Dos(efermi, e, densities)
    smeared = dos.get_smeared_densities(SIGMA)
    smeared_total = smeared[Spin.up] + (smeared[Spin.down] if spin else 0)
    cbm, vbm = dos.get_cbm_vbm(tol=GAP_TOL)
    gap = dos.get_gap(tol=GAP_TOL)
    step = 10
    out.append({
        'id': ds['id'], 'spinMode': 'spin' if spin else 'non-spin', 'fermiEnergyEv': efermi, 'points': int(len(e)),
        'vaspIdosAtFermi': float(np.interp(efermi, e, idos)),
        'numpyTrapzToFermi': trapz_window(e, total, e[0], efermi),
        'numpyTrapzFullGrid': float(np.trapezoid(total, e)),
        'windows': integrals,
        'smearing': {'kind': 'gaussian', 'sigmaEv': SIGMA, 'method': 'pymatgen Dos.get_smeared_densities (scipy gaussian_filter1d)',
                     'sampleStep': step, 'samples': [float(v) for v in smeared_total[::step]]},
        'savgol': {'window': SG_WINDOW, 'order': SG_ORDER, 'method': "scipy.signal.savgol_filter(mode='interp')",
                   'sampleStep': step, 'samples': [float(v) for v in savgol_filter(total, SG_WINDOW, SG_ORDER, mode='interp')[::step]]},
        'average': {'window': AVG_WINDOW, 'method': "scipy.ndimage.uniform_filter1d (interior points only)",
                    'sampleStep': step, 'samples': [float(v) for v in uniform_filter1d(total, AVG_WINDOW)[::step]]},
        'pymatgenEdges': {'tol': GAP_TOL, 'vbm': float(vbm), 'cbm': float(cbm), 'gap': float(gap)},
    })

reference = {'generator': f'NumPy {np.__version__}, SciPy {scipy.__version__}, pymatgen {pymatgen.core.__version__}', 'datasets': out}
(folder / 'integration-reference.json').write_text(json.dumps(reference, indent=1) + '\n')
for item in out:
    print(item['id'], 'IDOS(E_F) =', round(item['vaspIdosAtFermi'], 4), 'trapz =', round(item['numpyTrapzToFermi'], 4), 'gap =', item['pymatgenEdges'])
