// Figure Maker: copied objects also go to the computer's clipboard as a picture (for PowerPoint, Word, Keynote…).
// The objects themselves stay in the app; a paste compares the picture on the clipboard with the one put there.
import { bounds, moveObject, panelLetters, isPanel, estimateText } from './figureModel.js';

export const COPY_DPI = 300;
export const COPY_PIXELS = 16e6;   // larger pictures make browsers slow or are refused by the clipboard
const PAD = 1.2;                   // cm around the objects before trimming: thick lines, arrow heads and letters outside their panel
const THUMB = 32;

/** The highest resolution up to dpi that keeps a page of w × h cm within the limit. */
export const copyDpi = (w, h, dpi = COPY_DPI, limit = COPY_PIXELS) => Math.max(1, Math.min(dpi, Math.floor(Math.sqrt(limit / ((w / 2.54) * (h / 2.54))))));

/** A document that holds only these objects, on a page around them. Panels keep the letter they have in the figure. */
export function selectionDoc(doc, objects, measure = estimateText) {
  const boxes = objects.filter(o => !o.hidden).map(o => bounds(o, measure)).filter(Boolean); if (!boxes.length) return null;
  const x = Math.min(...boxes.map(b => b.x)) - PAD, y = Math.min(...boxes.map(b => b.y)) - PAD, letters = panelLetters(doc);
  const copies = objects.map(o => { const c = moveObject(JSON.parse(JSON.stringify(o)), -x, -y); if (isPanel(c) && letters.has(o.id)) c.letter = letters.get(o.id); return c; });
  return { ...doc, objects: copies, assets: { ...doc.assets }, guides: [], page: { ...doc.page, preset: 'custom', w: Math.max(...boxes.map(b => b.x + b.w)) + PAD - x, h: Math.max(...boxes.map(b => b.y + b.h)) + PAD - y } };
}

/** The part of an RGBA picture that is not fully transparent: { x, y, w, h } or null. */
export function inkBox(data, w, h) {
  const row = y => { for (let i = y * w * 4 + 3, end = i + w * 4; i < end; i += 4) if (data[i]) return true; return false; };
  let top = 0, bottom = h - 1; while (top < h && !row(top)) top++; if (top === h) return null; while (!row(bottom)) bottom--;
  const col = x => { for (let y = top, i = (top * w + x) * 4 + 3; y <= bottom; y++, i += w * 4) if (data[i]) return true; return false; };
  let left = 0, right = w - 1; while (!col(left)) left++; while (!col(right)) right--;
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}
export function trimCanvas(cv) {
  const b = inkBox(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height); if (!b) return null;
  const out = document.createElement('canvas'); out.width = b.w; out.height = b.h; out.getContext('2d').drawImage(cv, -b.x, -b.y); return out;
}

/** A small print of a picture (size and a thumbnail on white), because the clipboard writes the file anew. */
export function pictureMark(source, w, h) {
  const cv = document.createElement('canvas'); cv.width = cv.height = THUMB; const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, THUMB, THUMB); ctx.drawImage(source, 0, 0, w, h, 0, 0, THUMB, THUMB);
  return { w, h, thumb: ctx.getImageData(0, 0, THUMB, THUMB).data };
}
/** Same size and nearly the same colours (colour management may shift them a little). */
export function sameMark(a, b) {
  if (!a || !b || a.w !== b.w || a.h !== b.h) return false;
  let sum = 0, worst = 0; for (let i = 0; i < a.thumb.length; i++) { const d = Math.abs(a.thumb[i] - b.thumb[i]); sum += d; worst = Math.max(worst, d); }
  return sum / a.thumb.length < 3 && worst < 40;
}
export async function fileMark(file) {
  try { const bmp = await createImageBitmap(file), mark = pictureMark(bmp, bmp.width, bmp.height); bmp.close?.(); return mark; } catch { return null; }
}

/** Put a picture on the clipboard. make() returns a promise of a canvas; passing the promise on keeps the click valid in Safari. */
export async function writePicture(make) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('This browser cannot put pictures on the clipboard: use Export instead.');
  const picture = make().then(cv => new Promise((done, fail) => cv.toBlob(b => (b ? done(b) : fail(new Error('The browser could not make the picture.'))), 'image/png')));
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })]);
}
