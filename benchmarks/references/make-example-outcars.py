"""Two made-up OUTCAR files for the Free Energy batch benchmark (no calculation was run).

    python3 benchmarks/references/make-example-outcars.py

They follow the line layout that VASP 6 prints: OUTCAR_example_slab is a 36-atom Cu slab whose relaxation
finished, OUTCAR_example_O the same slab plus one O atom, stopped at NSW. Positions, forces and energies are
random numbers with a fixed seed. ASE reads the files for the reference (make-free-energy-batch-reference.py).
"""
import pathlib

import numpy as np

target = pathlib.Path(__file__).resolve().parents[1] / 'fixtures/free-energy-batch'
rng = np.random.default_rng(20261226)
CELL = np.diag([7.70, 6.67, 22.0])
slab = np.array([[(i + 0.5 * (k % 2)) / 3, (j + 0.5 * ((i + k) % 2)) / 3, 0.10 + 0.095 * k] for k in range(4) for i in range(3) for j in range(3)])


def step(n, positions, energy, last):
    forces = rng.normal(0, 0.004 if last else 0.2, positions.shape)
    rows = '\n'.join(' ' + ''.join(f'{v:13.5f}' for v in p) + '    ' + ''.join(f'{v:14.6f}' for v in f) for p, f in zip(positions, forces))
    free, no_entropy = energy - 0.01832417, energy + 0.01832417
    return f'''
--------------------------------------- Iteration {n:6d}(   7)  ---------------------------------------

 E-fermi :   1.2345     XC(G=0):  -4.5678     alpha+bet : -3.2100

 VOLUME and BASIS-vectors are now :
 -----------------------------------------------------------------------------
  energy-cutoff  :      400.00
  volume of cell :     {np.linalg.det(CELL):9.2f}
      direct lattice vectors                 reciprocal lattice vectors
''' + '\n'.join(' ' + ''.join(f'{v:13.9f}' for v in a) + ' ' + ''.join(f'{v:13.9f}' for v in b) for a, b in zip(CELL, np.linalg.inv(CELL).T)) + f'''

 POSITION                                       TOTAL-FORCE (eV/Angst)
 -----------------------------------------------------------------------------------
{rows}
 -----------------------------------------------------------------------------------
    total drift:                                0.000000      0.000000      0.000000


--------------------------------------------------------------------------------------------------------


  FREE ENERGIE OF THE ION-ELECTRON SYSTEM (eV)
  ---------------------------------------------------
  free  energy   TOTEN  = {free:18.8f} eV

  energy  without entropy= {no_entropy:18.8f}  energy(sigma->0) = {energy:18.8f}
'''


def outcar(name, species, positions, energy, nsw, finished):
    potcar = '\n'.join(f' POTCAR:    PAW_PBE {s} example               ' for s, _, _ in species)
    details = '\n'.join(f'   VRHFIN ={s}: {shell}\n   TITEL  = PAW_PBE {s} example' for s, _, shell in species)
    text = f''' vasp.6.0.0 example file, made by benchmarks/references/make-example-outcars.py; no calculation was run
 executed on   example   date 2026.12.26  00:00:00

 INCAR:
   NSW = {nsw}
   IBRION = 2
{potcar}
{potcar}
{details}

   k-points           NKPTS =      1   k-points in BZ     NKDIM =      1   number of bands    NBANDS=    240
   ions per type =            {''.join(f'{n:4d}' for _, n, _ in species)}

   ISPIN  =      1    spin polarized calculation?
   NSW    =    {nsw:3d}    number of steps for IOM
   IBRION =      2    ionic relax: 0-MD 1-quasi-New 2-CG

 k-points in reciprocal lattice and weights: Gamma
   0.00000000  0.00000000  0.00000000       1.000
'''
    steps = 3
    for n in range(1, steps + 1):
        moved = positions + rng.normal(0, 0.02 / n, positions.shape)
        text += step(n, moved, energy + 0.35 * (steps - n) ** 2, n == steps and finished)
    if finished:
        text += '\n reached required accuracy - stopping structural energy minimisation\n'
    text += '\n\n General timing and accounting informations for this job:\n ========================================================\n'
    (target / name).write_text(text)


clean = slab @ CELL
outcar('OUTCAR_example_slab', [('Cu', 36, 'd10 p1')], clean, -134.27518346, 100, True)
outcar('OUTCAR_example_O', [('Cu', 36, 'd10 p1'), ('O', 1, 's2p4')], np.vstack([clean, [3.85, 3.33, 9.95]]), -139.80364912, 3, False)
print('written to', target)
