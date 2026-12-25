"""Symmetrised CIFs of centred crystals for the QE-generator and band-path checks.

Each structure is built with ASE (ase.spacegroup.crystal) in its conventional cell; spglib gives the
space-group operations, and the CIF lists the asymmetric unit with those operations, as a database CIF would.

    pip install ase==3.29.0 spglib==2.8.0
    python3 benchmarks/references/make-centred-cifs.py
"""
import pathlib
import numpy as np
import spglib
from ase.spacegroup import crystal

out = pathlib.Path(__file__).resolve().parents[1] / 'fixtures' / 'band-paths' / 'centred'
out.mkdir(parents=True, exist_ok=True)

S = {
    'Fe_bcc': (['Fe'], [(0, 0, 0)], 229, [2.87, 2.87, 2.87, 90, 90, 90]),
    'NaCl': (['Na', 'Cl'], [(0, 0, 0), (0.5, 0.5, 0.5)], 225, [5.64, 5.64, 5.64, 90, 90, 90]),
    'Si_diamond': (['Si'], [(0, 0, 0)], 227, [5.43, 5.43, 5.43, 90, 90, 90]),
    'TiO2_anatase': (['Ti', 'O'], [(0, 0, 0), (0, 0, 0.2083)], 141, [3.785, 3.785, 9.514, 90, 90, 90]),
    'In_bct': (['In'], [(0, 0, 0)], 139, [3.25, 3.25, 4.95, 90, 90, 90]),
    'alpha_U': (['U'], [(0, 0.1025, 0.25)], 63, [2.854, 5.869, 4.955, 90, 90, 90]),
    'TiSi2_Fddd': (['Ti', 'Si'], [(0.125, 0.125, 0.125), (0.4615, 0.125, 0.125)], 70, [4.80, 8.27, 8.55, 90, 90, 90]),
    'Immm_example': (['Ni', 'B'], [(0, 0, 0), (0.25, 0, 0.5)], 71, [3.0, 4.2, 5.5, 90, 90, 90]),
    'C2m_example': (['Fe', 'O'], [(0, 0.2, 0), (0.3, 0, 0.25)], 12, [9.5, 3.0, 5.2, 90, 104.5, 90]),
    'Bi_R3m_hex': (['Bi'], [(0, 0, 0.2339)], 166, [4.546, 4.546, 11.862, 90, 90, 120]),
}
for name, (symbols, basis, sg, cellpar) in S.items():
    atoms = crystal(symbols, basis, spacegroup=sg, cellpar=cellpar)
    ds = spglib.get_symmetry_dataset((atoms.cell[:], atoms.get_scaled_positions(), atoms.numbers), symprec=1e-4)
    ops = []
    for R, t in zip(ds.rotations, ds.translations):
        terms = []
        for i in range(3):
            parts = []
            for j, xyz in enumerate('xyz'):
                if R[i][j] == 1: parts.append(f'+{xyz}')
                elif R[i][j] == -1: parts.append(f'-{xyz}')
            tt = t[i] % 1
            if abs(tt) > 1e-6 and abs(tt - 1) > 1e-6:
                from fractions import Fraction
                parts.append('+' + str(Fraction(tt).limit_denominator(12)))
            terms.append(''.join(parts).lstrip('+'))
        ops.append(', '.join(terms))
    seen = sorted(set(ds.equivalent_atoms))
    a, b, c, al, be, ga = atoms.cell.cellpar()
    lines = [f'data_{name}', f'_symmetry_space_group_name_H-M \'{ds.international}\'', f'_symmetry_Int_Tables_number {ds.number}',
             f'_cell_length_a {a:.6f}', f'_cell_length_b {b:.6f}', f'_cell_length_c {c:.6f}',
             f'_cell_angle_alpha {al:.4f}', f'_cell_angle_beta {be:.4f}', f'_cell_angle_gamma {ga:.4f}',
             'loop_', '_symmetry_equiv_pos_as_xyz'] + [f"'{o}'" for o in ops] + \
            ['loop_', '_atom_site_label', '_atom_site_type_symbol', '_atom_site_fract_x', '_atom_site_fract_y', '_atom_site_fract_z']
    pos = atoms.get_scaled_positions()
    for k, i in enumerate(seen):
        lines.append(f'{atoms[i].symbol}{k + 1} {atoms[i].symbol} {pos[i][0]:.6f} {pos[i][1]:.6f} {pos[i][2]:.6f}')
    (out / f'{name}.cif').write_text('\n'.join(lines) + '\n')
    print(name, ds.international, len(atoms), 'atoms in the conventional cell')
