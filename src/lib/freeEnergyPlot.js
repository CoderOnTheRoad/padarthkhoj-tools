// ═══════════════════════════════════════════════════════════════════════════════
// Free Energy Plotter — Canvas Rendering Engine (v5)
// ═══════════════════════════════════════════════════════════════════════════════
import { groupRows, getUniqueBranches, getYRange, niceInterval, PALETTE } from './freeEnergyParser.js';
import { figureFontStack } from './figureStyle.js';
import { VectorContext } from './vectorCanvas.js';
import { chemRuns, drawChem, measureChem } from './chemText.js';
import { fillBand } from './plotBands.js';
import { fillTex } from './texText.js';

/** Rounded-bar symbol: a short horizontal line with round ends (half width and half height, in point sizes). */
const PILL_HALF_W = 1.8, PILL_HALF_H = 0.42;
/** Half size (screen px) of the resize handles on a selected picture. */
const PICTURE_HANDLE = 4;
const TEXT_HANDLE_GAP = 14;   // px from a selected text to its turn handle

// One drawing unit = 0.6 pt at the printed size (keeps the long-standing default look:
// lines, margins and marker sizes are given in these units; text sizes are in points).
export const UNIT_PT = 0.6;


export function defaultStyleConfig() {
  return {
    barWidth: 0.35, lineType: 'dashed', lineWidth: 2.0,
    showSticks: true,    // horizontal energy sticks at each level; off = lines meet at the points
    pointShape: 'circle', pointSize: 7, pointBorder: 1.8,
    showLegend: true, legendLabels: {}, branchStyles: {},
    gridLines: false, continuity: true, mainBranch: null,
    units: 'pt',         // text sizes are in points at the printed size
    chemText: true,      // CO2 → CO₂, H+ → H⁺ in labels, legend and title
    // State names: 'off' | 'points' (beside each level) | 'axis' (under the x-axis) | 'both'
    stateLabels: { mode: 'off', place: 'auto', size: 7, rotate: 0, color: '', mainOnly: false },
    // Bands behind the steps: colour A on every other step, optional colour B in between; width as a fraction of the step;
    // solid or a gradient that fades upward/downward and is gone at `reach` % of the plot height
    stripes: { on: false, color: '', color2: '', width: 1, fill: 'solid', dir: 'up', reach: 100, bands: {} },   // bands: { step: { color, fill, dir, reach, hidden } }
    plotBg: '',          // colour of the plot area inside the axes ('' = same as the figure)
    title: { text: '', pos: 'inside-tl', size: 9, bold: true },
    panelLetter: { text: '', size: 10, bold: true },
    connections: null,   // null = auto; [{fromSb,from,fromEdge,toSb,to,toEdge},...] = explicit
    elementStyles: { points:{}, segments:{}, pointSizes:{}, barWidths:{}, segmentWidths:{}, segmentTypes:{} },
    fontConfig: {
      axisLabel:  { family: 'Arial', size: 9, weight: 'normal', color: null },
      tickNumber: { family: 'Arial', size: 8, weight: 'normal', color: null },
      legend:     { family: 'Arial', size: 7.5, weight: 'normal', color: null },
      legendPos:  'top-right',
      legendX:    null,
      legendY:    null,
    },
  };
}

/** Add Phase 3 options to an older style config (in place). */
export function migrateStyleConfig(sc) {
  if (!sc) return sc;
  const d = defaultStyleConfig();
  for (const k of ['chemText', 'stateLabels', 'stripes', 'title', 'panelLetter', 'plotBg']) {
    if (sc[k] === undefined) sc[k] = d[k];
    else if (typeof d[k] === 'object') sc[k] = { ...d[k], ...sc[k] };
  }
  return sc;
}

export function defaultAxisConfig() {
  return {
    bottom: { show:true,  showTicks:true,  showMinorTicks:false, showLabels:true,  tickLen:6, minorTickLen:3, tickDir:'in', decimals:null, majInterval:null, minInterval:null, auto:true, min:null, max:null, label:'Reaction Coordinate' },
    top:    { show:false, showTicks:false, showMinorTicks:false, showLabels:false, tickLen:4, minorTickLen:2, tickDir:'in', decimals:null, majInterval:null, minInterval:null, auto:true, min:null, max:null, label:null },
    left:   { show:true,  showTicks:true,  showMinorTicks:true,  showLabels:true,  tickLen:6, minorTickLen:3, tickDir:'in', decimals:null, majInterval:null, minInterval:null, auto:true, min:null, max:null, label:'Free Energy (eV)' },
    right:  { show:false, showTicks:false, showMinorTicks:false, showLabels:false, tickLen:4, minorTickLen:2, tickDir:'in', decimals:null, majInterval:null, minInterval:null, auto:true, min:null, max:null, label:null },
  };
}

export function migrateAxisConfig(ac) {
  if (ac && ac.bottom) {
    // Forward migration: ensure new fields exist on already-migrated configs
    ['bottom','top','left','right'].forEach(s => {
      if (ac[s] && ac[s].decimals === undefined) ac[s].decimals = null;
    });
    return ac;
  }
  const def = defaultAxisConfig();
  if (!ac) return def;
  if (ac.x) {
    const s = ac.x.position === 'top' ? 'top' : 'bottom';
    Object.assign(def[s], { 
      show: ac.x.showAxis??true, showTicks: ac.x.showTicks??true, showLabels: ac.x.showLabels??true, 
      tickLen: ac.x.tickLen??6, tickDir: ac.x.tickDir??'in', label: ac.x.label??'Reaction Coordinate',
      auto: ac.x.auto??true, min: ac.x.min??null, max: ac.x.max??null, majInterval: ac.x.majInterval??null,
      decimals: null
    });
  }
  if (ac.y) {
    const s = ac.y.position === 'right' ? 'right' : 'left';
    Object.assign(def[s], { show: ac.y.showAxis??true, showTicks: ac.y.showTicks??true, showLabels: ac.y.showLabels??true, tickLen: ac.y.tickLen??6, tickDir: ac.y.tickDir??'in', auto: ac.y.auto??true, min: ac.y.min??null, max: ac.y.max??null, majInterval: ac.y.majInterval??null, label: ac.y.label??'Free Energy (eV)', decimals: null });
  }
  return def;
}

export function computeGhosts(rows, mainBranch) {
  const grouped = groupRows(rows);
  const sbs = [...grouped.keys()].sort();
  if (!sbs.length) return [];
  const main = mainBranch || sbs[0];
  const mainPts = grouped.get(main);
  if (!mainPts?.length) return [];
  const getBefore = b => mainPts.reduce((best, p) => p.branch < b && (!best || p.branch > best.branch) ? p : best, null);
  const getAfter  = b => mainPts.reduce((best, p) => p.branch > b && (!best || p.branch < best.branch) ? p : best, null);
  const ghosts = [];
  for (const [sb, pts] of grouped) {
    if (sb === main || !pts.length) continue;
    const first = pts[0], last = pts[pts.length - 1];
    const before = getBefore(first.branch);
    if (before) ghosts.push({ subBranch: sb, from: { branch: before.branch, energy: before.energy }, to: { branch: first.branch, energy: first.energy } });
    const mainLast = mainPts[mainPts.length - 1].branch;
    if (last.branch < mainLast) {
      const after = getAfter(last.branch);
      if (after) ghosts.push({ subBranch: sb, from: { branch: last.branch, energy: last.energy }, to: { branch: after.branch, energy: after.energy } });
    }
  }
  return ghosts;
}

// ── Normalize any connection to {fromSb,from,fromEdge,toSb,to,toEdge} ──────────
export function normConn(c) {
  const fromSb = c.fromSb ?? c.sb;
  const toSb   = c.toSb   ?? c.sb;
  const from   = Number(c.from);
  const to     = Number(c.to);
  // Auto-detect edges if missing
  let fromEdge = c.fromEdge;
  let toEdge   = c.toEdge;
  if (!fromEdge || !toEdge) {
    if (from < to) { fromEdge = fromEdge || 'right'; toEdge = toEdge || 'left'; }
    else           { fromEdge = fromEdge || 'left';  toEdge = toEdge || 'right'; }
  }
  return { fromSb, from, fromEdge, toSb, to, toEdge };
}

// ── Build a canonical segment key from a normalized connection ───────────────
export function connToKey(c) {
  const n = normConn(c);
  return `${n.fromSb}|${n.from}|${n.fromEdge}|${n.toSb}|${n.to}|${n.toEdge}`;
}

// ── Legacy 4-part key → normalized object ────────────────────────────────────
export function parseSegKey(sk) {
  const parts = sk.split('|');
  if (parts.length === 6) {
    const [fromSb, from, fromEdge, toSb, to, toEdge] = parts;
    return { fromSb, from: Number(from), fromEdge, toSb, to: Number(to), toEdge };
  }
  // Legacy 4-part support
  if (parts.length === 4) {
    const [fromSb, from, toSb, to] = parts;
    return normConn({ fromSb, from: Number(from), toSb, to: Number(to) });
  }
  return null;
}

// ═══════════════════════════════════════════════════════════════════════════════
export class PlotEngine {
  constructor(canvas) {
    this.canvas          = canvas;
    this.ctx             = canvas.getContext('2d');
    this.rows            = [];
    this.styleConfig     = defaultStyleConfig();
    this.axisConfig      = defaultAxisConfig();
    this._hitTargets     = [];   // [{cx,cy,subBranch,branch,energy,ptKey,leftCx,leftCy,rightCx,rightCy}]
    this._segTargets     = [];   // connector hit data
    this._socketTargets  = [];   // [{cx,cy,subBranch,branch,edge}]  — stick end sockets
    this._ghosts         = [];
    this._layout         = null;
    this._epDrag         = null;
    this._newConnDrag    = null;
    this._hoverSocket    = null;   // { subBranch, branch, edge, cx, cy }
    this._selectedSegKey = null;   // segKey of the currently selected connector
    this._annotations    = [];
    this._textBoxes      = [];     // every text drawn on screen, for selecting, moving and turning it
    this._selectedText   = null;
    this._analysis       = null;   // electrochemistry overlay (ΔG labels, PDS highlight, potential)
    this._figure         = null;   // { widthIn, heightIn } printed size; sets text and line scale
    this._transparentBg  = false;
  }

