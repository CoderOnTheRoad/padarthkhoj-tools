// ─────────────────────────────────────────────────────────────────────────────
// ✦ Assistant — the side panel on every page.
//   • Going to a tool and "What does this page do?" work everywhere, without a model.
//   • Tools that describe their settings (page.assistantSpec() + page.assistantApply(changes)) can be changed
//     (a) with no model: suggestions while typing, a fill-in form per action and the "What can I do here?" list;
//     (b) in plain words with a model: the model answers with a plan, the plan is checked, the user sees a
//         preview and applies it. Either way one apply is one undo step in the tool.
// ─────────────────────────────────────────────────────────────────────────────
import { answerSchema, buildMessages, buildSystemPrompt, isVague, loadAssistantSettings, navigationIntent, OLLAMA_RECOMMENDED, parseModelReply, quickParse, relevantSpec, retryMessage, sameModel, saveAssistantSettings, suggestActions, validatePlan, WEBLLM_MODELS } from './assistantCore.js';
import { askModel, loadWebllm, ollamaInstalled, ollamaModels, ollamaPull, ollamaWarm, webgpuAvailable, webllmLoaded } from './providers.js';
import { PAGE_NOTES } from './pageNotes.js';
import { polishMessages, writeCaption, writingIntent } from './writing.js';
import { explainQeError, looksLikeQeError } from '../qeErrors.js';
import { checkPwInput, paramsIn } from '../qeInputHelp.js';
import { escapeHTML } from '../html.js';

/** Pages as the assistant sees them: title, hint, keywords and notes (only real tools). */
export function assistantPages(pageConfig) {
  return Object.fromEntries(Object.entries(pageConfig).filter(([, c]) => c.hint).map(([id, c]) => [id, { title: c.title, hint: c.hint, keywords: PAGE_NOTES[id]?.keywords || [], notes: PAGE_NOTES[id]?.notes || '' }]));
}

/** Examples shown as chips first (the most asked-for changes). */
const FAVOURITES = ['energyRange', 'showCurves', 'markValues', 'legend', 'selectNear', 'orbitals', 'spin'];

/** Option values and the text shown for them (the first alias for coded values such as mark keys). */
const optionList = options => (options || []).map(o => (typeof o === 'object' ? { value: o.value, text: o.label || (/\|/.test(o.value) ? o.aliases?.[0] : o.value) || o.value } : { value: o, text: String(o) }));

/** HTML of one form field for an action parameter (current value pre-filled). */
function fieldHtml(p, i) {
  const id = `pk-f-${i}`, cur = p.current, label = `<span class="pk-f-name">${escapeHTML(p.label || p.name)}${p.unit ? ` (${escapeHTML(p.unit)})` : ''}${p.optional ? ' <i>· optional</i>' : ''}</span>`;
  const keep = p.optional ? '<option value="">— keep —</option>' : '';
  switch (p.type) {
    case 'number': case 'integer':
      return `<label>${label}<input id="${id}" data-p="${escapeHTML(p.name)}" type="number" step="any" ${p.min !== undefined ? `min="${p.min}"` : ''} ${p.max !== undefined ? `max="${p.max}"` : ''} value="${cur ?? ''}" placeholder="${p.optional ? 'keep' : ''}"></label>`;
    case 'boolean':
      if (p.name === 'press' && !p.optional) return `<input type="hidden" data-p="press" value="true"><small class="pk-f-press">presses the button on the page</small>`;
      return `<label>${label}<select id="${id}" data-p="${escapeHTML(p.name)}">${keep}<option value="true" ${cur === true ? 'selected' : ''}>yes / on</option><option value="false" ${cur === false || (!p.optional && cur !== true) ? 'selected' : ''}>no / off</option></select></label>`;
    case 'enum':
      return `<label>${label}<select id="${id}" data-p="${escapeHTML(p.name)}">${keep}${optionList(p.options).map(o => `<option value="${escapeHTML(o.value)}" ${o.value === cur ? 'selected' : ''}>${escapeHTML(o.text)}</option>`).join('')}</select></label>`;
    case 'list': {
      const on = new Set(Array.isArray(cur) ? cur : []);
      return `<fieldset data-p="${escapeHTML(p.name)}" data-list><legend>${label}</legend>${p.allowAll ? '<label class="pk-f-all"><input type="checkbox" data-all> all</label>' : ''}<div class="pk-f-list">${optionList(p.options).map(o => `<label><input type="checkbox" value="${escapeHTML(o.value)}" ${on.has(o.value) ? 'checked' : ''}> ${escapeHTML(o.text)}</label>`).join('')}</div></fieldset>`;
    }
    case 'colour':
      return `<label>${label}<span class="pk-f-row"><input id="${id}" data-p="${escapeHTML(p.name)}" type="text" value="${escapeHTML(cur || '')}" placeholder="${p.optional ? 'keep' : 'red or #d62728'}"><input type="color" data-pick="${id}" value="${/^#[0-9a-f]{6}$/i.test(cur || '') ? cur : '#d62728'}"></span></label>`;
    default:
      return `<label>${label}<input id="${id}" data-p="${escapeHTML(p.name)}" type="text" value="${escapeHTML(Array.isArray(cur) ? cur.join(', ') : cur ?? '')}" placeholder="${p.type === 'atoms' ? 'e.g. 12-18, 20' : p.optional ? 'keep' : ''}"></label>`;
  }
}

