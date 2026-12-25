// ✦ Assistant — a tool's own form controls as actions, read from the page itself.
// Used by pages without a hand-written action list (Builder, QE tools, Gallery, Variant Generator, pathways).
// Every visible, labelled select / number / checkbox / text box in the page becomes one action; its label,
// section heading, options and limits come from the markup, and applying sets the control and fires the same
// input + change events a click would (so the page reacts as usual). Buttons that only change the view or make
// something new (not delete / clear / reset / upload) can be pressed too. No undo history → "undo this".
import { applyToControls, setControl } from '../domActions.js';

const SKIP_TYPES = new Set(['file', 'hidden', 'password', 'search', 'submit', 'button', 'reset', 'image', 'color', 'range', 'radio']);
const RISKY = /\b(delete|remove|clear|reset|upload|import|open|load|discard|close|cancel|test|example|demo|logout|sign)\b|✕|×/i;
const SKIP_BUTTONS = '.pk-undo-bar, [data-undo-slot], .vesta-dock, .pk-dock-grip, .pk-dock-pill, .pk-panel-toggle, .sb-pane-head, .pk-help, .pk-test-btn';
const clean = t => String(t || '').replace(/\s+/g, ' ').replace(/[*:?]\s*$/, '').trim();

/** Visible on the page, or only inside a closed <details> (still a real setting). */
function shown(el) {
  if (el.disabled || el.closest('[hidden], .hidden, .pk-assist, [aria-hidden="true"]')) return false;
  if (el.getClientRects().length) return true;
  const d = el.closest('details:not([open])'); return Boolean(d && d.getClientRects().length);
}
/** A control's label: <label> around it (without option texts), label[for], aria-label, title, placeholder. */
function labelOf(el, root) {
  const wrap = el.closest('label');
  if (wrap) {
    const c = wrap.cloneNode(true); c.querySelectorAll('select, option, input, textarea, button, .pk-help, small').forEach(x => x.remove());
    const t = clean(c.textContent); if (t) return t;
  }
  if (el.id) { const l = root.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l) { const t = clean(l.textContent); if (t) return t; } }
  const prev = el.previousElementSibling; if (prev && /^(SPAN|B|STRONG)$/.test(prev.tagName) && clean(prev.textContent).length < 40) return clean(prev.textContent);
  return clean(el.getAttribute('aria-label') || el.title || el.placeholder || '');
}
function groupOf(el) {
  let n = el;
  while (n && n !== document.body) {
    for (let s = n.previousElementSibling; s; s = s.previousElementSibling) if (/^H[2-4]$/.test(s.tagName) || s.tagName === 'SUMMARY') return clean(s.textContent).replace(/^\d+[.)]\s*/, '');
    const own = n.parentElement?.querySelector(':scope > h3, :scope > h4, :scope > summary, :scope > header h2'); if (own && own !== n) return clean(own.textContent).replace(/^\d+[.)]\s*/, '');
    n = n.parentElement;
  }
  return 'Settings';
}
const unitOf = label => (/\(([^)]{1,8})\)\s*$/.exec(label) || /\b(Å|eV|nm|cm|°|K|%|Ry|bohr)\s*$/.exec(label) || [])[1];
const slug = t => clean(t).toLowerCase().replace(/[^a-z0-9α-ω]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'control';
const words = t => clean(t).toLowerCase().split(/[^a-z0-9α-ωå]+/).filter(w => w.length > 2);

/** Scan the page: { actions, map } where map[id] = { el, kind }. */
export function scanControls(root, { scope = root, extraSkip = null } = {}) {
  const actions = [], map = {}, used = new Set();
  const take = base => { let id = base, i = 2; while (used.has(id)) id = `${base}-${i++}`; used.add(id); return id; };
  for (const el of scope.querySelectorAll('select, input, textarea')) {
    if (el.tagName === 'INPUT' && SKIP_TYPES.has(el.type)) continue;
    if (extraSkip?.(el) || !shown(el)) continue;
    let label = labelOf(el, root); if (!label || label.length > 70) continue;
    const group = groupOf(el); if (!/\p{L}{2}/u.test(label.replace(/Å|eV|nm|cm/g, ''))) label = `${group} (${label})`;
    const id = take(el.id || el.dataset.k || el.name || `${group === 'Settings' ? '' : `${slug(group).slice(0, 12).replace(/-+$/, '')}-`}${slug(label)}`);
    let param;
    if (el.tagName === 'SELECT') {
      const options = [...el.options].filter(o => !o.disabled && o.value !== '').map(o => ({ value: o.value, aliases: [clean(o.textContent)] }));
      if (options.length < 2) continue;
      param = { name: 'value', type: 'enum', label, options, current: el.value };
    } else if (el.type === 'checkbox') param = { name: 'on', type: 'boolean', label: 'on', current: el.checked };
    else if (el.type === 'number') {
      param = { name: 'value', type: 'number', label, current: el.value === '' ? undefined : Number(el.value) };
      if (el.min !== '') param.min = Number(el.min); if (el.max !== '') param.max = Number(el.max);
      const u = unitOf(label); if (u) param.unit = u;
    } else param = { name: 'value', type: 'string', label, current: el.value || undefined };
    actions.push({ id, label, group, keywords: words(`${label} ${group}`), example: '', params: [param] });
    map[id] = { el, kind: 'control' };
  }
  for (const b of scope.querySelectorAll('button')) {
    const label = clean(b.getAttribute('aria-label') || b.textContent || b.title);
    if (!label || label.length > 40 || !/\p{L}{2}/u.test(label) || RISKY.test(label) || RISKY.test(b.title || '') || !shown(b) || b.closest(SKIP_BUTTONS) || extraSkip?.(b)) continue;
    const tab = b.getAttribute('role') === 'tab', name = label.replace(/^[^\p{L}\p{N}(]+/u, '').replace(/[▾›→…]+$/u, '').trim();
    const id = take(`${tab ? 'tab' : 'press'}-${b.id || slug(name)}`);
    actions.push({ id, label: tab ? `Open the “${name}” tab` : `Press “${name}”`, group: tab ? 'Tabs' : groupOf(b), keywords: [...(tab ? ['tab', 'open', 'go', 'show'] : ['press', 'click', 'button']), ...words(name)], example: tab ? `open ${name.toLowerCase()}` : name.toLowerCase(), help: tab ? 'shows that tab' : 'presses the button', params: [{ name: 'press', type: 'boolean', label: 'press' }] });
    map[id] = { el: b, kind: 'button' };
  }
  for (const a of actions) if (!a.example) {
    const p = a.params[0];
    a.example = p.type === 'enum' ? `${a.label.toLowerCase()} ${p.options[1]?.aliases[0] || p.options[0].aliases[0]}`.slice(0, 60)
      : p.type === 'boolean' ? `${a.label.toLowerCase()} on` : p.type === 'number' ? `${a.label.toLowerCase()} ${p.current ?? p.min ?? 1}` : `${a.label.toLowerCase()} "…"`;
  }
  return { actions, map };
}

/** A tool object (spec/apply) for a page: root = page container; opts.scope(page) = part with the settings; opts.state(page) = short facts. */
export function autoControlsTool(opts = {}) {
  return {
    spec(page) {
      const root = page.container, scope = opts.scope?.(page) || root;
      const { actions, map } = scanControls(root, { scope, extraSkip: opts.skip });
      page._assistMap = map;
      return { actions, state: { ...(opts.state?.(page) || {}), controls: actions.length } };
    },
    apply(page, changes) {
      const map = page._assistMap || {}, presses = [], notes = [];
      const defs = {};
      for (const { id, args } of changes) {
        const m = map[id]; if (!m) continue;
        if (m.kind === 'button') { if (args.press !== false) presses.push(m.el); continue; }
        defs[id] = a => [[m.el, a.value !== undefined ? a.value : a.on]];
      }
      const r = applyToControls({ querySelector: el => el }, defs, changes.filter(c => defs[c.id]));
      presses.forEach(b => { if (b.isConnected && !b.disabled) b.click(); else notes.push('a button is not available right now'); });
      return { note: [r.note, ...notes, presses.length ? `pressed ${presses.length} button${presses.length > 1 ? 's' : ''} (not undoable here)` : ''].filter(Boolean).join('; '), undo: r.undo };
    },
  };
}
export { setControl };
