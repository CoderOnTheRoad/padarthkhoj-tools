// Typing help for every text field of the plotters: a live preview of the label (LaTeX-style, texText.js), mistakes
// marked (unknown \command, unclosed { or $), autocomplete after a backslash, and a Σ palette of symbols.
// Each plotter page calls enableTexInputs('<css selector of its areas and dialogs>'); one helper serves them all.
// Fields that are not labels (formulas, numbers, ranges, worksheet cells) are skipped; any field can opt out with
// data-notex, or opt in with data-tex.

import { TEX_CSS, TEX_PALETTE, texCheck, texComplete, texHtml } from './texText.js';

const SKIP_NAME = /manual|csv|paste|import|maj|minor|formula|expr|model|range|levels|lines|cond|order|codes|gexpr|search|filter|find|query|path|url|file|exp\b|pexp|psrc|dpi|width|height|size|min|max|step|ticks?$|digits|tol|thr|seed|band$|reach|alpha|scale|offset|dx$|dy$|^x$|^y$|uname|unote|pvar/i;
const ARG_HINT = { frac: '{}{}', dfrac: '{}{}', tfrac: '{}{}', sqrt: '{}', textcolor: '{red}{}', color: '{red}', ce: '{}', SI: '{}{}', qty: '{}{}', si: '{}', unit: '{}', num: '{}', ang: '{}', overset: '{}{}', underset: '{}{}', stackrel: '{}{}', binom: '{}{}' };
let styled = false;

function injectCss() {
  if (styled || typeof document === 'undefined') return; styled = true;
  const el = document.createElement('style');
  el.textContent = `${TEX_CSS}
.tx-help{position:fixed;z-index:3000;max-width:min(460px,92vw);padding:6px 8px;border:1px solid var(--border,#888);border-radius:8px;background:var(--bg-panel,var(--panel,#1b1f27));color:var(--text,#eee);box-shadow:0 10px 26px rgba(0,0,0,.28);font:12px var(--font-ui,system-ui,sans-serif)}
.tx-help[hidden]{display:none}
.tx-help .tx-row{display:flex;align-items:center;gap:8px}
.tx-help .tx-prev{flex:1;min-width:0;padding:3px 6px;border-radius:5px;background:#fff;color:#111;font:14px "Times New Roman",Times,serif;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.tx-help .tx-prev:empty{display:none}
.tx-help .tx-sigma{flex:none;height:24px;padding:0 8px;border:1px solid var(--border,#888);border-radius:6px;background:none;color:inherit;font:600 13px system-ui,sans-serif;cursor:pointer}
.tx-help .tx-err{margin-top:4px;color:#e34948}
.tx-help .tx-err:empty{display:none}
.tx-help .tx-ac{margin-top:4px;display:flex;flex-direction:column;max-height:220px;overflow:auto}
.tx-help .tx-ac:empty{display:none}
.tx-help .tx-ac button{display:grid;grid-template-columns:22px 1fr auto;gap:8px;align-items:center;padding:3px 6px;border:0;border-radius:5px;background:none;color:inherit;text-align:left;font:12px var(--font-mono,monospace);cursor:pointer}
.tx-help .tx-ac button b{font:15px "Times New Roman",serif;text-align:center}
.tx-help .tx-ac button small{color:var(--text-dim,#999);font:11px system-ui,sans-serif}
.tx-help .tx-ac button.on,.tx-help .tx-ac button:hover{background:color-mix(in srgb,var(--accent,#2f81f7) 18%,transparent)}
.tx-help .tx-pal{margin-top:6px}
.tx-help .tx-pal[hidden]{display:none}
.tx-help .tx-tabs{display:flex;flex-wrap:wrap;gap:3px;margin-bottom:4px}
.tx-help .tx-tabs button{padding:2px 7px;border:1px solid var(--border,#888);border-radius:5px;background:none;color:inherit;font:11px system-ui,sans-serif;cursor:pointer}
.tx-help .tx-tabs button.on{background:var(--accent,#2f81f7);border-color:var(--accent,#2f81f7);color:#fff}
.tx-help .tx-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(34px,1fr));gap:2px;max-height:180px;overflow:auto}
.tx-help .tx-grid button{height:30px;border:1px solid transparent;border-radius:5px;background:none;color:inherit;font:15px "Times New Roman",serif;cursor:pointer;white-space:nowrap;overflow:hidden}
.tx-help .tx-grid button:hover{border-color:var(--accent,#2f81f7)}
.tx-help .tx-grid.wide{grid-template-columns:repeat(auto-fill,minmax(86px,1fr))}
.tx-bad{outline:1px solid #e34948!important}`;
  document.head.appendChild(el);
}

