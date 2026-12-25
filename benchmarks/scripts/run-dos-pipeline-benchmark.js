import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { calculateOrbitalMetric, parseOrbitalMetricsCsv } from '../../src/lib/orbitalMetrics.js';
import { buildPdosExportFilename, parsePdosUpload, parseVaspPoscarSpecies, pdosResultToCsv, sumPdosRecords, summarizePdosRecords, validatePdosCollection } from '../../src/lib/pdosAnalysis.js';
import { applyDosTemplate, buildDosCurves, createDatasetView, datasetDifference, defaultDosStyle, exportPixelPlan, getDosFillPoints, overlayDataset, shortDatasetNames, parseDosCsv, parseDosTemplate, serializeDosTemplate } from '../../src/lib/scientificDosPlot.js';
import { clipPolyline, findPeaks, legendLayout, renderDosPanel } from '../../src/lib/dosPlotRender.js';
import { clipName } from '../../src/lib/scientificDosPlot.js';
import { VectorContext } from '../../src/lib/vectorCanvas.js';
import { curveStats, occText, refreshLinkedMarks } from '../../src/lib/dosMarks.js';
import { bandMoments } from '../../src/lib/pdosStructure.js';
import { plottedCurvesCsv } from '../../src/lib/scientificDosPlot.js';
import { adjacentAverage, broaden, cumulativeIntegral, findBandEdges, integrateWindow, parseVaspTotalDos, savitzkyGolay, totalCurve, trapezoid, windowIntegrals } from '../../src/lib/dosAnalysis.js';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const qeDirectory=path.join(root,'fixtures/orbital-metrics/qe-real');
const manifest=JSON.parse(await readFile(path.join(qeDirectory,'manifest.json'),'utf8'));
const vaspDirectory=path.join(root,'fixtures/dos-pipeline/vasp-real');
const vaspManifest=JSON.parse(await readFile(path.join(vaspDirectory,'manifest.json'),'utf8'));
const rules=[],rows=[];
const check=(scope,rule,passed,detail)=>rules.push({scope,rule,status:passed?'pass':'fail',detail});
const integrate=(energy,values)=>{let area=0,moment=0;for(let i=1;i<energy.length;i++){const dx=energy[i]-energy[i-1];area+=dx*(values[i-1]+values[i])/2;moment+=dx*(energy[i-1]*values[i-1]+energy[i]*values[i])/2;}return{area,centre:Math.abs(area)<1e-14?null:moment/area};};
const close=(a,b,tolerance=1e-10)=>a===null&&b===null||Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=tolerance;
const template=parseDosTemplate(serializeDosTemplate('Benchmark style',{palette:'vivid',lineWidth:3,fontFamily:'Times New Roman',legendPosition:'bottom-left',xDecimals:3,yDecimals:4},{down:{lineStyle:'dotted'}}));

