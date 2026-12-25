// ─────────────────────────────────────────────────────────────────────────────
// ✦ Assistant — model providers. Both run on the user's own computer; nothing goes to a server of ours.
//   Ollama  — the local Ollama app (http://localhost:11434). /api/tags lists the models, /api/chat answers.
//   WebLLM  — @mlc-ai/web-llm (Apache-2.0) runs the model in the browser on WebGPU. Its code is downloaded
//             only when this provider is used; the model is downloaded once and cached by the browser.
// A page or test can set window.pkAssistantProvider = async (messages) => text to replace both (used by the UI tests).
// ─────────────────────────────────────────────────────────────────────────────

import { classifyLicence } from './assistantCore.js';

const timeoutSignal = (ms, outer) => {
  let timed = false;
  const c = new AbortController(), t = setTimeout(() => { timed = true; c.abort(new Error('timeout')); }, ms);
  outer?.addEventListener('abort', () => c.abort(outer.reason), { once: true });
  return { signal: c.signal, done: () => clearTimeout(t), timedOut: () => timed };
};

/** A readable reason when Ollama cannot be reached from this page. */
export function ollamaHelp(url, origin = globalThis.location?.origin || '') {
  const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$|\/)/.test(origin);
  return `Could not reach Ollama at ${url}. Is the Ollama app running?${local ? '' : ` This page (${origin}) is not on localhost, so Ollama must allow it: quit Ollama, then start it with OLLAMA_ORIGINS="${origin}" ollama serve (or set OLLAMA_ORIGINS in its settings).`}`;
}

export const KEEP_ALIVE = '30m';
const warmed = new Map();   // "url|model" → time of the last warm-up
/** Load the model into memory ahead of the first request (an empty generate call), at most every 5 minutes. */
export async function ollamaWarm(settings, { force = false } = {}) {
  const key = `${settings.ollamaUrl}|${settings.ollamaModel}`;
  if (!settings.ollamaModel || (!force && Date.now() - (warmed.get(key) || 0) < 300000)) return false;
  warmed.set(key, Date.now());
  const lic = await ollamaLicence(settings.ollamaUrl, settings.ollamaModel);
  if (!lic.free) return false;
  const res = await fetch(`${settings.ollamaUrl}/api/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: settings.ollamaModel, keep_alive: KEEP_ALIVE }) });
  if (!res.ok) { warmed.delete(key); throw new Error(`Ollama could not load ${settings.ollamaModel} (${res.status}).`); }
  return true;
}

const licences = new Map();   // "url|model" → { free, name }
/** The model's licence, read from Ollama (/api/show) and sorted into free / not free. Cached. */
export async function ollamaLicence(url, model, { signal } = {}) {
  const key = `${url}|${model}`;
  if (licences.has(key)) return licences.get(key);
  const t = timeoutSignal(8000, signal);
  try {
    const res = await fetch(`${url}/api/show`, { method: 'POST', signal: t.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }) });
    if (!res.ok) throw new Error(`Ollama answered ${res.status}`);
    const data = await res.json();
    const out = classifyLicence(data.license);
    licences.set(key, out); return out;
  } finally { t.done(); }
}

/**
 * Download a model through Ollama (/api/pull, streamed). onProgress({ status, completed, total, fraction }).
 * The model goes wherever Ollama keeps its models (its "Model location" / OLLAMA_MODELS setting).
 */
export async function ollamaPull(url, model, { signal, onProgress = () => {} } = {}) {
  let res;
  try { res = await fetch(`${url}/api/pull`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, stream: true }) }); }
  catch (e) { if (signal?.aborted) throw new Error('Download stopped.', { cause: e }); throw new Error(ollamaHelp(url), { cause: e }); }
  if (!res.ok) throw new Error(`Ollama could not download ${model}: ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
  const reader = res.body?.getReader?.();
  const handle = line => {
    if (!line.trim()) return;
    let m; try { m = JSON.parse(line); } catch { return; }
    if (m.error) throw new Error(`Ollama: ${m.error}`);
    onProgress({ status: m.status || '', completed: m.completed || 0, total: m.total || 0, fraction: m.total ? (m.completed || 0) / m.total : null });
    if (m.status === 'success') onProgress({ status: 'success', fraction: 1 });
  };
  if (!reader) { (await res.text()).split('\n').forEach(handle); return true; }
  const dec = new TextDecoder(); let buf = '';
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop();
      lines.forEach(handle);
    }
    handle(buf);
  } catch (e) { if (signal?.aborted) throw new Error('Download stopped.', { cause: e }); throw e; }
  return true;
}

