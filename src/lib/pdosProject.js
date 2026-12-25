// ─────────────────────────────────────────────────────────────────────────────
// PDOS Analyzer: the page state for undo/redo and project files.
//
//   cleanPdosState(raw)       a saved state, checked and filled with defaults
//   buildPdosProjectZip(...)  .pkpdos — a ZIP with project.json and the data files (data/<name>)
//   readPdosProject(...)      .pkpdos ZIP or .pkpdos.json (settings only) → { state, files, fileNames }
// ─────────────────────────────────────────────────────────────────────────────
import { buildProject, parseProject } from './undoProject.js';
import { pickDosAnalysisSettings } from './dosWindowControls.js';

export const PDOS_TOOL = 'pdos-analysis';
export const PDOS_ZIP_EXT = '.pkpdos';
const MODES = ['all', 'visual', 'species', 'manual', 'detected'];
const SPINS = ['mirror', 'both', 'up', 'down', 'sum'];
const COLOUR_BY = ['element', 'ef', 'window', 'centre'];
const BAND_WINDOWS = ['full', 'occupied', 'int', 'custom'];
const SUPERCELLS = ['1x1x1', '2x2x1', '2x2x2', '3x3x1', '3x3x3'];
const LABELS = ['selected', 'all', 'off'];
const HEX = /^#[0-9a-f]{6}$/i;

const ints = list => (Array.isArray(list) ? [...new Set(list.map(Number).filter(n => Number.isInteger(n) && n >= 1))].sort((a, b) => a - b) : []);
const strs = list => (Array.isArray(list) ? [...new Set(list.filter(v => typeof v === 'string'))] : []);
const num = (v, d) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const one = (v, allowed, d) => (allowed.includes(v) ? v : d);

/** The default state of a fresh page. */
export function defaultPdosState() { return cleanPdosState({}); }

/** Check a saved state and fill gaps with defaults (also used for undo snapshots, so it must be cheap). */
export function cleanPdosState(raw = {}) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const sel = s.selection || {}, view = s.view || {}, band = s.band || {}, diff = s.diff || {};
  const curves = { total: Boolean(s.curves?.total), orbital: Boolean(s.curves?.orbital), component: Boolean(s.curves?.component) };
  if (!s.curves) Object.assign(curves, { total: true, orbital: true });
  if (!curves.total && !curves.orbital && !curves.component) curves.total = true;
  const groups = (Array.isArray(s.groups) ? s.groups : []).map((g, i) => ({
    id: typeof g?.id === 'string' && g.id ? g.id.slice(0, 40) : `g${i}`,
    name: String(g?.name || `Group ${i + 1}`).slice(0, 40),
    atoms: ints(g?.atoms), colour: HEX.test(g?.colour) ? g.colour : '#e69f00', plot: Boolean(g?.plot),
    ...(Array.isArray(g?.orbitals) && g.orbitals.length ? { orbitals: g.orbitals.map(o => String(o).slice(0, 12)).slice(0, 8) } : {}),
  })).filter(g => g.atoms.length);
  const range = view.range && Number.isFinite(Number(view.range.min)) && Number.isFinite(Number(view.range.max)) ? { min: Number(view.range.min), max: Number(view.range.max) } : null;
  return {
    selection: {
      mode: one(sel.mode, MODES, 'all'), picked: ints(sel.picked), atoms: ints(sel.atoms),
      species: strs(sel.species), manual: typeof sel.manual === 'string' ? sel.manual.slice(0, 2000) : '',
    },
    orbitals: strs(s.orbitals).filter(o => ['s', 'p', 'd', 'f'].includes(o)),
    curves,
    spinView: one(s.spinView, SPINS, 'mirror'),
    fermi: typeof s.fermi === 'string' ? s.fermi.slice(0, 40) : String(num(s.fermi, 0)),
    groups,
    diff: { a: String(diff.a || ''), b: String(diff.b || ''), perAtom: Boolean(diff.perAtom), show: Boolean(diff.show) },
    band: { window: one(band.window, BAND_WINDOWS, 'full'), eMin: num(band.eMin, -10), eMax: num(band.eMax, 0), mark: band.mark === undefined ? true : Boolean(band.mark) },
    analysis: pickDosAnalysisSettings(s.analysis || {}),
    view: {
      colourBy: one(view.colourBy, COLOUR_BY, 'element'), colourDelta: Math.max(0.01, num(view.colourDelta, 0.1)),
      supercell: one(view.supercell, SUPERCELLS, '1x1x1'), labels: one(view.labels, LABELS, 'selected'),
      structureCollapsed: Boolean(view.structureCollapsed), palette: typeof view.palette === 'string' ? view.palette.slice(0, 40) : 'scientific',
      hidden: strs(view.hidden),
      colours: (Array.isArray(view.colours) ? view.colours : []).filter(p => Array.isArray(p) && typeof p[0] === 'string' && HEX.test(p[1])).map(([k, v]) => [k, v]),
      range,
    },
    vaspName: typeof s.vaspName === 'string' ? s.vaspName.slice(0, 120) : '',
  };
}

/**
 * The .pkpdos project: project.json (format padarthkhoj-project, tool pdos-analysis) and every data file as data/<name>.
 * files: [{ name, text }]. Returns the ZIP as a Blob (browser) or Uint8Array (type 'uint8array').
 */
export async function buildPdosProjectZip(JSZip, state, files, { type = 'blob' } = {}) {
  const zip = new JSZip();
  zip.file('project.json', buildProject(PDOS_TOOL, { state: cleanPdosState(state), files: files.map(f => f.name), includesData: true }));
  files.forEach(f => zip.file(`data/${f.name}`, f.text));
  return zip.generateAsync({ type, compression: 'DEFLATE', compressionOptions: { level: 3 } });
}

/** Settings-only project text (.pkpdos.json); the data files are named but not included. */
export function buildPdosProjectJson(state, fileNames) {
  return buildProject(PDOS_TOOL, { state: cleanPdosState(state), files: [...fileNames], includesData: false });
}

const isZip = bytes => bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b;

/** Read a project (ZIP bytes or JSON text). Returns { state, files: [{name,text}] | null, fileNames }. Throws readable errors. */
export async function readPdosProject(JSZip, bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!isZip(data)) {
    const { data: project } = parseProject(new TextDecoder().decode(data), PDOS_TOOL);
    return { state: cleanPdosState(project.state), files: null, fileNames: strs(project.files) };
  }
  let zip;
  try { zip = await JSZip.loadAsync(data); } catch { throw new Error('This ZIP file could not be read.'); }
  const entry = zip.file('project.json');
  if (!entry) throw new Error('This ZIP is not a PDOS Analyzer project (no project.json inside).');
  const { data: project } = parseProject(await entry.async('string'), PDOS_TOOL);
  const fileNames = strs(project.files);
  const files = [], missing = [];
  for (const name of fileNames) {
    const file = zip.file(`data/${name}`);
    if (file) files.push({ name, text: await file.async('string') }); else missing.push(name);
  }
  if (missing.length) throw new Error(`The project is missing ${missing.length} data file${missing.length === 1 ? '' : 's'} (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ' …' : ''}).`);
  return { state: cleanPdosState(project.state), files, fileNames };
}
