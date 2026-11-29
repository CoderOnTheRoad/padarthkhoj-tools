import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {bandPathError,bandTemplateCellError,buildBandKPoints,getSuggestedBandPath} from '../src/lib/bandPaths.js';
import {generateBandsWorkflow,generateQEInput} from '../src/lib/qeGenerator.js';
const references=JSON.parse(await readFile(new URL('./fixtures/band-path-reference.json',import.meta.url),'utf8'));
const canonical=label=>label==='G'?'GAMMA':label;
for(const reference of references.cases) test(`${reference.id} vertices, branches and emitted samples match external SeeK-path fixture`,()=>{
  const path=getSuggestedBandPath(null,reference.id).kPath;
  const built=buildBandKPoints(path);
  assert.deepEqual(built.segments.map(s=>[canonical(s.start),canonical(s.end)]),reference.path);
  for(const point of path) for(const [axis,index] of ['x','y','z'].map((axis,index)=>[axis,index])) assert.ok(Math.abs(point[axis]-reference.point_coords[canonical(point.label)][index])<1e-12);
  for(const [index,segment] of built.segments.entries()) {
    assert.equal(segment.lastRow-segment.firstRow,20);
    const [a,b]=reference.path[index].map(label=>reference.point_coords[label]);
    for(let j=0;j<=20;j++) for(let axis=0;axis<3;axis++) assert.ok(Math.abs(built.points[segment.firstRow+j][axis]-(a[axis]+(b[axis]-a[axis])*j/20))<1e-12);
  }
  const emitted=built.text.split('K_POINTS crystal\n')[1].trim().split('\n');
  assert.equal(Number(emitted[0]),reference.path.length*21);
  emitted.slice(1).forEach((row,i)=>row.trim().split(/\s+/).slice(0,3).forEach((value,axis)=>assert.ok(Math.abs(Number(value)-built.points[i][axis])<1e-12)));
});
const data={filename:'model.cif',cell:{a:3,b:3,c:5,alpha:Math.PI/2,beta:Math.PI/2,gamma:Math.PI/2},atoms:[{sym:'In',x:0,y:0,z:0,fx:0,fy:0,fz:0}],symmetry:{ibrav:7,cell:{a:3,b:3,c:5,alphaRad:Math.PI/2,betaRad:Math.PI/2,gammaRad:Math.PI/2},kpts:{kx:2,ky:2,kz:2}}};
test('centred-cell presets require custom coordinates, with no automatic assignment',()=>{
  assert.equal(getSuggestedBandPath(data).presetId,'manual');
  assert.equal(getSuggestedBandPath(data,'bcc').presetId,'manual');
  assert.match(bandTemplateCellError(data,{bandPathPreset:'tetragonal',ibrav:7}),/different QE cell/);
  const workflow=generateBandsWorkflow(data,{bandPathPreset:'tetragonal',ibrav:7});
  assert.match(workflow.files[1].text,/DRAFT/);
  assert.equal(JSON.parse(workflow.files[4].text).ready,false);
});
test('custom cell-dependent coordinates and disconnected segments survive export',()=>{
  const path=[{label:'GAMMA',x:0,y:0,z:0,points:2},{label:'R',x:.68,y:.32,z:0,breakAfter:true},{label:'S',x:.32,y:0,z:1,points:3},{label:'M',x:0,y:0,z:1}];
  const w=generateBandsWorkflow(data,{ibrav:7,kPath:path});
  const meta=JSON.parse(w.files[4].text);
  assert.equal(meta.ready,true);assert.equal(meta.segments.length,2);assert.match(w.files[1].text,/K_POINTS crystal\n7\n/);
  assert.deepEqual(meta.vertices,path);assert.doesNotMatch(w.files[3].text,/exit 2/);
  assert.equal(meta.segments[1].firstRow,3);
});
test('incomplete, degenerate and excessive custom sampling produces actionable drafts',()=>{
  for(const path of [[],[{x:0,y:0,z:0,points:20},{x:'',y:0,z:1}],[{x:0,y:0,z:0,points:20},{x:0,y:0,z:0}],[{x:0,y:0,z:0,points:20000},{x:0,y:0,z:1}]]) {
    assert.ok(bandPathError(path));const w=generateBandsWorkflow(data,{kPath:path});
    assert.match(w.files[1].text,/BAND PATH DRAFT/);assert.match(w.files[3].text,/exit 2/);assert.doesNotMatch(w.files[1].text,/K_POINTS/);
  }
});
test('free-cell templates require compatible standard axes; manual paths remain available',()=>{
  assert.equal(bandTemplateCellError(data,{bandPathPreset:'tetragonal',useIbrav:false}),'');
  assert.match(bandTemplateCellError(data,{bandPathPreset:'simple-cubic',useIbrav:false}),/standard primitive axes/);
  assert.equal(bandTemplateCellError(data,{bandPathPreset:'manual',ibrav:7}),'');
});

test('direct band protocol also requires and serializes user coordinates',()=>{
  assert.throws(()=>generateQEInput('band',data),/at least two/);
  const text=generateQEInput('band',data,{kPath:[{label:'GAMMA',x:0,y:0,z:0,points:2},{label:'K_custom',x:.2,y:.3,z:.4}]});
  assert.match(text,/K_POINTS crystal\n3\n/);
  assert.doesNotMatch(text,/K_POINTS crystal_b/);
});