export function setupAssistant({ pageConfig, navigate, pageId, page }) {
  const pages = assistantPages(pageConfig);
  let settings = loadAssistantSettings(), history = [], busy = null, view = 'chat', lastPage = null, suggestTimer = null, introCan = false;
  let lastApplied = null, lastUndo = null, sent = [], sentIndex = -1;   // memory: last changes and how to take them back; ↑ recalls requests

  const button = document.createElement('button');
  button.className = 'topbar-btn pk-assist-btn'; button.id = 'assistant-btn'; button.type = 'button';
  button.title = 'Assistant: change settings and find tools (Ctrl+/)'; button.setAttribute('aria-label', 'Open the assistant');
  button.innerHTML = '<span aria-hidden="true">✦</span><span class="pk-assist-label">Assistant</span>';
  document.getElementById('developer-top-button')?.before(button);   // Cite · Assistant · Developer

  const panel = document.createElement('aside');
  panel.className = 'pk-assist'; panel.id = 'pk-assist'; panel.hidden = true; panel.setAttribute('aria-label', 'Assistant');
  panel.innerHTML = `<header><b>✦ Assistant</b><span class="pk-assist-status" id="pk-assist-status"></span><button data-a="settings" title="Model settings">⚙</button><button data-a="close" title="Close (Esc)">×</button></header>
    <div class="pk-assist-body" id="pk-assist-body"></div>
    <div class="pk-assist-suggest" id="pk-assist-suggest" hidden></div>
    <div class="pk-assist-chips" id="pk-assist-chips"></div>
    <footer><textarea id="pk-assist-input" rows="2" placeholder="Type what you want, e.g. “energy range”, “legend”, “overlay” — pick a suggestion, or press Enter to ask the model"></textarea><div class="pk-assist-btns"><button id="pk-assist-send" class="primary" title="Send (Enter)">Send</button><button id="pk-assist-stop" title="Stop the model" hidden>Stop</button></div></footer>`;
  document.body.appendChild(panel);
  const $ = sel => panel.querySelector(sel), body = $('#pk-assist-body'), input = $('#pk-assist-input'), send = $('#pk-assist-send'), stop = $('#pk-assist-stop'), suggestBox = $('#pk-assist-suggest');

  let modelState = '';   // '' | 'loading' | 'ready' | 'error'
  const providerName = () => ({ off: 'no model — forms only', ollama: settings.ollamaModel ? `Ollama · ${settings.ollamaModel}${modelState === 'loading' ? ' · loading…' : modelState === 'ready' ? ' · ready' : ''}` : 'Ollama · choose a model', webllm: `In-browser · ${(WEBLLM_MODELS.find(m => m.id === settings.webllmModel)?.label || '').split(' (')[0]}${webllmLoaded(settings.webllmModel) ? ' · ready' : ''}` }[settings.provider]);
  const syncStatus = () => { const el = $('#pk-assist-status'); el.textContent = providerName(); el.classList.toggle('off', settings.provider === 'off'); el.classList.toggle('ok', modelState === 'ready'); };
  const spec = () => { try { return page()?.assistantSpec?.() || null; } catch (e) { console.warn(e); return null; } };
  const hasModel = () => settings.provider === 'ollama' ? Boolean(settings.ollamaModel) : settings.provider === 'webllm';

  // ── messages in the log ──
  const add = (role, html, cls = '') => { const div = document.createElement('div'); div.className = `pk-assist-msg ${role} ${cls}`; div.innerHTML = html; body.appendChild(div); body.scrollTop = body.scrollHeight; return div; };
  const say = text => add('bot', escapeHTML(text).replace(/\n/g, '<br>'));
  const intro = () => {
    const id = pageId(), s = spec();
    body.innerHTML = '';
    const can = s?.actions?.length; introCan = Boolean(can);
    add('bot', `<b>${escapeHTML(pages[id]?.title || 'This page')}</b><br>${escapeHTML(pages[id]?.notes || pages[id]?.hint || '')}${can ? '<br><small>I can change this page’s settings: type a word (e.g. “legend”, “range”) and pick a suggestion, or open <a href="#" data-a="catalogue">What can I do here?</a></small>' : typeof page()?.assistantSpec === 'function' ? `<br><small>${escapeHTML(s?.state?.note || 'Load data first; then I can change the settings for you.')}</small>` : '<br><small>I can’t change this page’s settings yet; type “open …” to go to another tool.</small>'}${can && !hasModel() ? '<br><small>No model is on, so plain sentences are not understood — the suggestions and forms work without one. <a href="#" data-a="settings">Turn on a model</a>.</small>' : ''}`);
    const chips = [can ? '<button data-a="catalogue" class="pk-chip-main">☰ What can I do here?</button>' : '', '<button data-chip="What does this page do?">What does this page do?</button>',
      ...[...(s?.actions || [])].filter(a => a.example).sort((a, b) => (FAVOURITES.indexOf(a.id) + 1 || 99) - (FAVOURITES.indexOf(b.id) + 1 || 99)).slice(0, 3).map(a => `<button data-example="${escapeHTML(a.id)}" title="${escapeHTML(a.label)}">${escapeHTML(a.example)}</button>`)];
    $('#pk-assist-chips').innerHTML = chips.join('');
  };

  const offerPage = id => {
    const div = add('bot', `<div class="pk-assist-card"><span>Open <b>${escapeHTML(pages[id].title)}</b>? <small>${escapeHTML(pages[id].hint)}</small></span><div><button class="primary" data-go="${escapeHTML(id)}">Open</button></div></div>`);
    div.querySelector('[data-go]').addEventListener('click', () => { navigate(id); });
  };
  /** Apply checked changes in the open tool. Returns { note, undo } (undo: for tools without their own undo history). */
  const applyChanges = changes => {
    const p = page(); if (!p?.assistantApply) throw new Error('This tool was closed.');
    const out = p.assistantApply(changes);
    history.push({ role: 'assistant', content: `Applied: ${changes.map(c => c.text).join('; ')}` });
    const r = out && typeof out === 'object' ? { note: out.note || '', undo: out.undo || null } : { note: out || '', undo: null };
    lastApplied = changes.map(c => ({ action: c.id, ...c.args })); lastUndo = r.undo || (() => toolUndo(p));
    return r;
  };
  /** The open tool's own undo (each tool names it differently). */
  function toolUndo(p) {
    if (typeof p?.assistantUndo === 'function') return p.assistantUndo();
    if (typeof p?.undo?.undo === 'function') return p.undo.undo();
    if (typeof p?._undo === 'function') return p._undo();
    if (typeof p?._undoRedo === 'function') return p._undoRedo(-1);
    if (typeof p?.undo === 'function') return p.undo();
    throw new Error('this tool has no undo');
  }
  /** "✓ Applied …" with the right way back: the tool's own Undo, or a button for tools without one. */
  const appliedHtml = (what, r, extra = '') => `✓ ${what}${r.note ? ` — ${escapeHTML(r.note)}` : ''}${extra}. ${r.undo ? '<button type="button" data-undo-this>↶ Undo this</button>' : 'Undo with Ctrl+Z or ↶.'}`;
  const bindUndo = (el, r) => { const b = el.querySelector('[data-undo-this]'); if (b && r.undo) b.addEventListener('click', () => { try { r.undo(); b.replaceWith(document.createTextNode('Undone.')); } catch (e) { b.replaceWith(document.createTextNode(`Could not undo: ${e.message}`)); } }); };
  /**
   * The checked changes as a small editable form (item 11): every value can be changed before applying.
   * "Try it" applies at once and offers Keep / Undo (item 10).
   */
  const preview = (checked, spec, title = 'Changes') => {
    const defs = new Map((spec?.actions || []).map(a => [a.id, a]));
    const rows = checked.changes.map((c, i) => {
      const def = defs.get(c.id);
      const fields = (def?.params || []).map((p, j) => fieldHtml({ ...p, current: c.args[p.name] }, `${i}-${j}`)).join('');
      return `<fieldset class="pk-plan-row" data-ci="${i}"><legend>${escapeHTML(def?.label || c.id)}</legend>${fields || '<small>no settings</small>'}</fieldset>`;
    }).join('');
    const div = add('bot', `<form class="pk-assist-card pk-assist-form pk-plan"><b>${escapeHTML(title)}</b><small>Change any value before applying.</small>${rows}${checked.notes.length ? `<p class="pk-assist-notes">${checked.notes.map(escapeHTML).join('<br>')}</p>` : ''}<p class="pk-assist-notes pk-plan-err" hidden></p><div><button class="primary" type="submit">Apply</button><button type="button" data-try>Try it</button><button type="button" data-cancel>Cancel</button></div></form>`, 'wide');
    const form = div.querySelector('form'), err = form.querySelector('.pk-plan-err');
    form.querySelectorAll('[data-pick]').forEach(c => c.addEventListener('input', () => { form.querySelector(`#${CSS.escape(c.dataset.pick)}`).value = c.value; }));
    form.querySelectorAll('[data-all]').forEach(all => all.addEventListener('change', () => all.closest('fieldset').querySelectorAll('.pk-f-list input').forEach(x => { x.checked = all.checked; })));
    const collect = () => {
      const actions = [...form.querySelectorAll('[data-ci]')].map(fs => ({ action: checked.changes[Number(fs.dataset.ci)].id, ...readFields(fs) }));
      return validatePlan({ actions }, spec || { actions: [] }, pages);
    };
    const finish = html => { form.querySelector(':scope > div').innerHTML = `<small>${html}</small>`; form.querySelectorAll('input,select').forEach(x => { x.disabled = true; }); };
    const run = tryOnly => {
      const v = collect();
      if (!v.changes.length || v.notes.length) { err.hidden = false; err.textContent = v.notes.join(' ') || 'Nothing to apply.'; return; }
      try {
        const r = applyChanges(v.changes);
        if (!tryOnly) { finish(appliedHtml('Applied', r)); bindUndo(form, r); return; }
        const box = form.querySelector(':scope > div');
        box.innerHTML = '<small>Shown on the plot.</small> <button type="button" class="primary" data-keep>Keep</button><button type="button" data-back>Undo</button>';
        box.querySelector('[data-keep]').addEventListener('click', () => finish(appliedHtml('Kept', r)) || bindUndo(form, r));
        box.querySelector('[data-back]').addEventListener('click', () => { try { (r.undo || (() => toolUndo(page())))(); finish('Undone.'); } catch (e) { finish(`Could not undo: ${escapeHTML(e.message)}`); } });
      } catch (e) { err.hidden = false; err.textContent = `Could not apply: ${e.message}`; }
    };
    form.addEventListener('submit', e => { e.preventDefault(); run(false); });
    form.querySelector('[data-try]').addEventListener('click', () => run(true));
    form.querySelector('[data-cancel]').addEventListener('click', () => finish('Cancelled.'));
    body.scrollTop = body.scrollHeight;
  };
  /** Values of a group of form fields ({ name: value }), empty optional fields left out. */
  function readFields(root) {
    const values = {};
    root.querySelectorAll('[data-p]').forEach(el => {
      const name = el.dataset.p;
      if (el.matches('[data-list]')) { const v = el.querySelector('[data-all]')?.checked ? ['all'] : [...el.querySelectorAll('.pk-f-list input:checked')].map(x => x.value); if (v.length) values[name] = v; }
      else if (el.value !== '') values[name] = el.type === 'number' ? Number(el.value) : el.value;
    });
    return values;
  }

  // ── forms: one action, filled in by hand (no model) ──
  function openForm(actionId) {
    hideSuggest();
    const s = spec(), a = s?.actions?.find(x => x.id === actionId);
    if (!a) { say('That is not available here (load data first?).'); return; }
    const div = add('bot', `<form class="pk-assist-card pk-assist-form"><b>${escapeHTML(a.label)}</b>${a.help ? `<small>${escapeHTML(a.help)}</small>` : ''}${(a.params || []).map(fieldHtml).join('') || '<small>No settings — just apply.</small>'}<p class="pk-assist-notes" hidden></p><div><button class="primary" type="submit">Apply</button><button type="button" data-cancel>Cancel</button></div></form>`, 'wide');
    const form = div.querySelector('form'), notes = form.querySelector('.pk-assist-notes');
    form.querySelectorAll('[data-pick]').forEach(c => c.addEventListener('input', () => { form.querySelector(`#${CSS.escape(c.dataset.pick)}`).value = c.value; }));
    form.querySelectorAll('[data-all]').forEach(all => all.addEventListener('change', () => all.closest('fieldset').querySelectorAll('.pk-f-list input').forEach(x => { x.checked = all.checked; })));
    form.querySelector('[data-cancel]').addEventListener('click', () => div.remove());
    form.addEventListener('submit', e => {
      e.preventDefault();
      const values = readFields(form);
      const checked = validatePlan({ actions: [{ action: a.id, ...values }] }, s, pages);
      if (!checked.changes.length) { notes.hidden = false; notes.textContent = checked.notes.join(' ') || 'Fill in the fields first.'; return; }
      try {
        const r = applyChanges(checked.changes);
        form.innerHTML = `<b>${escapeHTML(a.label)}</b><small>${appliedHtml(escapeHTML(checked.changes[0].text), r, checked.notes.length ? ` (${escapeHTML(checked.notes.join(' '))})` : '')}</small>`;
        bindUndo(form, r);
      } catch (err) { notes.hidden = false; notes.textContent = `Could not apply: ${err.message}`; }
    });
    form.querySelector('input,select')?.focus({ preventScroll: true });
    body.scrollTop = body.scrollHeight;
  }

  // ── "What can I do here?" ──
  function catalogue() {
    hideSuggest();
    const s = spec();
    if (!s?.actions?.length) { say(typeof page()?.assistantSpec === 'function' ? (s?.state?.note || 'Load data first.') : 'This page has no settings I can change yet. Type “open …” to go to another tool.'); return; }
    const groups = new Map(); s.actions.forEach(a => { const g = a.group || 'Other'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(a); });
    const div = add('bot', `<div class="pk-assist-card pk-assist-cat"><b>What I can change here</b><small>Click one to fill it in${hasModel() ? ', or type a sentence like the grey examples' : ''}.</small>${[...groups].map(([g, list]) => `<h5>${escapeHTML(g)}</h5><div class="pk-cat-list">${list.map(a => `<button data-form="${escapeHTML(a.id)}" title="${escapeHTML(a.help || a.label)}">${escapeHTML(a.label)}${a.example ? `<small>“${escapeHTML(a.example)}”</small>` : ''}</button>`).join('')}</div>`).join('')}</div>`, 'wide');
    div.querySelectorAll('[data-form]').forEach(b => b.addEventListener('click', () => openForm(b.dataset.form)));
  }

  // ── suggestions while typing ──
  function hideSuggest() { suggestBox.hidden = true; suggestBox.innerHTML = ''; }
  function showSuggest(list, title = '') {
    if (!list.length) { hideSuggest(); return; }
    suggestBox.innerHTML = `${title ? `<small>${escapeHTML(title)}</small>` : ''}${list.map((a, i) => `<button data-form="${escapeHTML(a.id)}" class="${i === 0 ? 'on' : ''}"><b>${escapeHTML(a.label)}</b><small>${escapeHTML(a.example ? `e.g. “${a.example}”` : a.help || '')}</small></button>`).join('')}`;
    suggestBox.hidden = false;
    suggestBox.querySelectorAll('[data-form]').forEach(b => b.addEventListener('mousedown', e => { e.preventDefault(); input.value = ''; openForm(b.dataset.form); }));
  }
  input.addEventListener('input', () => {
    clearTimeout(suggestTimer);
    suggestTimer = setTimeout(() => {
      const t = input.value.trim(); if (!t) { hideSuggest(); return; }
      const nav = navigationIntent(t, pages);
      const list = suggestActions(t, spec(), 5);
      if (nav && nav !== pageId()) { list.length = Math.min(list.length, 3); showSuggest(list, ''); suggestBox.insertAdjacentHTML('afterbegin', `<button data-go="${escapeHTML(nav)}"><b>Open ${escapeHTML(pages[nav].title)}</b><small>${escapeHTML(pages[nav].hint)}</small></button>`); suggestBox.hidden = false; suggestBox.querySelector('[data-go]').addEventListener('mousedown', e => { e.preventDefault(); input.value = ''; hideSuggest(); navigate(nav); }); return; }
      showSuggest(list, list.length ? 'Tab or click: fill it in — Enter: do what I typed' : '');
    }, 120);
  });
  input.addEventListener('blur', () => setTimeout(hideSuggest, 150));
  // data loaded while the panel was open: bring the introduction up to date
  input.addEventListener('focus', () => { if (view === 'chat' && !history.length && !introCan && spec()?.actions?.length) intro(); });

  // ── a request ──
  /** A text card with Copy (and "Polish wording" when a model is on). */
  function textCard(title, text, { polish = null, note = '' } = {}) {
    const div = add('bot', `<div class="pk-assist-card pk-write"><b>${escapeHTML(title)}</b><p class="pk-write-text" contenteditable="true" spellcheck="true">${escapeHTML(text)}</p>${note ? `<small>${note}</small>` : ''}<div><button type="button" data-copy>⧉ Copy</button>${polish && hasModel() ? '<button type="button" data-polish>✨ Polish wording</button>' : ''}</div></div>`, 'wide');
    const box = div.querySelector('.pk-write-text');
    div.querySelector('[data-copy]').addEventListener('click', async e => { try { await navigator.clipboard.writeText(box.innerText); e.target.textContent = '✓ Copied'; } catch { e.target.textContent = 'Select the text and copy it'; } });
    div.querySelector('[data-polish]')?.addEventListener('click', async e => {
      if (busy) return; const btn = e.target, controller = new AbortController(); busy = controller; btn.disabled = true; btn.textContent = 'Polishing…';
      try {
        const out = await askModel(settings, polish(box.innerText), { signal: controller.signal, plain: true, onToken: t => { box.textContent = t.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim(); } });
        box.textContent = String(out).replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^["“]|["”]$/g, '').trim() || box.textContent; btn.textContent = '✓ Polished (check the numbers)';
      } catch (err) { btn.textContent = '✨ Polish wording'; btn.disabled = false; say(err.message); } finally { busy = null; }
    });
    return div;
  }
  /** Caption / methods text, QE error explainer, QE input help and checks. true = handled. */
  function extras(request, id, s) {
    const w = writingIntent(request);
    if (w) {
      const r = writeCaption(id, s);
      if (w !== 'methods') textCard('Figure caption (from the current settings)', r.caption, { polish: t => polishMessages('caption', t, r.facts), note: 'Edit it here, then copy. Check it says what your figure shows.' });
      if (w !== 'caption') textCard('Methods sentence', r.methods, { polish: t => polishMessages('methods', t, r.facts) });
      return true;
    }
    if (looksLikeQeError(request) || (/\b(error|crash|failed|why did|stopped)\b/i.test(request) && explainQeError(request).length)) {
      const found = explainQeError(request);
      if (!found.length) { say('I don’t recognise this message. Paste the lines around “Error in routine …” (from the output or the CRASH file); with a model on I can try to explain it.'); return !hasModel(); }
      found.forEach(f => add('bot', `<div class="pk-assist-card pk-err"><b>${escapeHTML(f.title)}</b>${f.line ? `<code>${escapeHTML(f.line)}</code>` : ''}<p>${escapeHTML(f.cause)}</p><b>Try</b><ul>${f.fixes.map(x => `<li>${escapeHTML(x)}</li>`).join('')}</ul></div>`, 'wide'));
      return true;
    }
    const at = request.search(/&(control|system|electrons)\b/i);
    const pasted = at < 0 ? null : request.slice(at).replace(/\s+\/\s*(?=[A-Z&]|$)/g, '\n/\n').replace(/[ \t]+(&\w+)/g, '\n$1').replace(/[ \t]+(ATOMIC_SPECIES|ATOMIC_POSITIONS|K_POINTS|CELL_PARAMETERS)\b/g, '\n$1');   // a pasted input, maybe on one line
    if (pasted || /\b(check|validate|look at|problems? (in|with))\b.*\b(input|in file|pw\.?x|\.in)\b/i.test(request)) {
      const src = pasted || (id === 'input-editor' ? document.querySelector('#editor-textarea')?.value : '');
      if (!src) { say('Paste the pw.x input here, or open QE Input Studio with the file and ask again “check my input”.'); return true; }
      const res = checkPwInput(src), icon = { error: '⛔', warning: '⚠', tip: '💡' };
      add('bot', `<div class="pk-assist-card pk-qe-check"><b>pw.x input check</b><ul>${res.map(r => `<li class="${r.level}">${icon[r.level]} ${r.param ? `<code>${escapeHTML(r.param)}</code> ` : ''}${escapeHTML(r.text)}</li>`).join('')}</ul><small>Common mistakes only — not a full validation. Ask “what is ecutrho” to explain a parameter.</small></div>`, 'wide');
      return true;
    }
    const params = /\b(what|explain|meaning|mean|means|why|how|which|typical|default)\b/i.test(request) ? paramsIn(request) : [];
    if (params.length) {
      params.slice(0, 4).forEach(p => add('bot', `<div class="pk-assist-card pk-qe-param"><b><code>${escapeHTML(p.name)}</code> <small>${p.namelist === 'card' ? 'card' : `&${escapeHTML(p.namelist)}`}</small></b><p>${escapeHTML(p.text)}</p>${p.typical ? `<small>Typical: ${escapeHTML(p.typical)}</small>` : ''}</div>`, 'wide'));
      return true;
    }
    return false;
  }
  async function handle(text) {
    const request = text.trim(); if (!request || busy) return;
    hideSuggest();
    add('user', escapeHTML(request)); history.push({ role: 'user', content: request });
    if (sent.at(-1) !== request) sent.push(request); sentIndex = -1;
    input.value = '';
    const id = pageId(), s = spec(), sugg = suggestActions(request, s, 5);
    if (/^\s*(what does this (page|tool) do|help|what is this( page| tool)?)\s*\??\s*$/i.test(request)) { say(`${pages[id]?.title}: ${pages[id]?.notes || pages[id]?.hint}`); return; }
    if (/^\s*(what can (i|you) do( here)?|commands|list|options)\s*\??\s*$/i.test(request)) { catalogue(); return; }
    // item 8: "undo that" takes back the assistant's last change
    if (/^\s*(undo( that| it| this| the last( change)?)?|revert( that)?|go back|take (that|it) back)\s*[.!]?\s*$/i.test(request)) {
      if (!lastUndo) { say('There is no change of mine to undo yet (Ctrl+Z still undoes your own changes).'); return; }
      try { lastUndo(); lastUndo = null; say('Undone.'); } catch (e) { say(`Could not undo: ${e.message}`); }
      return;
    }
    // item 4: helpers that write or explain (no model needed; a model only polishes the wording)
    if (extras(request, id, s)) return;
    const nav = navigationIntent(request, pages);
    const offerSuggestions = why => {
      const div = add('bot', `${escapeHTML(why)}<div class="pk-cat-list">${sugg.map(a => `<button data-form="${escapeHTML(a.id)}">${escapeHTML(a.label)}${a.example ? `<small>“${escapeHTML(a.example)}”</small>` : ''}</button>`).join('')}</div>`);
      div.querySelectorAll('[data-form]').forEach(b => b.addEventListener('click', () => openForm(b.dataset.form)));
    };
    if (nav && nav !== id) { offerPage(nav); return; }
    if (nav === id && !sugg.length) { say(`You are already in ${pages[id].title}.`); return; }
    // item 2: common sentences are read at once, without a model
    if (settings.quick && s?.actions?.length) {
      const quick = quickParse(request, s);
      if (quick) {
        const checked = validatePlan(quick, s, pages);
        if (checked.changes.length && !checked.notes.length) { preview(checked, s, 'Understood at once (no model needed)'); return; }
      }
    }
    if (!hasModel()) {
      if (sugg.length) offerSuggestions('Did you mean one of these? (No model is on, so I can only read short, direct requests — pick one and fill it in.)');
      else add('bot', `I don’t know “${escapeHTML(request)}”. ${s?.actions?.length ? 'Open <a href="#" data-a="catalogue">What can I do here?</a> for the full list, or <a href="#" data-a="settings">turn on a model</a> to type sentences.' : 'Type “open …” to go to another tool.'}`);
      return;
    }
    // A word or two names a setting, not a change: show the matching forms instead of guessing.
    if (isVague(request) && sugg.length) { offerSuggestions('Which one? Pick it to fill in, or say what you want, e.g. “energy range −6 to 2 eV”.'); return; }
    let state; try { state = page()?.assistantState?.() ?? s?.state ?? null; } catch { state = null; }
    const small = relevantSpec(s, request, 10);   // item 1: only the actions that matter → a much shorter prompt
    const system = buildSystemPrompt({ pageId: id, pages, notes: pages[id]?.notes, spec: small, state, lastApplied });
    let messages = buildMessages(system, history.slice(0, -1), request);
    const controller = new AbortController(); busy = controller;
    send.disabled = true; stop.hidden = false;
    const thinking = add('bot', '<span class="pk-assist-dots">Thinking</span> <span class="pk-t">0 s</span><div class="pk-live"></div><small class="pk-t-hint"></small>', 'thinking');
    const t0 = Date.now();
    const tick = setInterval(() => {
      const sec = Math.round((Date.now() - t0) / 1000); const t = thinking.querySelector('.pk-t'); if (t) t.textContent = `${sec} s`;
      const h = thinking.querySelector('.pk-t-hint'); if (h && sec >= 12) h.textContent = sec < 60 ? 'The first answer loads the model into memory; later ones are faster.' : 'Still working. On 16 GB a 7–8b model is the right size; larger ones are very slow.';
    }, 1000);
    // item 4: the reply is shown while it is being written
    const onToken = txt => { const m = /"reply"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(txt); const live = thinking.querySelector('.pk-live'); if (live && m) live.textContent = m[1].replace(/\\n/g, ' ').replace(/\\"/g, '"'); };
    const progress = p => { thinking.innerHTML = `<span class="pk-assist-dots">Loading the model ${Math.round((p.progress || 0) * 100)} %</span><small>${escapeHTML(p.text || '').slice(0, 160)}</small>`; };
    const schema = answerSchema(s);   // item 5: the model must answer in this shape (all of the tool's actions allowed)
    try {
      let textOut = await askModel(settings, messages, { signal: controller.signal, onProgress: progress, onToken, schema });
      let checked = validatePlan(parseModelReply(textOut), s || { actions: [] }, pages);
      // item 6: one automatic retry when part of the answer was not valid
      if (checked.notes.length && !controller.signal.aborted) {
        const live = thinking.querySelector('.pk-live'); if (live) live.textContent = 'Correcting the answer…';
        messages = [...messages, { role: 'assistant', content: textOut }, { role: 'user', content: retryMessage(checked.notes) }];
        try {
          const again = await askModel(settings, messages, { signal: controller.signal, onToken, schema });
          const c2 = validatePlan(parseModelReply(again), s || { actions: [] }, pages);
          if (c2.notes.length < checked.notes.length && c2.changes.length >= checked.changes.length) { checked = c2; textOut = again; }
        } catch (e) { if (controller.signal.aborted) throw e; }
      }
      thinking.remove();
      if (settings.provider === 'ollama') { modelState = 'ready'; syncStatus(); }
      history.push({ role: 'assistant', content: JSON.stringify({ reply: checked.reply, goto: checked.goto, actions: checked.changes.map(c => ({ action: c.id, ...c.args })) }) });
      if (checked.reply) say(checked.reply);
      if (checked.goto && checked.goto !== id) offerPage(checked.goto);
      // item 7: a question with buttons instead of a guess
      if (checked.ask && !checked.changes.length) {
        const div = add('bot', `${escapeHTML(checked.ask.question)}<div class="pk-cat-list">${checked.ask.options.map(o => `<button data-answer="${escapeHTML(o)}">${escapeHTML(o)}</button>`).join('')}</div>`);
        div.querySelectorAll('[data-answer]').forEach(b => b.addEventListener('click', () => { div.querySelectorAll('button').forEach(x => { x.disabled = true; }); handle(`${request} — ${b.dataset.answer}`); }));
      }
      if (checked.changes.length) preview(checked, s);
      else if (checked.notes.length) add('bot', `<p class="pk-assist-notes">${checked.notes.map(escapeHTML).join('<br>')}</p>`);
      if (!checked.changes.length && !checked.ask && !(checked.goto && checked.goto !== id) && sugg.length) offerSuggestions('You can also set it yourself:');
      else if (!checked.reply && !checked.changes.length && !checked.ask && !(checked.goto && checked.goto !== id) && !checked.notes.length) say('I did not find anything to change for that. Try naming the setting, e.g. “energy range −5 to 2 eV”.');
    } catch (e) {
      thinking.remove();
      add('bot', `<span class="pk-assist-err">${escapeHTML(e.message || String(e))}</span>`);
      if (sugg.length) offerSuggestions('Meanwhile you can set it yourself:');
    } finally { clearInterval(tick); busy = null; send.disabled = false; stop.hidden = true; }
  }

  // ── model warm-up (Ollama): load the model when the panel opens, so the first answer is quicker ──
  function warm() {
    if (settings.provider !== 'ollama' || !settings.ollamaModel || modelState === 'loading') return;
    modelState = 'loading'; syncStatus();
    ollamaWarm(settings).then(did => { if (did || modelState === 'loading') modelState = 'ready'; syncStatus(); }).catch(() => { modelState = 'error'; syncStatus(); });
  }

  // ── settings view ──
  function renderSettings() {
    view = 'settings'; $('#pk-assist-chips').innerHTML = ''; hideSuggest();
    const gpu = webgpuAvailable();
    body.innerHTML = `<div class="pk-assist-settings">
      <p><b>Model</b> <small>Optional: the suggestions and forms work without one. A model lets you type whole sentences. Both options run on your computer; your files are not sent anywhere — only your request, this tool’s setting names and the curve or atom names go to the model.</small></p>
      <label><input type="radio" name="pk-prov" value="off" ${settings.provider === 'off' ? 'checked' : ''}> Off <small>(suggestions, forms and “open …” only)</small></label>
      <label><input type="radio" name="pk-prov" value="ollama" ${settings.provider === 'ollama' ? 'checked' : ''}> Ollama <small>(the free Ollama app on this computer)</small></label>
      <div class="pk-assist-sub" data-for="ollama">
        <label>Address <input id="pk-ol-url" value="${escapeHTML(settings.ollamaUrl)}"></label>
        <div class="pk-assist-row"><select id="pk-ol-model">${settings.ollamaModel ? `<option>${escapeHTML(settings.ollamaModel)}</option>` : '<option value="">— press Find models —</option>'}</select><button id="pk-ol-find">Find models</button></div>
        <small id="pk-ol-note">Only models with a free licence (Apache-2.0, MIT, BSD …) are listed and used.</small>
        <div class="pk-rec" id="pk-rec"><small>Checking Ollama…</small></div>
      </div>
      <label><input type="radio" name="pk-prov" value="webllm" ${settings.provider === 'webllm' ? 'checked' : ''} ${gpu ? '' : 'disabled'}> In the browser (WebLLM) <small>${gpu ? '(downloads the model once; all listed models are Apache-2.0 or MIT)' : '— this browser has no WebGPU'}</small></label>
      <div class="pk-assist-sub" data-for="webllm">
        <select id="pk-wl-model">${WEBLLM_MODELS.map(m => `<option value="${m.id}" ${m.id === settings.webllmModel ? 'selected' : ''}>${escapeHTML(m.label)}</option>`).join('')}</select>
        <div class="pk-assist-row"><button id="pk-wl-load">${webllmLoaded(settings.webllmModel) ? 'Loaded ✓' : 'Download / load now'}</button><progress id="pk-wl-prog" max="1" value="0" hidden></progress></div>
        <small id="pk-wl-note">Needs a recent Chrome or Edge and a GPU with enough memory. The download is cached by the browser.</small>
      </div>
      <p><b>Behaviour</b></p>
      <label class="pk-assist-inline"><input type="checkbox" id="pk-quick" ${settings.quick ? 'checked' : ''}> Read short, direct requests at once without the model (e.g. “energy range −6 to 2”)</label>
      <label>Time limit for one answer <small>(seconds; large models loading from an external drive may need more)</small><input type="number" id="pk-timeout" min="30" max="1800" step="30" value="${settings.timeoutSec}"></label>
      <div class="pk-assist-row end"><button data-a="back" class="primary">Done</button></div></div>`;
    const sync = () => panel.querySelectorAll('.pk-assist-sub').forEach(d => d.classList.toggle('on', d.dataset.for === settings.provider));
    const save = () => { saveAssistantSettings(settings); settings = loadAssistantSettings(); modelState = ''; syncStatus(); };
    body.querySelectorAll('[name=pk-prov]').forEach(r => r.addEventListener('change', () => { settings.provider = r.value; save(); sync(); }));
    $('#pk-quick').addEventListener('change', e => { settings.quick = e.target.checked; save(); });
    $('#pk-timeout').addEventListener('change', e => { settings.timeoutSec = Number(e.target.value); save(); e.target.value = settings.timeoutSec; });
    $('#pk-ol-url').addEventListener('change', e => { settings.ollamaUrl = e.target.value; save(); e.target.value = settings.ollamaUrl; });
    $('#pk-ol-model').addEventListener('change', e => { settings.ollamaModel = e.target.value; save(); });
    $('#pk-ol-find').addEventListener('click', async () => {
      const note = $('#pk-ol-note'); note.textContent = 'Asking Ollama…'; note.classList.remove('pk-assist-err');
      try {
        const { models: list, hidden } = await ollamaModels(settings.ollamaUrl);
        const hiddenText = hidden.length ? ` Hidden (licence not free): ${hidden.map(h => `${h.name} — ${h.why}`).join('; ')}.` : '';
        if (!list.length) {
          $('#pk-ol-model').innerHTML = '<option value="">— no model with a free licence —</option>'; settings.ollamaModel = ''; save();
          note.textContent = `No installed model has a free licence.${hiddenText} Run e.g. “ollama pull qwen2.5:7b” or “ollama pull qwen3:8b” (Apache-2.0).`; return;
        }
        $('#pk-ol-model').innerHTML = list.map(m => `<option value="${escapeHTML(m.name)}" ${m.name === settings.ollamaModel ? 'selected' : ''}>${escapeHTML(m.name)}${m.params ? ` · ${escapeHTML(m.params)}` : ''} · ${escapeHTML(m.licence.name)}</option>`).join('');
        if (!list.some(m => m.name === settings.ollamaModel)) { settings.ollamaModel = list[0].name; save(); }
        note.textContent = `${list.length} model${list.length === 1 ? '' : 's'} with a free licence.${hiddenText}`;
      } catch (e) { note.textContent = e.message; note.classList.add('pk-assist-err'); }
    });
    $('#pk-wl-model').addEventListener('change', e => { settings.webllmModel = e.target.value; save(); $('#pk-wl-load').textContent = webllmLoaded(settings.webllmModel) ? 'Loaded ✓' : 'Download / load now'; });
    $('#pk-wl-load').addEventListener('click', async () => {
      const prog = $('#pk-wl-prog'), note = $('#pk-wl-note'), b = $('#pk-wl-load'); prog.hidden = false; b.disabled = true;
      try { await loadWebllm(settings.webllmModel, p => { prog.value = p.progress || 0; note.textContent = p.text || ''; }); b.textContent = 'Loaded ✓'; note.textContent = 'Ready.'; syncStatus(); }
      catch (e) { note.textContent = e.message; note.classList.add('pk-assist-err'); b.textContent = 'Try again'; }
      finally { b.disabled = false; }
    });
    sync();
    if (settings.provider === 'ollama') renderRecommended();
    body.querySelectorAll('[name=pk-prov]').forEach(r => r.addEventListener('change', () => { if (r.value === 'ollama') renderRecommended(); }));
  }

  // ── recommended Ollama models: download through Ollama with a progress bar, no Terminal needed ──
  let pulling = null;   // { name, controller }
  async function renderRecommended() {
    const host = $('#pk-rec'); if (!host) return;
    const installed = await ollamaInstalled(settings.ollamaUrl);
    if (!$('#pk-rec')) return;
    if (!installed) {
      host.innerHTML = `<b>Ollama is not running</b><ol><li>Install the free Ollama app from <a href="https://ollama.com/download" target="_blank" rel="noopener">ollama.com/download</a>.</li><li>Open it (a llama icon appears in the menu bar).</li><li><button data-rec-check>Check again</button></li></ol><small>If Ollama is running and this page is not opened from localhost, start Ollama with <code>OLLAMA_ORIGINS="${escapeHTML(location.origin)}"</code>.</small>`;
      host.querySelector('[data-rec-check]').addEventListener('click', e => { e.preventDefault(); host.innerHTML = '<small>Checking Ollama…</small>'; renderRecommended(); });
      return;
    }
    const has = name => installed.find(n => sameModel(n, name));
    host.innerHTML = `<b>Recommended models</b> <small>free licences; downloaded by Ollama to its model folder (e.g. your external SSD, if set in Ollama’s settings)</small>
      <div class="pk-rec-list">${OLLAMA_RECOMMENDED.map(m => {
        const inst = has(m.name), chosen = inst && settings.ollamaModel === inst;
        return `<div class="pk-rec-row" data-rec="${escapeHTML(m.name)}"><div class="pk-rec-top"><b>${escapeHTML(m.name)}</b>${m.best ? ' <span class="pk-rec-best">★ recommended</span>' : ''}<span class="pk-rec-act">${inst ? (chosen ? '<span class="pk-rec-ok">✓ In use</span>' : `<span class="pk-rec-ok">✓ Installed</span><button data-rec-use="${escapeHTML(inst)}">Use this</button>`) : '<button data-rec-pull class="primary">Download</button>'}<button data-rec-copy title="Copy the Terminal command">⧉</button></span></div>
          <small>${escapeHTML(m.note.replace(/^Recommended — /, ''))} · ${escapeHTML(m.size)} download · needs ${escapeHTML(m.memory)} memory · ${escapeHTML(m.licence)}</small><progress hidden max="1"></progress><small class="pk-rec-msg"></small></div>`;
      }).join('')}</div>`;
    host.querySelectorAll('[data-rec-use]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); settings.ollamaModel = b.dataset.recUse; saveAssistantSettings(settings); settings = loadAssistantSettings(); modelState = ''; syncStatus(); $('#pk-ol-model').innerHTML = `<option>${escapeHTML(settings.ollamaModel)}</option>`; renderRecommended(); }));
    host.querySelectorAll('[data-rec-copy]').forEach(b => b.addEventListener('click', async e => {
      e.preventDefault(); const cmd = `ollama pull ${b.closest('[data-rec]').dataset.rec}`;
      try { await navigator.clipboard.writeText(cmd); b.textContent = '✓'; } catch { b.closest('[data-rec]').querySelector('.pk-rec-msg').textContent = cmd; }
      setTimeout(() => { b.textContent = '⧉'; }, 1500);
    }));
    host.querySelectorAll('[data-rec-pull]').forEach(b => b.addEventListener('click', async e => {
      e.preventDefault();
      if (pulling) { b.closest('[data-rec]').querySelector('.pk-rec-msg').textContent = `Wait until ${pulling.name} has finished.`; return; }
      const row = b.closest('[data-rec]'), name = row.dataset.rec, prog = row.querySelector('progress'), msg = row.querySelector('.pk-rec-msg');
      const controller = new AbortController(); pulling = { name, controller };
      prog.hidden = false; prog.removeAttribute('value'); b.textContent = 'Stop'; b.classList.remove('primary');
      b.onclick = ev => { ev.preventDefault(); controller.abort(); };
      try {
        await ollamaPull(settings.ollamaUrl, name, { signal: controller.signal, onProgress: p => {
          if (p.fraction !== null && p.fraction !== undefined) prog.value = p.fraction;
          msg.textContent = p.total ? `${p.status} — ${(p.completed / 1e9).toFixed(2)} of ${(p.total / 1e9).toFixed(2)} GB` : p.status;
        } });
        msg.textContent = 'Downloaded.';
        if (!settings.ollamaModel) { settings.ollamaModel = name; saveAssistantSettings(settings); settings = loadAssistantSettings(); syncStatus(); $('#pk-ol-model').innerHTML = `<option>${escapeHTML(name)}</option>`; }
        pulling = null; renderRecommended();
      } catch (err) { pulling = null; msg.textContent = err.message; msg.classList.add('pk-assist-err'); b.textContent = 'Download'; b.classList.add('primary'); b.onclick = null; prog.hidden = true; }
    }));
  }

  // ── open / close ──
  const relayout = () => setTimeout(() => window.dispatchEvent(new Event('resize')), 30);
  const open = () => { panel.hidden = false; document.documentElement.classList.add('pk-assist-open'); relayout(); button.classList.add('on'); if (view !== 'chat' || lastPage !== pageId() || !history.length) { view = 'chat'; lastPage = pageId(); history = []; intro(); } syncStatus(); warm(); input.focus(); };
  const close = () => { panel.hidden = true; document.documentElement.classList.remove('pk-assist-open'); relayout(); button.classList.remove('on'); busy?.abort(); hideSuggest(); };
  button.addEventListener('click', () => (panel.hidden ? open() : close()));
  panel.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a, chip = e.target.closest('[data-chip]')?.dataset.chip, ex = e.target.closest('[data-example]')?.dataset.example;
    if (a) e.preventDefault();
    if (a === 'close') close(); else if (a === 'settings') renderSettings(); else if (a === 'back') { view = 'chat'; history = []; intro(); warm(); } else if (a === 'catalogue') catalogue();
    if (chip) handle(chip);
    if (ex) { const act = spec()?.actions?.find(x => x.id === ex); if (hasModel() && act?.example) handle(act.example); else openForm(ex); }
  });
  send.addEventListener('click', () => handle(input.value));
  stop.addEventListener('click', () => busy?.abort());
  input.addEventListener('keydown', e => {
    // item 13: ↑ / ↓ go through earlier requests (when the box is empty or showing one); Tab takes the first suggestion
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && sent.length && (!input.value || sentIndex >= 0) && !input.value.includes('\n')) {
      e.preventDefault();
      sentIndex = e.key === 'ArrowUp' ? (sentIndex < 0 ? sent.length - 1 : Math.max(0, sentIndex - 1)) : (sentIndex < 0 ? -1 : sentIndex + 1);
      if (sentIndex >= sent.length) sentIndex = -1;
      input.value = sentIndex < 0 ? '' : sent[sentIndex]; hideSuggest(); return;
    }
    if (e.key === 'Tab' && !e.shiftKey && !suggestBox.hidden) { const first = suggestBox.querySelector('[data-form],[data-go]'); if (first) { e.preventDefault(); first.dispatchEvent(new MouseEvent('mousedown')); return; } }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (busy) return;   // still answering: Enter waits, it does not stop the request
      const first = !suggestBox.hidden && !hasModel() && isVague(input.value) ? suggestBox.querySelector('[data-form],[data-go]') : null;
      if (first) first.dispatchEvent(new MouseEvent('mousedown')); else handle(input.value);
    }
    if (e.key === 'Escape' && !suggestBox.hidden) { e.preventDefault(); hideSuggest(); }
    e.stopPropagation();
  });
  panel.addEventListener('keydown', e => { if (e.key === 'Escape' && suggestBox.hidden) { e.stopPropagation(); close(); button.focus(); } });
  window.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === '/') { e.preventDefault(); panel.hidden ? open() : close(); } });
  syncStatus();
  return {
    /** A new tool was opened: start a fresh conversation about it (if the panel is open). */
    pageChanged() { if (!panel.hidden && view === 'chat' && !busy) { lastPage = pageId(); history = []; intro(); } else lastPage = null; },
    open, close, handle, openForm, catalogue,
  };
}
