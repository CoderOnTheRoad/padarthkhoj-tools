import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { computePixelDims } from '../../src/lib/freeEnergyExport.js';
import { PlotEngine, computeGhosts, connToKey, defaultAxisConfig, defaultStyleConfig, migrateAxisConfig, normConn, parseSegKey } from '../../src/lib/freeEnergyPlot.js';
import { getSubBranches, getUniqueBranches, getYRange, groupRows, niceInterval, parseCSV } from '../../src/lib/freeEnergyParser.js';
import { FreeEnergyPlotterPage } from '../../src/pages/FreeEnergyPlotter.js';
import { VectorContext } from '../../src/lib/vectorCanvas.js';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),rules=[],cases=[];
const check=(scope,rule,passed,detail)=>rules.push({scope,rule,status:passed?'pass':'fail',detail});
const fixtures=[
  {id:'single-comma',delimiter:'comma',text:'step,path,energy\n1,main,0.000\n2,main,-0.420\n3,main,0.180\n4,main,-0.760',expectedRows:4,branches:1,steps:4,min:-0.76,max:0.18},
  {id:'branched-tab',delimiter:'tab',text:'branch\tsub-branch\tenergy\n1\tmain\t0\n2\tmain\t0.25\n2\tpath-B\t0.42\n3\tmain\t-0.15\n3\tpath-B\t-0.38\n4\tmain\t-0.64',expectedRows:6,branches:2,steps:4,min:-0.64,max:0.42},
  {id:'split-merge-semicolon',delimiter:'semicolon',text:'# split then merge\n1;A;0\n2;A;0.3\n2;B;0.5\n2;C;0.1\n3;A;-0.2\n3;B;-0.4\n3;C;-0.1\n4;A;-0.7',expectedRows:8,branches:3,steps:4,min:-0.7,max:0.5},
  {id:'unordered-whitespace',delimiter:'whitespace',text:'branch path energy\n3 route 0.8\n1 route -1.2\n2 route 0.0\n# ignored\nbad row here',expectedRows:3,branches:1,steps:3,min:-1.2,max:0.8},
];
const makeContext=()=>{const counts={};const target={measureText:text=>({width:String(text).length*7}),createLinearGradient:()=>({addColorStop(){}}),createPattern:()=>null};return{counts,ctx:new Proxy(target,{get(object,key){if(key in object)return object[key];if(typeof key==='symbol')return object[key];return(...args)=>{counts[key]=(counts[key]||0)+1;return args.length?undefined:undefined;};},set(object,key,value){object[key]=value;return true;}})}};

for(const fixture of fixtures){
  const started=performance.now(),rows=parseCSV(fixture.text),grouped=groupRows(rows),subBranches=getSubBranches(rows),unique=getUniqueBranches(rows),range=getYRange(rows),energies=rows.map(row=>row.energy);
  check(fixture.id,'row count',rows.length===fixture.expectedRows,`${rows.length} rows`);
  check(fixture.id,'branch count',subBranches.length===fixture.branches,subBranches.join(', '));
  check(fixture.id,'unique reaction steps',unique.length===fixture.steps,unique.join(', '));
  check(fixture.id,'energy preservation',Math.min(...energies)===fixture.min&&Math.max(...energies)===fixture.max,`${Math.min(...energies)} to ${Math.max(...energies)} eV`);
  check(fixture.id,'within-branch ordering',[...grouped.values()].every(points=>points.every((point,index)=>index===0||points[index-1].branch<=point.branch)),'all grouped steps sorted');
  check(fixture.id,'padded Y range',range.min<fixture.min&&range.max>fixture.max,`${range.min} to ${range.max} eV`);
  check(fixture.id,'finite tick interval',Number.isFinite(niceInterval(range.max-range.min,6))&&niceInterval(range.max-range.min,6)>0,`${niceInterval(range.max-range.min,6)} eV`);
  const engine=new PlotEngine({getContext:()=>({}),clientWidth:900,clientHeight:600,width:900,height:600});engine.setData(rows);engine.styleConfig.mainBranch=subBranches.includes('main')?'main':subBranches[0];
  const connections=engine.initConnectionsFromData(),keys=connections.map(connToKey);
  check(fixture.id,'unique automatic connections',new Set(keys).size===keys.length,`${connections.length} connections`);
  check(fixture.id,'valid connection endpoints',connections.every(connection=>rows.some(row=>row.subBranch===connection.fromSb&&row.branch===connection.from)&&rows.some(row=>row.subBranch===connection.toSb&&row.branch===connection.to)),keys.join('; '));
  check(fixture.id,'connection key round trip',connections.every(connection=>connToKey(parseSegKey(connToKey(connection)))===connToKey(connection)),'all canonical keys restored');
  const ghosts=computeGhosts(rows,engine.styleConfig.mainBranch);
  check(fixture.id,'continuity endpoints valid',ghosts.every(ghost=>rows.some(row=>row.subBranch===engine.styleConfig.mainBranch&&row.branch===ghost.from.branch)&&rows.some(row=>row.subBranch===ghost.subBranch&&row.branch===ghost.to.branch)||rows.some(row=>row.subBranch===ghost.subBranch&&row.branch===ghost.from.branch)&&rows.some(row=>row.subBranch===engine.styleConfig.mainBranch&&row.branch===ghost.to.branch)),`${ghosts.length} ghost connectors`);
  for(const dark of [false,true]){const fake=makeContext();let error='';try{engine._scene(fake.ctx,1200,800,dark,true);}catch(caught){error=caught.message;}check(fixture.id,`${dark?'dark':'light'} render`,!error&&fake.counts.fillRect>0&&fake.counts.stroke>0,error||`${Object.values(fake.counts).reduce((sum,value)=>sum+value,0)} drawing operations`);}
  cases.push({case:fixture.id,delimiter:fixture.delimiter,rows:rows.length,sub_branches:subBranches.length,unique_steps:unique.length,connections:connections.length,continuity_connectors:ghosts.length,energy_min_eV:Math.min(...energies),energy_max_eV:Math.max(...energies),y_min_eV:range.min,y_max_eV:range.max,parse_and_analyse_ms:performance.now()-started});
}