  setData(rows)          { this.rows         = rows; }
  setStyle(cfg)          { this.styleConfig  = migrateStyleConfig(cfg); }
  /** { points: Map('path|step' → text), axis: Map(step → text) } — state names */
  setLabels(l)           { this._labels = l || null; }
  /** [{ id, from:'path|step', to:'path|step', text, curve (−1…1), dashed, color }] — arrows between states */
  setArrows(list)        { this._arrows = list || []; }
  /** [{ id, key:'path|step', img, widthMm, place:'auto'|'above'|'below', dx, dy (mm), frame }] — structure pictures */
  setPictures(list)      { this._pictures = (list || []).filter(p => p.img && (p.img.naturalWidth || p.img.width)); }
  setSelectedPicture(id) { this._selectedPicture = id ?? null; }
  /** Picture under a point (canvas CSS pixels), for dragging. */
  /** Corner handle of the selected picture under a point: { box, corner: 'nw'|'ne'|'sw'|'se' } or null. */
  pictureHandleAt(x, y) {
    const b = (this._pictureBoxes || []).find(p => p.selected); if (!b) return null;
    const r = PICTURE_HANDLE + 3;
    for (const [corner, hx, hy] of [['nw', b.x0, b.y0], ['ne', b.x1, b.y0], ['sw', b.x0, b.y1], ['se', b.x1, b.y1]]) if (Math.abs(x - hx) <= r && Math.abs(y - hy) <= r) return { box: b, corner };
    return null;
  }
  pictureAt(x, y) { return [...(this._pictureBoxes || [])].reverse().find(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) || null; }
  setAxis(cfg)           { this.axisConfig   = migrateAxisConfig(cfg); }
  setGhosts(g)           { this._ghosts      = g || []; }
  setEndpointDrag(s)     { this._epDrag      = s; }
  setNewConnDrag(s)      { this._newConnDrag = s; }
  setHoverSocket(s)      { this._hoverSocket = s; }
  setSelectedSegKey(sk)  { this._selectedSegKey = sk; }
  getSelectedSegKey()    { return this._selectedSegKey; }
  setAnnotations(ann)    { this._annotations = ann || []; }
  setSelectedText(id)    { this._selectedText = id ?? null; }
  /** A drawn text under a point (canvas CSS pixels): { id, px, py, a, x0, y0, w, h, size, family, bold, italic, color, text, kind }. */
  textAt(x, y, pad = 3) {
    return [...this._textBoxes].reverse().find(b => {
      const vx = x - b.px, vy = y - b.py, c = Math.cos(b.a), s = Math.sin(b.a), lx = c * vx - s * vy, ly = s * vx + c * vy;
      return lx >= b.x0 - pad && lx <= b.x0 + b.w + pad && ly >= b.y0 - pad && ly <= b.y0 + b.h + pad;
    }) || null;
  }
  textBox(id) { return this._textBoxes.find(b => b.id === id) || null; }
  /** Canvas position of a point given in a text's own (turned) frame. */
  textPoint(b, lx, ly) { const c = Math.cos(b.a), s = Math.sin(b.a); return [b.px + c * lx + s * ly, b.py - s * lx + c * ly]; }
  /** The turn handle of the selected text, above its middle. */
  textHandle(b) { return this.textPoint(b, b.x0 + b.w / 2, b.y0 - 3 - TEXT_HANDLE_GAP); }
  textHandleAt(x, y) {
    const b = this._selectedText && this.textBox(this._selectedText); if (!b) return null;
    const [hx, hy] = this.textHandle(b);
    return Math.hypot(x - hx, y - hy) <= 8 ? b : null;
  }
  /** { dg:{mode,place,decimals,sign,color,size}, pds:[{fromSb,from,toSb,to}], highlightOn, highlightColor, potentialText } */
  setAnalysis(a)         { this._analysis = a || null; }
  setFigure(f)           { this._figure = f && f.widthIn > 0 ? f : null; }
  /** { left, right, top, bottom } in mm at the printed size — the same plot box in several figures; null = automatic */
  setFixedMargins(m)     { this._fixedMargins = m && ['left', 'right', 'top', 'bottom'].every(k => Number(m[k]) >= 0) ? m : null; }
  /** Margins of the last drawing in mm (printed size). */
  marginsMm() { const L = this._layout; if (!L || !this._pxPerPt) return null; const k = this._pxPerPt * 72 / 25.4; return Object.fromEntries(['left', 'right', 'top', 'bottom'].map(s => [s, L.margin[s] / k])); }
  _fixedMarginPx() { const m = this._fixedMargins; if (!m) return null; const k = this._pxPerPt * 72 / 25.4; return { left: m.left * k, right: m.right * k, top: m.top * k, bottom: m.bottom * k }; }
  /** Pixels per point and drawing-unit scale for a W×H drawing. */
  _scale(W, H) {
    if (this._figure) { const pxPerPt = W / (this._figure.widthIn * 72); return { pxPerPt, sf: pxPerPt * UNIT_PT }; }
    const sf = Math.min(W, H) / 480; return { pxPerPt: sf / UNIT_PT, sf };
  }
  /** Text size in px: points when the style is in points, older unit-based sizes otherwise. */
  _fpx(size) { return this.styleConfig?.units === 'pt' ? size * this._pxPerPt : size * this._sf; }

  initConnectionsFromData() {
    if (!this.rows || !this.rows.length) return [];
    // Off-path states (a path with lines switched off) stand alone: no automatic lines to or from them
    const off = new Set(Object.entries(this.styleConfig?.branchStyles || {}).filter(([, b]) => b?.offPath).map(([sb]) => sb));
    const allRows = this.rows;
    const rowsOn = off.size ? allRows.filter(r => !off.has(r.subBranch)) : allRows;
    if (!rowsOn.length) return [];
    return this._autoConnections(rowsOn);
  }

  _autoConnections(rowsOn) {
    // Get unique sorted branches
    const uniq = getUniqueBranches(rowsOn);
    const conns = [];
    
    for (let idx = 0; idx < uniq.length - 1; idx++) {
      const b1 = uniq[idx];
      const b2 = uniq[idx + 1];
      
      // Find all points at branch b1
      const pts1 = rowsOn.filter(r => r.branch === b1);
      // Find all points at branch b2
      const pts2 = rowsOn.filter(r => r.branch === b2);
      
      if (!pts1.length || !pts2.length) continue;
      
      if (pts1.length === 1) {
        // Rule 1: Single source branches out to all targets
        const fromPt = pts1[0];
        pts2.forEach(toPt => {
          conns.push({
            fromSb: fromPt.subBranch,
            from: fromPt.branch,
            fromEdge: 'right',
            toSb: toPt.subBranch,
            to: toPt.branch,
            toEdge: 'left'
          });
        });
      } else if (pts2.length === 1) {
        // Rule 2: Single target receives connection from matching sub-branch,
        // or from all sources if no match exists.
        const toPt = pts2[0];
        const matchingFrom = pts1.find(p => p.subBranch === toPt.subBranch);
        if (matchingFrom) {
          conns.push({
            fromSb: matchingFrom.subBranch,
            from: matchingFrom.branch,
            fromEdge: 'right',
            toSb: toPt.subBranch,
            to: toPt.branch,
            toEdge: 'left'
          });
        } else {
          pts1.forEach(fromPt => {
            conns.push({
              fromSb: fromPt.subBranch,
              from: fromPt.branch,
              fromEdge: 'right',
              toSb: toPt.subBranch,
              to: toPt.branch,
              toEdge: 'left'
            });
          });
        }
      } else {
        // Rule 3: Multiple sources and multiple targets.
        // Connect exact matches.
        // For targets without a matching source, connect them to the main branch or first branch of S.
        const mainSb = this.styleConfig?.mainBranch || pts1[0].subBranch;
        const mainFrom = pts1.find(p => p.subBranch === mainSb) || pts1[0];
        
        pts2.forEach(toPt => {
          const matchingFrom = pts1.find(p => p.subBranch === toPt.subBranch);
          if (matchingFrom) {
            conns.push({
              fromSb: matchingFrom.subBranch,
              from: matchingFrom.branch,
              fromEdge: 'right',
              toSb: toPt.subBranch,
              to: toPt.branch,
              toEdge: 'left'
            });
          } else {
            // No exact sub-branch match for this target, connect to main source point
            conns.push({
              fromSb: mainFrom.subBranch,
              from: mainFrom.branch,
              fromEdge: 'right',
              toSb: toPt.subBranch,
              to: toPt.branch,
              toEdge: 'left'
            });
          }
        });
      }
    }
    
    // Normalize all connections
    return conns.map(c => normConn(c));
  }

  render(dark = this.darkMode ?? true) {
    this.darkMode = dark;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    // The page sets the display size when it fits the figure; reading it back from layout can lag one step
    const W = this.displaySize?.w || this.canvas.clientWidth || 800, H = this.displaySize?.h || this.canvas.clientHeight || 500;
    if (this.canvas.width !== W*dpr || this.canvas.height !== H*dpr) { this.canvas.width = W*dpr; this.canvas.height = H*dpr; }
    this.ctx.save(); this.ctx.setTransform?.(1, 0, 0, 1, 0, 0); this.ctx.clearRect?.(0, 0, this.canvas.width, this.canvas.height); this.ctx.restore();
    this.ctx.save(); this.ctx.scale(dpr, dpr);
    this._transparentBg = !!this.previewTransparent;
    try { this._scene(this.ctx, W, H, dark, false); } finally { this._transparentBg = false; this.ctx.restore(); }
  }

  renderToOffscreen(W, H, dark = false, { transparent = false } = {}) {
    const oc = document.createElement('canvas'); oc.width = W; oc.height = H;
    this._transparentBg = transparent;
    try { this._scene(oc.getContext('2d'), W, H, dark, true); } finally { this._transparentBg = false; }
    return oc;
  }

  /** Same drawing recorded as vectors (for SVG and PDF export). */
  renderToVector(W, H, dark = false, { transparent = false } = {}) {
    const vc = new VectorContext(W, H);
    this._transparentBg = transparent;
    try { this._scene(vc, W, H, dark, true); } finally { this._transparentBg = false; }
    return vc;
  }

  _scene(ctx, W, H, dark, isExport) {
    const sc = this.styleConfig;
    const pal = {
      bg: dark ? '#060810' : '#ffffff', grid: dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)',
      axis: dark ? 'rgba(200,214,229,0.35)' : 'rgba(0,0,0,0.4)',
      axisLine: dark ? 'rgba(200,214,229,0.55)' : 'rgba(0,0,0,0.6)', text: dark ? '#c8d6e5' : '#222222',
    };
    Object.assign(sc, pal);
    if (this.bgColor) sc.bg = this.bgColor;   // a custom figure background (the page picks light or dark text for it)
    this._sceneDark = dark;
    if (!this._transparentBg) { ctx.fillStyle = sc.bg; ctx.fillRect(0, 0, W, H); }
    if (!isExport) this._textBoxes = [];
    this._recTexts = !isExport;
    if (!this.rows.length) return;

