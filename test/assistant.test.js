import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMessages, buildSystemPrompt, checkValue, cleanAssistantSettings, matchPage, navigationIntent, parseAtomList, parseModelReply, toHexColour, validatePlan } from '../src/lib/assistant/assistantCore.js';
import { assistantPages } from '../src/lib/assistant/assistantPanel.js';
import { curveOptions } from '../src/lib/assistant/dosPlotterActions.js';
import { centreAtoms } from '../src/lib/assistant/pdosActions.js';

const CONFIG = {
  'xrd-simulator': { title: 'Powder XRD Simulator', hint: 'Theoretical powder XRD patterns from CIF, POSCAR or QE files' },
  'scientific-dos-plotter': { title: 'DOS Plotter', hint: 'Compare, customize and export DOS/PDOS figures' },
  'pdos-analysis': { title: 'QE & VASP PDOS Analyzer', hint: 'Sum and visualize atom-, species- and orbital-resolved DOS' },
  'bader-charge-analysis': { title: 'Bader Charge Studio', hint: 'ACF.dat → Excel and charge visualization' },
  'data-plotter': { title: 'Data Plotter', hint: 'Origin-style worksheet and graphs' },
  'developer-profile': { title: 'Developer', hint: '' },
};
const pages = assistantPages(CONFIG);

