import { paletteColours } from './figurePalettes.js';
// ═══════════════════════════════════════════════════════════════════════════════
// Free Energy Plotter — Data Parser & Processor
// ═══════════════════════════════════════════════════════════════════════════════

/** Column names understood in a header row (case and spaces ignored). */
const COLUMN_NAMES = {
  branch:    /^(step|branch|x|index|n|no|position|pos|stepno|stepnumber|reactioncoordinate|rc)$/,
  subBranch: /^(path|subbranch|sb|route|pathway|series|name|catalyst|system)$/,
  energy:    /^(energy|g|dg|deltag|δg|Δg|e|ev|freeenergy|ge|gev|energyev|freeenergyev|dgev)$/,
  label:     /^(label|state|species|intermediate|adsorbate|text|statelabel|statename)$/,
  electrons: /^(electrons?|ne|nelectrons|electroncount|pairs|he|h\+\/e|h\+e)$/,
};
const norm = h => String(h).toLowerCase().replace(/[\s_\-()[\]]/g, '').replace(/^Δg/i, 'dg');

function splitLine(line) {
  // Commas, semicolons or tabs: split only on those, so labels may contain spaces ("CO2 + *").
  if (/[,;\t]/.test(line)) {
    const out = []; let cur = '', q = false;
    for (const ch of line) {
      if (ch === '"') { q = !q; continue; }
      if (!q && /[,;\t]/.test(ch)) { out.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    out.push(cur.trim());
    return { parts: out, delimited: true };
  }
  return { parts: line.split(/\s+/).filter(Boolean), delimited: false };
}

/**
 * Parse free-energy data into rows [{branch, subBranch, energy, label?, electrons?}].
 *
 *   step, path, energy [, label [, electrons]]      (comma, tab, semicolon or spaces)
 *
 * • A header row with names (step/path/energy/label/electrons, in any order) is recognised;
 *   without a header the columns are step, path, energy, label, electrons.
 * • With spaces as the separator, everything after the energy is the label.
 * • Lines starting with # are comments.
 */
export function parseCSV(text) {
  const rows = [];
  let cols = null;            // column index for each field, from a header row
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const { parts, delimited } = splitLine(line);
    if (parts.length < 3 && !cols) continue;

    // Header row: the first field is not a number
    if (isNaN(Number(parts[0])) && !cols) {
      const found = {};
      parts.forEach((h, i) => {
        const k = norm(h);
        for (const [field, re] of Object.entries(COLUMN_NAMES)) if (found[field] === undefined && re.test(k)) { found[field] = i; break; }
      });
      if (found.branch !== undefined && found.energy !== undefined) {
        // An unrecognised name in the second column is still the path, as in three-column files
        if (found.subBranch === undefined && parts.length >= 3 && !Object.values(found).includes(1)) found.subBranch = 1;
        cols = found;
      }
      continue;
    }
    const c = cols || { branch: 0, subBranch: 1, energy: 2, label: 3, electrons: 4 };
    if (isNaN(Number(parts[c.branch]))) continue;
    const branch = parseInt(parts[c.branch]);
    const subBranch = c.subBranch !== undefined ? String(parts[c.subBranch] ?? '').trim() : 'main';
    const energy = parseFloat(parts[c.energy]);
    if (isNaN(branch) || !subBranch || isNaN(energy)) continue;
    const row = { branch, subBranch, energy };

    let label = c.label !== undefined ? parts[c.label] : undefined;
    let electrons = c.electrons !== undefined ? parts[c.electrons] : undefined;
    if (!cols && !delimited && parts.length > 3) {
      // Spaces as separator: a trailing whole number after a label is the electron count
      const rest = parts.slice(3);
      if (rest.length > 1 && /^\d+$/.test(rest[rest.length - 1])) { electrons = rest.pop(); }
      else electrons = undefined;
      label = rest.join(' ');
    }
    if (label !== undefined && String(label).trim() !== '') row.label = String(label).trim();
    if (electrons !== undefined && String(electrons).trim() !== '' && !isNaN(Number(electrons))) row.electrons = Number(electrons);
    rows.push(row);
  }
  return rows;
}

/** Rows back to text that parseCSV reads (tab-separated, header included when labels are present). */
export function rowsToText(rows) {
  const withLabels = rows.some(r => r.label), withE = rows.some(r => r.electrons != null);
  const head = ['step', 'path', 'energy', ...(withLabels || withE ? ['label'] : []), ...(withE ? ['electrons'] : [])];
  const body = rows.map(r => [r.branch, r.subBranch, r.energy, ...(withLabels || withE ? [r.label ?? ''] : []), ...(withE ? [r.electrons ?? ''] : [])].join('\t'));
  return [head.join('\t'), ...body].join('\n');
}

/**
 * Group rows by subBranch, sort each group by branch index.
 * @returns {Map<string, Array<{branch, energy}>>}
 */
export function groupRows(rows) {
  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.subBranch)) grouped.set(row.subBranch, []);
    grouped.get(row.subBranch).push({ branch: row.branch, energy: row.energy });
  }
  for (const arr of grouped.values()) {
    arr.sort((a, b) => a.branch - b.branch);
  }
  return grouped;
}

/**
 * Sorted list of all unique sub-branch labels.
 */
export function getSubBranches(rows) {
  return [...new Set(rows.map(r => r.subBranch))].sort();
}

/**
 * Sorted list of all unique branch indices (used as x positions).
 */
export function getUniqueBranches(rows) {
  return [...new Set(rows.map(r => r.branch))].sort((a, b) => a - b);
}

/**
 * Compute a nice Y range with padding.
 */
export function getYRange(rows, paddingFrac = 0.15) {
  if (!rows.length) return { min: -2, max: 2 };
  const energies = rows.map(r => r.energy);
  const rawMin   = Math.min(...energies);
  const rawMax   = Math.max(...energies);
  const span     = rawMax - rawMin || 4;
  return { min: rawMin - span * paddingFrac, max: rawMax + span * paddingFrac };
}

/**
 * Compute a "nice" tick interval for a given range and desired tick count.
 */
export function niceInterval(range, targetCount = 5) {
  if (!range || !targetCount) return 1;
  const raw = Math.abs(range) / targetCount;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  let nice;
  if      (norm < 1.5) nice = 1;
  else if (norm < 3)   nice = 2;
  else if (norm < 7)   nice = 5;
  else                  nice = 10;
  return nice * mag;
}

/**
 * Default auto-color palette (publication-friendly).
 */
export const PALETTE = paletteColours('scientific');