const runPipeline=(id,records,fermiEnergy,metadata={})=>{
  const started=performance.now(),compatibility=validatePdosCollection(records),summary=summarizePdosRecords(records);
  const result=sumPdosRecords(records,{fermiEnergy}),csv=pdosResultToCsv(result),plot=createDatasetView(parseDosCsv(csv,`${id}.csv`));
  applyDosTemplate(plot,template);
  const metricData=parseOrbitalMetricsCsv(csv,`${id}.csv`),channel=Object.keys(result.channels).find(name=>!/^LDOS/i.test(name))||Object.keys(result.channels)[0];
  const reference=integrate(result.energy,result.channels[channel]);
  const occupancy=calculateOrbitalMetric(metricData,{type:'occupancy',sourceName:channel,rangeEnabled:false});
  const centre=calculateOrbitalMetric(metricData,{type:'centre',sourceName:channel,rangeEnabled:false});
  const fill=getDosFillPoints(result.energy,result.channels[channel],true,result.energy[0]+(result.energy.at(-1)-result.energy[0])*.25,result.energy[0]+(result.energy.at(-1)-result.energy[0])*.75);
  const filename=buildPdosExportFilename({sourceFilenames:records.map(record=>record.sourceFilename||record.filename),selectionMode:metadata.selectionMode||'manual',atomNumbers:summary.atoms.map(atom=>atom.atomNumber),species:summary.species,orbitals:summary.orbitals});
  check(id,'compatible selected records',compatibility.pointCount===result.energy.length,`${records.length} records, ${result.energy.length} points`);
  check(id,'Fermi shift',Math.abs(result.energy[0]-(records[0].energy[0]-fermiEnergy))<1e-12,`${records[0].energy[0]} − ${fermiEnergy} = ${result.energy[0]} eV`);
  check(id,'CSV plotter round trip',plot.energy.length===result.energy.length&&Object.keys(plot.channels).every(name=>result.channels[name].every((value,index)=>value===plot.channels[name][index])),`${plot.energy.length} rows, ${Object.keys(plot.channels).length} channels`);
  check(id,'spin mode preserved',plot.spinMode===result.spinMode,result.spinMode);
  check(id,'plot template applied',plot.style.lineWidth===3&&plot.style.fontFamily==='Times New Roman'&&plot.style.legendPosition==='bottom-left','line 3; Times New Roman; bottom-left legend');
  check(id,'fill-range interpolation',fill.length>=2&&fill[0].x>result.energy[0]&&fill.at(-1).x<result.energy.at(-1),`${fill.length} fill points`);
  check(id,'occupancy',occupancy.status==='ok'&&close(occupancy.value,reference.area),`error ${Math.abs(occupancy.value-reference.area).toExponential(3)}`);
  check(id,'orbital centre',centre.status==='ok'&&close(centre.value,reference.centre),`error ${Math.abs(centre.value-reference.centre).toExponential(3)} eV`);
  check(id,'recognizable filename',filename.endsWith('_pdos.csv')&&!/[\s#()]/.test(filename),filename);
  rows.push({dataset:id,source:metadata.source||records[0].sourceCode||'Quantum ESPRESSO',spin_mode:result.spinMode,records:records.length,points:result.energy.length,fermi_energy_eV:fermiEnergy,energy_min_shifted_eV:result.energy[0],energy_max_shifted_eV:result.energy.at(-1),metric_channel:channel,occupancy:occupancy.value,reference_occupancy:reference.area,occupancy_error:Math.abs(occupancy.value-reference.area),centre_eV:centre.value,reference_centre_eV:reference.centre,centre_error_eV:Math.abs(centre.value-reference.centre),csv_filename:filename,elapsed_ms:performance.now()-started});
};

const qeGroups={};
for(const item of manifest.files){const text=await readFile(path.join(qeDirectory,item.filename),'utf8'),parsed=parsePdosUpload(item.filename,text);check(item.group,`${item.filename}: checksum`,createHash('sha256').update(text).digest('hex')===item.sha256,'fixture unchanged');(qeGroups[item.group]??=[]).push(...parsed.records);}
for(const [group,records] of Object.entries(qeGroups)){
  check(group,'QE metadata selection',records.every(record=>record.sourceCode==='Quantum ESPRESSO'&&record.species===manifest.files.find(item=>item.group===group).species),`${records[0].species}; atom ${records[0].atomNumber}`);
  runPipeline(`QE-${group}`,records,manifest.fermiEnergiesEv[group],{source:'Quantum ESPRESSO',selectionMode:'species'});
}

const vaspUploads={};
for(const dataset of vaspManifest.datasets){
  const directory=path.join(vaspDirectory,dataset.directory);
  const [doscar,structure]=await Promise.all([readFile(path.join(directory,dataset.doscar),'utf8'),readFile(path.join(directory,dataset.structure),'utf8')]);
  check(dataset.id,'DOSCAR checksum',createHash('sha256').update(doscar).digest('hex')===dataset.doscarSha256,'fixture unchanged');
  check(dataset.id,`${dataset.structure} checksum`,createHash('sha256').update(structure).digest('hex')===dataset.structureSha256,'fixture unchanged');
  const upload=parsePdosUpload(dataset.doscar,doscar),species=parseVaspPoscarSpecies(structure);
  upload.records.forEach(record=>{record.species=species.speciesByAtom.get(record.atomNumber);});
  const parsedAtomCount=new Set(upload.records.map(record=>record.atomNumber)).size;
  check(dataset.id,'atom count',parsedAtomCount===dataset.atomCount,`${parsedAtomCount} ions represented by ${upload.records.length} orbital records`);
  check(dataset.id,'energy-grid count',upload.records.every(record=>record.energy.length===dataset.nedos),`${upload.records[0].energy.length} points`);
  check(dataset.id,'spin mode detected',upload.records.every(record=>record.spinMode===dataset.spinMode),upload.records[0].spinMode);
  check(dataset.id,'Fermi energy detected',Math.abs(upload.fermiEnergy-dataset.fermiEnergyEv)<1e-10,`${upload.fermiEnergy} eV`);
  const mappedComposition={};for(const element of species.speciesByAtom.values())mappedComposition[element]=(mappedComposition[element]||0)+1;
  check(dataset.id,'structure species mapping',JSON.stringify(mappedComposition)===JSON.stringify(dataset.composition),JSON.stringify(mappedComposition));
  const selectedSpecies=Object.keys(dataset.composition)[0],selected=upload.records.filter(record=>record.species===selectedSpecies);
  const selectedAtomCount=new Set(selected.map(record=>record.atomNumber)).size;
  check(dataset.id,'representative species selection',selectedAtomCount===dataset.composition[selectedSpecies],`${selectedAtomCount} ${selectedSpecies} ions represented by ${selected.length} orbital records`);
  runPipeline(dataset.id,selected,upload.fermiEnergy,{source:'VASP',selectionMode:'species'});
  vaspUploads[dataset.spinMode]=upload;
}

// ── Window integration + display smoothing vs NumPy / pymatgen (integration-reference.json) ──
// Reference: python3 benchmarks/references/make-dos-integration-reference.py
const integrationReference=JSON.parse(await readFile(path.join(vaspDirectory,'integration-reference.json'),'utf8')),integration=[];
for(const ref of integrationReference.datasets){
  const dataset=vaspManifest.datasets.find(item=>item.id===ref.id),id=`${ref.id} integration`;
  const tdos=parseVaspTotalDos(await readFile(path.join(vaspDirectory,dataset.directory,dataset.doscar),'utf8')),energy=tdos.energy;
  const channels=tdos.spinMode==='spin'?{total_up:tdos.dosUp,total_down:tdos.dosDown}:{total:tdos.dos},total=totalCurve(energy,channels).values;
  const toFermi=integrateWindow(energy,total,energy[0],tdos.fermiEnergy),relative=(a,b)=>Math.abs(a-b)/Math.max(1,Math.abs(b));
  check(id,'∫ total DOS to E_F = NumPy trapezoid',relative(toFermi,ref.numpyTrapzToFermi)<=1e-10,`${toFermi.toFixed(6)} vs ${ref.numpyTrapzToFermi.toFixed(6)}`);
  check(id,'∫ total DOS to E_F ≈ VASP integrated DOS (valence electrons)',Math.abs(toFermi-ref.vaspIdosAtFermi)<=0.0025*ref.vaspIdosAtFermi,`${toFermi.toFixed(4)} vs VASP IDOS ${ref.vaspIdosAtFermi.toFixed(4)} (Δ ${(toFermi-ref.vaspIdosAtFermi).toFixed(4)})`);
  check(id,'electron count (nearest integer)',Math.round(toFermi)===Math.round(ref.vaspIdosAtFermi),`${Math.round(toFermi)} electrons`);
  let windowError=0;
  for(const window of ref.windows){
    const [row]=windowIntegrals(energy,channels,window);
    windowError=Math.max(windowError,relative(row.sum,window.total),...(row.spin?[relative(row.up,window.up),relative(row.down,window.down)]:[]));
  }
  check(id,`window integrals = NumPy (${ref.windows.length} windows${tdos.spinMode==='spin'?', up/|down|/sum':''})`,windowError<=1e-10,`max relative error ${windowError.toExponential(2)}`);
  const cumulativeError=relative(cumulativeIntegral(energy,total).at(-1),ref.numpyTrapzFullGrid);
  check(id,'cumulative ∫DOS end = NumPy full-grid trapezoid',cumulativeError<=1e-10,cumulativeError.toExponential(2));
  const sigma=ref.smearing.sigmaEv,gaussian=broaden(energy,total,{sigma}),lorentzian=broaden(energy,total,{sigma,kind:'lorentzian'}),area=trapezoid(energy,total);
  const areaError=Math.max(relative(trapezoid(energy,gaussian),area),relative(trapezoid(energy,lorentzian),area));
  check(id,'smoothing keeps the area (Gaussian and Lorentzian, σ = 0.1 eV)',areaError<=1e-10,`max relative change ${areaError.toExponential(2)}`);
  const margin=6*sigma,step=ref.smearing.sampleStep,peak=Math.max(...ref.smearing.samples);let smoothDeviation=0;
  ref.smearing.samples.forEach((value,k)=>{const i=k*step;if(energy[i]-energy[0]>margin&&energy.at(-1)-energy[i]>margin)smoothDeviation=Math.max(smoothDeviation,Math.abs(gaussian[i]-value)/peak);});
  check(id,'Gaussian smoothing = pymatgen get_smeared_densities (interior)',smoothDeviation<=5e-3,`max deviation ${(100*smoothDeviation).toFixed(3)} % of peak`);
  const savgol=savitzkyGolay(total,{window:ref.savgol.window,order:ref.savgol.order}),average=adjacentAverage(total,{window:ref.average.window});
  let savgolDeviation=0,averageDeviation=0;const half=(ref.average.window-1)/2;
  ref.savgol.samples.forEach((value,k)=>{savgolDeviation=Math.max(savgolDeviation,Math.abs(savgol[k*ref.savgol.sampleStep]-value)/peak);});
  ref.average.samples.forEach((value,k)=>{const i=k*ref.average.sampleStep;if(i>=half&&i<energy.length-half)averageDeviation=Math.max(averageDeviation,Math.abs(average[i]-value)/peak);});
  check(id,`Savitzky–Golay (${ref.savgol.window} points, order ${ref.savgol.order}) = SciPy savgol_filter, ends included`,savgolDeviation<=1e-9,`max deviation ${savgolDeviation.toExponential(2)} of peak`);
  check(id,`adjacent averaging (${ref.average.window} points) = SciPy uniform_filter1d (interior)`,averageDeviation<=1e-9,`max deviation ${averageDeviation.toExponential(2)} of peak`);
  const pointAreaChange=Math.max(relative(trapezoid(energy,savgol),area),relative(trapezoid(energy,average),area));
  check(id,'Savitzky–Golay and averaging keep the area (≤ 0.01 %)',pointAreaChange<=1e-4,`max relative change ${pointAreaChange.toExponential(2)}`);
  const edges=findBandEdges(energy,total,{fermi:tdos.fermiEnergy,threshold:ref.pymatgenEdges.tol}),gridStep=(energy.at(-1)-energy[0])/(energy.length-1);
  const edgeOk=ref.pymatgenEdges.gap===0?edges.metal:!edges.metal&&Math.abs(edges.gap-ref.pymatgenEdges.gap)<=2*gridStep;
  check(id,'band gap = pymatgen get_gap (±2 grid steps)',edgeOk,`app ${edges.metal?'metal':`${edges.gap.toFixed(4)} eV`} vs pymatgen ${ref.pymatgenEdges.gap.toFixed(4)} eV`);
  integration.push({dataset:ref.id,spin_mode:tdos.spinMode,fermi_energy_eV:tdos.fermiEnergy,integrated_dos_to_fermi:toFermi,numpy_trapz_to_fermi:ref.numpyTrapzToFermi,vasp_idos_at_fermi:ref.vaspIdosAtFermi,electrons:Math.round(toFermi),max_window_relative_error:windowError,smoothing_area_relative_change:areaError,smoothing_vs_pymatgen_max_dev_pct:100*smoothDeviation,savgol_vs_scipy_max_dev:savgolDeviation,average_vs_scipy_max_dev:averageDeviation,point_smoothing_area_relative_change:pointAreaChange,gap_eV:edges.metal?0:edges.gap,pymatgen_gap_eV:ref.pymatgenEdges.gap});
}

let rejected='';try{validatePdosCollection([qeGroups['Cu-pd'][0],vaspUploads['non-spin'].records[0]]);}catch(error){rejected=error.message;}
check('negative controls','mixed spin modes rejected',/cannot be summed/.test(rejected),rejected);
let badCsv='';try{parseDosCsv('Energy_eV,d\n0,1\n-1,2\n','descending.csv');}catch(error){badCsv=error.message;}
check('negative controls','descending plot grid rejected',/strictly increasing/.test(badCsv),badCsv);

// PNG export: true-size layout (as the SVG, 96 px/in) scaled to the DPI, so text keeps its size.
for(const [w,h,dpi] of [[3.3,2.5,600],[6,4,300],[7,5,150],[6,4,72]]){
  const plan=exportPixelPlan({widthIn:w,heightIn:h,dpi});
  const svgW=Math.round(w*96),svgH=Math.round(h*96);
  const textPx=12*plan.pixelWidth/plan.cssWidth, expected=12*dpi/96;
  check('PNG export',`${w} × ${h} in at ${dpi} DPI: ${plan.pixelWidth} × ${plan.pixelHeight} px, same layout as the SVG, 12-px text = ${expected.toFixed(2)} px (${(12*0.75).toFixed(1)} pt)`,
    plan.pixelWidth===Math.round(w*dpi)&&plan.pixelHeight===Math.round(h*dpi)&&Math.abs(plan.cssWidth-svgW)<=0.5&&Math.abs(plan.cssHeight-svgH)<=0.5&&Math.abs(textPx-expected)<=expected*Math.max(0.5/plan.pixelWidth,1e-12)+1e-9,
    `scale ${plan.scale.toFixed(4)}`);
}
// Overlay: per-dataset transforms, difference curve, short names and one spin convention, on the real spin DOSCAR.
{
  const dos=parsePdosUpload('DOSCAR',await readFile(path.join(vaspDirectory,'spin-001','DOSCAR'),'utf8'));
  const result=sumPdosRecords(dos.records,{fermiEnergy:0}),view=createDatasetView(parseDosCsv(pdosResultToCsv(result),'real_spin_all_pdos.csv'));
  const before=JSON.stringify(view.channels),names=Object.keys(view.channels),n0=names[0];
  const o=overlayDataset(view,{shift:-0.75,scale:4});
  check('Overlay','shift and scale act on the drawn copy only: energy + shift and values × scale exactly; the dataset is unchanged',
    o.energy.every((e,i)=>e===view.energy[i]-0.75)&&names.every(n=>o.channels[n].every((v,i)=>v===view.channels[n][i]*4))&&JSON.stringify(view.channels)===before,`${names.length} curves × ${view.energy.length} points`);
  const pk=overlayDataset(view,{normalise:'peak'});
  check('Overlay','peak normalisation: the largest |value| over the drawn curves is exactly 1',Math.max(...Object.values(pk.channels).flatMap(v=>v.map(Math.abs)))===1);
  const half={...view,id:'half',channels:Object.fromEntries(names.map(n=>[n,view.channels[n].map(v=>v/2)]))};
  const self=datasetDifference(view.energy,view.channels[n0],view.energy,view.channels[n0]),diff=datasetDifference(view.energy,view.channels[n0],half.energy,half.channels[n0]);
  check('Overlay',`difference curve: A − A = 0 and A − A/2 = A/2 on all ${view.energy.length} points (${n0})`,self.values.every(v=>v===0)&&diff.values.every((v,i)=>Math.abs(v-view.channels[n0][i]/2)<=1e-12));
  const lin=datasetDifference([0,0.25,0.5,1],[0,0,0,0],[0,1],[3,5]);
  check('Overlay','difference curve: B is linearly interpolated onto A’s energies (B = 3 + 2E)',JSON.stringify(lin.values)===JSON.stringify([-3,-3.5,-4,-5]));
  const neg={...view,id:'neg',channels:Object.fromEntries(names.map(n=>[n,/_down$/i.test(n)?view.channels[n].map(v=>-v):view.channels[n]]))};
  const style=defaultDosStyle(),drawn=d=>buildDosCurves([d],style).map(c=>c.values.map(v=>v+0));
  check('Overlay','one spin convention: a file storing spin-down as negative numbers is drawn exactly like the positive file',JSON.stringify(drawn(neg))===JSON.stringify(drawn(view)));
  check('Overlay','short legend names drop the words shared by every name',JSON.stringify(shortDatasetNames(['2NCB_Fe_atom29_d_pdos','2NCB_Fe_atom29_pd_pdos','2NCB_Fe_atom29_s_pdos']))===JSON.stringify(['d','pd','s']));
}
// Figure renderer (screen, PNG, TIFF, SVG and PDF share it), peak labels and the plotted-data export, on the real spin DOSCAR.
{
  const dos=parsePdosUpload('DOSCAR',await readFile(path.join(vaspDirectory,'spin-001','DOSCAR'),'utf8'));
  const result=sumPdosRecords(dos.records,{fermiEnergy:0}),names=Object.keys(result.channels).filter(n=>!/^LDOS/i.test(n)),energy=result.energy;
  const curves=names.map((n,i)=>({key:n,name:n,legendPlain:n,energy,values:result.channels[n].map(v=>(/_down$/i.test(n)?-Math.abs(v):v)*(i+1)+0.5*i),raw:result.channels[n],color:'#0072b2',lineStyle:'solid',inLegend:true,z:0,fill:{enabled:true,color:'#0072b2',opacity:0.3},baseline:0}));
  const prep={curves,baselines:[],entries:curves.map(c=>({curve:c,text:c.name}))};
  const style={...defaultDosStyle(),xMin:-2,xMax:1,yMin:-1,yMax:2};
  let outside=0,checked=0;
  for(const rotate of [false,true]){
    const vc=new VectorContext(640,420),g=renderDosPanel(vc,640,420,{style:{...style,rotate},prep,title:'bench'});
    for(const it of vc.items.filter(i=>i.kind==='path'&&i.color?.hex?.toLowerCase()==='#0072b2'))for(const c of it.d)for(let k=1;k<c.length;k+=2){checked+=1;if(c[k]<g.left-1e-6||c[k]>g.right+1e-6||c[k+1]<g.top-1e-6||c[k+1]>g.bottom+1e-6)outside+=1;}
  }
  check('Figure renderer',`vector output (SVG/PDF) zoomed to −2…1 eV, −1…2: all ${checked} curve and fill points inside the plot box, normal and rotated`,outside===0&&checked>1000,`${outside} outside`);
  const box={e0:-2,e1:1,d0:-1,d1:2};let onSegment=0,ends=0;
  for(const c of curves){const pts=c.energy.map((e,i)=>[e,c.values[i]]);for(const run of clipPolyline(pts,box))for(const p of [run[0],run.at(-1)]){ends+=1;const i=c.energy.findIndex(e=>e>=p[0]);const j=Math.max(1,i);const t=(p[0]-c.energy[j-1])/(c.energy[j]-c.energy[j-1]||1);const v=c.values[j-1]+t*(c.values[j]-c.values[j-1]);if(Math.abs(v-p[1])<=1e-9*(1+Math.abs(v)))onSegment+=1;}}
  check('Figure renderer',`clipping cuts curves exactly on their straight segments (${ends} run ends checked)`,onSegment===ends&&ends>0,`${onSegment}/${ends}`);
  const total=result.channels[names.find(n=>/up$/i.test(n))||names[0]];
  const brute=[];for(let i=1;i<energy.length-1;i+=1)if(energy[i]>=-6&&energy[i]<=3&&total[i]>0&&total[i]>=total[i-1]&&total[i]>total[i+1])brute.push({e:energy[i],v:total[i]});
  brute.sort((a,b)=>b.v-a.v);const keep=[];for(const c of brute){if(keep.length>=4)break;if(keep.every(o=>Math.abs(o.e-c.e)>=0.4))keep.push(c);}
  const peaks=findPeaks(energy,total,{from:-6,to:3,count:4,minGap:0.4});
  check('Figure renderer','peak labels: the 4 highest maxima in −6…3 eV, 0.4 eV apart, equal a brute-force search',JSON.stringify(peaks.map(p=>p.e))===JSON.stringify(keep.map(p=>p.e).sort((a,b)=>a-b)),peaks.map(p=>p.e.toFixed(2)).join(', '));
  const csv=plottedCurvesCsv(curves).trim().split('\n').filter(l=>!l.startsWith('#')),head=csv[0].split(','),rows=csv.slice(1).map(l=>l.split(','));
  const back=curves.every((c,k)=>c.values.every((v,r)=>Number(rows[r][2*k+1])===v&&Number(rows[r][2*k])===c.energy[r]));
  check('Figure renderer',`"Export plotted data": ${curves.length} curves × ${energy.length} rows read back exactly as drawn (after scale and offset)`,back&&head.length===2*curves.length);
}
// Plot values: occupation and band-centre texts / centre lines (Analysis tab), on the real spin DOSCAR.
{
  const dos=parsePdosUpload('DOSCAR',await readFile(path.join(vaspDirectory,'spin-001','DOSCAR'),'utf8'));
  const result=sumPdosRecords(dos.records,{fermiEnergy:0}),energy=result.energy,names=Object.keys(result.channels).filter(n=>/_(up|down)$/i.test(n)&&!/^LDOS/i.test(n));
  const ds={id:'s1',name:'spin',channels:Object.fromEntries(names.map(n=>[n,result.channels[n]]))};
  const curves=names.map(n=>({key:n,name:n,energy,dataset:ds,color:'#0072b2'}));
  const [eMin,eMax]=[-3.2,0.4],rows=curveStats(curves,eMin,eMax),wi=windowIntegrals(energy,ds.channels,{eMin,eMax});
  let occOk=0,occN=0,cenOk=0,cenN=0,sumOk=0,sumN=0;
  for(const r of rows){const w=wi.find(x=>x.base===r.base);if(!w)continue;const want=r.spin==='up'?w.up:r.spin==='down'?w.down:w.sum;occN+=1;if(Math.abs(r.occ-want)<=1e-9*(1+Math.abs(want)))occOk+=1;
    if(r.spin!=='sum'){const m=bandMoments(energy,ds.channels[`${r.base}_${r.spin}`],{eMin,eMax});cenN+=1;if(Math.abs(r.centre-m.centre)<1e-9&&Math.abs(r.width-m.width)<1e-9)cenOk+=1;}
    else{const u=rows.find(x=>x.base===r.base&&x.spin==='up'),d=rows.find(x=>x.base===r.base&&x.spin==='down');sumN+=1;if(Math.abs(r.occ-u.occ-d.occ)<1e-9&&Math.abs(r.centre-(u.occ*u.centre+d.occ*d.centre)/(u.occ+d.occ))<1e-9)sumOk+=1;}}
  check('Plot values',`occupation in −3.2…0.4 eV = the window integral (↑, |↓|, ↑+↓) for all ${occN} rows`,occOk===occN&&occN>=6,`${occOk}/${occN}`);
  check('Plot values',`centre ε and width W = the PDOS Analyzer band analysis (bandMoments) for all ${cenN} spin rows`,cenOk===cenN&&cenN>=4,`${cenOk}/${cenN}`);
  check('Plot values',`↑+↓ rows: occ = ↑ + ↓ and ε = occupation-weighted ↑/↓ centre (${sumN} orbitals)`,sumOk===sumN&&sumN>=2,`${sumOk}/${sumN}`);
  const scaled={...ds,overlayFactor:3,channels:Object.fromEntries(names.map(n=>[n,ds.channels[n].map(v=>v*3)]))};
  const rows3=curveStats(names.map(n=>({key:n,name:n,energy,dataset:scaled,color:'#000'})),eMin,eMax);
  check('Plot values','overlay scale ×3 is undone: the values are those of the original data',rows3.every((r,i)=>Math.abs(r.occ-rows[i].occ)<1e-9&&Math.abs((r.centre??0)-(rows[i].centre??0))<1e-9));
  const r0=rows[0],style={annotations:[{text:'',link:{kind:'occ',key:r0.key}},{text:'kept',link:{kind:'occ',key:r0.key,edited:true}}],refLines:[{axis:'E',value:0,label:'',link:{kind:'centreLine',key:r0.key,labelled:false}}]};
  refreshLinkedMarks(style,rows,{eMin,eMax});
  const ok1=style.annotations[0].text===occText(r0.name,r0.spin,r0.occ,{eMin,eMax})&&style.annotations[1].text==='kept'&&Math.abs(style.refLines[0].value-r0.centre)<1e-4;
  const rowsB=curveStats(curves,-1,0.4);refreshLinkedMarks(style,rowsB,{eMin:-1,eMax:0.4});
  const ok2=style.annotations[0].text===occText(r0.name,r0.spin,rowsB[0].occ,{eMin:-1,eMax:0.4})&&Math.abs(style.refLines[0].value-rowsB[0].centre)<1e-4&&style.annotations[1].text==='kept';
  check('Plot values','linked text and centre line follow the window; a text edited by hand is kept',ok1&&ok2,style.annotations[0].text);
  const vc=new VectorContext(640,420);renderDosPanel(vc,640,420,{style:{...defaultDosStyle(),...style,xMin:-4,xMax:2},prep:{curves:[],baselines:[],entries:[]},title:''});
  const svg=vc.toSVG({widthPt:480,heightPt:315});
  check('Plot values','the occupation text and centre line are in the vector (SVG/PDF) output',svg.includes('occ')&&svg.length>500);
  const csv=plottedCurvesCsv([{energy:[0,1],values:[1,2],name:'x'}],{notes:['window -1 to 0.4 eV','p↑; 1.0000; -0.5000; 0.2000']});
  check('Plot values','plotted-data CSV header carries the values as # lines',csv.split('\n').filter(l=>l.startsWith('# ')).length===4&&csv.includes('# p↑; 1.0000'));
}
// Legend: long dataset names shortened in the middle; automatic columns keep the legend inside the figure.
{
  const long=['2NCB_Fe_atom29_d_pdos_relaxed_run','2NCB_Fe_atom29_d_pdos_unrelaxed_run'];
  const c=long.map(n=>clipName(n,24));
  check('Legend','long names shortened to 24 letters, still different and keeping start and end',c.every(t=>t.length===24&&t.includes('…'))&&c[0]!==c[1]&&c[0].startsWith('2NCB')&&c[0].endsWith('run'),c.join(' | '));
  const entries=Array.from({length:20},(_,i)=>({text:`dataset ${i} · d↑`}));
  const W=640,H=420,st={...defaultDosStyle(),legendColumns:0,legendPosition:'outside-bottom'};
  const L=legendLayout(entries,st,{maxW:0.9*W,maxH:0.8*H}),L1=legendLayout(entries,{...st,legendColumns:1});
  check('Legend','automatic columns: outside-bottom legend fits the width and is shorter than one column',L.width<=0.9*W&&L.cols>1&&L.height<L1.height,`${L.cols} columns, ${Math.round(L.width)} px of ${W}`);
}
const passed=rules.filter(rule=>rule.status==='pass').length,report={schemaVersion:1,benchmarkType:'End-to-end QE and VASP projected DOS data pipeline',scope:'Raw PDOS/DOSCAR and POSCAR → selection → Fermi alignment → CSV → DOS Plotter → orbital metrics',environment:{timestampUtc:new Date().toISOString(),node:process.version,platform:process.platform,architecture:process.arch,osRelease:os.release(),cpu:os.cpus()[0]?.model??'unavailable'},summary:{datasets:rows.length,qeDatasets:Object.keys(qeGroups).length,vaspDatasets:2,spinDatasets:rows.filter(row=>row.spin_mode==='spin').length,nonSpinDatasets:rows.filter(row=>row.spin_mode==='non-spin').length,rules:rules.length,passed,failed:rules.length-passed,maximumOccupancyError:Math.max(...rows.map(row=>row.occupancy_error)),maximumCentreErrorEv:Math.max(...rows.map(row=>row.centre_error_eV)),integrationDatasets:integration.length,maximumWindowIntegralRelativeError:Math.max(...integration.map(row=>row.max_window_relative_error)),maximumSmoothingVsPymatgenPct:Math.max(...integration.map(row=>row.smoothing_vs_pymatgen_max_dev_pct))},rules,datasets:rows,integration,integrationReference:integrationReference.generator};
const csv=[Object.keys(rows[0]),...rows.map(Object.values)].map(row=>row.map(value=>`"${String(value??'').replaceAll('"','""')}"`).join(',')).join('\n')+'\n',results=path.join(root,'results');await mkdir(results,{recursive:true});await Promise.all([writeFile(path.join(results,'latest-dos-pipeline.json'),JSON.stringify(report,null,2)+'\n'),writeFile(path.join(results,'latest-dos-pipeline-metrics.csv'),csv)]);
console.log(`DOS/PDOS pipeline benchmark: ${passed}/${rules.length} rules passed across ${rows.length} datasets (${report.summary.spinDatasets} spin, ${report.summary.nonSpinDatasets} non-spin).`);
console.log(`Integration: ${integration.map(row=>`${row.dataset} ∫DOS to E_F = ${row.integrated_dos_to_fermi.toFixed(3)} (VASP ${row.vasp_idos_at_fermi.toFixed(3)}, ${row.electrons} e)`).join('; ')}.`);
console.log(`Maximum downstream errors: occupancy ${report.summary.maximumOccupancyError.toExponential(3)}, centre ${report.summary.maximumCentreErrorEv.toExponential(3)} eV.`);
if(passed!==rules.length)process.exitCode=1;
