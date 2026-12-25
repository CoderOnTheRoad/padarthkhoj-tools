// ✦ Assistant — score a real model on the request set (run on your own computer, with Ollama running):
//   npm run assistant:eval -- --model qwen3:8b            all tools
//   npm run assistant:eval -- --model qwen3:4b --tool scientific-dos-plotter --limit 30
//   npm run assistant:eval -- --model qwen3:8b --no-quick  also send the requests the quick reader handles
// For each request it builds the same prompt as the panel (relevant actions only, answer schema), asks the model,
// checks the answer, and counts it right when the first valid change is the expected one with the expected values.
// Writes benchmarks/results/assistant-eval-<model>.json and prints accuracy and seconds per tool.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { answerSchema, buildMessages, buildSystemPrompt, cleanAssistantSettings, parseModelReply, quickParse, relevantSpec, retryMessage, validatePlan } from '../../src/lib/assistant/assistantCore.js';
import { assistantPages } from '../../src/lib/assistant/assistantPanel.js';
import { askModel } from '../../src/lib/assistant/providers.js';
import { SENTENCES, matches, toolSpecs } from './assistant-sentences.js';

const args = process.argv.slice(2), arg = (k, d = null) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const model = arg('model'), url = arg('url', 'http://localhost:11434'), only = arg('tool'), limit = Number(arg('limit', 0)) || 0, useQuick = !args.includes('--no-quick');
if (!model) { console.log('Usage: npm run assistant:eval -- --model qwen3:8b [--tool <page id>] [--limit N] [--no-quick] [--url http://localhost:11434]'); process.exit(1); }

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), project = path.resolve(root, '..');
const main = await readFile(path.join(project, 'src/main.js'), 'utf8'), config = {};
for (const m of main.matchAll(/'([a-z-]+)': \{\s*hint: '([^']*)',\s*title: '([^']*)'/g)) config[m[1]] = { hint: m[2], title: m[3] };
const pages = assistantPages(config), specs = toolSpecs();
const settings = cleanAssistantSettings({ provider: 'ollama', ollamaUrl: url, ollamaModel: model, timeoutSec: 300 });

const per = {}, rows = [];
let list = SENTENCES.filter(s => !only || s.tool === only);
if (limit) list = Object.values(Object.groupBy ? Object.groupBy(list, s => s.tool) : list.reduce((g, s) => ((g[s.tool] ||= []).push(s), g), {})).flatMap(g => g.slice(0, limit));
console.log(`Model ${model} · ${list.length} requests${useQuick ? ' (quick reader first, as in the panel)' : ''}\n`);
for (const [i, s] of list.entries()) {
  const spec = specs[s.tool], r = per[s.tool] ||= { n: 0, right: 0, quick: 0, model: 0, seconds: 0, retries: 0 };
  r.n += 1;
  let checked, how = 'model', t = 0;
  const q = useQuick ? quickParse(s.text, spec) : null;
  if (q) { checked = validatePlan(q, spec, pages); how = 'quick'; r.quick += 1; }
  else {
    const small = relevantSpec(spec, s.text, 10);
    const messages = buildMessages(buildSystemPrompt({ pageId: s.tool, pages, notes: pages[s.tool]?.notes, spec: small, state: spec.state }), [], s.text);
    const t0 = performance.now();
    try {
      let text = await askModel(settings, messages, { schema: answerSchema(spec) });
      checked = validatePlan(parseModelReply(text), spec, pages);
      if (checked.notes.length) {   // the same one retry as the panel
        r.retries += 1;
        text = await askModel(settings, [...messages, { role: 'assistant', content: text }, { role: 'user', content: retryMessage(checked.notes) }], { schema: answerSchema(spec) });
        const c2 = validatePlan(parseModelReply(text), spec, pages);
        if (c2.notes.length < checked.notes.length && c2.changes.length >= checked.changes.length) checked = c2;
      }
    } catch (e) { checked = { changes: [], notes: [e.message] }; }
    t = (performance.now() - t0) / 1000; r.seconds += t; r.model += 1;
  }
  const ok = checked.changes.some(c => matches(c, s.expect));
  if (ok) r.right += 1;
  rows.push({ tool: s.tool, text: s.text, expect: s.expect, how, ok, seconds: +t.toFixed(2), got: checked.changes.map(c => ({ action: c.id, ...c.args })), notes: checked.notes });
  process.stdout.write(`${ok ? '✓' : '✗'} [${i + 1}/${list.length}] ${how === 'quick' ? 'quick' : `${t.toFixed(1)} s`} ${s.tool}: ${s.text}${ok ? '' : `  → ${JSON.stringify(rows.at(-1).got)}`}\n`);
}
console.log('\nTool                      right        quick  model  s/model answer');
let n = 0, right = 0;
for (const [tool, r] of Object.entries(per)) {
  n += r.n; right += r.right;
  console.log(`${tool.padEnd(26)}${`${r.right}/${r.n}`.padStart(7)} ${`${Math.round((100 * r.right) / r.n)} %`.padStart(5)}  ${String(r.quick).padStart(5)}  ${String(r.model).padStart(5)}  ${r.model ? (r.seconds / r.model).toFixed(1) : '–'}`);
}
console.log(`\nAll: ${right}/${n} = ${Math.round((100 * right) / n)} %`);
await mkdir(path.join(root, 'results'), { recursive: true });
const out = path.join(root, 'results', `assistant-eval-${model.replace(/[^a-z0-9.-]+/gi, '_')}.json`);
await writeFile(out, JSON.stringify({ model, timestampUtc: new Date().toISOString(), quickFirst: useQuick, summary: { requests: n, right, perTool: per }, rows }, null, 2) + '\n');
console.log(`Saved ${path.relative(project, out)}`);