/** Is this field a label (and not a number, formula, range …)? */
export function isTexField(el) {
  if (!el || el.disabled || el.readOnly || el.dataset?.notex !== undefined) return false;
  if (!SCOPES.size || !el.closest?.([...SCOPES].join(','))) return false;
  if (el.closest('[data-grid], .dp-grid')) return false;   // worksheet cells hold data
  if (el.dataset?.tex !== undefined) return true;
  if (el.tagName !== 'TEXTAREA' && (el.tagName !== 'INPUT' || !['text', ''].includes(el.getAttribute('type') || ''))) return false;
  const names = `${Object.entries(el.dataset || {}).map(([k, v]) => `${k} ${v}`).join(' ')} ${el.name || ''} ${el.id || ''} ${el.getAttribute('aria-label') || ''} ${el.placeholder || ''}`;
  if (/label|title|legend|caption|note|text|name/i.test(names)) return true;
  if (SKIP_NAME.test(names)) return false;
  return el.tagName === 'TEXTAREA' || (Boolean(el.value) && !/^[-+\d.,\s:eE]*$/.test(el.value));
}
const SCOPES = new Set();

let started = false;
/** Add typing help to the text fields matching a scope selector (a plotter's area and its dialogs). */
export function enableTexInputs(scope) {
  if (typeof document === 'undefined') return;
  if (scope) SCOPES.add(scope);
  if (started) return; started = true;
  const root = document;
  injectCss();
  const box = document.createElement('div');
  box.className = 'tx-help'; box.hidden = true;
  box.innerHTML = '<div class="tx-row"><div class="tx-prev" aria-label="Preview"></div><button type="button" class="tx-sigma" title="Symbols (Greek, operators, arrows, accents, chemistry, units)">Σ</button></div><div class="tx-err"></div><div class="tx-ac" role="listbox"></div><div class="tx-pal" hidden><div class="tx-tabs"></div><div class="tx-grid"></div></div>';
  document.body.appendChild(box);
  const q = s => box.querySelector(s);
  let field = null, ac = [], acIdx = 0, tab = 'Greek';
  const place = () => {
    if (!field || !field.isConnected) { hide(); return; }
    const r = field.getBoundingClientRect(), h = box.offsetHeight || 40;
    box.style.left = `${Math.max(4, Math.min(window.innerWidth - box.offsetWidth - 4, r.left))}px`;
    box.style.top = `${r.bottom + 4 + h > window.innerHeight ? Math.max(4, r.top - h - 4) : r.bottom + 4}px`;
    box.style.minWidth = `${Math.min(460, Math.max(180, r.width))}px`;
  };
  const hide = () => { box.hidden = true; q('.tx-pal').hidden = true; ac = []; field?.classList.remove('tx-bad'); field = null; };
  const wordBefore = () => { const v = field.value, c = field.selectionStart ?? v.length, m = /\\([A-Za-z]*)$/.exec(v.slice(0, c)); return m ? { start: c - m[0].length, prefix: m[1], end: c } : null; };
  const refresh = () => {
    if (!field) return;
    const v = field.value, marked = /[\\_^$~{}*]/.test(v);
    q('.tx-prev').innerHTML = marked ? texHtml(v) : '';
    const typing = wordBefore();
    const probs = (marked ? texCheck(v) : []).filter(p => !(typing && p.name !== undefined && typing.prefix && p.name === typing.prefix));   // not the command still being typed
    q('.tx-err').textContent = probs.length ? probs.slice(0, 2).map(p => p.msg).join(' ') : '';
    field.classList.toggle('tx-bad', probs.length > 0);
    const w = wordBefore();
    ac = w && w.prefix.length >= 1 ? texComplete(w.prefix, 10) : [];
    acIdx = Math.min(acIdx, Math.max(0, ac.length - 1));
    q('.tx-ac').innerHTML = ac.map((c, k) => `<button type="button" data-ac="${k}" class="${k === acIdx ? 'on' : ''}"><b>${c.char ? texHtml(c.char) : ''}</b><span>\\${c.name}</span><small>${c.kind}</small></button>`).join('');
    box.hidden = false; place();
  };
  const insert = (text, { replaceFrom = null, caretBack = 0 } = {}) => {
    if (!field) return;
    const v = field.value, s0 = replaceFrom ?? field.selectionStart ?? v.length, s1 = replaceFrom !== null ? (field.selectionStart ?? v.length) : field.selectionEnd ?? v.length;
    field.value = v.slice(0, s0) + text + v.slice(s1);
    const at = s0 + text.length - caretBack; field.setSelectionRange?.(at, at);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.focus(); refresh();
  };
  const choose = k => {
    const c = ac[k], w = wordBefore(); if (!c || !w) return;
    const hint = ARG_HINT[c.name] || (/^(math|text|operatorname|hat|bar|overline|tilde|vec|dot|ddot|underline|sout|emph|boldsymbol|tiny|small|large|Large|huge|Huge)/.test(c.name) && !c.char ? '{}' : '');
    const firstBrace = hint.indexOf('{}') >= 0 ? hint.length - hint.indexOf('{}') - 1 : hint.indexOf('}') >= 0 ? hint.length - hint.lastIndexOf('{') - 1 : 0;
    insert(`\\${c.name}${hint}${hint || /[a-z]$/i.test(c.name) ? '' : ''}`, { replaceFrom: w.start, caretBack: hint ? firstBrace : 0 });
    if (!hint && /[A-Za-z]$/.test(c.name)) { /* a space keeps \alpha from running into the next letter */ }
  };
  const palette = () => {
    q('.tx-tabs').innerHTML = Object.keys(TEX_PALETTE).map(k => `<button type="button" data-tab="${k}" class="${k === tab ? 'on' : ''}">${k}</button>`).join('');
    const items = TEX_PALETTE[tab], wide = ['Accents', 'Fonts', 'Chemistry', 'Units'].includes(tab);
    q('.tx-grid').className = `tx-grid${wide ? ' wide' : ''}`;
    q('.tx-grid').innerHTML = items.map(([cmd, ch]) => `<button type="button" data-ins="${cmd.replace(/"/g, '&quot;')}" title="\\${cmd.replace(/"/g, '&quot;')}">${wide ? texHtml(ch.length > 2 ? ch : ch) : texHtml(ch)}</button>`).join('');
  };
  // keep the field focused while using the helper
  box.addEventListener('mousedown', e => e.preventDefault());
  box.addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.classList.contains('tx-sigma')) { const p = q('.tx-pal'); p.hidden = !p.hidden; if (!p.hidden) palette(); place(); return; }
    if (t.dataset.tab) { tab = t.dataset.tab; palette(); place(); return; }
    if (t.dataset.ac !== undefined) { choose(Number(t.dataset.ac)); return; }
    if (t.dataset.ins) {
      const cmd = t.dataset.ins, brace = cmd.indexOf('{');
      const text = `\\${cmd}${/^[A-Za-z]+$/.test(cmd) ? ' ' : ''}`;
      // a command with an example argument: the example is selected-free; caret after the inserted text
      insert(text, { caretBack: brace >= 0 && /\{[^}]*\}$/.test(cmd) && cmd.endsWith('{x}') ? 2 : 0 });
    }
  });
  const onFocus = e => { const t = e.target; if (!isTexField(t)) return; field = t; acIdx = 0; refresh(); };
  const onInput = e => { if (e.target === field) { acIdx = 0; refresh(); } };
  const onBlur = e => { if (e.target === field) setTimeout(() => { if (document.activeElement !== field) hide(); }, 120); };
  const onKey = e => {
    if (e.target !== field) return;
    if (ac.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); acIdx = (acIdx + (e.key === 'ArrowDown' ? 1 : ac.length - 1)) % ac.length; refresh(); return; }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); e.stopPropagation(); choose(acIdx); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ac = []; q('.tx-ac').innerHTML = ''; return; }
    }
    if (e.key === 'Escape' && !q('.tx-pal').hidden) { e.preventDefault(); e.stopPropagation(); q('.tx-pal').hidden = true; place(); }
  };
  const onSel = () => { if (field && document.activeElement === field) refresh(); };
  const onScroll = () => { if (field) place(); };
  root.addEventListener('focusin', onFocus);
  root.addEventListener('input', onInput, true);
  root.addEventListener('focusout', onBlur);
  root.addEventListener('keydown', onKey, true);
  root.addEventListener('click', onSel);
  root.addEventListener('keyup', e => { if (e.target === field && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End')) refresh(); });
  window.addEventListener('scroll', onScroll, true); window.addEventListener('resize', onScroll);
}
