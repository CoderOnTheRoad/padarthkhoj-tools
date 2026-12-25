// ─────────────────────────────────────────────────────────────────────────────
// Data import for the Data Plotter: delimited text (CSV, TSV, .txt/.dat/.xy, QE
// and VASP-style columns), pasted cells from Excel/Origin, and .xlsx workbooks
// (read with JSZip, already a dependency — no extra library).
//
// Everything here is pure (no DOM), so it is tested in node.
// ─────────────────────────────────────────────────────────────────────────────

export const DELIMITERS = Object.freeze({ auto: 'Auto', ',': 'Comma', '\t': 'Tab', ';': 'Semicolon', ws: 'Space(s)', '|': 'Bar |' });

/** Column letters as in Excel/Origin: 0 → A, 25 → Z, 26 → AA. */
export function colLetter(i) {
  let s = '', n = i + 1;
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/** Index of a column letter ('A' → 0, 'AA' → 26); −1 when it is not a letter name. */
export function letterIndex(name) {
  if (!/^[A-Za-z]{1,3}$/.test(String(name))) return -1;
  return String(name).toUpperCase().split('').reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
}

/**
 * A cell as a number when it is one, else null. Accepts 1.5, -2e-3, 1,5 (decimal comma),
 * Fortran 1.5D-03, NaN/inf, and thousands separators only when they cannot be decimals.
 */
export function toNumber(text, decimalComma = false) {
  if (typeof text === 'number') return Number.isFinite(text) ? text : null;
  let t = String(text ?? '').trim();
  if (!t) return null;
  if (/^[+-]?(inf|infinity)$/i.test(t)) return null;
  if (/^nan$/i.test(t)) return null;
  if (decimalComma) t = t.replace(/\./g, '').replace(',', '.');
  t = t.replace(/^([+-]?\d*\.?\d+)[dD]([+-]?\d+)$/, '$1e$2');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

const isComment = (line, comment) => { const t = line.trimStart(); return Boolean(t) && comment.split('').some(c => c && t.startsWith(c)); };

/**
 * A date/time cell as ms since 1970 (UTC), else null. Accepts ISO (2024-01-31, 2024-01-31T12:00:05Z,
 * 2024-01-31 12:00), 2024/01/31, and day-first 31.01.2024 / 31/01/2024 (with an optional time).
 */
export function parseDate(text) {
  const t = String(text ?? '').trim();
  if (!t || /^[+-]?\d+(\.\d+)?$/.test(t)) return null;
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(t);
  let y, mo, d, h, mi, sec, tz = null;
  if (m) { [, y, mo, d] = m; h = m[4] || 0; mi = m[5] || 0; sec = m[6] || 0; tz = m[7] || null; }
  else if ((m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?)?$/.exec(t))) { [, d, mo, y] = m; h = m[4] || 0; mi = m[5] || 0; sec = m[6] || 0; }
  else return null;
  [y, mo, d, h, mi] = [y, mo, d, h, mi].map(Number); sec = Number(sec);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sec >= 61) return null;
  let ms = Date.UTC(y, mo - 1, d, h, mi, Math.floor(sec), Math.round((sec % 1) * 1000));
  if (tz && tz.toUpperCase() !== 'Z') { const s = tz[0] === '-' ? -1 : 1, hh = Number(tz.slice(1, 3)), mm = Number(tz.slice(-2)); ms -= s * (hh * 60 + mm) * 60000; }
  return Number.isFinite(ms) ? ms : null;
}

/** ms → "2024-01-31" or "2024-01-31 12:00:05" (UTC). */
export function formatDate(ms, withTime = null) {
  if (!Number.isFinite(ms)) return '';
  const iso = new Date(ms).toISOString(), day = iso.slice(0, 10), time = iso.slice(11, 19).replace(/:00$/, '');
  return withTime === false || (withTime === null && iso.slice(11, 23) === '00:00:00.000') ? day : `${day} ${time}`;
}