/** Names of all installed models (no licence check) — to mark "Installed ✓" in the list of suggestions. */
export async function ollamaInstalled(url) {
  const t = timeoutSignal(5000);
  try { const res = await fetch(`${url}/api/tags`, { signal: t.signal }); if (!res.ok) return null; return ((await res.json()).models || []).map(m => m.name); }
  catch { return null; } finally { t.done(); }
}

/**
 * Installed Ollama models with a free licence (Apache-2.0, MIT, …). Models with a restricted or missing licence
 * are left out; their names come back in `hidden` so the panel can say why.
 */
export async function ollamaModels(url, { signal } = {}) {
  const t = timeoutSignal(5000, signal);
  let list;
  try {
    const res = await fetch(`${url}/api/tags`, { signal: t.signal });
    if (!res.ok) throw new Error(`Ollama answered ${res.status}`);
    const data = await res.json();
    list = (data.models || []).map(m => ({ name: m.name, size: m.size, family: m.details?.family || '', params: m.details?.parameter_size || '' }));
  } catch (e) { throw new Error(e?.name === 'AbortError' || /timeout|fetch|network|load failed/i.test(e?.message || '') ? ollamaHelp(url) : e.message, { cause: e }); } finally { t.done(); }
  const checked = await Promise.all(list.map(async m => ({ ...m, licence: await ollamaLicence(url, m.name, { signal }).catch(() => ({ free: false, name: 'licence could not be read' })) })));
  return { models: checked.filter(m => m.licence.free), hidden: checked.filter(m => !m.licence.free).map(m => ({ name: m.name, why: m.licence.name })) };
}

/** Read an NDJSON stream line by line (Ollama's streamed answers and downloads). */
async function readLines(res, onLine) {
  const reader = res.body?.getReader?.();
  if (!reader) { (await res.text()).split('\n').forEach(l => l.trim() && onLine(l)); return; }
  const dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop();
    lines.forEach(l => l.trim() && onLine(l));
  }
  if (buf.trim()) onLine(buf);
}

async function ollamaChat(settings, messages, { signal, schema = null, onToken = null, plain = false } = {}) {
  if (!settings.ollamaModel) throw new Error('Choose an Ollama model in ✦ Assistant settings first.');
  const lic = await ollamaLicence(settings.ollamaUrl, settings.ollamaModel, { signal }).catch(e => { throw new Error(/fetch|network|load failed|abort|timeout/i.test(e?.message || '') ? ollamaHelp(settings.ollamaUrl) : e.message, { cause: e }); });
  if (!lic.free) throw new Error(`${settings.ollamaModel} is not used: its licence is not free (${lic.name}). Choose a model with an open licence (e.g. qwen2.5:7b or qwen3:8b, Apache-2.0) in ✦ settings.`);
  const t = timeoutSignal(settings.timeoutSec * 1000, signal);
  try {
    // think: false — no hidden reasoning for these short tasks (qwen3 …); format: the answer's JSON schema, so the
    // model cannot answer in another shape; stream — the reply is shown as it is written; keep_alive — stays loaded.
    const send = (think, format) => fetch(`${settings.ollamaUrl}/api/chat`, {
      method: 'POST', signal: t.signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: settings.ollamaModel, messages, stream: true, format, keep_alive: KEEP_ALIVE, ...(think === false ? { think: false } : {}), options: { temperature: settings.temperature } }),
    });
    let think = false, format = plain ? undefined : schema || 'json';   // plain: free text (captions, explanations)
    let res = await send(think, format);
    for (let tries = 0; !res.ok && tries < 2; tries += 1) {   // an older Ollama: no think switch, or no schema formats
      const txt = await res.text().catch(() => '');
      if (res.status !== 400) throw new Error(`Ollama: ${res.status} ${txt.slice(0, 200)}`);
      if (/think/i.test(txt) && think === false) think = undefined;
      else if (format && format !== 'json') format = 'json';
      else throw new Error(`Ollama: ${res.status} ${txt.slice(0, 200)}`);
      res = await send(think, format);
    }
    if (!res.ok) throw new Error(`Ollama: ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
    let text = '';
    await readLines(res, line => {
      let m; try { m = JSON.parse(line); } catch { return; }
      if (m.error) throw new Error(`Ollama: ${m.error}`);
      const piece = m.message?.content ?? '';
      if (piece) { text += piece; onToken?.(text); }
    });
    return text;
  } catch (e) {
    if (signal?.aborted) throw new Error('Stopped.', { cause: e });
    if (t.timedOut()) throw new Error(`No answer after ${settings.timeoutSec} s. The model may be too large for this computer's memory, or still loading — try a smaller model (⚙ → Recommended models) or a longer time limit in ⚙.`, { cause: e });
    throw new Error(/fetch|network|load failed/i.test(e?.message || '') ? ollamaHelp(settings.ollamaUrl) : e.message, { cause: e });
  } finally { t.done(); }
}

