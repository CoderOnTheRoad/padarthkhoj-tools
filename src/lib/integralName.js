// ───────────────────────────────────────────────────────
// The name used for ∫DOS dE. The user picks one of four names; all of them mean the same number.
// Shared by the Orbital Metrics Calculator and the DOS Plotter, remembered in the browser.
// ───────────────────────────────────────────────────────
const KEY = 'padarthkhoj-integral-name';
export const DEFAULT_INTEGRAL_NAME = 'occupancy';
/** label: panels · short: buttons and table heads · plot: subscript of the text on a figure. The id is the column-name ending. */
export const INTEGRAL_NAMES = Object.freeze({
  occupancy: { label: 'Occupancy', short: 'Occupancy', plot: 'occ' },
  occ: { label: 'Occ', short: 'Occ', plot: 'occ' },
  integrated_weight: { label: 'Integrated spectral weight', short: 'Integrated weight', plot: 'ISW' },
  ISW: { label: 'ISW', short: 'ISW', plot: 'ISW' },
});
export const integralNote = '∫DOS dE, also called integrated spectral weight (ISW). It is not automatically an electron count: it depends on DOS normalization, spin convention, orbital projection and energy window. No Fermi–Dirac factor is applied.';
export const cleanIntegralName = id => (Object.hasOwn(INTEGRAL_NAMES, String(id)) ? String(id) : DEFAULT_INTEGRAL_NAME);
export const integralTerms = id => INTEGRAL_NAMES[cleanIntegralName(id)];

let current = null;
export function getIntegralName() {
  if (current === null) { try { current = cleanIntegralName(globalThis.localStorage?.getItem(KEY)); } catch { current = DEFAULT_INTEGRAL_NAME; } }
  return current;
}
export function setIntegralName(id) {
  current = cleanIntegralName(id);
  try { globalThis.localStorage?.setItem(KEY, current); } catch { /* private window: kept until the page is closed */ }
  return current;
}
export const integralOptions = chosen => Object.keys(INTEGRAL_NAMES).map(id => `<option value="${id}" ${id === cleanIntegralName(chosen) ? 'selected' : ''}>${id}</option>`).join('');

/** "occupancy" and "occ" say that the states are filled, so a window that reaches above 0 eV gets a warning. */
export const saysOccupied = id => integralTerms(id).plot === 'occ';
export const emptyStatesWarning = (id, eMax, what = 'This window includes') => (saysOccupied(id) && Number(eMax) > 1e-9
  ? `${what} energies above 0 eV (E_F if your energies are relative to it), so it may include empty states. For an occupancy, end the window at E_F.` : '');

/** Is this metric's name one the app made (source + one of the four endings)? */
export const isAutomaticName = metric => metric.type === 'occupancy' && !metric.typedName && Object.keys(INTEGRAL_NAMES).some(id => metric.name === `${metric.sourceName}_${id}`);
/** New names for the automatic ones: Map(old → new). A name that is already in use, or that the user typed on any sheet, stays. */
export function renamedMetrics(lists, id) {
  const all = lists.flat(), taken = new Set(all.map(m => m.name)), map = new Map();
  for (const m of all) {
    const next = `${m.sourceName}_${cleanIntegralName(id)}`;
    if (map.has(m.name) || m.name === next || !all.filter(x => x.name === m.name).every(isAutomaticName) || taken.has(next)) continue;
    map.set(m.name, next); taken.add(next);
  }
  return map;
}