    const grouped = groupRows(this.rows);
    const sbs = [...grouped.keys()].sort();
    const uniq = getUniqueBranches(this.rows);
    const { pxPerPt, sf } = this._scale(W, H);
    this._pxPerPt = pxPerPt; this._sf = sf;
    const ac = migrateAxisConfig(this.axisConfig);
    // Auto range keeps half a step free at each end, so the first and last states are not cut by the axes
    const xPad = uniq.length > 1 ? 0.5 * Math.min(...uniq.slice(1).map((u, i) => u - uniq[i])) : 0.5;
    const xMin = ac.bottom.auto !== false ? uniq[0] - xPad : (ac.bottom.min ?? uniq[0]);
    const xMax = ac.bottom.auto !== false ? uniq[uniq.length-1] + xPad : (ac.bottom.max ?? uniq[uniq.length-1]);
    const xSpan = xMax - xMin || 1;
    const yr = ac.left.auto !== false ? getYRange(this.rows) : { min: ac.left.min??0, max: ac.left.max??1 };
    let yMin = yr.min, yMax = yr.max, ySpan = yMax - yMin || 1;
    // Margins follow the real tick and axis-title text, so nothing is cut at any figure size
    let margin = this._fixedMarginPx() || this._autoMargins(ctx, sc, ac, sf, { xMin, xMax, xSpan, yMin, yMax, ySpan });
    let plotW = Math.max(10, W - margin.left - margin.right), plotH = Math.max(10, H - margin.top - margin.bottom);
    // Automatic range: leave room above the highest and below the lowest level for names and the title
    const room = ac.left.auto !== false ? this._labelRoom(sc, sf) : null;
    if (room && (room.top || room.bottom)) {
      const es = this.rows.map(r => r.energy), eMax = Math.max(...es), eMin = Math.min(...es), span = eMax - eMin || 1;
      let tTop = yMax - eMax, tBot = eMin - yMin;
      for (let k = 0; k < 4; k++) {
        const ppu = plotH / (span + tTop + tBot);
        tTop = Math.max(yMax - eMax, room.top / ppu); tBot = Math.max(eMin - yMin, room.bottom / ppu);
      }
      yMax = eMax + tTop; yMin = eMin - tBot; ySpan = yMax - yMin;
      margin = this._fixedMarginPx() || this._autoMargins(ctx, sc, ac, sf, { xMin, xMax, xSpan, yMin, yMax, ySpan });
      plotW = Math.max(10, W - margin.left - margin.right); plotH = Math.max(10, H - margin.top - margin.bottom);
    }
    // Without sticks the lines meet at the point (or at the ends of a rounded-bar symbol)
    const barHalf = sc.showSticks === false
      ? (sc.pointShape === 'pill' ? PILL_HALF_W * (sc.pointSize || 7) * sf : 0)
      : plotW / uniq.length * (sc.barWidth ?? 0.35) / 2;
    const toX = b => margin.left + ((b - xMin) / xSpan) * plotW;
    const toY = v => margin.top + (1 - (v - yMin) / ySpan) * plotH;
    const ps = sc.pointShape;
    this._layout = { margin, plotW, plotH, toX, toY, barHalf, sf, W, H, yMin, yMax, xMin, xMax };

    this._drawStripes(ctx, sc, margin, plotW, plotH, uniq, toX, dark);

    // Grid
    if (sc.gridLines) {
      ctx.strokeStyle = sc.grid; ctx.lineWidth = 0.5*sf; ctx.setLineDash([3,4]);
      const yi = ac.left.majInterval || niceInterval(ySpan, 5);
      for (let v = Math.ceil(yMin/yi)*yi; v <= yMax+1e-9; v += yi) { const cy = toY(v); ctx.beginPath(); ctx.moveTo(margin.left, cy); ctx.lineTo(margin.left+plotW, cy); ctx.stroke(); }
      const xi = ac.bottom.majInterval || niceInterval(xSpan, 5);
      for (let v = Math.ceil(xMin/xi)*xi; v <= xMax+1e-9; v += xi) { const cx = toX(v); ctx.beginPath(); ctx.moveTo(cx, margin.top); ctx.lineTo(cx, margin.top+plotH); ctx.stroke(); }
      ctx.setLineDash([]);
    }

    this._drawAllAxes(ctx, W, H, margin, plotW, plotH, uniq, toX, xMin, xMax, xSpan, yMin, yMax, ySpan, toY, sf, sc);

    // Ghost continuity connectors — only when user has explicitly set connections.
    // In auto mode (sc.connections === null) initConnectionsFromData() handles all
    // connectivity, so ghosts would create duplicates and wrong extra lines.
    if (sc.continuity && sc.connections && this._ghosts.length) {
      this._ghosts.forEach(g => {
        const idx = sbs.indexOf(g.subBranch);
        const col = this._pathColor(g.subBranch, idx, sc);
        const lw  = (sc.branchStyles[g.subBranch]?.lineWidth ?? sc.lineWidth) * sf;
        const x1 = toX(g.from.branch)+barHalf, y1 = toY(g.from.energy);
        const x2 = toX(g.to.branch)-barHalf,   y2 = toY(g.to.energy);
        ctx.save(); ctx.globalAlpha = 0.70; ctx.strokeStyle = col; ctx.lineWidth = lw*0.8;
        ctx.setLineDash([lw*2.5, lw*2]); ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke(); ctx.restore();
      });
    }

    const es = sc.elementStyles || {};
    if (!es.segmentTypes) es.segmentTypes = {};

    // Build connection list
    let allConns;
    if (sc.connections && sc.connections.length) {
      allConns = sc.connections.map(normConn);
    } else {
      allConns = this.initConnectionsFromData();
    }

    // Pre-build hitTarget positions (needed for connector coordinate lookup)
    const hitMap = new Map(); // key: `${sb}|${branch}` → { leftCx, leftCy, rightCx, rightCy, cx, cy }
    sbs.forEach(sb => {
      const pts = grouped.get(sb);
      pts.forEach(pt => {
        const bx = toX(pt.branch), by = toY(pt.energy);
        hitMap.set(`${sb}|${pt.branch}`, { bx, by, leftCx: bx-barHalf, leftCy: by, rightCx: bx+barHalf, rightCy: by });
      });
    });

    // Helper: get canvas x,y for a connection endpoint
    const connEndCoords = (sb, branch, edge) => {
      const h = hitMap.get(`${sb}|${branch}`);
      if (!h) return null;
      return edge === 'left' ? { cx: h.leftCx, cy: h.leftCy } : { cx: h.rightCx, cy: h.rightCy };
    };

    // Faded paths go underneath the others
    const isFaded = sb => !!sc.branchStyles?.[sb]?.faded;
    const isOff = sb => !!sc.branchStyles?.[sb]?.offPath;
    allConns = allConns.filter(c => !isOff(c.fromSb) && !isOff(c.toSb)).sort((a, b) => isFaded(b.fromSb) - isFaded(a.fromSb));
    const drawOrder = [...sbs].sort((a, b) => isFaded(b) - isFaded(a));

    // ── Pass 1: Connectors ─────────────────────────────────────────────────
    this._segTargets = [];
    allConns.forEach(c => {
      const fCoords = connEndCoords(c.fromSb, c.from, c.fromEdge);
      const tCoords = connEndCoords(c.toSb,   c.to,   c.toEdge);
      if (!fCoords || !tCoords) return;

      const idx   = sbs.indexOf(c.fromSb);
      const bsCfg = sc.branchStyles[c.fromSb] || {};
      const col   = this._pathColor(c.fromSb, idx, sc);
      const lw    = (bsCfg.lineWidth ?? sc.lineWidth) * sf;
      const lt    = bsCfg.lineType  || sc.lineType;
      const sk    = connToKey(c);
      const sCol  = (!bsCfg.faded && es.segments?.[sk]) || col;
      const sLW   = es.segmentWidths?.[sk] != null ? es.segmentWidths[sk]*sf : lw*0.8;
      const sST   = es.segmentTypes?.[sk]  || lt;
      const dash  = sST==='solid' ? [] : sST==='dotted' ? [sLW,sLW*2] : [sLW*3,sLW*2];

      const { cx: x1, cy: y1 } = fCoords;
      const { cx: x2, cy: y2 } = tCoords;

      // Draw selection glow if selected
      if (!isExport && this._selectedSegKey === sk) {
        ctx.save();
        ctx.strokeStyle = '#00e5ff';
        ctx.lineWidth   = sLW + 5*sf;
        ctx.globalAlpha = 0.45;
        ctx.setLineDash([]);
        ctx.shadowColor = '#00e5ff';
        ctx.shadowBlur  = 14*sf;
        ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
        ctx.restore();
      }

      ctx.save(); ctx.setLineDash(dash); ctx.strokeStyle = sCol; ctx.lineWidth = sLW; ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke(); ctx.restore();

      this._segTargets.push({
        x1, y1, x2, y2, midX:(x1+x2)/2, midY:(y1+y2)/2,
        fromSb:c.fromSb, from:c.from, fromEdge:c.fromEdge,
        toSb:c.toSb, to:c.to, toEdge:c.toEdge,
        subBranch:c.fromSb,
        segKey:sk,
        ep1cx:x1, ep1cy:y1, ep2cx:x2, ep2cy:y2,
      });
    });

    // Potential-determining steps: draw the connector again, thicker, in the highlight colour
    const an = this._analysis;
    const hlKey = c => `${c.fromSb}|${c.from}|${c.toSb}|${c.to}`;
    const hlSet = new Set((an?.pds || []).map(hlKey));
    // Several paths highlighted (e.g. comparing catalysts): each in its own colour
    const multiHl = new Set((an?.pds || []).map(p => p.fromSb)).size > 1;
    this._multiHl = multiHl;
    if (hlSet.size && an.highlightOn) {
      this._segTargets.forEach(seg => {
        if (!hlSet.has(hlKey(seg))) return;
        const base = es.segmentWidths?.[seg.segKey] != null ? es.segmentWidths[seg.segKey] : (sc.branchStyles?.[seg.fromSb]?.lineWidth ?? sc.lineWidth) * 0.8;
        const w = base * 1.7 * sf, type = es.segmentTypes?.[seg.segKey] || sc.branchStyles?.[seg.fromSb]?.lineType || sc.lineType;
        ctx.save(); ctx.strokeStyle = multiHl ? this._pathColor(seg.fromSb, sbs.indexOf(seg.fromSb), sc) : (an.highlightColor || '#1e88e5'); ctx.lineWidth = w; ctx.lineCap = 'round';
        ctx.setLineDash(type === 'solid' ? [] : type === 'dotted' ? [w * 0.6, w * 1.6] : [w * 2.4, w * 1.4]);
        ctx.beginPath(); ctx.moveTo(seg.x1, seg.y1); ctx.lineTo(seg.x2, seg.y2); ctx.stroke(); ctx.restore();
      });
    }