const normalized=normConn({sb:'A',from:1,to:2});check('connection utilities','legacy normalization',normalized.fromSb==='A'&&normalized.toSb==='A'&&normalized.fromEdge==='right'&&normalized.toEdge==='left',connToKey(normalized));
const legacy=parseSegKey('A|1|B|2');check('connection utilities','legacy key migration',legacy.fromSb==='A'&&legacy.toSb==='B'&&legacy.fromEdge==='right'&&legacy.toEdge==='left',connToKey(legacy));
const oldAxis={x:{position:'top',showAxis:true,label:'Coordinate',min:-1,max:5,auto:false},y:{position:'right',showAxis:true,label:'ΔG (eV)',min:-2,max:2,auto:false}};
const migrated=migrateAxisConfig(oldAxis);check('axis','legacy configuration migration',migrated.top.show&&migrated.top.label==='Coordinate'&&migrated.right.show&&migrated.right.label==='ΔG (eV)','top X and right Y preserved');
check('axis','four-sided defaults',Object.keys(defaultAxisConfig()).join(',')==='bottom,top,left,right','bottom, top, left, right');
const inch=computePixelDims({unitMode:'inch',widthIn:6,heightIn:4,dpi:300}),pixels=computePixelDims({unitMode:'px',widthPx:1920,heightPx:1080,dpi:600});
check('export','inch-to-pixel conversion',inch.w===1800&&inch.h===1200,`${inch.w} × ${inch.h}`);check('export','pixel mode is DPI independent',pixels.w===1920&&pixels.h===1080,`${pixels.w} × ${pixels.h}`);