/** Split one line by a delimiter ('ws' = runs of spaces/tabs). Quoted CSV fields keep their delimiters. */
export function splitLine(line, delimiter) {
  if (delimiter === 'ws') return line.trim().split(/\s+/).filter(s => s !== '');
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"' && cur.trim() === '') { q = true; cur = ''; }
    else if (c === delimiter) { out.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/** The delimiter that gives the most consistent number of fields (≥ 2) over the data lines. */
export function detectDelimiter(lines) {
  const sample = lines.slice(0, 60);
  let best = 'ws', bestScore = -1;
  for (const d of ['\t', ',', ';', '|', 'ws']) {
    const counts = sample.map(l => splitLine(l, d).length);
    if (!counts.length) continue;
    const mode = [...counts].sort((a, b) => counts.filter(x => x === b).length - counts.filter(x => x === a).length)[0];
    if (mode < 2) continue;
    const share = counts.filter(c => c === mode).length / counts.length;
    // cells that look like numbers (a decimal comma counts): a comma used as decimal mark splits numbers apart
    const cells = sample.flatMap(l => splitLine(l, d)).filter(c => c !== '');
    const numeric = cells.length ? cells.filter(c => /^[+-]?[\d.,]*\d([eEdD][+-]?\d+)?$/.test(c)).length / cells.length : 0;
    const score = share * 10 + numeric * 5 + Math.min(mode, 20) * 0.01;
    if (score > bestScore + 1e-9) { best = d; bestScore = score; }
  }
  return best;
}

/** True when numbers in the lines use a decimal comma (1,5) with a non-comma delimiter. */
export function detectDecimalComma(lines, delimiter) {
  if (delimiter === ',') return false;
  const cells = lines.slice(0, 40).flatMap(l => splitLine(l, delimiter));
  const comma = cells.filter(c => /^[+-]?\d+,\d+([eE][+-]?\d+)?$/.test(c)).length;
  const dot = cells.filter(c => /^[+-]?\d*\.\d+([eE][+-]?\d+)?$/.test(c)).length;
  return comma > 0 && comma > dot;
}

const UNIT_WORDS = /^(\(.*\)|\[.*\]|ev|mev|ry|ha|hartree|k|kelvin|a\.?u\.?|arb\.?\s*units?|%|deg|°|rad|nm|å|a|angstrom|cm-1|cm⁻¹|s|ms|ns|ps|fs|hz|thz|ghz|v|mv|ma|a\/cm2|ma\/cm2|j|kj\/mol|kcal\/mol|pa|gpa|mpa|bar|atm|g|kg|mol|m|cm|mm|µm|um|states\/ev|counts|cps|intensity|a\.u\.|—|-)$/i;

/**
 * Turn rows of cells (strings or numbers) into columns. header: 'auto' | true | false.
 * Returns { columns: [{ name, units, values }], headerRows }.
 */
export function rowsToColumns(rows, { header = 'auto', units = 'auto', decimalComma = false } = {}) {
  rows = rows.filter(r => r.some(c => String(c ?? '').trim() !== ''));
  const width = Math.max(0, ...rows.map(r => r.length));
  const numericShare = r => { const cells = r.filter(c => String(c ?? '').trim() !== ''); return cells.length ? cells.filter(c => toNumber(c, decimalComma) !== null).length / cells.length : 0; };
  let names = null, unitRow = null, start = 0;
  const firstText = rows.length && numericShare(rows[0]) < 0.5;
  if (header === true || (header === 'auto' && firstText && rows.length > 1)) { names = rows[0]; start = 1; }
  // a units row holds no numbers and mostly unit words ("eV", "(K)"); a data row such as "V, C4, 0.38, MLR" is not one
  const unitLike = r => { const cells = r.map(c => String(c ?? '').trim()).filter(Boolean); return cells.length > 0 && numericShare(r) === 0 && cells.filter(c => UNIT_WORDS.test(c)).length * 2 >= cells.length; };
  if (names && rows[start] && (units === true || (units === 'auto' && unitLike(rows[start])))) { unitRow = rows[start]; start++; }
  const columns = Array.from({ length: width }, (_, j) => {
    let name = String(names?.[j] ?? '').trim();
    let unit = String(unitRow?.[j] ?? '').trim();
    // "Energy (eV)" → name Energy, units eV
    const m = !unit && /^(.*?)\s*[([]\s*([^)\]]+)\s*[)\]]\s*$/.exec(name);
    if (m && m[1]) { name = m[1]; unit = m[2]; }
    const raw = rows.slice(start).map(r => r[j]);
    const nums = raw.map(c => toNumber(c, decimalComma));
    const numeric = raw.filter(c => String(c ?? '').trim() !== '').length === 0 || nums.filter(v => v !== null).length >= raw.filter(c => String(c ?? '').trim() !== '').length * 0.6;
    if (!numeric) {
      // True / False columns (pandas booleans) become 1 / 0, shown as True / False
      const filledB = raw.filter(c => String(c ?? '').trim() !== '');
      if (filledB.length && filledB.every(c => /^(true|false)$/i.test(String(c).trim()))) return { name, units: unit, values: raw.map(c => { const t = String(c ?? '').trim().toLowerCase(); return t === 'true' ? 1 : t === 'false' ? 0 : null; }), bool: true };
      // dates and times (ISO 2024-01-31, 2024/01/31 12:00, 31.01.2024 …) become times in ms, shown as dates
      const filled = raw.filter(c => String(c ?? '').trim() !== ''), dates = raw.map(c => parseDate(c));
      if (filled.length && dates.filter(v => v !== null).length >= filled.length * 0.8) return { name, units: unit, values: dates, date: true };
    }
    return { name, units: unit, values: numeric ? nums : raw.map(c => (c === undefined || c === null ? '' : String(c))), text: !numeric };
  });
  return { columns, headerRows: start };
}