    // Connector endpoint handles (reroute diamonds — interactive only, while the mouse is over the figure)
    if (!isExport && this.showHandles !== false) {
      this._segTargets.forEach(seg => {
        const idx  = sbs.indexOf(seg.fromSb);
        const col  = es.segments?.[seg.segKey] || sc.branchStyles?.[seg.fromSb]?.color || PALETTE[idx%PALETTE.length];
        const sLWr = (es.segmentWidths?.[seg.segKey] != null ? es.segmentWidths[seg.segKey] : (sc.branchStyles?.[seg.fromSb]?.lineWidth ?? sc.lineWidth)*0.8)*sf;
        const r = Math.max(3.5, Math.min(5.5, sLWr*1.6))*sf;
        [{ cx:seg.ep1cx, cy:seg.ep1cy }, { cx:seg.ep2cx, cy:seg.ep2cy }].forEach(ep => {
          ctx.save(); ctx.fillStyle=col; ctx.strokeStyle=sc.bg; ctx.lineWidth=1.2*sf; ctx.globalAlpha=0.72;
          ctx.beginPath(); ctx.arc(ep.cx, ep.cy, r, 0, Math.PI*2); ctx.fill(); ctx.stroke(); ctx.restore();
        });
      });
    }

    // ── Pass 2: Bars + markers ─────────────────────────────────────────────
    this._hitTargets  = [];
    this._socketTargets = [];
    drawOrder.forEach(sb => {
      const idx   = sbs.indexOf(sb);
      const pts   = grouped.get(sb);
      const bsCfg = sc.branchStyles[sb] || {};
      const col   = this._pathColor(sb, idx, sc);
      const lw    = (bsCfg.lineWidth ?? sc.lineWidth)*sf;
      const brPS  = (bsCfg.pointSize ?? sc.pointSize)*sf;
      const pb    = sc.pointBorder*sf;
      const shape = bsCfg.pointShape || ps;
      pts.forEach(pt => {
        const bx = toX(pt.branch), by = toY(pt.energy), pk = `${sb}|${pt.branch}`;
        const ptCol = (!bsCfg.faded && es.points?.[pk]) || col;
        const barLW = es.barWidths?.[pk]  != null ? es.barWidths[pk]*sf  : lw*1.4;
        const mkSz  = es.pointSizes?.[pk] != null ? es.pointSizes[pk]*sf : brPS;
        if (sc.showSticks !== false) {
          ctx.save(); ctx.setLineDash([]); ctx.strokeStyle=ptCol; ctx.lineWidth=barLW; ctx.lineCap='round';
          ctx.beginPath(); ctx.moveTo(bx-barHalf,by); ctx.lineTo(bx+barHalf,by); ctx.stroke(); ctx.restore();
        }
        if (shape !== 'none') this._drawPoint(ctx, bx, by, shape, mkSz, ptCol, pb, sc.bg);
        this._hitTargets.push({
          cx:bx, cy:by,
          leftCx:bx-barHalf, leftCy:by,
          rightCx:bx+barHalf, rightCy:by,
          subBranch:sb, branch:pt.branch, energy:pt.energy, ptKey:pk
        });
        // Socket targets for drag snapping
        this._socketTargets.push({ cx: bx-barHalf, cy: by, subBranch:sb, branch:pt.branch, edge:'left'  });
        this._socketTargets.push({ cx: bx+barHalf, cy: by, subBranch:sb, branch:pt.branch, edge:'right' });
      });
    });

    this._drawArrows(ctx, sc, grouped, toX, toY, sf, dark);
    this._drawPictures(ctx, sc, grouped, toX, toY, sf, margin, plotW, plotH, W, H, isExport);
    this._drawPointLabels(ctx, sc, grouped, sbs, toX, toY, sf, dark);

    // ── ΔG labels on the steps ─────────────────────────────────────────────
    if (an?.dg && an.dg.mode !== 'off') this._drawDGLabels(ctx, an, hlSet, hlKey, sf, sc);
    if (an?.potentialText) {
      const af = sc.fontConfig?.axisLabel || {};
      const tt = sc.title || {}, below = tt.text && (tt.pos || 'inside-tl') === 'inside-tl' ? this._fpx(tt.size || 9) * 1.5 : 0;
      this._tx(ctx, 'potential', an.potentialText, margin.left + 10 * sf, margin.top + 8 * sf + below, { kind: 'Potential', size: this._fpx(sc.units === 'pt' ? 8 : 11.5), family: af.family || 'Arial', weight: '600', color: sc.text, align: 'left', baseline: 'top', chem: false });
    }