const sourceRows=parseCSV(fixtures[1].text),targetRows=parseCSV('1\tmain\t0\n2\tmain\t-0.2\n2\tpath-B\t0.1\n3\tmain\t-0.5');
const sourceState={rows:sourceRows,styleConfig:defaultStyleConfig(),axisConfig:defaultAxisConfig(),annotations:[{text:'U = 0 V',x:.2,y:.3,fontFamily:'Arial',fontSize:16,fontWeight:'bold',fontStyle:'normal',color:'#123456'}]};
sourceState.styleConfig.lineWidth=4;sourceState.styleConfig.barWidth=.5;sourceState.styleConfig.showSticks=false;sourceState.styleConfig.pointShape='square';sourceState.styleConfig.branchStyles={main:{color:'#112233',lineType:'solid'},'path-B':{color:'#cc5500'}};sourceState.styleConfig.legendLabels={main:'Preferred route','path-B':'Alternative'};sourceState.styleConfig.fontConfig.legendPos='bottom-left';sourceState.axisConfig.left.decimals=3;
const targetState={rows:targetRows,styleConfig:defaultStyleConfig(),axisConfig:defaultAxisConfig(),annotations:[]};targetState.axisConfig.left.label='Target ΔG';
const page=Object.create(FreeEnergyPlotterPage.prototype);page._state=sourceState;page._plotTabs=[{name:'source',state:sourceState},{name:'target',state:targetState}];page._refreshPlot=()=>{};
const oldAlert=globalThis.alert;globalThis.alert=()=>{};page._applyStyleTemplate(['axis','style','color','legend','typography','annotations'],[1]);if(oldAlert===undefined)delete globalThis.alert;else globalThis.alert=oldAlert;
check('style template','global plot style copied',targetState.styleConfig.lineWidth===4&&targetState.styleConfig.barWidth===.5&&targetState.styleConfig.pointShape==='square','line, bar and point styles');
check('style template','energy-stick switch copied',targetState.styleConfig.showSticks===false,'sticks hidden in the target too');
check('style template','matching branch colors copied',targetState.styleConfig.branchStyles.main.color==='#112233'&&targetState.styleConfig.branchStyles['path-B'].color==='#cc5500','main and path-B');
check('style template','legend labels and position copied',targetState.styleConfig.legendLabels.main==='Preferred route'&&targetState.styleConfig.fontConfig.legendPos==='bottom-left','custom labels; bottom-left');
check('style template','target axis label preserved',targetState.axisConfig.left.label==='Target ΔG'&&targetState.axisConfig.left.decimals===3,'Target ΔG; 3 decimals');
check('style template','annotation copied independently',targetState.annotations.length===1&&targetState.annotations[0]!==sourceState.annotations[0]&&targetState.annotations[0].text==='U = 0 V','deep copy');

