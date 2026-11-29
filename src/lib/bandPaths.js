// Optional HPKOT reference templates, checked against SeeK-path 2.2.2.
// These do not detect motif symmetry, standardize cells, or transform bases.
const template = (id, name, ibrav, coords, segments) => ({ id, name, ibrav, coords, segments });
export const BAND_PATH_PRESETS = [
  template('manual', 'My coordinates / externally verified path', null, {}, []),
  template('simple-cubic', 'Optional primitive cubic template (cP)', 1,
    { G:[0,0,0], X:[0,.5,0], M:[.5,.5,0], R:[.5,.5,.5] },
    [['G','X'],['X','M'],['M','G'],['G','R'],['R','X'],['R','M']]),
  template('tetragonal', 'Optional primitive tetragonal template (tP)', 6,
    { G:[0,0,0], X:[0,.5,0], M:[.5,.5,0], Z:[0,0,.5], R:[0,.5,.5], A:[.5,.5,.5] },
    [['G','X'],['X','M'],['M','G'],['G','Z'],['Z','R'],['R','A'],['A','Z'],['X','R'],['M','A']]),
  template('orthorhombic', 'Optional primitive orthorhombic template (oP)', 8,
    { G:[0,0,0], X:[.5,0,0], S:[.5,.5,0], Y:[0,.5,0], Z:[0,0,.5], U:[.5,0,.5], R:[.5,.5,.5], T:[0,.5,.5] },
    [['G','X'],['X','S'],['S','Y'],['Y','G'],['G','Z'],['Z','U'],['U','R'],['R','T'],['T','Z'],['X','U'],['Y','T'],['S','R']]),
  template('hexagonal', 'Optional primitive hexagonal template (hP)', 4,
    { G:[0,0,0], M:[.5,0,0], K:[1/3,1/3,0], A:[0,0,.5], L:[.5,0,.5], H:[1/3,1/3,.5] },
    [['G','M'],['M','K'],['K','G'],['G','A'],['A','L'],['L','H'],['H','A'],['L','M'],['H','K']]),
];

export function getSuggestedBandPath(_cifData, presetId = 'manual') {
  const preset = BAND_PATH_PRESETS.find(item => item.id === presetId) || BAND_PATH_PRESETS[0];
  const kPath = [];
  const point = label => ({ label, x:preset.coords[label][0], y:preset.coords[label][1], z:preset.coords[label][2], points:20, breakAfter:false });
  for (const [start,end] of preset.segments) {
    if (kPath.at(-1)?.label !== start) {
      if (kPath.length) kPath.at(-1).breakAfter = true;
      kPath.push(point(start));
    }
    kPath.push(point(end));
  }
  return { presetId:preset.id, presetName:preset.name, kPath };
}

// Basis compatibility only; users must independently verify primitive-cell and motif symmetry.
export function bandTemplateCellError(cifData, params) {
  const preset = BAND_PATH_PRESETS.find(item => item.id === params.bandPathPreset);
  if (!preset?.ibrav) return '';
  const ibrav = params.useIbrav === false ? 0 : Number(params.ibrav ?? cifData.symmetry?.ibrav ?? 0);
  if (ibrav !== 0) return ibrav === preset.ibrav ? '' : 'This template uses a different QE cell convention. Choose your own coordinates for this cell.';
  const cell = cifData.symmetry?.cell || cifData.cell;
  if (!cell) return 'Verify the calculation cell before using a template.';
  const a=Number(cell.a), b=Number(cell.b), c=Number(cell.c);
  const angle = key => cell[`${key}Rad`] ?? cell[key];
  const near = (a,b) => Math.abs(a-b)<1e-6;
  const orthogonal = ['alpha','beta','gamma'].every(key => near(angle(key),Math.PI/2));
  const equalAB=near(a,b), equalAC=near(a,c), equalBC=near(b,c);
  const matches = a>0 && b>0 && c>0 && (
    (preset.id==='simple-cubic' && orthogonal && equalAB && equalAC) ||
    (preset.id==='tetragonal' && orthogonal && equalAB && !equalAC) ||
    (preset.id==='orthorhombic' && orthogonal && !equalAB && !equalAC && !equalBC) ||
    (preset.id==='hexagonal' && equalAB && near(angle('alpha'),Math.PI/2) && near(angle('beta'),Math.PI/2) && near(angle('gamma'),2*Math.PI/3)));
  return matches ? '' : 'This template requires standard primitive axes and matching cell metrics. Use your own verified coordinates for this cell.';
}

export function bandPathError(path) {
  if (!Array.isArray(path) || path.length<2) return 'Choose a reference template or enter at least two k-point vertices.';
  let segments=0, total=0;
  for (let i=0;i<path.length;i++) {
    const point=path[i];
    if (['x','y','z'].some(key => point[key]==='' || point[key]===null || point[key]===undefined || !Number.isFinite(Number(point[key])))) return 'Enter finite x, y and z reciprocal coordinates for every vertex.';
    if (i===path.length-1 || point.breakAfter) continue;
    if (!Number.isInteger(Number(point.points)) || Number(point.points)<1 || Number(point.points)>10000) return 'Use an integer from 1 to 10000 for each segment interpolation count.';
    const next=path[i+1];
    if (['x','y','z'].every(key => Number(point[key])===Number(next[key]))) return 'Connected vertices must be different; mark a path break between separate branches.';
    segments++;total+=Number(point.points)+1;
  }
  if (!segments) return 'Connect at least one pair of vertices.';
  if (total>200000) return 'Reduce interpolation counts to at most 200000 explicit points.';
  return '';
}

export function buildBandKPoints(path) {
  const error=bandPathError(path);if (error) throw new Error(error);
  const points=[],segments=[];
  for (let i=0;i<path.length-1;i++) {
    const start=path[i],end=path[i+1];if (start.breakAfter) continue;
    const first=points.length, intervals=Number(start.points);
    for (let j=0;j<=intervals;j++) points.push(['x','y','z'].map(key => Number(start[key])+(Number(end[key])-Number(start[key]))*j/intervals));
    segments.push({start:start.label||`K${i+1}`,end:end.label||`K${i+2}`,firstRow:first,lastRow:points.length-1});
  }
  const text='! Explicit fractional reciprocal coordinates; plot each segment separately using the path JSON.\nK_POINTS crystal\n'+points.length+'\n'+points.map(point => '  '+point.map(value => value.toFixed(12)).join(' ')+' 1.0').join('\n')+'\n';
  return {text,points,segments};
}
