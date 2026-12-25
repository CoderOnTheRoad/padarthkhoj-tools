// ✦ Assistant — tools whose settings live in their own form controls (no state object to edit).
// An action sets one or more controls and fires the same input/change events a click would, so the tool
// reacts exactly as if the user had changed them. Tools without an undo history get an "undo this" from the
// values the controls had before.

/** Options of a <select> as enum options (value + its visible text as an alias). */
export function selectOptions(el) {
  return el ? [...el.options].filter(o => !o.disabled && o.value !== '').map(o => ({ value: o.value, aliases: [o.textContent.trim()] })) : [];
}

/** Set a control and fire input + change (bubbling), like a user would. */
export function setControl(el, value) {
  if (!el) return false;
  if (el.type === 'checkbox') el.checked = Boolean(value); else el.value = String(value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}
const valueOf = el => (el?.type === 'checkbox' ? el.checked : el?.value);

/**
 * Apply changes where each action maps its arguments to controls: def.controls(args) → [[selector, value], …].
 * Returns { note, undo } — undo puts every touched control back (in reverse order).
 */
export function applyToControls(root, defs, changes) {
  const before = [], notes = [];
  for (const { id, args } of changes) {
    const def = defs[id]; if (!def) { notes.push(`skipped ${id}`); continue; }
    for (const [sel, value] of def(args)) {
      const el = root.querySelector(sel);
      if (!el) { notes.push(`${id}: not available right now`); continue; }
      if (el.disabled) { notes.push(`${id}: switched off on the page`); continue; }
      before.push([el, valueOf(el)]);
      setControl(el, value);
    }
  }
  return {
    note: notes.join('; '),
    undo: before.length ? () => { [...before].reverse().forEach(([el, v]) => { if (el.isConnected) setControl(el, v); }); } : null,
  };
}