    // ── Pass 3: Stick End Sockets (interactive only, while the mouse is over the figure) ──
    if (!isExport && this.showHandles !== false) {
      const SOCKET_R = 5*sf;
      this._socketTargets.forEach(sock => {
        const isHovered = this._hoverSocket &&
          this._hoverSocket.subBranch === sock.subBranch &&
          this._hoverSocket.branch    === sock.branch    &&
          this._hoverSocket.edge      === sock.edge;

        ctx.save();
        ctx.strokeStyle = '#00e5a0';
        ctx.lineWidth   = 1.5*sf;
        ctx.fillStyle   = isHovered ? 'rgba(0,229,160,0.55)' : 'rgba(0,229,160,0.12)';
        if (isHovered) {
          ctx.shadowColor = '#00ff88';
          ctx.shadowBlur  = 12*sf;
          ctx.globalAlpha = 1;
        } else {
          ctx.globalAlpha = 0.55;
        }
        ctx.beginPath();
        ctx.arc(sock.cx, sock.cy, SOCKET_R, 0, Math.PI*2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });

      // Hover socket extra glow ring
      if (this._hoverSocket) {
        const hs = this._hoverSocket;
        ctx.save();
        ctx.strokeStyle = '#00ff88';
        ctx.lineWidth   = 2*sf;
        ctx.globalAlpha = 0.6;
        ctx.shadowColor = '#00ff88';
        ctx.shadowBlur  = 20*sf;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(hs.cx, hs.cy, 8*sf, 0, Math.PI*2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Reroute endpoint drag ghost
    if (!isExport && this._epDrag) {
      const d = this._epDrag, seg = d.seg;
      const fx = d.side==='from' ? seg.ep2cx : seg.ep1cx, fy = d.side==='from' ? seg.ep2cy : seg.ep1cy;
      ctx.save(); ctx.setLineDash([4*sf,4*sf]); ctx.strokeStyle=d.target?'#00ff88':'#ff5555'; ctx.lineWidth=1.5*sf; ctx.globalAlpha=0.8;
      ctx.beginPath(); ctx.moveTo(fx,fy); ctx.lineTo(d.dragCx,d.dragCy); ctx.stroke(); ctx.restore();
      if (d.target) { ctx.save(); ctx.strokeStyle='#00ff88'; ctx.lineWidth=2.5*sf; ctx.globalAlpha=0.9; ctx.setLineDash([]); ctx.beginPath(); ctx.arc(d.target.cx,d.target.cy,12*sf,0,Math.PI*2); ctx.stroke(); ctx.restore(); }
    }

    // New connection draw ghost
    if (!isExport && this._newConnDrag) {
      const d = this._newConnDrag;
      ctx.save(); ctx.setLineDash([4*sf,4*sf]); ctx.strokeStyle=d.target?'#00ff88':'rgba(255,255,255,0.5)'; ctx.lineWidth=1.8*sf; ctx.globalAlpha=0.85;
      ctx.beginPath(); ctx.moveTo(d.fromCx,d.fromCy); ctx.lineTo(d.dragCx,d.dragCy); ctx.stroke(); ctx.restore();
      if (d.target) { ctx.save(); ctx.strokeStyle='#00ff88'; ctx.lineWidth=2.5*sf; ctx.globalAlpha=0.9; ctx.setLineDash([]); ctx.beginPath(); ctx.arc(d.target.cx,d.target.cy,11*sf,0,Math.PI*2); ctx.stroke(); ctx.restore(); }
    }

    this._drawTitles(ctx, sc, W, margin, plotW, sf);
    this._legendAll = sbs;
    if (sc.showLegend && sbs.length) this._drawLegend(ctx, W, H, margin, sbs, sf, sc, dark);
    if (this._annotations?.length) this._drawAnnotations(ctx, W, H, margin, plotW, plotH);
    if (!isExport) this._drawTextSelection(ctx);
  }

  /**
   * One text on the figure. Its own changes (sc.textEdits[id], or o.edit) win over the shared look:
   * { text, dx, dy (mm at the printed size), angle (degrees, counter-clockwise), family, size (pt), bold, italic, color, hidden }.
   * (x, y) is the anchor; the text turns about its own middle, or about the anchor with pivot 'anchor'.
   * o.local shifts the text from the anchor in the turned frame (labels along a line).
   */
  _tx(ctx, id, text, x, y, o = {}) {
    const ed = o.edit || this.styleConfig?.textEdits?.[id] || {};
    if (ed.hidden) return null;
    const str = ed.text != null && ed.text !== '' ? String(ed.text) : String(text ?? '');
    if (!str) return null;
    const k = this._pxPerPt * 72 / 25.4, unit = this.styleConfig?.units === 'pt' ? this._pxPerPt : this._sf;
    const size = Number(ed.size) > 0 ? this._fpx(Number(ed.size)) : o.size;
    const family = ed.family || o.family || 'Arial';
    const bold = ed.bold === true || (ed.bold == null && (o.bold || /^(bold|[6-9]00)$/.test(o.weight || '')));
    const italic = ed.italic ?? !!o.italic;
    const weight = `${italic ? 'italic ' : ''}${ed.bold === true ? 'bold' : ed.bold === false ? 'normal' : (o.weight || (o.bold ? 'bold' : 'normal'))}`;
    const color = ed.color || o.color || ctx.fillStyle;
    const angle = Number(ed.angle ?? o.angle) || 0, a = angle * Math.PI / 180;
    const look = angle && o.rotated ? o.rotated : {}, align = look.align || o.align || 'left', baseline = look.baseline || o.baseline || 'alphabetic';
    const font = this._fontFn(family, weight), chem = o.chem ?? (this.styleConfig?.chemText !== false);
    const m = measureChem(ctx, chemRuns(str, { chem }), size, font);
    const by = baseline === 'middle' ? size * 0.35 : baseline === 'top' ? m.ascent : baseline === 'bottom' ? -m.descent : 0;
    const [ox, oy] = o.local || [0, 0], w = m.width, h = m.ascent + m.descent;
    let x0 = ox + (align === 'center' ? -w / 2 : align === 'right' ? -w : 0), y0 = oy + by - m.ascent;
    let px = x + (Number(ed.dx) || 0) * k, py = y + (Number(ed.dy) || 0) * k, tx = ox, ty = oy;
    if ((o.pivot || 'center') === 'center') { const cx = x0 + w / 2, cy = y0 + h / 2; px += cx; py += cy; tx -= cx; ty -= cy; x0 = -w / 2; y0 = -h / 2; }
    ctx.save(); ctx.translate(px, py); if (a) ctx.rotate(-a); ctx.fillStyle = color;
    drawChem(ctx, str, tx, ty, { sizePx: size, font, align, baseline, chem, halo: o.halo || null });
    ctx.restore();
    if (this._recTexts) this._textBoxes.push({ id, kind: o.kind || 'Text', px, py, a, x0, y0, w, h, angle, size: Math.round(size / unit * 10) / 10, sizePx: size, family, bold, italic, color, text: str, base: String(text ?? '') });
    return { w, h };
  }

  /** Dashed frame and turn handle around the selected text (screen only). */
  _drawTextSelection(ctx) {
    const b = this._selectedText && this.textBox(this._selectedText); if (!b) return;
    ctx.save(); ctx.translate(b.px, b.py); ctx.rotate(-b.a);
    ctx.strokeStyle = '#1e88e5'; ctx.lineWidth = 1; ctx.setLineDash([3, 2]);
    ctx.strokeRect(b.x0 - 3, b.y0 - 3, b.w + 6, b.h + 6);
    ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(b.x0 + b.w / 2, b.y0 - 3); ctx.lineTo(b.x0 + b.w / 2, b.y0 - 3 - TEXT_HANDLE_GAP); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(b.x0 + b.w / 2, b.y0 - 3 - TEXT_HANDLE_GAP, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  _drawAllAxes(ctx, W, H, margin, plotW, plotH, uniq, toX, xMin, xMax, xSpan, yMin, yMax, ySpan, toY, sf, sc) {
    const ac = this.axisConfig;
    const { lfz, tickFont, labelFont, tickNumF, axLblF } = this._axisFonts(sc);
    const pad = 4 * sf;

    const drawV = (side, xPos) => {
      const cfg = ac[side]; if (!cfg?.show) return;
      const inw = side==='left'?1:-1, tDir = cfg.tickDir==='out'?-inw:inw;
      ctx.strokeStyle=sc.axisLine; ctx.lineWidth=1.2*sf; ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(xPos,margin.top); ctx.lineTo(xPos,margin.top+plotH); ctx.stroke();
      if (cfg.showTicks) {
        const yi=Number(cfg.majInterval)||niceInterval(ySpan,5), ymi=Number(cfg.minInterval)||yi/5;
        const tl=(Number(cfg.tickLen)||6)*sf, mtl=(Number(cfg.minorTickLen)||3)*sf;
        if (cfg.showMinorTicks) { const y0m=Math.ceil((yMin-1e-9)/ymi)*ymi; for(let v=y0m;v<=yMax+1e-9;v+=ymi){ctx.strokeStyle=sc.axis;ctx.lineWidth=0.7*sf;ctx.beginPath();ctx.moveTo(xPos,toY(v));ctx.lineTo(xPos+tDir*mtl,toY(v));ctx.stroke();} }
        const y0=Math.ceil((yMin-1e-9)/yi)*yi;
        ctx.fillStyle=tickNumF.color || sc.text;
        ctx.textAlign=side==='left'?'right':'left'; ctx.textBaseline='middle'; ctx.font=tickFont;
        for(let v=y0;v<=yMax+1e-9;v+=yi){const cy=toY(v);ctx.strokeStyle=sc.axisLine;ctx.lineWidth=1*sf;ctx.beginPath();ctx.moveTo(xPos,cy);ctx.lineTo(xPos+tDir*tl,cy);ctx.stroke();if(cfg.showLabels){const valStr=this._tickText(v,yi,cfg);const off=(cfg.tickDir==='out'?tl:0)+5*sf;ctx.fillText(valStr,side==='left'?xPos-off:xPos+off,cy);}}
      }
      if (cfg.label) {
        ctx.save();
        ctx.font=labelFont;
        ctx.fillStyle=axLblF.color || sc.text;
        ctx.textAlign='center';ctx.textBaseline='middle';ctx.translate(side==='left'?pad+lfz*0.6:W-pad-lfz*0.6,margin.top+plotH/2);ctx.rotate(side==='left'?-Math.PI/2:Math.PI/2);fillTex(ctx,cfg.label,0,0);ctx.restore();
      }
    };
    const drawH = (side, yPos) => {
      const cfg = ac[side]; if (!cfg?.show) return;
      const inw = side==='bottom'?-1:1, tDir = cfg.tickDir==='out'?-inw:inw;
      ctx.strokeStyle=sc.axisLine; ctx.lineWidth=1.2*sf; ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(margin.left,yPos); ctx.lineTo(margin.left+plotW,yPos); ctx.stroke();
      const axisNames = side === 'bottom' && this._axisNamesOn(sc);
      if (axisNames) {
        // State names under each step instead of numbers
        const sl = sc.stateLabels || {}, size = this._fpx(sl.size || 7);
        const tl = (Number(cfg.tickLen)||6)*sf, off = (cfg.tickDir==='out'?tl:0) + 4*sf;
        ctx.fillStyle = sl.color || tickNumF.color || sc.text;
        for (const [b, text] of this._labels.axis) {
          const cx = toX(b); if (cx < margin.left - 1 || cx > margin.left + plotW + 1) continue;
          if (cfg.showTicks) { ctx.strokeStyle=sc.axisLine; ctx.lineWidth=1*sf; ctx.beginPath(); ctx.moveTo(cx,yPos); ctx.lineTo(cx,yPos+tDir*tl); ctx.stroke(); }
          if (!text) continue;
          this._tx(ctx, `ax:${b}`, text, cx, yPos + off, { kind: 'State name (axis)', size, family: this._labelFamily(sc), color: ctx.fillStyle, align: 'center', baseline: 'top', rotated: { align: 'right', baseline: 'middle' }, angle: Number(sl.rotate) || 0, pivot: 'anchor' });
        }
      } else if (cfg.showTicks) {
        const xi = Number(cfg.majInterval) || niceInterval(xSpan, 5), xmi = Number(cfg.minInterval) || xi/5;
        const tl = (Number(cfg.tickLen)||6)*sf, mtl = (Number(cfg.minorTickLen)||3)*sf;
        if (cfg.showMinorTicks) {
          const x0m = Math.ceil((xMin-1e-9)/xmi)*xmi;
          for(let v=x0m;v<=xMax+1e-9;v+=xmi){ctx.strokeStyle=sc.axis;ctx.lineWidth=0.7*sf;ctx.beginPath();ctx.moveTo(toX(v),yPos);ctx.lineTo(toX(v),yPos+tDir*mtl);ctx.stroke();}
        }
        const x0 = Math.ceil((xMin-1e-9)/xi)*xi;
        ctx.fillStyle=tickNumF.color || sc.text;
        ctx.textAlign='center'; ctx.textBaseline=side==='bottom'?'top':'bottom'; ctx.font=tickFont;
        for(let v=x0;v<=xMax+1e-9;v+=xi){
          const cx=toX(v);ctx.strokeStyle=sc.axisLine;ctx.lineWidth=1*sf;ctx.beginPath();ctx.moveTo(cx,yPos);ctx.lineTo(cx,yPos+tDir*tl);ctx.stroke();
          if(cfg.showLabels){const valStr=this._tickText(v,xi,cfg);const off=(cfg.tickDir==='out'?tl:0)+4*sf;ctx.fillText(valStr,cx,side==='bottom'?yPos+off:yPos-off);}
        }
      }
      if (cfg.label) {
        ctx.save();
        ctx.font=labelFont;
        ctx.fillStyle=axLblF.color || sc.text;
        ctx.textAlign='center';ctx.textBaseline=side==='bottom'?'bottom':'top';fillTex(ctx,cfg.label,margin.left+plotW/2,side==='bottom'?H-pad:pad);ctx.restore();
      }
    };
    drawV('left',margin.left); drawV('right',margin.left+plotW);
    drawH('bottom',margin.top+plotH); drawH('top',margin.top);
  }

  /** Fonts used by the axes (tick numbers and axis titles), in pixels at the current scale. */
  _axisFonts(sc) {
    const fc = sc.fontConfig || {};
    const axLblF = fc.axisLabel || { family: 'Arial', size: sc.units === 'pt' ? 9 : 13.5, weight: 'normal', color: null };
    const tickNumF = fc.tickNumber || { family: 'Arial', size: sc.units === 'pt' ? 8 : 11.5, weight: 'normal', color: null };
    const fz = this._fpx(tickNumF.size || (sc.units === 'pt' ? 8 : 11.5));
    const lfz = this._fpx(axLblF.size || (sc.units === 'pt' ? 9 : 13.5));
    return {
      fz, lfz, tickNumF, axLblF,
      tickFont: `${tickNumF.weight || 'normal'} ${fz}px ${figureFontStack(tickNumF.family || 'Arial')}`,
      labelFont: `${axLblF.weight || 'normal'} ${lfz}px ${figureFontStack(axLblF.family || 'Arial')}`,
    };
  }

  /** Tick text: the user's decimals if set, otherwise one fixed number of decimals for the whole axis. */
  _tickText(v, interval, cfg) {
    if (cfg.decimals != null && cfg.decimals !== '') return Number(v).toFixed(Number(cfg.decimals));
    const d = Math.max(0, Math.min(4, -Math.floor(Math.log10(Math.abs(interval) || 1) + 1e-9)));
    const t = (Math.abs(v) < interval * 1e-6 ? 0 : v).toFixed(d);
    return t;
  }

  _tickValues(lo, hi, interval) {
    const out = []; if (!(interval > 0)) return out;
    for (let v = Math.ceil((lo - 1e-9) / interval) * interval, n = 0; v <= hi + 1e-9 && n < 200; v += interval, n++) out.push(v);
    return out;
  }

  /** Space around the plot box, measured from the real text so labels are never cut. */
  _autoMargins(ctx, sc, ac, sf, r) {
    const { fz, lfz, tickFont } = this._axisFonts(sc);
    const pad = 4 * sf, gap = 5 * sf, lineH = 1.2;
    ctx.save(); ctx.font = tickFont;
    const yi = Number(ac.left.majInterval) || niceInterval(r.ySpan, 5);
    const xi = Number(ac.bottom.majInterval) || niceInterval(r.xSpan, 5);
    const yW = cfg => Math.max(0, ...this._tickValues(r.yMin, r.yMax, Number(cfg.majInterval) || yi).map(v => ctx.measureText(this._tickText(v, Number(cfg.majInterval) || yi, cfg)).width));
    const xLast = cfg => { const vs = this._tickValues(r.xMin, r.xMax, Number(cfg.majInterval) || xi); return vs.length ? ctx.measureText(this._tickText(vs[vs.length - 1], Number(cfg.majInterval) || xi, cfg)).width : 0; };
    const out = cfg => (cfg.tickDir === 'out' ? (Number(cfg.tickLen) || 6) * sf : 0);
    const vSide = cfg => {
      if (!cfg?.show) return 0;
      const ticks = cfg.showTicks && cfg.showLabels ? yW(cfg) + gap : 0;
      return out(cfg) + ticks + (cfg.label ? lfz * lineH + gap : 0) + pad;
    };
    const hSide = cfg => {
      if (!cfg?.show) return 0;
      const ticks = cfg.showTicks && cfg.showLabels ? fz * lineH + gap : 0;
      return out(cfg) + ticks + (cfg.label ? lfz * lineH + gap : 0) + pad;
    };
    const names = this._axisNamesOn(sc) && ac.bottom?.show;
    const namesBottom = names ? out(ac.bottom) + this._axisLabelSpace(ctx, sc) + gap + (ac.bottom.label ? lfz * lineH + gap : 0) + pad : 0;
    const bottomLbl = ac.bottom?.show && ac.bottom.showTicks && ac.bottom.showLabels && !names;
    const leftLbl = ac.left?.show && ac.left.showTicks && ac.left.showLabels;
    const m = {
      left: Math.max(vSide(ac.left), 10 * sf),
      right: Math.max(vSide(ac.right), bottomLbl ? xLast(ac.bottom) / 2 + pad : 0, 10 * sf),
      bottom: Math.max(names ? namesBottom : hSide(ac.bottom), 10 * sf),
      top: Math.max(hSide(ac.top), leftLbl ? fz * 0.6 + pad : 0, 10 * sf),
    };
    // Title above the plot and the panel letter need room at the top
    const tt = sc.title || {}, pl = sc.panelLetter || {};
    if (tt.text && tt.pos === 'above') m.top = Math.max(m.top, this._fpx(tt.size || 9) * 1.35 + pad * 2);
    if (pl.text) m.top = Math.max(m.top, this._fpx(pl.size || 10) * 1.1 + pad * 1.5);
    // Names on the x-axis: half of the first and last name may stick out sideways
    if (names && !(Number(sc.stateLabels?.rotate) > 0)) {
      const size = this._fpx(sc.stateLabels?.size || 7), font = this._fontFn(this._labelFamily(sc));
      const vals = [...this._labels.axis.values()];
      const w = t => (t ? measureChem(ctx, chemRuns(t, { chem: sc.chemText !== false }), size, font).width : 0);
      m.right = Math.max(m.right, w(vals[vals.length - 1]) / 2 - 0 * sf);
      m.left = Math.max(m.left, w(vals[0]) / 2);
    }
    ctx.restore();
    return m;
  }

  /** Colour of a path; faded paths are drawn in grey behind the others. */
  _pathColor(sb, idx, sc) {
    const bs = sc.branchStyles?.[sb] || {};
    if (bs.faded) return bs.fadeColor || (this._sceneDark ? '#5f6876' : '#b4b4b4');
    return bs.color || PALETTE[idx % PALETTE.length];
  }

  /** Font builder for chemical text: size in px → CSS font string. */
  _fontFn(family, weight = 'normal') { const stack = figureFontStack(family || 'Arial'); return px => `${weight} ${px}px ${stack}`; }

  _labelFamily(sc) { return sc.fontConfig?.legend?.family || sc.fontConfig?.axisLabel?.family || 'Arial'; }

  /** Pixels needed above the highest and below the lowest level (state names, title, potential text). */
  _labelRoom(sc, sf) {
    const sl = sc.stateLabels || {}, tt = sc.title || {};
    let top = 0, bottom = 0;
    if (this._labels?.points?.size && ['points', 'both'].includes(sl.mode)) {
      const h = this._fpx(sl.size || 7) * 1.45 + (sc.pointSize || 7) * sf + 4 * sf;
      top += h; bottom += h;
    }
    if (tt.text && tt.pos !== 'above') top += this._fpx(tt.size || 9) * 1.5 + 5 * sf;
    if (this._analysis?.potentialText) top += this._fpx(8) * 1.4;
    return { top, bottom };
  }

  _axisNamesOn(sc) { return !!(this._labels?.axis?.size && ['axis', 'both'].includes(sc.stateLabels?.mode)); }

  /** Space the x-axis state names need below the axis line (px). */
  _axisLabelSpace(ctx, sc) {
    const sl = sc.stateLabels || {}, axis = this._labels?.axis;
    if (!axis?.size || !['axis', 'both'].includes(sl.mode)) return 0;
    const size = this._fpx(sl.size || 7), font = this._fontFn(this._labelFamily(sc));
    const a = (Number(sl.rotate) || 0) * Math.PI / 180;
    let h = 0;
    for (const t of axis.values()) {
      const m = measureChem(ctx, chemRuns(t, { chem: sc.chemText !== false }), size, font);
      const th = m.ascent + m.descent;
      h = Math.max(h, a ? m.width * Math.sin(a) + th * Math.cos(a) : th);
    }
    return h;
  }

  _drawStripes(ctx, sc, margin, plotW, plotH, uniq, toX, dark) {
    ctx.save();
    ctx.beginPath(); ctx.rect(margin.left, margin.top, plotW, plotH); ctx.clip();
    if (sc.plotBg) { ctx.fillStyle = sc.plotBg; ctx.fillRect(margin.left, margin.top, plotW, plotH); }
    const st = sc.stripes;
    if (st?.on && uniq.length >= 2) {
      const step = Math.min(...uniq.slice(1).map((u, i) => toX(u) - toX(uniq[i])));
      const bw = step * Math.min(1, Math.max(0.1, Number(st.width) || 1));
      const colA = st.color || (dark ? 'rgba(255,255,255,0.045)' : '#eef1f5'), colB = st.color2 || null;
      uniq.forEach((u, i) => {
        // A single band can have its own colour or fill, or be hidden
        const own = st.bands?.[u] || {};
        if (own.hidden) return;
        const col = own.color || (i % 2 === 0 ? colA : colB);
        const look = own.fill || own.dir || own.reach ? { ...st, ...(own.fill ? { fill: own.fill } : {}), ...(own.dir ? { dir: own.dir } : {}), ...(own.reach ? { reach: own.reach } : {}) } : st;
        if (col) this._band(ctx, toX(u) - bw / 2, margin.top, bw, plotH, col, look);
      });
    }
    ctx.restore();
  }

  /**
   * One band, solid or fading linearly to nothing at `reach` % of its height. The fade is built from layers that all
   * start at the strong edge, with opacities solved so the stack composites to the linear ramp. No two layers share an
   * inner edge, so there are no seams, and it looks the same on screen, in PNG, SVG and PDF.
   */
  _band(ctx, x, y, w, h, color, st) { fillBand(ctx, x, y, w, h, color, st); }


  /**
   * State names beside each level: above, below, or automatic (below in a valley, above otherwise).
   * Main-path names are placed first; a name that would cover a level or another name moves to the other side.
   */
  _drawPointLabels(ctx, sc, grouped, sbs, toX, toY, sf, dark) {
    const sl = sc.stateLabels || {}, pts = this._labels?.points;
    if (!pts?.size || !['points', 'both'].includes(sl.mode)) return;
    const size = this._fpx(sl.size || 7), font = this._fontFn(this._labelFamily(sc)), chem = sc.chemText !== false;
    const main = this._labels.main, barHalf = this._layout?.barHalf || 6 * sf;
    const halo = this._transparentBg ? null : { color: dark ? '#060810' : '#ffffff', width: 2.4 * sf };
    const markOf = sb => (sc.branchStyles?.[sb]?.pointSize ?? sc.pointSize) * sf;
    // Every level is an obstacle
    const levels = [];
    sbs.forEach(sb => (grouped.get(sb) || []).forEach(pt => {
      const x = toX(pt.branch), y = toY(pt.energy), r = Math.max(markOf(sb), 2 * sf);
      levels.push({ key: `${sb}|${pt.branch}`, x0: x - Math.max(barHalf, r), x1: x + Math.max(barHalf, r), y0: y - r, y1: y + r });
    }));
    const placed = [...(this._pictureBoxes || []), ...(this._arrowBoxes || [])];
    const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    const order = [...sbs].sort((a, b) => (b === main) - (a === main) || !!sc.branchStyles?.[a]?.faded - !!sc.branchStyles?.[b]?.faded);
    order.forEach(sb => {
      if (sl.mainOnly && main && sb !== main) return;
      const list = grouped.get(sb) || [], faded = sc.branchStyles?.[sb]?.faded;
      list.forEach((pt, i) => {
        const key = `${sb}|${pt.branch}`, text = pts.get(key); if (!text) return;
        const prev = list[i - 1], next = list[i + 1];
        let prefer = sl.place || 'auto';
        const auto = prefer === 'auto';
        if (auto) {
          const notLower = n => !n || n.energy >= pt.energy - 1e-9;
          prefer = notLower(prev) && notLower(next) && (prev || next) ? 'below' : 'above';
        }
        const m = measureChem(ctx, chemRuns(text, { chem }), size, font);
        const gap = Math.max(markOf(sb), 3 * sf) + 2.5 * sf;
        const x = toX(pt.branch), y = toY(pt.energy);
        const boxFor = place => {
          const h = m.ascent + m.descent;
          const y0 = place === 'below' ? y + gap : y - gap - h;
          return { x0: x - m.width / 2, x1: x + m.width / 2, y0, y1: y0 + h };
        };
        const cost = box => levels.reduce((c, l) => c + (l.key === key ? 0 : overlap(box, l)), 0) + placed.reduce((c, b) => c + overlap(box, b), 0);
        let place = prefer;
        if (auto) {
          const other = prefer === 'below' ? 'above' : 'below';
          if (cost(boxFor(prefer)) > 0 && cost(boxFor(other)) < cost(boxFor(prefer))) place = other;
        }
        placed.push(boxFor(place));
        this._tx(ctx, `pt:${key}`, text, x, y + (place === 'below' ? gap : -gap), { kind: 'State name', size, family: this._labelFamily(sc), color: sl.color || (faded ? this._pathColor(sb, 0, sc) : sc.text), align: 'center', baseline: place === 'below' ? 'top' : 'bottom', chem, halo });
      });
    });
  }

  /** Arrows between states (e.g. to an off-path product), with an optional label at the middle. */
  _drawArrows(ctx, sc, grouped, toX, toY, sf, dark) {
    this._arrowBoxes = [];
    if (!this._arrows?.length) return;
    const find = key => { const [sb, b] = String(key).split('|'); const pt = (grouped.get(sb) || []).find(p => String(p.branch) === b); return pt ? { sb, x: toX(pt.branch), y: toY(pt.energy) } : null; };
    const size = this._fpx(sc.stateLabels?.size || 7), font = this._fontFn(this._labelFamily(sc)), chem = sc.chemText !== false;
    for (const a of this._arrows) {
      const p = find(a.from), q = find(a.to); if (!p || !q || (p.x === q.x && p.y === q.y)) continue;
      const len = Math.hypot(q.x - p.x, q.y - p.y), ux = (q.x - p.x) / len, uy = (q.y - p.y) / len;
      const nx = -uy, ny = ux, bend = (Number(a.curve) || 0) * len * 0.5;
      const cx = (p.x + q.x) / 2 + nx * bend, cy = (p.y + q.y) / 2 + ny * bend;
      // Start and end a little away from the levels
      const gapOf = sb => ((sc.branchStyles?.[sb]?.pointSize ?? sc.pointSize) + 3) * sf;
      const dir = (fx, fy, tx, ty) => { const l = Math.hypot(tx - fx, ty - fy) || 1; return [(tx - fx) / l, (ty - fy) / l]; };
      const [sx, sy] = dir(p.x, p.y, cx, cy), [ex, ey] = dir(q.x, q.y, cx, cy);
      const x0 = p.x + sx * gapOf(p.sb), y0 = p.y + sy * gapOf(p.sb), x1 = q.x + ex * gapOf(q.sb), y1 = q.y + ey * gapOf(q.sb);
      const col = a.color || (dark ? '#c8d6e5' : '#444444'), lw = Math.max(0.8, (sc.lineWidth || 2) * 0.6) * sf, head = Math.max(4.5 * sf, lw * 4);
      ctx.save();
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = lw; ctx.lineCap = 'round';
      ctx.setLineDash(a.dashed ? [lw * 3, lw * 2.2] : []);
      // Stop the line at the base of the arrowhead
      const tx = -ex, ty = -ey; // direction of travel at the end
      ctx.beginPath(); ctx.moveTo(x0, y0);
      if (bend) ctx.quadraticCurveTo(cx, cy, x1 - tx * head * 0.8, y1 - ty * head * 0.8); else ctx.lineTo(x1 - tx * head * 0.8, y1 - ty * head * 0.8);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - tx * head - ty * head * 0.45, y1 - ty * head + tx * head * 0.45);
      ctx.lineTo(x1 - tx * head + ty * head * 0.45, y1 - ty * head - tx * head * 0.45);
      ctx.closePath(); ctx.fill();
      if (a.text) {
        // Middle of the curve, nudged to its outer side
        const mx = 0.25 * x0 + 0.5 * cx + 0.25 * x1, my = 0.25 * y0 + 0.5 * cy + 0.25 * y1;
        const side = bend ? Math.sign(bend) : 1, off = size * 0.9;
        const lx = mx + nx * off * side, ly = my + ny * off * side;
        this._tx(ctx, `arrow:${a.id}`, a.text, lx, ly, { kind: 'Arrow label', size, family: this._labelFamily(sc), color: col, align: 'center', baseline: 'middle', chem, halo: this._transparentBg ? null : { color: dark ? '#060810' : '#ffffff', width: 2.4 * sf } });
        const m = measureChem(ctx, chemRuns(a.text, { chem }), size, font);
        this._arrowBoxes.push({ x0: lx - m.width / 2, x1: lx + m.width / 2, y0: ly - m.ascent, y1: ly + m.descent });
      }
      ctx.restore();
    }
  }

  /** Structure pictures next to their states. Automatic placement stays inside the plot box. */
  _drawPictures(ctx, sc, grouped, toX, toY, sf, margin, plotW, plotH, W, H, isExport) {
    this._pictureBoxes = [];
    if (!this._pictures?.length) return;
    const pxPerMm = this._pxPerPt * 72 / 25.4;
    // Levels are obstacles for automatic placement
    const barHalf = this._layout?.barHalf || 6 * sf, levels = [];
    for (const [sb, list] of grouped) list.forEach(pt => {
      const x = toX(pt.branch), y = toY(pt.energy), r = Math.max((sc.branchStyles?.[sb]?.pointSize ?? sc.pointSize) * sf, 2 * sf);
      levels.push({ key: `${sb}|${pt.branch}`, x0: x - Math.max(barHalf, r), x1: x + Math.max(barHalf, r), y0: y - r, y1: y + r });
    });
    const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    for (const pic of this._pictures) {
      const [sb, b] = String(pic.key).split('|'), list = grouped.get(sb) || [];
      const i = list.findIndex(pt => String(pt.branch) === b); if (i < 0) continue;
      const pt = list[i], prev = list[i - 1], next = list[i + 1];
      const iw = pic.img.naturalWidth || pic.img.width, ih = pic.img.naturalHeight || pic.img.height;
      const w = Math.max(4, (Number(pic.widthMm) || 12) * pxPerMm), h = w * ih / iw;
      const mk = (sc.branchStyles?.[sb]?.pointSize ?? sc.pointSize) * sf, gap = mk + 3 * sf;
      const cx = toX(pt.branch), cy = toY(pt.energy), key = `${sb}|${pt.branch}`;
      const moved = Number(pic.dx) || Number(pic.dy);
      // Without a manual offset keep the picture inside the plot box; dragged pictures may go anywhere in the figure
      const box = moved ? { l: 0, t: 0, r: W, b: H } : { l: margin.left, t: margin.top, r: margin.left + plotW, b: margin.top + plotH };
      const at = place => {
        let x0 = cx - w / 2 + (Number(pic.dx) || 0) * pxPerMm, y0 = (place === 'below' ? cy + gap : cy - gap - h) + (Number(pic.dy) || 0) * pxPerMm;
        x0 = Math.min(Math.max(box.l, x0), box.r - w); y0 = Math.min(Math.max(box.t, y0), box.b - h);
        return { x0, y0, x1: x0 + w, y1: y0 + h };
      };
      let place = pic.place || 'auto';
      if (place === 'auto') {
        // Prefer below in a valley and above otherwise, unless the other side covers fewer levels and pictures
        const notLower = n => !n || n.energy >= pt.energy - 1e-9;
        const prefer = notLower(prev) && notLower(next) && (prev || next) ? 'below' : 'above', other = prefer === 'below' ? 'above' : 'below';
        const cost = b => levels.reduce((c, l) => c + (l.key === key ? 0 : overlap(b, l)), 0) + this._pictureBoxes.reduce((c, p) => c + overlap(b, p), 0) + overlap(b, { x0: cx - barHalf, x1: cx + barHalf, y0: cy - mk, y1: cy + mk });
        place = cost(at(other)) < cost(at(prefer)) ? other : prefer;
      }
      const { x0, y0 } = at(place);
      ctx.save();
      ctx.drawImage(pic.img, x0, y0, w, h);
      if (pic.frame) { ctx.strokeStyle = sc.axisLine; ctx.lineWidth = 0.8 * sf; ctx.setLineDash([]); ctx.strokeRect(x0, y0, w, h); }
      const selected = !isExport && this._selectedPicture === pic.id;
      if (selected) {
        ctx.strokeStyle = '#1e88e5'; ctx.lineWidth = 1.2 * sf; ctx.setLineDash([4 * sf, 3 * sf]); ctx.strokeRect(x0 - 2 * sf, y0 - 2 * sf, w + 4 * sf, h + 4 * sf);
        // Corner handles for resizing (screen only)
        ctx.setLineDash([]); ctx.fillStyle = '#ffffff'; ctx.lineWidth = 1.2 * sf;
        const hs = PICTURE_HANDLE;
        for (const [hx, hy] of [[x0, y0], [x0 + w, y0], [x0, y0 + h], [x0 + w, y0 + h]]) { ctx.fillRect(hx - hs, hy - hs, 2 * hs, 2 * hs); ctx.strokeRect(hx - hs, hy - hs, 2 * hs, 2 * hs); }
      }
      ctx.restore();
      // Everything needed to turn a drag back into width and offset (see the page's picture resizing)
      this._pictureBoxes.push({ id: pic.id, x0, y0, x1: x0 + w, y1: y0 + h, pxPerMm, cx, cy, gap, place, aspect: ih / iw, selected });
    }
  }

  /** Title (inside a corner or above the plot) and the panel letter in the top-left corner. */
  _drawTitles(ctx, sc, W, margin, plotW, sf) {
    const pad = 4 * sf;
    const pl = sc.panelLetter || {}, tt = sc.title || {};
    const family = sc.fontConfig?.axisLabel?.family || 'Arial';
    if (pl.text) this._tx(ctx, 'letter', pl.text, pad, pad, { kind: 'Panel letter', size: this._fpx(pl.size || 10), family, bold: pl.bold !== false, color: sc.text, align: 'left', baseline: 'top', chem: false });
    if (tt.text) {
      const opts = { kind: 'Title', size: this._fpx(tt.size || 9), family, bold: tt.bold !== false, color: sc.text, baseline: 'top', chem: sc.chemText !== false };
      if (tt.pos === 'above') this._tx(ctx, 'title', tt.text, margin.left + plotW / 2, pad, { ...opts, align: 'center' });
      else if (tt.pos === 'inside-tr') this._tx(ctx, 'title', tt.text, margin.left + plotW - 6 * sf, margin.top + 5 * sf, { ...opts, align: 'right' });
      else this._tx(ctx, 'title', tt.text, margin.left + 6 * sf, margin.top + 5 * sf, { ...opts, align: 'left' });
    }
  }

  _drawPoint(ctx, x, y, shape, size, color, border, bg) {
    ctx.save(); ctx.fillStyle=color; ctx.strokeStyle=bg; ctx.lineWidth=border; ctx.setLineDash([]); ctx.beginPath();
    if      (shape==='square')   { ctx.rect(x-size,y-size,size*2,size*2); }
    else if (shape==='triangle') { ctx.moveTo(x,y-size*1.15);ctx.lineTo(x+size,y+size*0.7);ctx.lineTo(x-size,y+size*0.7);ctx.closePath(); }
    else if (shape==='diamond')  { ctx.moveTo(x,y-size*1.2);ctx.lineTo(x+size*0.85,y);ctx.lineTo(x,y+size*1.2);ctx.lineTo(x-size*0.85,y);ctx.closePath(); }
    else if (shape==='pill')     { const w = size * PILL_HALF_W, h = size * PILL_HALF_H; ctx.roundRect(x - w, y - h, 2 * w, 2 * h, h); }
    else                         { ctx.arc(x,y,size,0,Math.PI*2); }
    ctx.fill(); if (border>0) ctx.stroke(); ctx.restore();
  }

  _drawLegend(ctx, W, H, margin, sbs, sf, sc, dark) {
    const fc = sc.fontConfig || {
      legend: { family: 'JetBrains Mono', size: 10.5, weight: 'normal', color: null },
      legendPos: 'top-right',
      legendX: null,
      legendY: null,
    };
    const legF = fc.legend || { family: 'JetBrains Mono', size: 10.5, weight: 'normal', color: null };
    const fz = this._fpx(legF.size || (sc.units === 'pt' ? 7.5 : 10.5));
    const lh = fz * 1.9, padX = 10 * sf, padY = 7 * sf, pw = 24 * sf;

    const legWeight = legF.weight || 'normal';
    const legFamily = legF.family || 'JetBrains Mono';
    ctx.font = `${legWeight} ${fz}px ${figureFontStack(legFamily)}`;

    const chem = sc.chemText !== false, lfont = this._fontFn(legFamily, legWeight);
    const legendSbs = sbs.filter(s => !sc.branchStyles?.[s]?.hideLegend);
    if (!legendSbs.length) return;
    sbs = legendSbs;
    const maxLW = Math.max(...sbs.map(s => measureChem(ctx, chemRuns(sc.legendLabels[s] || s, { chem }), fz, lfont).width));
    const boxW = maxLW + pw + padX * 2 + 7 * sf, boxH = sbs.length * lh + padY * 2;

    const plotW = W - margin.left - margin.right;
    const plotH = H - margin.top - margin.bottom;

    let bx = margin.left + plotW - boxW - 12 * sf;
    let by = margin.top + 12 * sf;

    const pos = fc.legendPos || 'top-right';
    if (pos === 'top-left') {
      bx = margin.left + 12 * sf;
      by = margin.top + 12 * sf;
    } else if (pos === 'bottom-right') {
      bx = margin.left + plotW - boxW - 12 * sf;
      by = margin.top + plotH - boxH - 12 * sf;
    } else if (pos === 'bottom-left') {
      bx = margin.left + 12 * sf;
      by = margin.top + plotH - boxH - 12 * sf;
    } else if (pos === 'custom') {
      bx = margin.left + (fc.legendX ?? 0.8) * plotW;
      by = margin.top + (fc.legendY ?? 0.1) * plotH;
    }

    // Save legend bounding box
    this._legendBox = { x: bx, y: by, w: boxW, h: boxH };

    ctx.save();
    ctx.fillStyle = dark ? 'rgba(10,13,20,0.85)' : 'rgba(255,255,255,0.92)';
    ctx.strokeStyle = dark ? '#1e2d45' : '#cccccc';
    ctx.lineWidth = 1;
    this._roundRect(ctx, bx, by, boxW, boxH, 5 * sf);
    ctx.fill();
    ctx.stroke();

    ctx.font = `${legWeight} ${fz}px ${figureFontStack(legFamily)}`;
    ctx.textBaseline = 'middle';
    const allSbs = [...this._legendAll];
    sbs.forEach((sb, i) => {
      const col = this._pathColor(sb, allSbs.indexOf(sb), sc);
      const label = sc.legendLabels[sb] || sb;
      const iy = by + padY + i * lh + lh / 2;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.5 * sf;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(bx + padX, iy);
      ctx.lineTo(bx + padX + pw, iy);
      ctx.stroke();
      this._drawPoint(ctx, bx + padX + pw / 2, iy, sc.pointShape, 4 * sf, col, 1 * sf, dark ? '#060810' : '#fff');
      
      ctx.fillStyle = legF.color || sc.text;
      ctx.textAlign = 'left';
      drawChem(ctx, label, bx + padX + pw + 7 * sf, iy, { sizePx: fz, font: lfont, baseline: 'middle', chem });
    });
    ctx.restore();
  }

  /** Added texts: top-left at their place in the plot (fractions of the plot box), drawn like every other text. */
  _drawAnnotations(ctx, W, H, margin, plotW, plotH) {
    const sc = this.styleConfig || {};
    for (const ann of this._annotations) {
      if (!ann?.text) continue;
      this._tx(ctx, `ann:${ann.id}`, ann.text, margin.left + ann.x * plotW, margin.top + ann.y * plotH, {
        kind: 'Added text', size: this._fpx(sc.units === 'pt' ? 9 : 13), family: sc.fontConfig?.axisLabel?.family || 'Arial', color: sc.text, align: 'left', baseline: 'top', chem: false,
        edit: { size: ann.fontSize, family: ann.fontFamily, bold: ann.fontWeight === 'bold' ? true : undefined, italic: ann.fontStyle === 'italic', color: ann.color, angle: ann.angle },
      });
    }
  }

  _drawDGLabels(ctx, an, hlSet, hlKey, sf, sc) {
    const energy = new Map(this.rows.map(r => [`${r.subBranch}|${r.branch}`, r.energy]));
    const d = an.dg, fam = figureFontStack(sc.fontConfig?.axisLabel?.family || 'Arial');
    const fs = this._fpx(Number(d.size) || 8);
    const sbs = [...new Set(this.rows.map(r => r.subBranch))].sort();
    const placed = [...(this._pictureBoxes || [])];
    const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    // Highlighted steps first, so they get the best place
    const segs = [...this._segTargets].sort((a, b) => hlSet.has(hlKey(b)) - hlSet.has(hlKey(a)));
    segs.forEach(seg => {
      const isHl = hlSet.has(hlKey(seg));
      if (d.mode === 'pds' && !isHl) return;
      const g1 = energy.get(`${seg.fromSb}|${seg.from}`), g2 = energy.get(`${seg.toSb}|${seg.to}`);
      if (g1 == null || g2 == null) return;
      const v = seg.to >= seg.from ? g2 - g1 : g1 - g2;
      const dec = Number.isFinite(Number(d.decimals)) ? Number(d.decimals) : 2;
      const shown = Math.abs(v) < 0.5 * 10 ** -dec ? 0 : v;
      const text = `${d.sign !== false && shown > 0 ? '+' : ''}${shown.toFixed(dec).replace('-', '−')} eV`;
      const hlCol = this._multiHl ? this._pathColor(seg.fromSb, sbs.indexOf(seg.fromSb), sc) : (an.highlightColor || '#1e88e5');
      const col = isHl && an.highlightOn ? hlCol : (d.color || sc.text);
      const mx = (seg.x1 + seg.x2) / 2, my = (seg.y1 + seg.y2) / 2;
      ctx.save(); ctx.font = `${isHl && an.highlightOn ? 700 : 600} ${fs}px ${fam}`;
      let ang = 0;
      if (d.place === 'along') {
        ang = Math.atan2(seg.y2 - seg.y1, seg.x2 - seg.x1);
        if (ang > Math.PI / 2) ang -= Math.PI; else if (ang < -Math.PI / 2) ang += Math.PI;
      }
      // Try above the line, below it, then further out, until the label is clear of the others
      const w = ctx.measureText(text).width, h = fs, c = Math.abs(Math.cos(ang)), s = Math.abs(Math.sin(ang));
      const boxAt = off => { const cx = mx + Math.sin(ang) * (off + h / 2), cy = my - Math.cos(ang) * (off + h / 2); const hw = c * w / 2 + s * h / 2, hh = s * w / 2 + c * h / 2; return { x0: cx - hw, x1: cx + hw, y0: cy - hh, y1: cy + hh }; };
      const gap = 4 * sf, tries = [gap, -(gap + h), gap + h * 1.05, -(gap + h * 2.05), gap + h * 2.1];
      let off = tries[0], best = Infinity;
      for (const t of tries) { const cost = placed.reduce((sum, b) => sum + overlap(boxAt(t), b), 0); if (cost < best - 1e-6) { best = cost; off = t; } if (!cost) break; }
      placed.push(boxAt(off));
      ctx.restore();
      this._tx(ctx, `dg:${seg.fromSb}|${seg.from}>${seg.toSb}|${seg.to}`, text, mx, my, {
        kind: 'ΔG label', size: fs, family: sc.fontConfig?.axisLabel?.family || 'Arial', weight: isHl && an.highlightOn ? '700' : '600', color: col,
        align: 'center', baseline: 'bottom', chem: false, angle: -ang * 180 / Math.PI, pivot: 'anchor', local: [0, -off],
        halo: this._transparentBg ? null : { color: sc.bg, width: 3 * sf },
      });
    });
  }


  _roundRect(ctx,x,y,w,h,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.arcTo(x+w,y,x+w,y+r,r);ctx.lineTo(x+w,y+h-r);ctx.arcTo(x+w,y+h,x+w-r,y+h,r);ctx.lineTo(x+r,y+h);ctx.arcTo(x,y+h,x,y+h-r,r);ctx.lineTo(x,y+r);ctx.arcTo(x,y,x+r,y,r);ctx.closePath();}

  _fmtNum(n){const a=Math.abs(n);if(!a)return'0';if(a>=100)return n.toFixed(0);if(a>=10)return n.toFixed(1);if(a>=1)return n.toFixed(2);return n.toPrecision(3);}

  // ── Hit testing ────────────────────────────────────────────────────────────
  getHoverInfo(mx,my){
    const T=20; let best=null,bd=Infinity;
    for(const t of this._hitTargets){const d=Math.hypot(mx-t.cx,my-t.cy);if(d<T&&d<bd){best=t;bd=d;}}
    return best;
  }

  getHoverSegment(mx,my){
    const T=11; let best=null,bd=Infinity;
    for(const s of this._segTargets){const d=_distToSeg(mx,my,s.x1,s.y1,s.x2,s.y2);if(d<T&&d<bd){best=s;bd=d;}}
    return best;
  }

  getHoverEndpoint(mx,my){
    const R=15;
    for(const s of this._segTargets){
      if(Math.hypot(mx-s.ep1cx,my-s.ep1cy)<R)return{...s,side:'from'};
      if(Math.hypot(mx-s.ep2cx,my-s.ep2cy)<R)return{...s,side:'to'};
    }
    return null;
  }

  getHoverStickEndpoint(mx,my){
    const R=12;
    let best=null, bd=Infinity;
    for(const s of this._socketTargets){
      const d=Math.hypot(mx-s.cx,my-s.cy);
      if(d<R&&d<bd){best=s;bd=d;}
    }
    return best;
  }

  getHoverLegend(mx, my) {
    if (!this.styleConfig.showLegend || !this._legendBox) return false;
    const b = this._legendBox;
    return mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h;
  }

  getNearestHitTarget(mx,my){
    const M=50; let best=null,bd=M;
    for(const s of this._socketTargets){
      const d=Math.hypot(mx-s.cx,my-s.cy);
      if(d<bd){bd=d;best=s;}
    }
    return best;
  }
}

function _distToSeg(px,py,x1,y1,x2,y2){const dx=x2-x1,dy=y2-y1,l=dx*dx+dy*dy;if(!l)return Math.hypot(px-x1,py-y1);const t=Math.max(0,Math.min(1,((px-x1)*dx+(py-y1)*dy)/l));return Math.hypot(px-(x1+t*dx),py-(y1+t*dy));}