// ── WebLLM ──────────────────────────────────────────────────────────────────
let engine = null, engineModel = '', loading = null;
export const webgpuAvailable = () => Boolean(globalThis.navigator?.gpu);
/** Load (once) the in-browser model. onProgress({ progress 0…1, text }). */
export async function loadWebllm(modelId, onProgress = () => {}) {
  if (!webgpuAvailable()) throw new Error('This browser has no WebGPU, so the in-browser model cannot run. Use a recent Chrome or Edge, or Ollama.');
  if (engine && engineModel === modelId) return engine;
  if (loading?.model === modelId) return loading.promise;
  const promise = (async () => {
    const webllm = await import('@mlc-ai/web-llm');
    if (engine) { try { await engine.unload(); } catch { /* ignore */ } engine = null; }
    const e = await webllm.CreateMLCEngine(modelId, { initProgressCallback: r => onProgress({ progress: r.progress ?? 0, text: r.text || '' }) });
    engine = e; engineModel = modelId; return e;
  })();
  loading = { model: modelId, promise };
  try { return await promise; } finally { loading = null; }
}
export const webllmLoaded = modelId => Boolean(engine && engineModel === modelId);

async function webllmChat(settings, messages, { signal, onProgress, schema = null, onToken = null, plain = false } = {}) {
  const e = await loadWebllm(settings.webllmModel, onProgress);
  if (signal?.aborted) throw new Error('Stopped.');
  const stop = () => { try { e.interruptGenerate(); } catch { /* ignore */ } };
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const format = plain ? undefined : schema ? { type: 'json_object', schema: JSON.stringify(schema) } : { type: 'json_object' };
    let text = '';
    const run = async rf => {
      const chunks = await e.chat.completions.create({ messages, temperature: settings.temperature, max_tokens: 700, response_format: rf, stream: true });
      for await (const c of chunks) { const piece = c.choices?.[0]?.delta?.content || ''; if (piece) { text += piece; onToken?.(text); } }
    };
    try { await run(format); } catch (err) { if (!schema || plain || signal?.aborted) throw err; text = ''; await run({ type: 'json_object' }); }   // a model without schema support
    if (signal?.aborted) throw new Error('Stopped.');
    return text;
  } finally { signal?.removeEventListener('abort', stop); }
}

/** Send the messages to the chosen provider; returns the model's text. */
export async function askModel(settings, messages, opts = {}) {
  if (typeof globalThis.pkAssistantProvider === 'function') return globalThis.pkAssistantProvider(messages, settings, opts);
  if (settings.provider === 'ollama') return ollamaChat(settings, messages, opts);
  if (settings.provider === 'webllm') return webllmChat(settings, messages, opts);
  throw new Error('No model is chosen. Open ✦ settings and pick Ollama or the in-browser model.');
}
