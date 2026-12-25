// ───────────────────────────────────────────────────────
// What a pseudopotential file NAME says about its functional. The files themselves are never read,
// so a name without a known label gives '' (not known) and is left out of the comparison.
// ───────────────────────────────────────────────────────
const LABELS = { pbesol: 'PBEsol', revpbe: 'revPBE', pbe: 'PBE', pz: 'LDA', lda: 'LDA', pw91: 'PW91', blyp: 'BLYP', bp: 'BP86', tpss: 'TPSS', wc: 'WC' };
const PATTERN = /[._-](pbesol|revpbe|pbe|pz|lda|pw91|blyp|bp|tpss|wc)(?=[._-])/i;

/** 'PBE', 'PBEsol', 'LDA', 'BLYP' … or '' when the file name does not tell. */
export function pseudoFunctional(filename) {
  const m = PATTERN.exec(String(filename ?? ''));
  return m ? LABELS[m[1].toLowerCase()] : '';
}

/** [[species, file], …] → 'Na BLYP, Cl PBEsol' when the names show more than one functional, otherwise ''. */
export function mixedFunctionals(entries) {
  const known = entries.map(([species, file]) => [species, pseudoFunctional(file)]).filter(([, f]) => f);
  return new Set(known.map(([, f]) => f)).size > 1 ? known.map(([s, f]) => `${s} ${f}`).join(', ') : '';
}
