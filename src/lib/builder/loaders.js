// Load the two WebAssembly / JavaScript libraries of the Structure Builder on first use (they are large, so the rest of
// the site does not download them): moyo for space groups, OpenChemLib for molecules.
import { setMoyo, hasMoyo } from './symmetry.js';
import { setOCL, hasOCL } from './chem.js';

let moyoPromise = null, oclPromise = null;

export function loadMoyo() {
  if (hasMoyo()) return Promise.resolve();
  moyoPromise ||= (async () => {
    const [mod, wasm] = await Promise.all([import('@spglib/moyo-wasm'), import('@spglib/moyo-wasm/moyo_wasm_bg.wasm?url')]);
    await mod.default({ module_or_path: wasm.default });
    setMoyo(mod);
  })().catch(e => { moyoPromise = null; throw new Error(`The symmetry library could not be loaded (${e.message}).`); });
  return moyoPromise;
}

export function loadOCL() {
  if (hasOCL()) return Promise.resolve();
  oclPromise ||= (async () => {
    const mod = await import('openchemlib');
    const OCL = mod.default || mod;
    await OCL.Resources.registerFromUrl(new URL('vendor/openchemlib-resources.json', document.baseURI).href);
    setOCL(OCL);
  })().catch(e => { oclPromise = null; throw new Error(`The chemistry library could not be loaded (${e.message}).`); });
  return oclPromise;
}
