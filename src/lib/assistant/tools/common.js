// ✦ Assistant — small helpers shared by the tools' action lists.
export const opt = p => ({ ...p, optional: true });
export const num = (name, label, extra = {}) => ({ name, type: 'number', label, ...extra });
export const yes = (name = 'on', label = 'on') => ({ name, type: 'boolean', label });
export const enumOf = (name, obj, label = name) => ({ name, type: 'enum', label, options: Object.entries(obj).map(([value, text]) => ({ value, aliases: [typeof text === 'string' ? text : text.label] })) });
export const DASH4 = [{ value: 'solid' }, { value: 'dash', aliases: ['dashed'] }, { value: 'dot', aliases: ['dotted'] }, { value: 'dashdot', aliases: ['dash-dot'] }];
export const range = a => (a.min >= a.max ? 'The “from” value must be below “to”.' : '');
/** Fill group, keywords, example and current values into an action list. */
export function finish(actions, meta, cur = {}) {
  for (const a of actions) {
    const [group, keywords, example] = meta[a.id] || ['Other', [], ''];
    Object.assign(a, { group, keywords, example });
    for (const p of a.params || []) { const v = cur[a.id]?.[p.name]; if (v !== undefined && v !== null && v !== '') p.current = v; }
  }
  return actions;
}

