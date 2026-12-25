// Hand a structure from one tool to another (e.g. Structure Gallery → Structure-to-QE
// Studio). The sender stores CIF text on the shared appState and navigates; the
// receiving page picks it up once after rendering and loads it like an upload.

export function sendStructure(appState, target, { text, name }) {
  appState.pendingStructure = { target, text, name };
}

/** Returns a File for the receiving page's normal loader, or null. */
export function takePendingStructure(appState, target) {
  const pending = appState?.pendingStructure;
  if (!pending || pending.target !== target) return null;
  appState.pendingStructure = null;
  return new File([pending.text], pending.name, { type: 'chemical/x-cif' });
}
