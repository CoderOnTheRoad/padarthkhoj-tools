// ───────────────────────────────────────────────────────
// The band path as the user edits it: checks, the K_POINTS crystal_b card, and the path file.
// A vertex is { label, x, y, z, points, breakAfter? }: `points` rows lead to the next vertex (crystal_b weight).
// Weight 1 before another vertex is a jump, so a path break is points = 1 or breakAfter = true.
// ───────────────────────────────────────────────────────
export const MAX_K_POINTS = 40000;   // npk in pw.x

export const isBreak = point => point.breakAfter === true || (point.breakAfter !== false && Number(point.points) === 1);
const weight = (path, i) => (i === path.length - 1 || isBreak(path[i]) ? 1 : Number(path[i].points));

/** "0.25", "-1/3" → number; anything else stays as typed, so the user sees it and the path is refused. */
export function readCoordinate(text) {
  const raw = String(text ?? '').trim().replace(',', '.').replace('−', '-'), m = /^([+-]?\d*\.?\d+)\s*\/\s*(\d*\.?\d+)$/.exec(raw);
  const value = m ? Number(m[1]) / Number(m[2]) : raw === '' ? NaN : Number(raw);
  return Number.isFinite(value) ? value : String(text ?? '').trim();
}

/** Why this path cannot be used, or ''. */
export function bandPathError(path) {
  if (!Array.isArray(path) || path.length < 2) return 'The path needs at least two points.';
  let segments = 0, total = 1;
  for (let i = 0; i < path.length; i++) {
    const p = path[i], name = `Point ${i + 1}${p.label ? ` (${p.label})` : ''}`;
    if (['x', 'y', 'z'].some(k => p[k] === '' || p[k] === null || p[k] === undefined || typeof p[k] === 'boolean' || !Number.isFinite(Number(p[k])))) return `${name}: enter a number for x, y and z (fractions such as 1/3 are fine).`;
    if (i === path.length - 1) break;
    if (isBreak(p)) { total += 1; continue; }
    if (!Number.isInteger(Number(p.points)) || Number(p.points) < 1 || Number(p.points) > 10000) return `${name}: the number of points to the next one must be a whole number from 1 to 10000.`;
    if (['x', 'y', 'z'].every(k => Math.abs(Number(p[k]) - Number(path[i + 1][k])) < 5e-7)) return `${name} and point ${i + 2} are the same. Change one, or put a break between them.`;
    segments++; total += Number(p.points);
  }
  if (!segments) return 'Every point is followed by a break: connect at least two points.';
  if (total > MAX_K_POINTS) return `The path has ${total} k-points; pw.x takes at most ${MAX_K_POINTS}.`;
  return '';
}

export function bandKPointsCard(path) {
  const error = bandPathError(path); if (error) throw new Error(`Band path: ${error}`);
  return `K_POINTS crystal_b\n${path.length}\n${path.map((p, i) => `  ${['x', 'y', 'z'].map(k => Number(p[k]).toFixed(6)).join(' ')} ${weight(path, i)} !${String(p.label || 'K').replace(/[^A-Za-z0-9Γ_-]/g, '') || 'K'}\n`).join('')}`;
}

/** Rows of the band output (counted from 0) that belong to each connected segment, as pw.x expands crystal_b. */
export function bandSegments(path) {
  const rows = []; let row = 0;
  path.forEach((p, i) => { rows.push(row); row += weight(path, i); });
  return {
    totalPoints: row,
    segments: path.slice(0, -1).flatMap((p, i) => (isBreak(p) ? [] : [{ start: p.label || `K${i + 1}`, end: path[i + 1].label || `K${i + 2}`, firstRow: rows[i], lastRow: rows[i + 1] }])),
  };
}