/**
 * Parse delimited text. opts: delimiter ('auto' | ',' | '\t' | ';' | '|' | 'ws' | any single character),
 * comment (characters that start a comment line, default '#%!'), skip (lines to skip first),
 * header / units ('auto' | true | false), decimalComma ('auto' | true | false).
 * Returns { columns, delimiter, decimalComma, headerRows, skipped, rows }.
 */
export function parseDelimited(text, { delimiter = 'auto', comment = '#%!', skip = 0, header = 'auto', units = 'auto', decimalComma = 'auto', maxRows = Infinity } = {}) {
  const all = String(text ?? '').replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  const lines = [];
  let skipped = 0;
  all.forEach((l, i) => { if (i < skip) { skipped++; return; } if (!l.trim()) return; if (isComment(l, comment)) { skipped++; return; } lines.push(l); });
  const d = delimiter === 'auto' ? detectDelimiter(lines.filter(l => !/[a-df-z]{3}/i.test(l)).length ? lines.filter(l => !/[a-df-z]{3}/i.test(l)) : lines) : delimiter;
  const dc = decimalComma === 'auto' ? detectDecimalComma(lines, d) : Boolean(decimalComma);
  const rows = lines.slice(0, maxRows === Infinity ? undefined : maxRows + 2).map(l => splitLine(l, d));
  const { columns, headerRows } = rowsToColumns(rows, { header, units, decimalComma: dc });
  return { columns, delimiter: d, decimalComma: dc, headerRows, skipped, rows };
}

/** Cells pasted from Excel, Origin, Sheets or a text editor (tab first, then the usual detection). */
export function parsePaste(text, opts = {}) {
  const lines = String(text ?? '').split(/\r\n|\r|\n/).filter(l => l.trim());
  const tabbed = lines.length && lines.every(l => l.includes('\t'));
  return parseDelimited(text, { ...opts, delimiter: opts.delimiter && opts.delimiter !== 'auto' ? opts.delimiter : tabbed ? '\t' : 'auto' });
}

// ── .xlsx (Office Open XML) ──────────────────────────────────────────────────

const xmlText = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

