// ─────────────────────────────────────────────────────────────────────────────
// Error explainer for Quantum ESPRESSO runs: known messages → cause and what to try.
// Pattern table only (works without a model); the ✦ Assistant can add a friendlier
// explanation when a model is on.
// ─────────────────────────────────────────────────────────────────────────────

/** [id, pattern, title, cause, fixes[]]. */
export const QE_ERRORS = [
  ['scf-not-converged', /convergence NOT achieved after \d+ iterations|scf not converged|SCF correction compared to forces is large/i, 'SCF did not converge',
    'The self-consistency loop reached electron_maxstep without meeting conv_thr (charge sloshing in slabs, magnetism, metals with too little smearing, or a poor starting geometry).',
    ['Lower mixing_beta (0.1–0.3) and try mixing_mode = \'local-TF\' for slabs / surfaces.', 'Raise electron_maxstep (200–300).', 'Use occupations = \'smearing\' with degauss 0.01–0.02 Ry for metals.', 'For spin-polarised runs, check starting_magnetization.', 'Restart from the last charge density (startingpot = \'file\') or a slightly different geometry.']],
  ['cholesky', /cdiaghg|rdiaghg|problems computing cholesky|S matrix not positive definite|eigenvectors failed to converge/i, 'Diagonalisation failed (cdiaghg / Cholesky)',
    'The overlap matrix became singular: often atoms that are too close, a broken cell, ghost states of a pseudopotential, or too few bands.',
    ['Check the structure: atoms on top of each other, wrong units in ATOMIC_POSITIONS (crystal vs angstrom), or a wrong cell.', "Try diagonalization = 'cg' (slower, more robust) or 'ppcg'.", 'Increase ecutwfc a little, or nbnd.', 'Use other pseudopotentials if the problem stays.']],
  ['too-close', /atoms? \d+ and \d+ (are|is) (too close|overlapping)|wrong atomic positions|too close/i, 'Atoms too close',
    'Two atoms are (nearly) on top of each other — usually a units mix-up or duplicated atoms at the cell edge.',
    ['Check ATOMIC_POSITIONS units ({crystal} vs {angstrom}) and the cell.', 'Remove duplicate atoms (e.g. both x = 0 and x = 1 in crystal units).', 'Open the structure in the Builder to look at it.']],
  ['bfgs-failed', /bfgs failed|history already reset|trust radius too small|bfgs converged.*but.*not/i, 'BFGS relaxation stalled',
    'The relaxation cannot lower the energy further along the forces — typically noisy forces (loose SCF), a very flat energy surface, or conv thresholds tighter than the numerical noise.',
    ['Tighten conv_thr (1.0d-8 to 1.0d-10) so forces are accurate.', 'Loosen forc_conv_thr a bit (1.0d-3) if the structure is already close.', 'Restart from the last positions; try ion_dynamics = \'damp\' if it repeats.', 'Check upscale / trust_radius_min in &IONS.']],
  ['wall-time', /Maximum CPU time exceeded|max_seconds|time limit|DUE TO TIME LIMIT|CANCELLED AT/i, 'Stopped by the time limit',
    'The run used up max_seconds or the queue wall time.',
    ["Set max_seconds a little below the wall time so pw.x writes restart files, then rerun with restart_mode = 'restart'.", 'Use the Interrupted Run Fixer (QE Output Studio) to continue from the last geometry.', 'Ask for more time or more cores / k-point pools (-nk).']],
  ['memory', /Cannot allocate|out of memory|allocation failed|oom-kill|killed.*memory|SIGKILL/i, 'Out of memory',
    'The job needed more memory than available (large cut-offs, many k-points or bands, or too few nodes).',
    ['Use more nodes / cores, or k-point pools (-nk) and linear-algebra groups (-nd).', 'Lower ecutrho if it is much higher than needed.', "Set disk_io = 'low' or 'none' is not a fix for memory; reduce nbnd if it was raised."]],
  ['pseudo-missing', /file .*(upf|UPF).* (not found|cannot be opened)|readpp|error reading pseudo|pseudo file .* not found|cannot open file/i, 'Pseudopotential not found',
    'pw.x cannot open a file named in ATOMIC_SPECIES in pseudo_dir.',
    ['Check pseudo_dir (absolute path is safest) and the exact file names, including upper / lower case.', 'Make sure the files are copied to the cluster.']],
  ['wrong-ntyp', /ntyp.*(wrong|exceed)|wrong number of species|reading atomic species|atomic species.*not found|ntyp too large/i, 'Atom types do not match',
    'ntyp does not match the ATOMIC_SPECIES lines, or an atom in ATOMIC_POSITIONS has no species line.',
    ['Make ntyp equal to the number of ATOMIC_SPECIES lines.', 'Every symbol in ATOMIC_POSITIONS (e.g. Fe1, Fe2) needs its own species line.']],
  ['wrong-nat', /wrong number of atoms|reading atomic positions|nat.*(wrong|mismatch)|end of file while reading.*positions/i, 'Atom count does not match',
    'nat does not match the lines in ATOMIC_POSITIONS (or a line cannot be read).',
    ['Make nat equal to the number of ATOMIC_POSITIONS lines.', 'Look for stray text or missing coordinates in that card.']],
  ['namelist', /reading namelist|error reading namelist|namelist.*(not found|wrong)|bad line in namelist|variable .* not found in namelist/i, 'Namelist cannot be read',
    'A typo or a parameter in the wrong namelist (e.g. ecutwfc in &CONTROL), a missing "/" or a comma problem.',
    ['Check the spelling of every parameter and that it is in the right namelist (see the QE input helper).', 'Every namelist must end with a line "/".', 'Strings need quotes: calculation = \'scf\'.']],
  ['symmetry', /symmetry operation .* not compatible|fractional translation not allowed|wrong symmetry|sym_base|not orthogonal operation/i, 'Symmetry problem',
    'The positions break the symmetry pw.x found, or a fractional translation is not compatible with the FFT grid.',
    ['Symmetrise the structure (Builder → Symmetry) or set nosym = .true.', 'use_all_frac = .true. or force_symmorphic = .true. can help.']],
  ['charge-wrong', /charge is wrong|negative rho|negative starting charge|integrated charge/i, 'Charge looks wrong',
    'The starting or integrated charge is negative / far from the electron count — usually too low ecutrho for ultrasoft / PAW, or a bad starting guess.',
    ['Raise ecutrho to 8–12 × ecutwfc for USPP / PAW.', "Small negative charge at the start is often harmless; if it grows, try startingwfc = 'atomic+random'."]],
  ['smearing-needed', /the system is metallic, specify occupations|smearing.*required|fixed occupations.*metal/i, 'Metal with fixed occupations',
    'The cell looks metallic (no gap) but occupations = \'fixed\'.',
    ["Use occupations = 'smearing', smearing = 'mv', degauss = 0.01."]],
  ['k-points', /k-points? (not|non) (compatible|found)|too many k-points|nks.*exceed|wrong k points/i, 'k-points problem',
    'The k-point list or grid cannot be used (e.g. a band path for an scf run, or too many points).',
    ['scf: use K_POINTS automatic. Bands: use calculation = \'bands\' with the path.', 'Check the numbers on the K_POINTS lines.']],
  ['mpi', /MPI_ABORT|mpirun noticed|Abort\(\d+\)|application called MPI_Abort|segmentation fault|SIGSEGV/i, 'MPI abort / crash',
    'The run stopped on one process; the real message is usually a few lines above in the output or in CRASH.',
    ['Open the CRASH file in the run folder and paste its message here.', 'Segmentation faults often mean too little stack memory (ulimit -s unlimited) or a build problem.']],
  ['restart', /restart.*(not found|cannot|failed)|reading xml|error reading .*\.save|data-file-schema/i, 'Cannot read restart / save files',
    'nscf, bands, projwfc or a restart cannot read prefix.save in outdir.',
    ['Use the same prefix and outdir as the scf run.', 'Do not mix QE versions between the scf and the next step.']],
];

/** Explanations for any known messages in a text: [{ id, title, cause, fixes, line }]. */
export function explainQeError(text) {
  const src = String(text || ''), lines = src.split(/\r?\n/), out = [];
  for (const [id, re, title, cause, fixes] of QE_ERRORS) {
    if (!re.test(src)) continue;
    const line = lines.find(l => re.test(l))?.trim().slice(0, 200) || '';
    out.push({ id, title, cause, fixes, line });
  }
  return out;
}

/** Does this text look like a pasted error / log (not a request)? */
export function looksLikeQeError(text) {
  const s = String(text || '');
  return /%{5,}|Error in routine|^\s*Error\b|MPI_ABORT|convergence NOT achieved|cdiaghg|Cannot allocate|SIGSEGV|CRASH/im.test(s) || (s.length > 120 && explainQeError(s).length > 0);
}