test('settings are cleaned: unknown provider, bad URL and model fall back to defaults', () => {
  const s = cleanAssistantSettings({ provider: 'cloud', ollamaUrl: 'javascript:alert(1)', webllmModel: 'x', temperature: 5 });
  assert.equal(s.provider, 'off'); assert.equal(s.ollamaUrl, 'http://localhost:11434'); assert.equal(s.webllmModel, 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC'); assert.equal(s.temperature, 1);
  assert.equal(cleanAssistantSettings({ provider: 'ollama', ollamaUrl: 'http://127.0.0.1:11434/' }).ollamaUrl, 'http://127.0.0.1:11434');
});

test('values: colours, atom lists and typed checks', () => {
  assert.equal(toHexColour('Red'), '#d62728'); assert.equal(toHexColour('#ABC'), '#aabbcc'); assert.equal(toHexColour('dark blue'), '#00008b'); assert.equal(toHexColour('banana'), null);
  assert.deepEqual(parseAtomList('12-14, 20 3'), [3, 12, 13, 14, 20]); assert.deepEqual(parseAtomList('5 to 3'), [3, 4, 5]); assert.equal(parseAtomList('none'), null);
  assert.deepEqual(checkValue({ type: 'number', min: 0, max: 10 }, '12'), { ok: true, value: 10, note: 'value lowered to the largest allowed value 10' });
  assert.equal(checkValue({ type: 'number' }, '−2.5').value, -2.5);
  assert.equal(checkValue({ type: 'boolean' }, 'yes').value, true);
  assert.equal(checkValue({ type: 'enum', options: [{ value: 'overlay', aliases: ['compare'] }] }, 'Compare').value, 'overlay');
  assert.equal(checkValue({ type: 'enum', options: ['a', 'b'] }, 'c').ok, false);
  const list = checkValue({ type: 'list', options: ['s_up', 'p_up'], label: 'curves' }, ['p_up', 'f_up']);
  assert.deepEqual(list.value, ['p_up']); assert.match(list.note, /f_up/);
  assert.deepEqual(checkValue({ type: 'list', options: ['a'], allowAll: true }, ['all']).value, ['*']);
  assert.equal(checkValue({ type: 'string' }, 'a\u0001b').value, 'ab');
});

test('model replies: fenced JSON, text around it, set-shorthand, bare lists and plain words', () => {
  assert.deepEqual(parseModelReply('Sure!\n```json\n{"reply":"ok","actions":[{"action":"grid","on":true}]}\n```').actions, [{ action: 'grid', on: true }]);
  assert.equal(parseModelReply('Here: {"reply":"hi","goto":"xrd"} done').goto, 'xrd');
  assert.deepEqual(parseModelReply('{"set":{"rotate":true}}').actions, [{ action: 'rotate', value: true }]);
  assert.deepEqual(parseModelReply('[{"action":"autoRange"}]').actions, [{ action: 'autoRange' }]);
  assert.equal(parseModelReply('I cannot do that').reply, 'I cannot do that');
  assert.throws(() => parseModelReply('  '));
});

test('plans are checked against the action list; unknown actions and bad values are left out with a note', () => {
  const spec = { actions: [
    { id: 'energyRange', label: 'Energy range', params: [{ name: 'min', type: 'number' }, { name: 'max', type: 'number' }], check: a => (a.min >= a.max ? 'bad range' : '') },
    { id: 'rotate', label: 'Rotate', params: [{ name: 'on', type: 'boolean' }] },
  ] };
  const v = validatePlan({ reply: 'ok', goto: 'powder xrd', actions: [{ action: 'energyRange', min: -6, max: 2 }, { action: 'rotate', value: 'on' }, { action: 'deleteAll' }, { action: 'energyRange', min: 3, max: 1 }] }, spec, pages);
  assert.equal(v.goto, 'xrd-simulator');
  assert.deepEqual(v.changes.map(c => c.id), ['energyRange', 'rotate']);
  assert.equal(v.changes[1].args.on, true);
  assert.equal(v.changes[0].text, 'Energy range → min -6, max 2');
  assert.equal(v.notes.length, 2);
});

test('going to a tool works without a model', () => {
  assert.equal(navigationIntent('open the XRD simulator', pages), 'xrd-simulator');
  assert.equal(navigationIntent('take me to bader charges', pages), 'bader-charge-analysis');
  assert.equal(navigationIntent('make the lines thicker', pages), null);
  assert.equal(matchPage('pdos', pages)[0].id, 'pdos-analysis');
  assert.ok(!('developer-profile' in pages));
});

test('system prompt lists the tools, the actions and the state; history is kept short', () => {
  const spec = { actions: [{ id: 'grid', label: 'Grid', params: [{ name: 'on', type: 'boolean' }] }], examples: [{ user: 'grid on', answer: { actions: [{ action: 'grid', on: true }] } }] };
  const p = buildSystemPrompt({ pageId: 'scientific-dos-plotter', pages, notes: 'n', spec, state: { layout: 'overlay' } });
  for (const s of ['xrd-simulator (Powder XRD Simulator)', '- grid: Grid. on = boolean', '"layout":"overlay"', 'User: grid on']) assert.ok(p.includes(s), s);
  assert.ok(p.indexOf('Current state') > p.indexOf('Actions:'), 'state comes last');
  const m = buildMessages('sys', Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` })), 'now');
  assert.equal(m.length, 8); assert.equal(m[0].role, 'system'); assert.equal(m.at(-1).content, 'now');
});

test('DOS curve names get friendly aliases; PDOS centres by element or number', () => {
  const opts = curveOptions([{ channels: { d_up: [], d_down: [], total: [] }, channelStyles: { d_up: { label: 'Fe d' } } }]);
  const up = opts.find(o => o.value === 'd_up');
  for (const a of ['d↑', 'd up', 'd spin up', 'Fe d']) assert.ok(up.aliases.includes(a), a);
  assert.deepEqual(checkValue({ type: 'list', options: opts }, ['d up', 'D DOWN']).value, ['d_up', 'd_down']);
  const structure = { atomCount: 4, atoms: [{ el: 'Fe', index: 1 }, { el: 'O', index: 2 }, { el: 'O', index: 3 }, { el: 'Co', index: 4 }] };
  assert.deepEqual(centreAtoms(structure, 'fe, Co'), [1, 4]);
  assert.deepEqual(centreAtoms(structure, '2-3'), [2, 3]);
  assert.deepEqual(centreAtoms(structure, 'Ni'), []);
});

test('only models with a free licence are listed and used', async () => {
  const { classifyLicence } = await import('../src/lib/assistant/assistantCore.js');
  const { ollamaModels } = await import('../src/lib/assistant/providers.js');
  const APACHE = 'Apache License\nVersion 2.0, January 2004\nhttp://www.apache.org/licenses/';
  assert.deepEqual(classifyLicence(APACHE), { free: true, name: 'Apache-2.0' });
  assert.equal(classifyLicence('MIT License\n\nPermission is hereby granted, free of charge, to any person').name, 'MIT');
  assert.equal(classifyLicence('LLAMA 3.1 COMMUNITY LICENSE AGREEMENT').free, false);
  assert.equal(classifyLicence('Gemma Terms of Use').free, false);
  assert.equal(classifyLicence('Qwen RESEARCH LICENSE AGREEMENT').free, false);
  assert.equal(classifyLicence(`${APACHE}\n\nLLAMA 2 COMMUNITY LICENSE AGREEMENT`).free, false); // two licences: the stricter one counts
  assert.equal(classifyLicence('').free, false);
  assert.equal(classifyLicence('Some custom terms').free, false);
  const shown = { 'qwen2.5:7b': APACHE, 'llama3.2:3b': 'LLAMA 3.2 COMMUNITY LICENSE AGREEMENT', 'gemma3:4b': 'Gemma Terms of Use', 'phi3:mini': 'MIT License', 'mystery:1b': '' };
  const old = globalThis.fetch;
  globalThis.fetch = async (url, opts) => ({ ok: true, json: async () => (url.endsWith('/api/tags') ? { models: Object.keys(shown).map(name => ({ name, details: {} })) } : { license: shown[JSON.parse(opts.body).model] }) });
  try {
    const r = await ollamaModels('http://x:1');
    assert.deepEqual(r.models.map(m => m.name), ['qwen2.5:7b', 'phi3:mini']);
    assert.deepEqual(r.hidden.map(h => h.name), ['llama3.2:3b', 'gemma3:4b', 'mystery:1b']);
  } finally { globalThis.fetch = old; }
});

test('suggestions find the right setting from a word; vague requests are recognised', async () => {
  const { suggestActions, isVague, parseModelReply: parse } = await import('../src/lib/assistant/assistantCore.js');
  const spec = { actions: [
    { id: 'energyRange', label: 'Energy range', group: 'Axes', keywords: ['axes', 'zoom', 'xlim'], params: [] },
    { id: 'legend', label: 'Legend', group: 'Text & legend', keywords: ['key'], params: [] },
    { id: 'lineWidth', label: 'Line width (all curves)', keywords: ['thick', 'thicker'], params: [] },
  ] };
  assert.equal(suggestActions('axes', spec)[0].id, 'energyRange');
  assert.equal(suggestActions('legend', spec)[0].id, 'legend');
  assert.equal(suggestActions('make the lines thicker', spec)[0].id, 'lineWidth');
  assert.deepEqual(suggestActions('banana', spec), []);
  assert.ok(isVague('axes') && isVague('plot') && !isVague('energy range -6 to 2') && !isVague('overlay all the datasets'));
  assert.equal(parse('<think>long reasoning…</think>{"reply":"ok"}').reply, 'ok');
});

test('Ollama: thinking off and model kept loaded; retried without the switch on an older Ollama', async () => {
  const { askModel, ollamaWarm } = await import('../src/lib/assistant/providers.js');
  const APACHE = 'Apache License\nVersion 2.0, January 2004';
  const bodies = []; let reject = true;
  const old = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (url.endsWith('/api/show')) return { ok: true, json: async () => ({ license: APACHE }) };
    const b = JSON.parse(opts.body); bodies.push({ url, ...b });
    if (url.endsWith('/api/chat') && 'think' in b && reject) return { ok: false, status: 400, text: async () => '{"error":"invalid think value"}' };
    return { ok: true, json: async () => ({ done: true }), text: async () => '{"message":{"content":"{\\"reply\\":"}}\n{"message":{"content":"\\"hi\\"}"},"done":true}\n' };
  };
  try {
    const s = { provider: 'ollama', ollamaUrl: 'http://w:1', ollamaModel: 'qwen3:8b', temperature: 0.1 };
    assert.match(await askModel(s, []), /hi/);
    assert.equal(bodies[0].think, false); assert.equal(bodies[0].keep_alive, '30m'); assert.equal(bodies[0].stream, true); assert.ok(!('think' in bodies[1]));
    reject = false; bodies.length = 0;
    await askModel(s, []); assert.equal(bodies.length, 1); assert.equal(bodies[0].think, false);
    assert.equal(await ollamaWarm(s), true); assert.ok(bodies.at(-1).url.endsWith('/api/generate'));
    assert.equal(await ollamaWarm(s), false); // not again within 5 minutes
  } finally { globalThis.fetch = old; }
});

test('recommended models: free licences, name matching, download progress through Ollama', async () => {
  const { OLLAMA_RECOMMENDED, sameModel } = await import('../src/lib/assistant/assistantCore.js');
  const { ollamaPull } = await import('../src/lib/assistant/providers.js');
  assert.ok(OLLAMA_RECOMMENDED.every(m => ['Apache-2.0', 'MIT'].includes(m.licence)) && OLLAMA_RECOMMENDED.filter(m => m.best).length === 1);
  assert.ok(sameModel('qwen3:8b', 'qwen3:8b') && sameModel('phi4-mini:latest', 'phi4-mini') && sameModel('qwen3:8b-q4_K_M', 'qwen3:8b') && !sameModel('qwen3:14b', 'qwen3:8b') && !sameModel('qwen3:8b', 'qwen2.5:7b'));
  const lines = ['{"status":"pulling manifest"}', '{"status":"pulling x","total":100,"completed":40}', '{"status":"pulling x","total":100,"completed":100}', '{"status":"success"}'];
  const chunks = [lines.slice(0, 2).join('\n') + '\n{"status":"pul', 'ling x","total":100,"completed":70}\n' + lines.slice(2).join('\n') + '\n'];
  const old = globalThis.fetch; let body;
  globalThis.fetch = async (url, opts) => { body = JSON.parse(opts.body); let i = 0; return { ok: true, body: { getReader: () => ({ read: async () => (i < chunks.length ? { done: false, value: new TextEncoder().encode(chunks[i++]) } : { done: true }) }) } }; };
  try {
    const seen = []; await ollamaPull('http://o:1', 'qwen3:8b', { onProgress: p => seen.push(p.fraction) });
    assert.equal(body.model, 'qwen3:8b');
    assert.deepEqual(seen.filter(v => v !== null), [0.4, 0.7, 1, 1]);   // a line split across two chunks is still read
    globalThis.fetch = async () => ({ ok: true, body: { getReader: () => { let d = false; return { read: async () => (d ? { done: true } : (d = true, { done: false, value: new TextEncoder().encode('{"error":"pull model manifest: file does not exist"}\n') })) }; } } });
    await assert.rejects(ollamaPull('http://o:1', 'nope:1b'), /does not exist/);
  } finally { globalThis.fetch = old; }
});

test('quick reader: direct requests without a model, several in one sentence, nothing when unsure', async () => {
  const { quickParse, relevantSpec, answerSchema, retryMessage, parseModelReply: parse } = await import('../src/lib/assistant/assistantCore.js');
  const spec = { actions: [
    { id: 'energyRange', label: 'Energy range', keywords: ['axis', 'range', 'energy'], params: [{ name: 'min', type: 'number' }, { name: 'max', type: 'number' }] },
    { id: 'legend', label: 'Legend', keywords: ['legend'], params: [{ name: 'show', type: 'boolean' }, { name: 'position', type: 'enum', optional: true, options: [{ value: 'outside-right', aliases: ['outside'] }, { value: 'top-left', aliases: ['top left'] }] }] },
    { id: 'curveColour', label: 'Curve colour', keywords: ['colour', 'red'], params: [{ name: 'curve', type: 'enum', options: [{ value: 'p_up', aliases: ['p up', 'p↑'] }, { value: 'd_up', aliases: ['d up'] }] }, { name: 'colour', type: 'colour' }] },
    { id: 'grid', label: 'Grid', keywords: ['grid'], params: [{ name: 'on', type: 'boolean' }] },
  ] };
  assert.deepEqual(quickParse('energy range −6 to 2 eV', spec).actions, [{ action: 'energyRange', min: -6, max: 2 }]);
  assert.deepEqual(quickParse('make p up red', spec).actions, [{ action: 'curveColour', curve: 'p_up', colour: 'red' }]);
  assert.deepEqual(quickParse('energy range -6 to 2; legend outside and grid off', spec).actions.map(a => a.action), ['energyRange', 'legend', 'grid']);
  assert.equal(quickParse('legend outside', spec).actions[0].position, 'outside-right');
  assert.equal(quickParse('could you make the figure look nicer', spec), null);
  assert.equal(quickParse('2θ from 20 to 80', { actions: [{ id: 'range', label: '2θ range', keywords: ['2θ', 'range'], params: [{ name: 'min', type: 'number' }, { name: 'max', type: 'number' }] }] }).actions[0].min, 20);   // the 2 of “2θ” is not a number
  const big = { actions: Array.from({ length: 30 }, (_, i) => ({ id: `a${i}`, label: `Thing ${i}`, params: [] })).concat(spec.actions) };
  assert.ok(relevantSpec(big, 'legend outside').actions.some(a => a.id === 'legend') && relevantSpec(big, 'legend outside').actions.length <= 14);
  assert.deepEqual(answerSchema(spec).properties.actions.items.properties.action.enum, ['energyRange', 'legend', 'curveColour', 'grid']);
  assert.match(retryMessage(['x is not a number']), /not valid: x is not a number/);
  assert.deepEqual(parse('{"reply":"","ask":{"question":"Font or lines?","options":["Font","Lines"]},"actions":[]}').ask, { question: 'Font or lines?', options: ['Font', 'Lines'] });
});