/** Shared strings table of a workbook. */
export function parseSharedStrings(xml) {
  const out = [];
  for (const si of String(xml || '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) out.push([...si[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(t => xmlText(t[1])).join(''));
  return out;
}

/** Rows of one worksheet XML as arrays of cell values (numbers, strings or ''). */
export function parseSheetXml(xml, shared = []) {
  const rows = [];
  for (const row of String(xml || '').matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b([^>]*)\/>/g)) {
    const attrs = row[1] || row[3] || '';
    const r = Number(/\br="(\d+)"/.exec(attrs)?.[1] || rows.length + 1) - 1;
    const cells = [];
    for (const c of (row[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = c[1], body = c[2] || '';
      const ref = /\br="([A-Z]+)\d+"/.exec(a)?.[1];
      const j = ref ? letterIndex(ref) : cells.length;
      const type = /\bt="(\w+)"/.exec(a)?.[1] || 'n';
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value;
      if (type === 's') value = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') value = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(t => xmlText(t[1])).join('');
      else if (type === 'str' || type === 'e') value = v !== undefined ? xmlText(v) : '';
      else if (type === 'b') value = v === '1' ? 1 : 0;
      else value = v !== undefined && v !== '' ? Number(v) : '';
      cells[j] = value;
    }
    for (let j = 0; j < cells.length; j++) if (cells[j] === undefined) cells[j] = '';
    rows[r] = cells;
  }
  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  return rows;
}

/**
 * Sheets of an .xlsx workbook: [{ name, rows }]. JSZip is passed in (loaded only when an Excel file is opened).
 * Old binary .xls files are not supported (save them as .xlsx or CSV).
 */
export async function readXlsx(data, JSZip) {
  let zip;
  try { zip = await JSZip.loadAsync(data); } catch { throw new Error('This is not an .xlsx workbook. Old .xls files: save them as .xlsx or CSV first.'); }
  const read = p => zip.file(p)?.async('string') ?? Promise.resolve(null);
  const wb = await read('xl/workbook.xml');
  if (!wb) throw new Error('No workbook found in this file.');
  const rels = (await read('xl/_rels/workbook.xml.rels')) || '';
  const target = {};
  for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) { const id = /\bId="([^"]+)"/.exec(m[1])?.[1], t = /\bTarget="([^"]+)"/.exec(m[1])?.[1]; if (id && t) target[id] = t.replace(/^\/?xl\//, '').replace(/^\//, ''); }
  const shared = parseSharedStrings(await read('xl/sharedStrings.xml'));
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const name = xmlText(/\bname="([^"]*)"/.exec(m[1])?.[1] || `Sheet${sheets.length + 1}`);
    const rid = /\br:id="([^"]+)"/.exec(m[1])?.[1];
    const path = `xl/${target[rid] || `worksheets/sheet${sheets.length + 1}.xml`}`;
    const xml = await read(path);
    if (xml) sheets.push({ name, rows: parseSheetXml(xml, shared) });
  }
  if (!sheets.length) throw new Error('The workbook has no worksheets.');
  return sheets;
}

/** Columns ready for the worksheet → an .xlsx file (Blob) with one sheet. */
export async function writeXlsx(columns, JSZip, sheetName = 'Data') {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const n = Math.max(0, ...columns.map(c => c.values.length));
  const cell = (j, i, v) => {
    const ref = `${colLetter(j)}${i + 1}`;
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
    if (v === null || v === undefined || v === '') return '';
    return `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`;
  };
  const head = `<row r="1">${columns.map((c, j) => cell(j, 0, c.units ? `${c.name || colLetter(j)} (${c.units})` : c.name || colLetter(j))).join('')}</row>`;
  const body = Array.from({ length: n }, (_, i) => `<row r="${i + 2}">${columns.map((c, j) => cell(j, i + 1, c.values[i])).join('')}</row>`).join('');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(sheetName.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  zip.file('xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${head}${body}</sheetData></worksheet>`);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** Columns → CSV text (header row with units in brackets). */
export function columnsToCsv(columns) {
  const q = v => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const n = Math.max(0, ...columns.map(c => c.values.length));
  const head = columns.map((c, j) => q(c.units ? `${c.name || colLetter(j)} (${c.units})` : c.name || colLetter(j))).join(',');
  return [head, ...Array.from({ length: n }, (_, i) => columns.map(c => q(c.values[i])).join(','))].join('\n') + '\n';
}