// ── Energy sticks and the rounded-bar symbol (geometry read back from the recorded drawing commands) ──
{
  const stickRows = parseCSV(fixtures[1].text);
  const drawWith = cfg => {
    const e = new PlotEngine({ getContext: () => ({}), clientWidth: 900, clientHeight: 600, width: 900, height: 600 });
    e.setData(stickRows); Object.assign(e.styleConfig, cfg);
    const vc = new VectorContext(1200, 800); e._scene(vc, 1200, 800, false, true);
    return { e, vc, L: e._layout };
  };
  const tol = 1e-6, near = (a, b) => Math.abs(a - b) < tol;
  const states = stickRows.length;
  // A stick is a stroked two-point horizontal line centred on a level
  const sticks = ({ e, vc, L }) => vc.items.filter(it => it.kind === 'path' && it.mode === 'stroke' && it.d.length === 2 && it.d[0][0] === 'M' && it.d[1][0] === 'L'
    && near(it.d[0][2], it.d[1][2]) && near(it.d[1][1] - it.d[0][1], 2 * L.barHalf) && L.barHalf > 0
    && e._hitTargets.some(h => near(h.cy, it.d[0][2]) && near(h.cx, (it.d[0][1] + it.d[1][1]) / 2)));
  const on = drawWith({});
  const expectedHalf = on.L.plotW / new Set(stickRows.map(r => r.branch)).size * on.e.styleConfig.barWidth / 2;
  check('energy sticks', 'shown by default: one stick per state, 2 × bar half-width long', sticks(on).length === states && near(on.L.barHalf, expectedHalf), `${sticks(on).length}/${states} sticks, half-width ${on.L.barHalf.toFixed(3)} px`);
  const legacy = drawWith({}); delete legacy.e.styleConfig.showSticks;
  const legacyVc = new VectorContext(1200, 800); legacy.e._scene(legacyVc, 1200, 800, false, true);
  check('energy sticks', 'older settings without the switch still show sticks', sticks({ e: legacy.e, vc: legacyVc, L: legacy.e._layout }).length === states, 'sticks drawn');
  const off = drawWith({ showSticks: false, pointShape: 'circle' });
  const sockAtPoint = r => r.e._socketTargets.every(s => r.e._hitTargets.some(h => h.subBranch === s.subBranch && h.branch === s.branch && near(h.cx, s.cx) && near(h.cy, s.cy)));
  // Any stroked horizontal line centred on a level counts, even a zero-length one (round caps would draw a dot)
  const anyStick = r => r.vc.items.some(it => it.kind === 'path' && it.mode === 'stroke' && it.d.length === 2 && near(it.d[0][2], it.d[1][2]) && r.e._hitTargets.some(h => near(h.cy, it.d[0][2]) && near(h.cx, (it.d[0][1] + it.d[1][1]) / 2)));
  check('energy sticks', 'hidden: no sticks are drawn (not even zero-length)', off.L.barHalf === 0 && !anyStick(off), 'no horizontal stick at any level');
  check('energy sticks', 'hidden: connecting lines meet at the points', sockAtPoint(off), `${off.e._socketTargets.length} line ends at point centres`);
  // Rounded bar: a filled closed shape with curved corners, centred on the level
  const pill = drawWith({ showSticks: false, pointShape: 'pill' });
  const size = pill.e.styleConfig.pointSize * pill.L.sf;
  const shapes = pill.vc.items.filter(it => it.kind === 'path' && it.mode === 'fill' && it.d.some(c => c[0] === 'C')).map(it => {
    const xs = [], ys = []; it.d.forEach(c => { for (let k = 1; k < c.length; k += 2) { xs.push(c[k]); ys.push(c[k + 1]); } });
    return { cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2, w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  });
  const atLevels = pill.e._hitTargets.filter(h => shapes.some(sh => near(sh.cx, h.cx) && near(sh.cy, h.cy) && near(sh.w, 3.6 * size) && near(sh.h, 0.84 * size)));
  check('rounded bar', 'one rounded bar per state, 3.6 × 0.84 point sizes, centred on the level', atLevels.length === states, `${atLevels.length}/${states}; ${(3.6 * size).toFixed(2)} × ${(0.84 * size).toFixed(2)} px`);
  check('rounded bar', 'without sticks the lines end at the rounded ends', near(pill.L.barHalf, 1.8 * size) && pill.e._socketTargets.every(s => pill.e._hitTargets.some(h => h.subBranch === s.subBranch && h.branch === s.branch && near(Math.abs(s.cx - h.cx), 1.8 * size))), `line ends ${(1.8 * size).toFixed(2)} px from the centre`);
  check('rounded bar', 'with sticks hidden, no stick is drawn under the rounded bars', !anyStick(pill), 'rounded bars only');
  const pillSticks = drawWith({ pointShape: 'pill' });
  check('rounded bar', 'with sticks on, both the sticks and the rounded bars are drawn', sticks(pillSticks).length === states, `${sticks(pillSticks).length} sticks`);
}

// ── Levels picker: each picture button gives the matching drawing, and saved diagrams map back to their button ──
{
  const page = Object.create(FreeEnergyPlotterPage.prototype);
  const rows = parseCSV(fixtures[1].text), n = rows.length;
  const draw = sc => {
    const e = new PlotEngine({ getContext: () => ({}), clientWidth: 900, clientHeight: 600, width: 900, height: 600 });
    e.setData(rows); Object.assign(e.styleConfig, sc);
    const vc = new VectorContext(1200, 800); e._scene(vc, 1200, 800, false, true);
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    const onLevel = (x, y) => e._hitTargets.some(h => near(h.cx, x) && near(h.cy, y));
    const sticks = vc.items.filter(it => it.kind === 'path' && it.mode === 'stroke' && it.d.length === 2 && near(it.d[0][2], it.d[1][2]) && onLevel((it.d[0][1] + it.d[1][1]) / 2, it.d[0][2])).length;
    const shapes = vc.items.filter(it => it.kind === 'path' && it.mode === 'fill' && it.d.length > 2).map(it => {
      const xs = [], ys = []; it.d.forEach(c => { for (let k = 1; k < c.length; k += 2) { xs.push(c[k]); ys.push(c[k + 1]); } });
      return { cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2, w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    });
    const marks = shapes.filter(sh => e._hitTargets.some(h => near(h.cx, sh.cx) && Math.abs(h.cy - sh.cy) < sh.h / 2 + 1e-6));
    return { sticks, symbols: marks.filter(m => m.w < 3 * m.h).length, bars: marks.filter(m => m.w > 3 * m.h).length };
  };
  const expect = { stick: [n, 0, 0], 'stick-dot': [n, n, 0], dot: [0, n, 0], pill: [0, 0, n] };
  for (const [style, [st, sy, ba]] of Object.entries(expect)) {
    const sc = page._applyLevelStyle(defaultStyleConfig(), style);
    const got = draw(sc);
    check('levels picker', `${style}: picture button gives ${st} sticks, ${sy} symbols, ${ba} rounded bars`, got.sticks === st && got.symbols === sy && got.bars === ba && page._levelStyleOf(sc) === style, `${got.sticks} sticks, ${got.symbols} symbols, ${got.bars} bars; reads back as ${page._levelStyleOf(sc)}`);
  }
  const sc = defaultStyleConfig(); sc.pointShape = 'diamond';
  page._applyLevelStyle(sc, 'pill'); page._applyLevelStyle(sc, 'stick'); page._applyLevelStyle(sc, 'dot');
  check('levels picker', 'the chosen symbol is kept when switching through other styles', sc.pointShape === 'diamond', `diamond → rounded bars → sticks → symbols only: ${sc.pointShape}`);
  const legacy = [[{}, 'stick-dot'], [{ pointShape: 'none' }, 'stick'], [{ showSticks: false, pointShape: 'square' }, 'dot'], [{ showSticks: false, pointShape: 'pill' }, 'pill'], [{ pointShape: 'triangle' }, 'stick-dot']];
  const okLegacy = legacy.every(([cfg, want]) => { const c = { ...defaultStyleConfig(), ...cfg }; if (!('showSticks' in cfg) && cfg.pointShape === undefined) delete c.showSticks; return page._levelStyleOf(c) === want; });
  check('levels picker', 'saved diagrams open on the matching picture button', okLegacy, legacy.map(([c, w]) => `${JSON.stringify(c)}→${w}`).join('; '));
}

// ── Background: colours, stripes, gradients, single bands; picture resizing (read back from the recorded drawing) ──
{
  const page = Object.create(FreeEnergyPlotterPage.prototype);
  const rows = parseCSV(fixtures[1].text);                               // steps 1–4
  const steps = [...new Set(rows.map(r => r.branch))].sort((a, b) => a - b);
  const draw = (cfg, { bgColor = null, pictures = null } = {}) => {
    const e = new PlotEngine({ getContext: () => ({}), clientWidth: 900, clientHeight: 600, width: 900, height: 600 });
    e.setData(rows); Object.assign(e.styleConfig, cfg);
    e.bgColor = bgColor;
    if (pictures) e.setPictures(pictures);
    const vc = new VectorContext(1200, 800); vc.drawImage = () => {};   // no browser images here; the picture box is what is checked
    e._scene(vc, 1200, 800, false, true);
    return { e, vc, L: e._layout };
  };
  const box = it => { const xs = [], ys = []; it.d.forEach(c => { for (let k = 1; k < c.length; k += 2) { xs.push(c[k]); ys.push(c[k + 1]); } }); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; };
  const fillsOf = (vc, hex) => vc.items.filter(it => it.kind === 'path' && it.mode === 'fill' && it.color.hex === hex).map(it => ({ ...box(it), a: it.alpha * it.color.a }));
  // Opacity of everything drawn in one colour at a point: layers composite as 1 − Π(1 − a)
  const opacityAt = (fills, x, y) => 1 - fills.filter(f => x >= f.x0 && x <= f.x1 && y >= f.y0 - 1e-9 && y <= f.y1 + 1e-9).reduce((q, f) => q * (1 - f.a), 1);
  const stripe = over => ({ stripes: { on: true, color: '#123456', color2: '', width: 1, fill: 'solid', dir: 'up', reach: 100, bands: {}, ...over } });
  const near = (a, b, t = 1e-6) => Math.abs(a - b) <= t;

  // Alternating colours and band width
  {
    const { vc, L } = draw(stripe({ color2: '#654321', width: 0.6 }));
    const step = L.toX(steps[1]) - L.toX(steps[0]);
    const A = fillsOf(vc, '#123456'), B = fillsOf(vc, '#654321');
    const ok = steps.every((u, i) => { const list = i % 2 === 0 ? A : B; return list.some(f => near((f.x0 + f.x1) / 2, L.toX(u)) && near(f.x1 - f.x0, 0.6 * step) && near(f.y0, L.margin.top) && near(f.y1, L.margin.top + L.plotH)); });
    check('background', 'colour A and B alternate, one band per step, 60 % of the step wide, full plot height', ok && A.length + B.length === steps.length, `${A.length} A + ${B.length} B bands, width ${(0.6 * step).toFixed(2)} px`);
  }
  // Gradient: the stacked layers must composite to a straight fade that is gone at the chosen height
  {
    let worst = 0, okEnds = true;
    for (const dir of ['up', 'down']) for (const reach of [30, 60, 100]) {
      const { vc, L } = draw(stripe({ fill: 'gradient', dir, reach }));
      const f = fillsOf(vc, '#123456'), x = L.toX(steps[0]), H = L.plotH, R = H * reach / 100;
      const edge = dir === 'up' ? L.margin.top + H : L.margin.top;
      const yAt = d => (dir === 'up' ? edge - d : edge + d);           // d = distance from the strong edge
      for (let i = 0; i <= 200; i++) {
        const d = R * i / 200, want = 1 - d / R, got = opacityAt(f, x, yAt(Math.min(d, R - 1e-6)));
        worst = Math.max(worst, Math.abs(got - want));
      }
      if (opacityAt(f, x, yAt(R + 0.5)) > 1e-9) okEnds = false;          // nothing beyond the chosen height
      if (opacityAt(f, x, yAt(0)) < 0.97) okEnds = false;               // full colour at the strong edge
    }
    check('background', 'gradient fades in a straight line from full colour to nothing at the chosen height (up and down; 30, 60, 100 %)', worst <= 1 / 48 + 1e-9 && okEnds, `largest difference from the straight fade ${worst.toFixed(4)} (one layer = ${(1 / 48).toFixed(4)})`);
  }
  // Single bands: own colour, hidden, a band added where B is off, own direction and height
  {
    const bands = { [steps[0]]: { hidden: true }, [steps[1]]: { color: '#00aa55' }, [steps[2]]: { color: '#aa0055', fill: 'gradient', dir: 'down', reach: 30 } };
    const { vc, L } = draw(stripe({ bands }));
    const A = fillsOf(vc, '#123456'), own = fillsOf(vc, '#00aa55'), grad = fillsOf(vc, '#aa0055');
    const at = (list, u) => list.filter(f => near((f.x0 + f.x1) / 2, L.toX(u)));
    check('single bands', 'a hidden band is not drawn', at(A, steps[0]).length === 0, 'step 1 empty');
    check('single bands', 'own colour, also on a step that has no band by default', at(own, steps[1]).length === 1 && at(A, steps[1]).length === 0, 'step 2 drawn in its own colour');
    const g = at(grad, steps[2]), x = L.toX(steps[2]), R = L.plotH * 0.3;
    check('single bands', 'own gradient direction and height (fade ↓, gone at 30 %)', g.length > 1 && g.every(f => near(f.y0, L.margin.top)) && near(Math.max(...g.map(f => f.y1)), L.margin.top + R) && opacityAt(g, x, L.margin.top + R + 0.5) === 0, `${g.length} layers from the top, gone at ${R.toFixed(1)} px`);
    check('single bands', 'unchanged bands keep the general settings', at(A, steps[3]).length === 0 && at(A, steps[2]).length === 0, 'steps without B stay empty; step 3 replaced by its own band');
  }
  // Figure and plot-area colours
  {
    const { vc, L } = draw({ plotBg: '#ddeeff' }, { bgColor: '#13233a' });
    const fig = fillsOf(vc, '#13233a'), plot = fillsOf(vc, '#ddeeff');
    check('background', 'custom figure colour fills the whole figure', fig.some(f => near(f.x0, 0) && near(f.y0, 0) && near(f.x1, 1200) && near(f.y1, 800)), 'figure 1200 × 800 filled');
    check('background', 'plot-area colour fills exactly the plot box', plot.length === 1 && near(plot[0].x0, L.margin.left) && near(plot[0].x1, L.margin.left + L.plotW) && near(plot[0].y0, L.margin.top) && near(plot[0].y1, L.margin.top + L.plotH), 'inside the axes');
    const dark = ['#13233a', '#000000', '#2f4f4f'].every(c => page._bgIsDark({ background: 'custom', bgColor: c }));
    const light = ['#f6f3ec', '#ffffff', '#c0d8f0'].every(c => !page._bgIsDark({ background: 'custom', bgColor: c }));
    check('background', 'dark custom colours get light text, light ones dark text', dark && light && page._bgIsDark({ background: 'dark' }) && !page._bgIsDark({ background: 'white' }), 'by relative luminance');
  }
  // Picture resizing: the opposite corner stays put and the width follows the drag
  {
    const pic = { id: 'p1', key: `main|${steps[1]}`, img: { naturalWidth: 400, naturalHeight: 300 }, widthMm: 12, place: 'auto', dx: 0, dy: 0 };
    const first = draw({}, { pictures: [pic] }).e._pictureBoxes[0];
    let worst = 0, okAll = true;
    for (const [corner, ddx, ddy] of [['se', 40, 10], ['nw', 25, 25], ['ne', -20, -5], ['sw', -30, 12]]) {
      const p = { ...pic, place: first.place, dx: 0, dy: 0, widthMm: 12 };
      const b0 = draw({}, { pictures: [p] }).e._pictureBoxes[0];
      const fx = corner.includes('e') ? b0.x0 : b0.x1, fy = corner.includes('s') ? b0.y0 : b0.y1;
      const hx = corner.includes('e') ? b0.x1 : b0.x0, hy = corner.includes('s') ? b0.y1 : b0.y0;
      page._resizePicture({ box: b0, corner, fixedX: fx, fixedY: fy, pic: p }, hx + ddx, hy + ddy);
      const b1 = draw({}, { pictures: [p] }).e._pictureBoxes[0];
      const kept = corner.includes('e') ? [b1.x0, fx] : [b1.x1, fx], keptY = corner.includes('s') ? [b1.y0, fy] : [b1.y1, fy];
      const err = Math.max(Math.abs(kept[0] - kept[1]), Math.abs(keptY[0] - keptY[1]));
      const wantW = Math.max((corner.includes('e') ? 1 : -1) * ddx + (b0.x1 - b0.x0), ((corner.includes('s') ? 1 : -1) * ddy + (b0.y1 - b0.y0)) / b0.aspect);
      worst = Math.max(worst, err);
      if (!(err <= 0.06 * b0.pxPerMm) || Math.abs((b1.x1 - b1.x0) - wantW) > 0.06 * b0.pxPerMm || Math.abs((b1.y1 - b1.y0) / (b1.x1 - b1.x0) - 0.75) > 1e-9) okAll = false;
    }
    check('picture resize', 'all four corners: the opposite corner stays put, the width follows the drag, the shape is kept', okAll, `largest shift of the fixed corner ${worst.toFixed(3)} px (stored to 0.01 mm)`);
    const small = { ...pic, place: first.place }; const b0 = draw({}, { pictures: [small] }).e._pictureBoxes[0];
    page._resizePicture({ box: b0, corner: 'se', fixedX: b0.x0, fixedY: b0.y0, pic: small }, b0.x0 - 500, b0.y0 - 500);
    const big = { ...pic, place: first.place }; page._resizePicture({ box: b0, corner: 'se', fixedX: b0.x0, fixedY: b0.y0, pic: big }, b0.x0 + 5000, b0.y0 + 5000);
    check('picture resize', 'width stays between 3 and 80 mm', small.widthMm === 3 && big.widthMm === 80, `${small.widthMm} mm and ${big.widthMm} mm`);
  }
}

const passed=rules.filter(rule=>rule.status==='pass').length,report={schemaVersion:1,benchmarkType:'Free Energy Diagram Studio parsing, connectivity, styling, and PNG export configuration',scopeNote:'Canvas exports are exercised through the production renderer in both themes; browser download triggering itself is outside this headless benchmark.',environment:{timestampUtc:new Date().toISOString(),node:process.version,platform:process.platform,architecture:process.arch,osRelease:os.release(),cpu:os.cpus()[0]?.model??'unavailable'},summary:{cases:cases.length,totalRows:cases.reduce((sum,item)=>sum+item.rows,0),totalConnections:cases.reduce((sum,item)=>sum+item.connections,0),rules:rules.length,passed,failed:rules.length-passed},rules,cases};
const csv=[Object.keys(cases[0]),...cases.map(Object.values)].map(row=>row.map(value=>`"${String(value??'').replaceAll('"','""')}"`).join(',')).join('\n')+'\n',results=path.join(root,'results');await mkdir(results,{recursive:true});await Promise.all([writeFile(path.join(results,'latest-free-energy.json'),JSON.stringify(report,null,2)+'\n'),writeFile(path.join(results,'latest-free-energy-cases.csv'),csv)]);
console.log(`Free Energy Diagram benchmark: ${passed}/${rules.length} rules passed across ${cases.length} input formats and ${report.summary.totalRows} energy states.`);
if(passed!==rules.length)process.exitCode=1;
