// ─────────────────────────────────────────────────────────────────────────────
// Version 1.0.0 and this version are served from the same web address, so the browser gives them one
// shared storage. This version uses its own names and never writes or deletes the ones of 1.0.0.
// ─────────────────────────────────────────────────────────────────────────────

/** Name in version 1.0.0 → name here. */
export const V1_NAMES = Object.freeze({
  'qe-theme-light': 'pk-theme-light',
  'padarthkhoj-style': 'pk-style',
  'padarthkhoj-text-size': 'pk-text-size',
  'padarthkhoj-comfort': 'pk-comfort',
  'padarthkhoj-dos-templates-v1': 'pk-dos-templates-v1',
  'padarthkhoj-orbital-metrics-templates-v1': 'pk-orbital-metrics-templates-v1',
});
export const ADOPTED = 'pk-adopted-v1';

/** Does this saved name belong to this version? (Not to 1.0.0, and not to another site at the same address.) */
export const isOwnName = name => name.startsWith('pk-') || (name.startsWith('padarthkhoj-') && !(name in V1_NAMES));
export const OWN_DATABASES = Object.freeze(['padarthkhoj-figure-maker', 'pk-dataplotter']);
export const isOwnCache = name => /^webllm/i.test(name);   // the assistant's downloaded model

/** First start: copy the look and the templates of 1.0.0 once. Later changes in either version stay there. */
export function adoptV1Settings(storage = globalThis.localStorage) {
  try {
    if (storage.getItem(ADOPTED) !== null) return 0;
    let copied = 0;
    for (const [from, to] of Object.entries(V1_NAMES)) {
      const value = storage.getItem(from);
      if (value !== null && storage.getItem(to) === null) { storage.setItem(to, value); copied++; }
    }
    storage.setItem(ADOPTED, '1');
    return copied;
  } catch { return 0; }   // storage blocked or full
}
