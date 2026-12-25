import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { cleanIntegralName, emptyStatesWarning, getIntegralName, INTEGRAL_NAMES, renamedMetrics, setIntegralName } from '../src/lib/integralName.js';
import { applyOrbitalMetricsTemplate, buildOrbitalMetricsWorkbook, calculateOrbitalMetric, evaluateMetrics, findSourceColumn, metricsToCsv, orbitalMetricLabel, parseOrbitalMetricsCsv, parseOrbitalMetricsTemplate, serializeOrbitalMetricsTemplate } from '../src/lib/orbitalMetrics.js';
import { curveStats, occText, refreshLinkedMarks } from '../src/lib/dosMarks.js';
import { OrbitalMetricsCalculatorPage } from '../src/pages/OrbitalMetricsCalculator.js';

const IDS = ['occupancy', 'occ', 'integrated_weight', 'ISW'];
const old = JSON.parse(await readFile(new URL('./fixtures/orbital-metrics-template-v1.0.0.json', import.meta.url), 'utf8'));
const metric = (name, sourceName = 'pz_up', extra = {}) => ({ name, type: 'occupancy', sourceName, rangeEnabled: false, xMin: '', xMax: '', ...extra });

test('four names, occupancy first; anything else falls back to it', () => {
  assert.deepEqual(Object.keys(INTEGRAL_NAMES), IDS);
  assert.equal(getIntegralName(), 'occupancy');
  assert.equal(setIntegralName('ISW'), 'ISW'); assert.equal(getIntegralName(), 'ISW');
  for (const bad of ['', null, 'constructor', 'isw ']) assert.equal(cleanIntegralName(bad), 'occupancy');
  setIntegralName('occupancy');
});
test('new metrics get the chosen ending and the same number', () => {
  const values = new Set();
  for (const id of IDS) {
    setIntegralName(id);
    const page = Object.create(OrbitalMetricsCalculatorPage.prototype), data = parseOrbitalMetricsCsv(old.fixture.csv, 'a.csv');
    const m = page._suggestMetrics(data).find(x => x.sourceName === 'pz_up' && x.type === 'occupancy');
    assert.equal(m.name, `pz_up_${id}`); assert.equal(m.type, 'occupancy');   // the stored type is what v1.0.0 reads
    values.add(calculateOrbitalMetric(data, m).value);
  }
  setIntegralName('occupancy'); assert.equal(values.size, 1);
});
test('changing the name renames automatic names only, and never makes a clash', () => {
  const lists = [[metric('pz_up_occupancy'), metric('my value'), metric('s_occ', 's', { typedName: true }), { ...metric('pz_up_centre'), type: 'centre' }], [metric('pz_up_occupancy')]];
  assert.deepEqual([...renamedMetrics(lists, 'ISW')], [['pz_up_occupancy', 'pz_up_ISW']]);
  assert.equal(renamedMetrics([[metric('pz_up_occupancy'), metric('pz_up_ISW', 'other')]], 'ISW').size, 0, 'name in use');
  assert.equal(renamedMetrics([[metric('pz_up_occupancy')], [metric('pz_up_occupancy', 'pz_up', { typedName: true })]], 'ISW').size, 0, 'typed on another sheet');
  const two = renamedMetrics([[metric('pz_up_occupancy'), metric('pz_up_ISW')]], 'occ');
  assert.deepEqual([...two], [['pz_up_occupancy', 'pz_up_occ']]);
  assert.equal(renamedMetrics(lists, 'occupancy').size, 0);
});
test('the empty-states warning is only for occupancy and occ above 0 eV', () => {
  for (const id of IDS) { assert.equal(Boolean(emptyStatesWarning(id, 5)), id.startsWith('occ')); assert.equal(emptyStatesWarning(id, 0), ''); assert.equal(emptyStatesWarning(id, -1), ''); }
});
test('a v1.0.0 template gives the v1.0.0 numbers, on its own sheet and on a v2.0.0 sheet with total_ columns', () => {
  for (const csv of [old.fixture.csv, `# padarthkhoj: pdos-export v1\n${old.fixture.csv.replaceAll('LDOS_', 'total_')}`]) {
    const data = parseOrbitalMetricsCsv(csv, 'x.csv'), metrics = applyOrbitalMetricsTemplate(data, parseOrbitalMetricsTemplate(JSON.stringify(old)));
    assert.deepEqual(data.warnings, []);
    assert.deepEqual(metrics.map(m => m.name), old.metrics.map(m => m.name));
    assert.deepEqual(metrics.map(m => calculateOrbitalMetric(data, m).value), old.fixture.values);
  }
});
test('the total column: exact name first, uploaded columns only, nothing else is swapped', () => {
  const c = (name, extra = {}) => ({ name, ...extra });
  const both = [c('LDOS_up'), c('total_up')];
  assert.equal(findSourceColumn(both, 'total_up'), both[1]); assert.equal(findSourceColumn(both, 'LDOS_up'), both[0]);
  assert.equal(findSourceColumn([c('total')], 'LDOS').name, 'total');
  assert.equal(findSourceColumn([c('total', { derived: true })], 'LDOS'), undefined);
  for (const [have, want] of [['total_down', 'LDOS_up'], ['total', 'LDOS_up'], ['p_up', 'pz_up'], ['total_t2g', 'LDOS_t2g']]) assert.equal(findSourceColumn([c(have)], want), undefined);
});
test('templates keep the format of version 1 for every name', () => {
  for (const id of IDS) {
    const t = parseOrbitalMetricsTemplate(serializeOrbitalMetricsTemplate('t', [], [metric(`pz_up_${id}`)], []));
    assert.equal(t.version, 1); assert.equal(t.metrics[0].type, 'occupancy'); assert.equal(t.metrics[0].name, `pz_up_${id}`);
  }
});
test('Excel definitions: chosen name, full name, note and the energies really used', async () => {
  const a = { ...parseOrbitalMetricsCsv(old.fixture.csv, 'a.csv'), name: 'A' }, b = { ...parseOrbitalMetricsCsv('Energy_eV,pz_up\n-1,1\n0,1\n1,1\n', 'b.csv'), name: 'B' };
  const metrics = [metric('w', 'pz_up', { rangeEnabled: true, xMin: -9, xMax: 0 }), metric('full')];
  const sheet = async (rows, id) => (await (await JSZip.loadAsync(await (await buildOrbitalMetricsWorkbook(rows, metrics, [], { integralName: id })).arrayBuffer())).file('xl/worksheets/sheet2.xml').async('string'));
  const one = await sheet(evaluateMetrics([a], metrics), 'ISW');
  assert.match(one, /ISW = integrated spectral weight/); assert.match(one, /not automatically an electron count/); assert.doesNotMatch(one, /∞|differs by sheet/);
  assert.match(one, /<c r="E2"><v>-3<\/v><\/c><c r="F2"><v>0<\/v>/); assert.match(one, /<c r="E3"><v>-3<\/v><\/c><c r="F3"><v>2<\/v>/);
  assert.match(await sheet(evaluateMetrics([a, b], metrics), 'occupancy'), /differs by sheet[^]*<t>B<\/t><\/is><\/c><c r="C\d+"><v>-1</);
  assert.equal(orbitalMetricLabel('occupancy', 'integrated_weight'), 'Integrated spectral weight');
  const csv = id => metricsToCsv(evaluateMetrics([a], [metric(`pz_up_${id}`)]), [metric(`pz_up_${id}`)]).split('\n');
  assert.equal(csv('occupancy')[1], csv('ISW')[1]); assert.match(csv('ISW')[0], /pz_up_ISW/);
});
test('plot texts: occ stays the default, ISW follows the choice, edited texts stay', () => {
  assert.equal(occText('p', 'none', 3.4167, { eMin: -2, eMax: 0 }), 'p_{occ}[−2, 0] = 3.42');
  assert.equal(occText('p', 'none', 3.4167, { eMin: -2, eMax: 0, sub: 'ISW' }), 'p_{ISW}[−2, 0] = 3.42');
  const energy = [-3, -2, -1, 0], rows = curveStats([{ key: 'p', name: 'p', energy, dataset: { id: 'd', name: 'D', channels: { p: [1, 1, 1, 1] } }, color: '#000' }], -2, 0);
  const style = { annotations: [{ text: '', link: { kind: 'occ', key: rows[0].key } }, { text: 'mine', link: { kind: 'occ', key: rows[0].key, edited: true } }] };
  refreshLinkedMarks(style, rows, { eMin: -2, eMax: 0 }); assert.equal(style.annotations[0].text, 'p_{occ}[−2, 0] = 2.00');
  refreshLinkedMarks(style, rows, { eMin: -2, eMax: 0, sub: 'ISW' }); assert.equal(style.annotations[0].text, 'p_{ISW}[−2, 0] = 2.00'); assert.equal(style.annotations[1].text, 'mine');
});
