// ─────────────────────────────────────────────────────────────────────────────
// ✦ Assistant — the part without a screen (tested in Node).
//
// The model never touches a tool directly. Each tool describes what may be changed (an "action list":
// names, types, allowed values) and the model must answer with a small JSON plan:
//   { "reply": "…", "goto": "page-id" | null, "actions": [ { "action": "<id>", …arguments } ] }
// Every action is checked here against the tool's list — unknown actions, wrong types and values out of
// range are dropped or clamped with a note — and the user sees the checked changes before anything is applied.
// ─────────────────────────────────────────────────────────────────────────────

export const ASSISTANT_KEY = 'padarthkhoj-assistant';
export const PROVIDERS = ['off', 'ollama', 'webllm'];
/** In-browser models with permissive licences (Apache-2.0 / MIT), smallest first. */
export const WEBLLM_MODELS = [
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 1.5B Instruct (Apache-2.0, ~1.6 GB) — recommended', licence: 'Apache-2.0' },
  { id: 'Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 Coder 1.5B (Apache-2.0, ~1.6 GB)', licence: 'Apache-2.0' },
  { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 0.5B (Apache-2.0, ~0.9 GB) — fastest, least accurate', licence: 'Apache-2.0' },
  { id: 'SmolLM2-1.7B-Instruct-q4f16_1-MLC', label: 'SmolLM2 1.7B (Apache-2.0, ~1.8 GB)', licence: 'Apache-2.0' },
  { id: 'Phi-3.5-mini-instruct-q4f16_1-MLC', label: 'Phi-3.5 mini (MIT, ~3.7 GB) — best quality, needs a good GPU', licence: 'MIT' },
];

/**
 * Ollama models we suggest (all with a free licence; the licence is checked again once installed).
 * Sizes are the download size of the default (4-bit) build; memory = the Mac memory it runs well in.
 */
export const OLLAMA_RECOMMENDED = [
  { name: 'qwen3:8b', size: '5.2 GB', memory: '16 GB', licence: 'Apache-2.0', note: 'Recommended — best balance of speed and answers', best: true },
  { name: 'qwen2.5:7b', size: '4.7 GB', memory: '16 GB', licence: 'Apache-2.0', note: 'Reliable, slightly older' },
  { name: 'qwen3:4b', size: '2.5 GB', memory: '8 GB', licence: 'Apache-2.0', note: 'For Macs with 8 GB memory' },
  { name: 'phi4-mini', size: '2.5 GB', memory: '8 GB', licence: 'MIT', note: 'For Macs with 8 GB memory' },
  { name: 'qwen3:1.7b', size: '1.4 GB', memory: '8 GB', licence: 'Apache-2.0', note: 'Fastest, makes more mistakes' },
  { name: 'qwen3:14b', size: '9.3 GB', memory: '32 GB', licence: 'Apache-2.0', note: 'Best answers, slower' },
];
/** Is an installed model the same as a recommended one ("qwen3:8b" also matches "qwen3:8b-q4_K_M"; "phi4-mini" matches "phi4-mini:latest")? */
export function sameModel(installed, wanted) {
  const [a, at = 'latest'] = String(installed).split(':'), [b, bt = 'latest'] = String(wanted).split(':');
  return a === b && (at === bt || at.startsWith(`${bt}-`));
}

export function defaultAssistantSettings() {
  return { provider: 'off', ollamaUrl: 'http://localhost:11434', ollamaModel: '', webllmModel: WEBLLM_MODELS[0].id, temperature: 0.1, timeoutSec: 180, quick: true };
}
export function cleanAssistantSettings(raw = {}) {
  const d = defaultAssistantSettings(), s = raw && typeof raw === 'object' ? raw : {};
  const url = typeof s.ollamaUrl === 'string' && /^https?:\/\/[^\s]+$/i.test(s.ollamaUrl.trim()) ? s.ollamaUrl.trim().replace(/\/+$/, '') : d.ollamaUrl;
  return {
    provider: PROVIDERS.includes(s.provider) ? s.provider : d.provider,
    ollamaUrl: url,
    ollamaModel: typeof s.ollamaModel === 'string' ? s.ollamaModel.slice(0, 200) : '',
    webllmModel: WEBLLM_MODELS.some(m => m.id === s.webllmModel) ? s.webllmModel : d.webllmModel,
    temperature: Math.min(1, Math.max(0, Number.isFinite(Number(s.temperature)) ? Number(s.temperature) : d.temperature)),
    timeoutSec: Math.min(1800, Math.max(30, Number.isFinite(Number(s.timeoutSec)) ? Math.round(Number(s.timeoutSec)) : d.timeoutSec)),
    quick: s.quick !== false,
  };
}
export function loadAssistantSettings(storage = globalThis.localStorage) {
  try { return cleanAssistantSettings(JSON.parse(storage?.getItem(ASSISTANT_KEY) || '{}')); } catch { return defaultAssistantSettings(); }
}
export function saveAssistantSettings(settings, storage = globalThis.localStorage) {
  try { storage?.setItem(ASSISTANT_KEY, JSON.stringify(cleanAssistantSettings(settings))); } catch { /* storage blocked */ }
}

// ── Licences ────────────────────────────────────────────────────────────────
/**
 * A model's licence text (as Ollama gives it) → { free, name }. Only open licences with no use restrictions count
 * as free (Apache-2.0, MIT, BSD, ISC, Unlicense, CC0, CC-BY); model licences with conditions (Llama, Gemma,
 * Qwen Research / Qwen License, OpenRAIL, CC-BY-NC, …) and models without a licence are not.
 */
export function classifyLicence(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return { free: false, name: 'no licence given' };
  const restricted = [
    [/llama \d|llama community licen[cs]e|meta platforms/i, 'Llama licence'], [/gemma terms|gemma prohibited/i, 'Gemma terms'],
    [/qwen research licen[cs]e/i, 'Qwen Research licence'], [/qwen licen[cs]e agreement/i, 'Qwen licence'], [/openrail|responsible ai licen[cs]e/i, 'OpenRAIL'],
    [/non-?commercial|\bnc\b|cc by-nc/i, 'non-commercial'], [/acceptable use policy/i, 'use policy'], [/deepseek licen[cs]e agreement/i, 'DeepSeek model licence'],
    [/mistral (ai )?research licen[cs]e|\bmrl\b/i, 'Mistral Research licence'], [/falcon.{0,20}licen[cs]e/i, 'Falcon licence'], [/tongyi qianwen licen[cs]e/i, 'Qwen licence'],
  ];
  for (const [re, name] of restricted) if (re.test(t)) return { free: false, name };
  const free = [
    [/apache licen[cs]e,? version 2\.0|apache-2\.0|apache 2\.0/i, 'Apache-2.0'], [/\bmit licen[cs]e\b|permission is hereby granted, free of charge/i, 'MIT'],
    [/bsd (2|3)-clause|redistribution and use in source and binary forms/i, 'BSD'], [/\bisc licen[cs]e\b/i, 'ISC'], [/this is free and unencumbered software/i, 'Unlicense'],
    [/cc0|creative commons zero/i, 'CC0'], [/creative commons attribution 4\.0|cc by 4\.0|cc-by-4\.0/i, 'CC-BY-4.0'],
  ];
  for (const [re, name] of free) if (re.test(t)) return { free: true, name };
  return { free: false, name: 'unknown licence' };
}

// ── Values ──────────────────────────────────────────────────────────────────
const COLOURS = {
  red: '#d62728', blue: '#1f77b4', green: '#2ca02c', orange: '#ff7f0e', purple: '#9467bd', violet: '#9467bd', brown: '#8c564b',
  pink: '#e377c2', grey: '#7f7f7f', gray: '#7f7f7f', olive: '#bcbd22', cyan: '#17becf', teal: '#008080', black: '#000000',
  white: '#ffffff', yellow: '#e6c200', gold: '#d4a017', navy: '#1b2a6b', magenta: '#c2185b', maroon: '#800000', darkblue: '#00008b',
  darkred: '#8b0000', darkgreen: '#006400', lightblue: '#6baed6', skyblue: '#56b4e9', lime: '#7cb342',
};
/** "#abc", "#aabbcc" or a common colour name → "#aabbcc"; null if not a colour. */
export function toHexColour(value) {
  const v = String(value ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return Object.hasOwn(COLOURS, v) ? COLOURS[v] : null;
}
/** "12-18, 20 25" → [12, …, 18, 20, 25] (sorted, unique, capped). Null if nothing usable. */
export function parseAtomList(value, max = 100000) {
  const parts = Array.isArray(value) ? value.map(String) : String(value ?? '').replace(/\s*(?:-|–|\bto\b|\.\.)\s*/gi, '-').split(/[,;\s]+/);
  const out = new Set();
  for (const p of parts) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(p.trim().replace(/\s*(?:–|\bto\b|\.\.)\s*/gi, '-')); if (!m) continue;
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    for (let n = Math.min(a, b); n <= Math.max(a, b) && out.size < 5000; n += 1) if (n >= 1 && n <= max) out.add(n);
  }
  return out.size ? [...out].sort((x, y) => x - y) : null;
}
const norm = s => String(s ?? '').trim().toLowerCase().replace(/[\s_]+/g, ' ');
/** Every option an item names (several datasets can have a curve of the same name). */
function pickAll(value, options) {
  const v = norm(value);
  const exact = options.map(o => (typeof o === 'object' ? o.value : o)).filter(x => norm(x) === v);
  if (exact.length) return exact;
  return options.map(o => (typeof o === 'object' ? o : { value: o })).filter(o => [o.value, o.label, ...(o.aliases || [])].filter(x => x !== undefined).some(x => norm(x) === v)).map(o => o.value);
}
const BOOL = { true: true, yes: true, on: true, show: true, 1: true, false: false, no: false, off: false, hide: false, 0: false };

/** One option from a list (case-insensitive, aliases allowed). Options: strings or { value, label, aliases }. */
function pickOption(value, options) {
  const v = norm(value);
  for (const o of options) { const opt = typeof o === 'object' ? o : { value: o }; if (norm(opt.value) === v) return opt.value; }   // a value itself wins over another option's alias
  for (const o of options) {
    const opt = typeof o === 'object' ? o : { value: o };
    if ([opt.value, opt.label, ...(opt.aliases || [])].filter(x => x !== undefined).some(x => norm(x) === v)) return opt.value;
  }
  return undefined;
}

/**
 * Check one value against a parameter description { type, min, max, options, maxLength, label }.
 * Returns { ok, value, note }. number: clamped into [min, max] (note says so); list: unknown items dropped.
 */
export function checkValue(param, raw) {
  const label = param.label || param.name || 'value';
  if (raw === undefined || raw === null || raw === '') return param.optional ? { ok: true, value: undefined } : { ok: false, note: `${label}: no value given` };
  switch (param.type) {
    case 'number': case 'integer': {
      const n = typeof raw === 'number' ? raw : Number(String(raw).replace('−', '-').replace(/[^\d.eE+-]/g, ''));
      if (!Number.isFinite(n)) return { ok: false, note: `${label}: "${raw}" is not a number` };
      let v = param.type === 'integer' ? Math.round(n) : n, note = '';
      if (param.min !== undefined && v < param.min) { v = param.min; note = `${label} raised to the smallest allowed value ${param.min}`; }
      if (param.max !== undefined && v > param.max) { v = param.max; note = `${label} lowered to the largest allowed value ${param.max}`; }
      return { ok: true, value: v, note };
    }
    case 'boolean': {
      if (typeof raw === 'boolean') return { ok: true, value: raw };
      const key = norm(raw), b = Object.hasOwn(BOOL, key) ? BOOL[key] : undefined; return b === undefined ? { ok: false, note: `${label}: "${raw}" is not yes/no` } : { ok: true, value: b };
    }
    case 'enum': {
      const v = pickOption(raw, param.options || []);
      return v === undefined ? { ok: false, note: `${label}: "${raw}" is not one of ${(param.options || []).map(o => (typeof o === 'object' ? o.value : o)).slice(0, 12).join(', ')}` } : { ok: true, value: v };
    }
    case 'list': {
      const items = Array.isArray(raw) ? raw : String(raw).split(/[,;]+/);
      if (param.allowAll && items.length === 1 && /^(all|every(thing)?|\*)$/i.test(String(items[0]).trim())) return { ok: true, value: ['*'] };
      const good = [], bad = [];
      for (const it of items) {
        const vs = param.options ? pickAll(it, param.options) : [String(it).trim()].filter(Boolean);
        if (!vs.length) bad.push(String(it).trim()); else vs.forEach(v => { if (!good.includes(v)) good.push(v); });
      }
      if (!good.length) return { ok: false, note: `${label}: none of ${items.map(String).join(', ')} found` };
      return { ok: true, value: good, note: bad.filter(Boolean).length ? `${label}: not found and left out — ${bad.filter(Boolean).join(', ')}` : '' };
    }
    case 'colour': { const c = toHexColour(raw); return c ? { ok: true, value: c } : { ok: false, note: `${label}: "${raw}" is not a colour` }; }
    case 'atoms': { const a = parseAtomList(raw, param.max); return a ? { ok: true, value: a } : { ok: false, note: `${label}: no atom numbers in "${raw}"` }; }
    default: { // string
      const s = [...String(raw)].filter(ch => ch === '\n' || ch === '\t' || ch.charCodeAt(0) >= 32).join('').trim();
      if (!s) return param.optional ? { ok: true, value: undefined } : { ok: false, note: `${label}: empty` };
      return { ok: true, value: s.slice(0, param.maxLength || 200) };
    }
  }
}

/**
 * The model's text → plan object. Tolerates ```json fences, text around the JSON and a bare action list.
 * Returns { reply, goto, actions } or throws with a readable message.
 */
export function parseModelReply(text) {
  const raw = String(text ?? '').replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trim();
  if (!raw) throw new Error('The model gave an empty answer.');
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const body = fenced ? fenced[1] : raw;
  const tryParse = s => { try { return JSON.parse(s); } catch { return undefined; } };
  let obj = tryParse(body);
  if (obj === undefined) {
    const start = body.search(/[{[]/); const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'));
    if (start >= 0 && end > start) obj = tryParse(body.slice(start, end + 1));
  }
  if (obj === undefined) return { reply: raw.slice(0, 1200), goto: null, ask: null, actions: [] }; // plain words: show them as the answer
  if (Array.isArray(obj)) obj = { actions: obj };
  if (!obj || typeof obj !== 'object') throw new Error('The model did not answer with a plan.');
  let actions = obj.actions ?? obj.do ?? obj.changes ?? [];
  if (!Array.isArray(actions)) actions = [actions];
  // "set": { key: value } is accepted as shorthand for { action: key, value }
  if (obj.set && typeof obj.set === 'object' && !Array.isArray(obj.set)) actions = [...Object.entries(obj.set).map(([action, value]) => ({ action, value })), ...actions];
  const reply = typeof (obj.reply ?? obj.say ?? obj.message ?? obj.answer) === 'string' ? (obj.reply ?? obj.say ?? obj.message ?? obj.answer).slice(0, 2000) : '';
  const go = obj.goto ?? obj.navigate ?? obj.open ?? null;
  const ask = obj.ask && typeof obj.ask === 'object' && typeof obj.ask.question === 'string' && Array.isArray(obj.ask.options)
    ? { question: obj.ask.question.slice(0, 300), options: obj.ask.options.filter(o => typeof o === 'string' && o.trim()).slice(0, 5).map(o => o.slice(0, 80)) } : null;
  return { reply, goto: typeof go === 'string' && go.trim() ? go.trim() : null, ask: ask?.options.length ? ask : null, actions: actions.filter(a => a && typeof a === 'object') };
}

/**
 * Check a parsed plan against the open tool's action list and the site's pages.
 * spec: { actions: [{ id, label, help, params: [{ name, type, … }], describe?(args) }] }.
 * Returns { reply, goto: pageId|null, changes: [{ id, args, text }], notes: [string] }.
 */
export function validatePlan(plan, spec = { actions: [] }, pages = {}) {
  const notes = [], changes = [];
  let goto = null;
  if (plan.goto) {
    const id = Object.hasOwn(pages, plan.goto) ? plan.goto : matchPage(plan.goto, pages)[0]?.id;
    if (id) goto = id; else notes.push(`No tool called "${plan.goto}".`);
  }
  const defs = new Map((spec.actions || []).map(a => [a.id.toLowerCase(), a]));
  for (const raw of plan.actions.slice(0, 40)) {
    const name = String(raw.action ?? raw.id ?? raw.name ?? '').trim();
    const def = defs.get(name.toLowerCase());
    if (!def) { notes.push(name ? `"${name}" is not something this tool can do — left out.` : 'An action without a name was left out.'); continue; }
    const args = {}; let ok = true;
    const params = def.params || [];
    // single-parameter actions accept { action, value }
    const source = params.length === 1 && raw[params[0].name] === undefined && raw.value !== undefined ? { ...raw, [params[0].name]: raw.value } : (raw.args && typeof raw.args === 'object' ? { ...raw, ...raw.args } : raw);
    for (const p of params) {
      const r = checkValue({ ...p, label: `${def.label} — ${p.label || p.name}` }, source[p.name]);
      if (!r.ok) { ok = false; notes.push(r.note); break; }
      if (r.note) notes.push(r.note);
      if (r.value !== undefined) args[p.name] = r.value;
    }
    if (ok && def.check) { const why = def.check(args); if (why) { ok = false; notes.push(why); } }
    if (!ok) continue;
    changes.push({ id: def.id, args, text: def.describe ? def.describe(args) : describeChange(def, args) });
  }
  return { reply: plan.reply || '', goto, ask: plan.ask || null, changes, notes };
}

export function describeChange(def, args) {
  const show = v => (Array.isArray(v) ? (v[0] === '*' ? 'all' : v.join(', ')) : typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v));
  const parts = Object.entries(args).map(([k, v]) => ((def.params || []).length === 1 ? show(v) : `${(def.params.find(p => p.name === k)?.label) || k} ${show(v)}`));
  return `${def.label}${parts.length ? ` → ${parts.join(', ')}` : ''}`;
}

// ── Suggestions (no model needed) ─────────────────────────────────────────
const SYNONYMS = {
  axis: ['axes', 'range', 'limits', 'xlim', 'ylim', 'zoom', 'scale'], axes: ['axis', 'range', 'limits'], color: ['colour'], colour: ['color'], colors: ['colour'],
  colours: ['colour'], thick: ['width', 'line'], thicker: ['width', 'line'], thin: ['width', 'line'], thinner: ['width', 'line'], bigger: ['size', 'font'],
  smaller: ['size', 'font'], font: ['text', 'size'], label: ['text', 'title'], labels: ['title', 'text'], title: ['label'], zoom: ['range'], hide: ['hide', 'show'],
  show: ['show', 'visible'], compare: ['overlay'], together: ['overlay'], smooth: ['smoothing', 'sigma', 'broadening'], broaden: ['smoothing'], sigma: ['smoothing'],
  integrate: ['integration', 'window', 'occupation'], integral: ['integration', 'occupation'], occupancy: ['occupation'], center: ['centre'], dband: ['centre'],
  fermi: ['fermi'], ef: ['fermi'], legend: ['legend'], key: ['legend'], size: ['size', 'width'], export: ['size', 'dpi'], dpi: ['size'],
  atoms: ['atom', 'select'], atom: ['select'], select: ['select', 'pick'], pick: ['select'], near: ['near', 'within', 'distance'], within: ['near'],
  orbital: ['orbitals'], orbitals: ['orbital'], spin: ['spin'], up: ['spin'], down: ['spin'], plot: ['layout', 'show', 'curves'], curve: ['curves'], line: ['curve', 'line'],
};
const GENERIC = new Set(['on', 'off', 'yes', 'no', 'add', 'remove', 'set', 'make', 'all', 'only', 'up', 'down']);
const words = text => norm(text).replace(/[^a-z0-9σεαβθλå↑↓+.-]+/g, ' ').split(/\s+/).filter(w => w.length > 1 && !STOP.has(w));
/**
 * Actions of a tool ranked for what the user typed — label, id, group, help and keywords count; the first
 * words and whole-word hits count most. Used for the suggestions while typing and for vague requests.
 */
export function suggestActions(text, spec, limit = 6) {
  const ws = words(text); if (!ws.length || !spec?.actions?.length) return [];
  const expand = ws.flatMap(w => [w, ...(SYNONYMS[w] || [])]);
  return spec.actions.map((a, order) => {
    const label = norm(a.label), hay = norm(`${a.label} ${a.id.replace(/([A-Z])/g, ' $1')} ${a.group || ''} ${a.help || ''} ${(a.keywords || []).join(' ')}`);
    let score = 0;
    for (const w of expand) {
      const own = (ws.includes(w) ? 1 : 0.5) * (GENERIC.has(w) ? 0.3 : 1);
      if ((a.keywords || []).some(k => norm(k) === w)) score += 3 * own;
      if (new RegExp(`\\b${w.replace(/[.+↑↓-]/g, '\\$&')}`).test(label)) score += 3 * own;
      else if (new RegExp(`\\b${w.replace(/[.+↑↓-]/g, '\\$&')}`).test(hay)) score += 1 * own;
    }
    return { action: a, score, order };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score || a.order - b.order).slice(0, limit).map(x => x.action);
}
/** A vague request: one or two words, or nothing that looks like a value. */
export function isVague(text) { const raw = String(text || '').trim().split(/\s+/).filter(Boolean); return raw.length <= 2 && words(text).length <= 2 && !/\d/.test(text); }

// ── Pages ───────────────────────────────────────────────────────────────────
/** Pages ranked by how well their title, hint and keywords match the words of a request (no model needed). */
export function matchPage(text, pages) {
  const words = norm(text).replace(/[^a-z0-9.+\s-]/g, ' ').split(/\s+/).filter(w => w.length > 1 && !STOP.has(w));
  if (!words.length) return [];
  const scored = Object.entries(pages).map(([id, p]) => {
    const title = norm(p.title), hay = norm(`${p.title} ${p.hint || ''} ${(p.keywords || []).join(' ')} ${id.replace(/-/g, ' ')}`);
    let score = 0;
    for (const w of words) {
      if ((p.keywords || []).some(k => norm(k) === w)) score += 3;
      if (title.split(/\s+/).includes(w)) score += 2;
      else if (new RegExp(`\\b${w.replace(/[.+]/g, '\\$&')}`).test(hay)) score += 1;
    }
    return { id, score };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
  return scored;
}
const STOP = new Set(['the', 'to', 'a', 'an', 'and', 'or', 'of', 'for', 'in', 'on', 'my', 'me', 'i', 'want', 'open', 'go', 'page', 'tool', 'please', 'can', 'you', 'with', 'from', 'this', 'that', 'it', 'is', 'make', 'use', 'how', 'do', 'where', 'what', 'take', 'need', 'some', 'like', 'into', 'by', 'at']);
/** "open the xrd simulator" → a page id when the request is only about going somewhere (used without a model). */
export function navigationIntent(text, pages) {
  if (!/\b(open|go to|goto|take me|switch to|navigate|launch|start|show me the|i want to)\b/i.test(text)) return null;
  const [best, next] = matchPage(text, pages);
  return best && (!next || best.score > next.score) ? best.id : null;
}

// ── Prompt ──────────────────────────────────────────────────────────────────
const typeText = p => {
  if (p.describe) return p.describe;
  const o = p.options ? (typeof p.options[0] === 'object' ? p.options.map(x => x.value) : p.options) : null;
  if (p.type === 'enum') return `one of ${o.slice(0, 40).map(x => JSON.stringify(x)).join('|')}`;
  if (p.type === 'list') return `list of ${o ? o.slice(0, 60).map(x => JSON.stringify(x)).join('|') : 'text'}${p.allowAll ? ' (or ["all"])' : ''}`;
  if (p.type === 'number' || p.type === 'integer') return `${p.type}${p.min !== undefined ? ` ≥ ${p.min}` : ''}${p.max !== undefined ? ` ≤ ${p.max}` : ''}${p.unit ? ` (${p.unit})` : ''}`;
  if (p.type === 'atoms') return 'atom numbers like "12-18, 20"';
  if (p.type === 'colour') return 'colour name or #rrggbb';
  return p.type;
};

/**
 * The system prompt. Fixed part first (rules, the site's tools by name) so a local model can reuse its work
 * between requests; then this tool's (relevant) actions and examples; the changing state comes last.
 */
export function buildSystemPrompt({ pageId, pages, notes = '', spec = null, state = null, lastApplied = null }) {
  const lines = [
    'You are the assistant of Padarthkhoj Tools, a browser app for DFT (Quantum ESPRESSO / VASP) structures, DOS/PDOS and figures.',
    'Answer ONLY with one JSON object: {"reply": "<one short sentence>", "goto": null, "ask": null, "actions": [{"action": "<id>", "<argument>": <value>}]}',
    'Rules:',
    '- Use only the action ids and arguments listed below, with values of the stated type. Never invent actions.',
    '- If the request needs another tool, set "goto" to its id and leave "actions" empty.',
    '- If the request is unclear (e.g. "make it bigger" could mean several settings), do not guess: set "ask" to {"question": "<short question>", "options": ["<2 to 4 short answers>"]} and leave "actions" empty.',
    '- If the user says "same", "again", "a bit more" or "for X too", start from the last applied changes given at the end.',
    '- If the request is a question, answer it in "reply" from the notes and leave "actions" empty. If the notes do not say, say you are not sure.',
    '- Never make up numbers or results; the tools compute them. Energies are in eV relative to the Fermi level.',
    '',
    `Tools: ${Object.entries(pages).filter(([, p]) => p.hint).map(([id, p]) => `${id} (${p.title})`).join('; ')}.`,
    '',
    `Open tool: ${pageId} (${pages[pageId]?.title || ''}).${notes ? ` ${notes}` : ''}`,
  ];
  if (spec?.actions?.length) {
    lines.push('', 'Actions:');
    for (const a of spec.actions) lines.push(`- ${a.id}: ${a.help || a.label}. ${(a.params || []).map(p => `${p.name}${p.optional ? '?' : ''} = ${typeText(p)}`).join('; ') || 'no arguments'}`);
    const ids = new Set(spec.actions.map(a => a.id));
    const ex = (spec.examples || []).filter(e => (e.answer?.actions || []).every(x => ids.has(x.action))).slice(0, 3);
    if (ex.length) { lines.push('', 'Examples:'); for (const e of ex) lines.push(`User: ${e.user}`, `Answer: ${JSON.stringify(e.answer)}`); }
  } else lines.push('', 'This tool has no actions: you can only answer questions or open another tool.');
  if (state) lines.push('', `Current state: ${JSON.stringify(state).slice(0, 2000)}`);
  if (lastApplied?.length) lines.push(`Last applied changes: ${JSON.stringify(lastApplied).slice(0, 800)}`);
  return lines.join('\n');
}

/**
 * Only the actions that matter for this request (item 1: a much shorter prompt is much faster on a laptop):
 * the best suggestions plus actions whose choices are named in the request. Falls back to all actions.
 */
export function relevantSpec(spec, request, max = 10) {
  if (!spec?.actions?.length || spec.actions.length <= max) return spec;
  const picked = new Map(suggestActions(request, spec, max).map(a => [a.id, a]));
  const text = ` ${norm(request)} `;
  for (const a of spec.actions) {
    if (picked.size >= max + 4) break;
    const named = (a.params || []).some(p => (p.options && namedOptions(request, p.options.filter(o => !COMMON_CHOICE.has(norm(typeof o === 'object' ? o.value : o))), false).length) || paramWords(p).some(w => w.length > 3 && text.includes(` ${w} `)));
    if (named && !picked.has(a.id)) picked.set(a.id, a);
  }
  if (!picked.size) return spec;
  // a short list gets company: actions that take as many numbers as the request has, then the same groups
  if (picked.size < 6) {
    const n = numbersIn(request).length, groups = new Set([...picked.values()].map(a => a.group));
    const fit = a => n && (a.params || []).filter(p => !p.optional && (p.type === 'number' || p.type === 'integer')).length === n;
    for (const a of [...spec.actions.filter(fit), ...spec.actions.filter(a => groups.has(a.group))]) { if (picked.size >= 8) break; if (!picked.has(a.id)) picked.set(a.id, a); }
  }
  return { ...spec, actions: spec.actions.filter(a => picked.has(a.id)) };
}

/** JSON schema of the answer (item 5): Ollama and WebLLM then cannot answer in another shape. */
export function answerSchema(spec) {
  const ids = (spec?.actions || []).map(a => a.id);
  return {
    type: 'object',
    properties: {
      reply: { type: 'string' },
      goto: { type: ['string', 'null'] },
      ask: { type: ['object', 'null'], properties: { question: { type: 'string' }, options: { type: 'array', items: { type: 'string' } } } },
      actions: { type: 'array', items: { type: 'object', properties: { action: ids.length ? { type: 'string', enum: ids } : { type: 'string' } }, required: ['action'] } },
    },
    required: ['reply', 'actions'],
  };
}

/** The follow-up message when part of an answer was not valid (item 6: one automatic retry). */
export function retryMessage(notes) {
  return `Some of your actions were not valid: ${notes.join(' ')} Answer again with the same JSON shape, using only listed actions and allowed values. Keep the valid actions.`;
}

// ── Quick reader (item 2): common sentences understood without a model ───────
const NUM_RE = /(?:(?<=^|[\s(,:=])[-−–])?(?<![\p{L}\d.])\d+(?:\.\d+)?(?![\p{L}\d])/gu;
const OFF_RE = /\b(off|hide|hidden|no|none|remove|without|disable|false)\b/i;
const ON_RE = /\b(on|show|yes|enable|true|add|visible)\b/i;
const QUOTED_RE = /["“”'‘’]([^"“”'‘’]+)["“”'‘’]/;
/** Numbers in a sentence in order ("−6 to 2", "8.3 × 6", "1-20" stays an atom range elsewhere). */
function numbersIn(text) { return (String(text).replace(/["“”'‘’][^"“”'‘’]*["“”'‘’]/g, ' ').match(NUM_RE) || []).map(x => Number(x.replace(/[−–]/, '-'))); }
/** Option values a sentence names (longest alias first, whole words; several when a list allows it). */
/** Choices that are everyday words — naming them is not enough to pick an action. */
const COMMON_CHOICE = new Set(['axis', 'axes', 'all', 'none', 'off', 'on', 'both', 'line', 'lines', 'points', 'ball', 'top', 'bottom', 'left', 'right', 'above', 'below', 'auto', 'add', 'remove', 'keep', 'new', 'x', 'y', 'a', 'b', 'c', 'custom']);
const plain = x => norm(x).replace(/\s*[+&·]\s*/g, ' and ').replace(/\s+/g, ' ');
function namedOptions(text, options, many, info = null) {
  let rest = ` ${plain(text).replace(/[,;:()]/g, ' ')} `;
  const byAlias = new Map();
  for (const o of (options || []).map(x => (typeof x === 'object' ? x : { value: x }))) {
    for (const a of [(/^\d+$/.test(String(o.value)) && o.aliases?.length) || o.exactOnly ? null : o.value, o.label, ...(o.aliases || [])]) if (typeof a === 'string' && a) { const k = plain(a).replace(/\s*\([^)]*\)\s*$/, '').trim(); if (!k) continue; if (!byAlias.has(k)) byAlias.set(k, []); if (!byAlias.get(k).includes(o.value)) byAlias.get(k).push(o.value); }
  }
  const found = [];
  for (const k of [...byAlias.keys()].sort((x, y) => y.length - x.length)) {
    const re = new RegExp(`(^|\\s)${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:s|es)?(?=\\s|$)`);
    if (!re.test(rest)) continue;
    // several options can share a name ("total" = total↑ and total↓): a list takes them all
    for (const v of many ? byAlias.get(k) : byAlias.get(k).slice(0, 1)) if (!found.includes(v)) found.push(v);
    if (info) info.words = Math.max(info.words || 0, k.split(' ').length);
    rest = rest.replace(re, ' ');
    if (!many) break;
  }
  return found;
}
/**
 * Try to read a request with no model: for the best-matching actions, fill every required argument from the
 * sentence (numbers in order, on/off words, named choices, colours, quoted text, atom ranges). Several parts
 * joined with ";", " then " or " and " are read one by one. Returns a plan or null when unsure.
 */
export function quickParse(text, spec) {
  if (!spec?.actions?.length) return null;
  const parts = String(text).split(/\s*(?:;|\bthen\b|,\s*and\b|\band\b(?=\s+(?:set|make|show|hide|add|turn|use|put|change|energy|legend|grid|font|title|axis|x|y|integrate|smooth)))\s*/i).filter(x => x && x.trim().length > 2);
  if (parts.length >= 2) {
    const actions = parts.map(p => readOne(p, spec));
    if (actions.every(Boolean)) return { reply: '', goto: null, actions: actions.map(x => x.out) };
  }
  const whole = readOne(text, spec);
  return whole ? { reply: '', goto: null, actions: [whole.out] } : null;
}
/** The candidate whose arguments the sentence names best (named choices, colours, quotes, numbers), then the best match. */
function readOne(text, spec) {
  let best = null;
  const cands = suggestActions(text, spec, 5);
  // also actions whose choices the sentence names ("diamonds" → symbol shape), even without the setting's name
  const extra = new Set();
  for (const a of spec.actions) {
    if (cands.includes(a)) continue;
    const hit = (a.params || []).some(p => (p.type === 'enum' || p.type === 'list') && namedOptions(text, (p.options || []).filter(o => !COMMON_CHOICE.has(norm(typeof o === 'object' ? o.value : o))), false).length);
    if (hit) { cands.push(a); extra.add(a); }
  }
  cands.forEach((a, rank) => {
    const r = fill(a, text); if (!r) return;
    const score = r.evidence * 2 - (extra.has(a) ? 1 : Math.min(rank, 5) * 0.5);
    if (!best || score > best.score) best = { out: r.out, score };
  });
  return best;
}
const PARAM_STOP = new Set(['at', 'from', 'to', 'the', 'of', 'value', 'on', 'show', 'size', 'sizes', 'number', 'axis', 'title', 'line', 'empty', 'both', 'optional', 'cm', 'pt', 'px', 'in', 'ev', 'å', 'nm', '%', '°', 'mm', 'inch']);
/** Words that name a parameter in a sentence ("width", "dpi", "energy", "columns"). */
const paramWords = p => [...new Set([p.name, ...String(p.label || '').split(/[\s()/,]+/)].map(w => norm(w)).filter(w => (w.length > 1 || /^[xyz]$/.test(w)) && !PARAM_STOP.has(w)))];
const namedIn = (p, text) => paramWords(p).some(w => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(text));
function fill(a, text) {
  const out = { action: a.id }, nums = numbersIn(text), params = a.params || [];
  let evidence = 0;
  const numeric = params.filter(p => p.type === 'number' || p.type === 'integer');
  const required = numeric.filter(p => !p.optional), optional = numeric.filter(p => p.optional);
  if (nums.length < required.length) return null;
  required.forEach((p, i) => { out[p.name] = nums[i]; evidence += 1; });
  let rest = nums.slice(required.length);
  // optional numbers: the ones the sentence names first ("width 2", "dpi 600"), then any left over in order
  for (const p of optional) {
    const w = paramWords(p).find(x => new RegExp(`\\b${x}\\b`, 'i').test(text)); if (!w) continue;
    const m = new RegExp(`\\b${w}\\b[^\\d−–-]{0,12}([-−–]?\\d+(?:\\.\\d+)?)`, 'i').exec(text) || new RegExp(`([-−–]?\\d+(?:\\.\\d+)?)\\s*${w}\\b`, 'i').exec(text);
    if (m) { const v = Number(m[1].replace(/[−–]/, '-')); out[p.name] = v; evidence += 1; const i = rest.indexOf(v); if (i >= 0) rest = rest.filter((_, j) => j !== i); }
  }
  for (const p of optional) if (out[p.name] === undefined && rest.length) { out[p.name] = rest.shift(); evidence += 0.5; }
  if (rest.length > 1) return null;   // numbers left with nowhere to go: not sure
  for (const p of params) {
    if (p.type === 'number' || p.type === 'integer') continue;
    if (p.type === 'boolean' && p.name === 'press' && !p.optional) {   // a button: every word of its name must be said ("open the surfaces tab", "make supercell")
      const name = /“([^”]+)”/.exec(a.label)?.[1] || a.label, need = words(name).filter(w => w.length > 1 && !PARAM_STOP.has(w)), tw = words(text);
      if (!need.length || !need.every(w => tw.some(x => x === w || (w.length > 4 && x.startsWith(w.slice(0, w.length - 1)))))) return null;
      out[p.name] = true; evidence += 1; continue;
    }
    if (p.type === 'boolean') {
      const v = OFF_RE.test(text) ? false : ON_RE.test(text) ? true : undefined;
      if (p.optional && namedIn(p, text)) { out[p.name] = v ?? true; evidence += 0.5; }            // "dashed cell lines" → dashed: yes
      else if (p.optional && (p.name === 'show' || p.name === 'on') && v !== undefined) { out[p.name] = v; evidence += 0.5; }   // "hide bonds"
      else if (!p.optional && v !== undefined) { out[p.name] = v; evidence += 0.5; }
      else if (!p.optional) { out[p.name] = true; evidence -= 0.5; }   // a yes/no the sentence does not state
    } else if (p.type === 'enum') {
      const info = {}; const v = namedOptions(text, p.options, false, info)[0];
      if (v !== undefined && info.words > 1) evidence += 0.3 * (info.words - 1);   // "ACS single column" beats "column"
      const sameWordAsColour = v !== undefined && Object.hasOwn(COLOURS, norm(v));   // "black outline": one word, counted once
      if (v !== undefined) { out[p.name] = v; evidence += sameWordAsColour ? 0 : 1; } else if (!p.optional) return null;
    } else if (p.type === 'list') {
      const used = new Set(Object.values(out).filter(x => typeof x === 'string'));
      const v = /\b(all|every|everything)\b/i.test(text) && p.allowAll ? ['all'] : namedOptions(text, p.options, true).filter(x => !used.has(x));
      if (v.length) { out[p.name] = v; evidence += 1; } else if (!p.optional) return null;
    } else if (p.type === 'colour') {
      const v = (text.match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/i) || [])[0] || Object.keys(COLOURS).find(c => new RegExp(`\\b${c}\\b`, 'i').test(text));
      if (v) { out[p.name] = v; evidence += 1; } else if (!p.optional) return null;
    } else if (p.type === 'atoms') {
      const v = parseAtomList(String(text).replace(/[^\d,\s–-]|\bto\b/g, ' '));
      if (v) { out[p.name] = v; evidence += 1; } else if (!p.optional) return null;
    } else if (p.options) {
      const after = /\b(?:of|near|around|from|centred on|centered on)\b(.*)$/i.exec(text)?.[1] ?? '';
      const v = namedOptions(after, p.options, false)[0] ?? (/\d/.test(after) ? after.match(/\d[\d\s,–-]*/)?.[0].trim() : undefined);
      if (v !== undefined && v !== '') { out[p.name] = v; evidence += 1; } else if (!p.optional) return null;
    } else {
      const q = QUOTED_RE.exec(text);
      if (q && (!p.optional || namedIn(p, text))) { out[p.name] = q[1]; evidence += 1; } else if (!p.optional) return null;
    }
  }
  if (params.length && Object.keys(out).length === 1) return null;   // nothing to change
  const filled = evidence;
  evidence -= 0.5 * rest.length;   // numbers the action has no place for: probably another action
  const t = norm(text);
  evidence += Math.min(2, norm(a.label).split(/[\s()/,&+–-]+/).filter(w => w.length > 3 && !PARAM_STOP.has(w)).filter(w => new RegExp(`\\b${w.slice(0, Math.max(4, w.length - 2))}`).test(t)).length);
  // nothing in the sentence fills an argument: only actions whose own name the sentence says
  if (params.some(p => !p.optional) && filled <= 0 && evidence <= 1) return null;
  if (filled <= 0.5) {   // only a yes/no from the sentence: the action itself must be named (its first word or a keyword)
    const first = norm(a.label).split(/[\s()/,&+–-]+/).find(w => w.length > 2 && !PARAM_STOP.has(w)) || '';
    const tw = words(text);
    if (!tw.some(w => w.startsWith(first.slice(0, 4)) || (a.keywords || []).some(k => norm(k) === w))) return null;
  }
  if (evidence <= 0) return null;
  if (!params.length && !norm(a.label).split(/\s+/).filter(w => w.length > 2).every(w => new RegExp(`\\b${w.slice(0, 5)}`).test(norm(text)))) return null;
  const v = validatePlan({ actions: [out] }, { actions: [a] }, {});
  return v.changes.length === 1 && !v.notes.length ? { out, evidence } : null;
}

/** Messages for the chat endpoint: system prompt, the last few turns (short), and the request. */
export function buildMessages(system, history, request, keep = 6) {
  const past = (history || []).slice(-keep).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: String(m.content).slice(0, 1500) }));
  return [{ role: 'system', content: system }, ...past, { role: 'user', content: String(request).slice(0, 2000) }];
}
