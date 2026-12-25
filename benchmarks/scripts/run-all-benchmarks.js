import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const scriptDirectory=path.dirname(fileURLToPath(import.meta.url)),benchmarkDirectory=path.resolve(scriptDirectory,'..'),projectDirectory=path.resolve(benchmarkDirectory,'..'),resultsDirectory=path.join(benchmarkDirectory,'results');
const suites=[
  {id:'zpe-analytical',name:'ZPE & TS — analytical reference',script:'run-benchmarks.js',args:['--module','zpe-ts'],result:'latest.json'},
  {id:'zpe-excel',name:'ZPE & TS — supplied workbook',script:'run-zpe-excel-benchmark.js',result:'latest-zpe-excel.json'},
  {id:'orbital-real',name:'Real QE orbital metrics',script:'run-orbital-real-benchmark.js',result:'latest-orbital-real.json'},
  {id:'bader-real',name:'QE & VASP Bader analysis',script:'run-bader-real-benchmark.js',result:'latest-bader-real.json'},
  {id:'qe-workflows',name:'QE workflow generation',script:'run-qe-workflow-benchmark.js',result:'latest-qe-workflows.json'},
  {id:'intermediate-maker',name:'Preset Intermediate Maker',script:'run-intermediate-maker-benchmark.js',result:'latest-intermediate-maker.json'},
  {id:'custom-pathways',name:'Custom Pathway Designer',script:'run-custom-pathway-benchmark.js',result:'latest-custom-pathways.json'},
  {id:'dos-pipeline',name:'QE & VASP DOS/PDOS pipeline',script:'run-dos-pipeline-benchmark.js',result:'latest-dos-pipeline.json'},
  {id:'free-energy',name:'Free Energy Diagram Studio',script:'run-free-energy-benchmark.js',result:'latest-free-energy.json'},
  {id:'crystal-pipeline',name:'Crystal Structure pipeline',script:'run-crystal-pipeline-benchmark.js',result:'latest-crystal-pipeline.json'},
  {id:'qe-output',name:'QE Output Studio',script:'run-qe-output-benchmark.js',result:'latest-qe-output.json'},
  {id:'xrd',name:'Powder XRD Simulator',script:'run-xrd-benchmark.js',result:'latest-xrd.json'},
  {id:'image-studio',name:'Structure Image Studio — files & model',script:'run-image-export-benchmark.js',result:'latest-image-export.json'},
  {id:'free-energy-electrochem',name:'Free Energy — electrochemistry (CHE)',script:'run-free-energy-electrochem-benchmark.js',result:'latest-free-energy-electrochem.json'},
  {id:'free-energy-builder',name:'Free Energy — ΔG builder, labels & formats',script:'run-free-energy-builder-benchmark.js',result:'latest-free-energy-builder.json'},
  {id:'structure-formats',name:'Structure file formats & conversion',script:'run-structure-formats-benchmark.js',result:'latest-structure-formats.json'},
  {id:'band-paths',name:'Band-structure k-paths & the pw.x cell',script:'run-band-path-benchmark.js',result:'latest-band-paths.json'},
  {id:'structure-builder',name:'Surface & Molecule Builder',script:'run-structure-builder-benchmark.js',result:'latest-structure-builder.json'},
  {id:'view-tools',name:'Measure & scale tools of the 3D viewers',script:'run-view-tools-benchmark.js',result:'latest-view-tools.json'},
  {id:'undo-project',name:'Undo / redo and project files',script:'run-undo-project-benchmark.js',result:'latest-undo-project.json'},
  {id:'free-energy-batch',name:'Free energies from a reaction and output files',script:'run-free-energy-batch-benchmark.js',result:'latest-free-energy-batch.json'},
  {id:'transform',name:'Move tools: rotate, flip, mirror and align',script:'run-transform-benchmark.js',result:'latest-transform.json'},
  {id:'data-plotter',name:'Data Plotter — curve fitting (NIST StRD), analysis & import',script:'run-data-plotter-benchmark.js',result:'latest-data-plotter.json'},
  {id:'figure-maker',name:'Figure Maker — layouts, building blocks, pictures, export & journal checks',script:'run-figure-maker-benchmark.js',result:'latest-figure-maker.json'},
  {id:'pdos-visual',name:'PDOS Analyzer — structure, picking & band analysis',script:'run-pdos-visual-benchmark.js',result:'latest-pdos-visual.json'},
  {id:'assistant',name:'✦ Assistant — plan checking, navigation & applying',script:'run-assistant-benchmark.js',result:'latest-assistant.json'},
];
const elapsed=[];
console.log(`Padarthkhoj unified benchmark — ${suites.length} suites\n`);
for(const suite of suites){
  const started=process.hrtime.bigint(),run=spawnSync(process.execPath,[path.join(scriptDirectory,suite.script),...(suite.args||[])],{cwd:projectDirectory,encoding:'utf8'}),durationMs=Number(process.hrtime.bigint()-started)/1e6;
  if(run.stdout)process.stdout.write(run.stdout);if(run.stderr)process.stderr.write(run.stderr);
  elapsed.push({id:suite.id,durationMs});
  if(run.status!==0){console.error(`\nUnified benchmark stopped: ${suite.name} failed with exit code ${run.status}.`);process.exit(run.status??1);}
}

const pickError=(id,summary)=>{
  if(id==='zpe-analytical')return{value:0,unit:'declared analytical tolerances',label:'maximum analytical error'};
  if(id==='zpe-excel')return{value:Math.max(summary.maximumAbsoluteWebsiteMinusExcelEv?.zpe||0,summary.maximumAbsoluteWebsiteMinusExcelEv?.ts||0),unit:'eV',label:'maximum workbook deviation'};
  if(id==='orbital-real')return{value:Math.max(summary.maximumIntegralAbsoluteError||0,summary.maximumCentreAbsoluteErrorEv||0,summary.maximumOccupiedIntegralAbsoluteError||0,summary.maximumOccupiedCentreAbsoluteErrorEv||0),unit:'mixed integral/eV',label:'maximum numerical error'};
  if(id==='bader-real')return{value:summary.maximumChargeConservationResidual,unit:'e',label:'maximum charge residual'};
  if(id==='intermediate-maker'||id==='custom-pathways')return{value:summary.maximumBindingErrorA,unit:'Å',label:'maximum binding-distance error'};
  if(id==='dos-pipeline')return{value:Math.max(summary.maximumOccupancyError||0,summary.maximumCentreErrorEv||0),unit:'mixed occupancy/eV',label:'maximum downstream error'};
  if(id==='xrd')return{value:summary.maximumPymatgenIntensityErrorPercent,unit:'% of strongest peak',label:'maximum deviation from pymatgen'};
  if(id==='free-energy-electrochem')return{value:summary.maximumAbsoluteError,unit:'V or eV',label:'maximum deviation from reference'};
  if(id==='free-energy-builder')return{value:summary.maximumAbsoluteError,unit:'eV or Å',label:'maximum deviation from the chosen values'};
  if(id==='band-paths')return{value:summary.maximumDistanceError,unit:'Å⁻¹',label:'maximum distance-from-Γ error'};
  if(id==='structure-builder')return{value:summary.maximumGeometryError,unit:'Å',label:'maximum deviation from ASE slabs'};
  if(id==='data-plotter')return{value:Math.max(summary.maximumParameterRelativeError,summary.maximumSdRelativeError),unit:'relative',label:'largest deviation from NIST certified values'};
  if(id==='figure-maker')return{value:summary.maximumGeometryError,unit:'cm',label:'maximum snap-point / layout geometry error'};
  if(id==='transform')return{value:summary.maximumPositionError,unit:'Å',label:'maximum deviation from ASE'};
  if(id==='view-tools')return{value:Math.max(summary.maximumDistanceError,summary.maximumAngleError),unit:'Å or °',label:'maximum deviation from ASE measurements'};
  if(id==='structure-formats')return{value:summary.maximumGeometryError,unit:'Å',label:'maximum geometry deviation (ASE files and round trips)'};
  if(id==='pdos-visual')return{value:Math.max(summary.maximumDistanceError,summary.maximumMomentError,summary.maximumPositionError),unit:'Å or eV',label:'maximum deviation from ASE / NumPy'};
  return{value:null,unit:'',label:'structural/rule validation'};
};
const normalize=(suite,report)=>{
  const s=report.summary||{};let total=s.rules??s.total,passed=s.passed,workload='',scale='';
  if(suite.id==='bader-real'){total=(s.validDatasets||0)+1;passed=(s.passedValidDatasets||0)+(s.negativeMismatchCase==='pass'?1:0);workload=`${s.validDatasets} valid + mismatch control`;scale=`${s.perAtomRecords} atoms`;}
  if(suite.id==='zpe-analytical'){workload=`${s.total} analytical cases`;scale='frequency spectra';}
  if(suite.id==='zpe-excel'){workload=`${s.total} workbook sheets`;scale='user-supplied reference';}
  if(suite.id==='orbital-real'){total=s.channelMetrics;workload=`${s.files} real QE files`;scale=`${s.channelMetrics} channel metrics`;}
  if(suite.id==='qe-workflows'){workload=`${s.workflows} workflows`;scale=`${s.generatedFiles} generated files`;}
  if(suite.id==='intermediate-maker'){workload=`${s.pathways} pathways`;scale=`${s.placements} placements`;}
  if(suite.id==='custom-pathways'){workload=`${s.uploadedMolecules} molecules × ${s.catalysts} catalysts`;scale=`${s.generatedStructures} structures`;}
  if(suite.id==='dos-pipeline'){workload=`${s.datasets} QE/VASP datasets`;scale=`${s.spinDatasets} spin + ${s.nonSpinDatasets} non-spin`;}
  if(suite.id==='free-energy'){workload=`${s.cases} input formats`;scale=`${s.totalRows} energy states`;}
  if(suite.id==='crystal-pipeline'){workload=`${s.structures} structures`;scale=`${s.totalAtoms} atoms; largest ${s.largestStructureAtoms}`;}
  if(suite.id==='qe-output'){workload=`${s.cases} output scenarios`;scale=`${s.totalEnergyPoints} energy points`;}
  if(suite.id==='xrd'){workload=`${s.structures} structures, ${s.referenceSets} reference sets`;scale=`${s.pymatgenPeaks} pymatgen peaks + ${s.nistLines} NIST lines`;}
  if(suite.id==='free-energy-electrochem'){workload=`${s.cases} reference cases, ${s.presets} presets`;scale=`${s.randomPathways} random pathways`;}
  if(suite.id==='free-energy-builder'){workload=`${s.pathwayTypes} pathway types, real QE output, CSV and CIF formats`;scale=`${s.randomPathways} random pathways, ${s.randomCells} random cells`;}
  if(suite.id==='band-paths'){workload=`${s.cells} cells against ASE, generated inputs for 15 crystals`;scale=`${s.variants} lattice variants`;}
  if(suite.id==='view-tools'){workload=`${s.values} distances, angles and dihedrals against ASE`;scale=`${s.structures} periodic structures`;}
  if(suite.id==='free-energy-batch'){workload=`${s.pathways} random pathways of ${s.mechanisms} mechanisms, ${s.filesMatched} file names, ${s.realOutputs} real pw.x and VASP outputs against ASE`;scale=`${s.rules} rules`;}
  if(suite.id==='data-plotter'){workload=`${s.nistFits} NIST StRD fits (${s.nistDatasets} datasets × 2 starts), peak models, processing, import`;scale=`${s.rules} rules`;}
  if(suite.id==='transform'){workload=`${s.operations} operations on ${s.structures} real structures vs ASE`;scale=`${s.rules} rules`;}
  if(suite.id==='figure-maker'){workload=`${s.pieces} building blocks, ${s.exportSizes} journal page sizes, ${s.plantedProblems} planted journal-check problems, ${s.cleanFigures} clean figures, ${s.undoSteps} undo steps`;scale=`${s.rules} rules`;}
  if(suite.id==='assistant'){workload=`${s.sentences} everyday requests (${s.quickRead} read without a model), ${s.fuzzPlans} random model plans, ${s.tools} tools by name, 8 tools applied`;scale=`${s.rules} rules`;}
  if(suite.id==='undo-project'){workload=`${s.randomSteps} random undo/redo steps, project files of ${s.tools} tools`;scale=`${s.rules} rules`;}
  if(suite.id==='structure-builder'){workload=`${s.slabs} slabs vs ASE, ${s.crystals} crystals vs spglib, ${s.heteroPairs} interfaces vs pymatgen`;scale=`${s.molecules} library molecules`;}
  if(suite.id==='structure-formats'){workload=`${s.aseFiles} ASE files, ${s.qeOutputs} real QE outputs, ${s.ibravValues} ibrav lattices`;scale=`${s.roundTripSources} structures × ${s.formats} formats`;}
  if(suite.id==='pdos-visual'){workload=`${s.neighbourQueries} neighbour queries vs ASE on ${s.neighbourCells} cells, ${s.symmetryCells} cells vs spglib, ${s.momentCases} + ${s.doscarIons*3} band-moment cases vs NumPy`;scale=`${s.rules} rules`;}
  if(suite.id==='image-studio'){workload=`${s.imageFormats} image formats, ${s.images} test images`;scale=`${s.slabCells} slab cells + values files`;}
  const failed=s.failed??Math.max(0,(total??0)-(passed??0)),error=pickError(suite.id,s),durationMs=elapsed.find(item=>item.id===suite.id)?.durationMs??null;
  return{module_id:suite.id,module:suite.name,workload,scale,validation_units:total,passed,failed,pass_rate_percent:total?passed/total*100:0,reported_error:error.value,error_unit:error.unit,error_label:error.label,duration_ms:durationMs,result_file:`benchmarks/results/${suite.result}`};
};
const rows=[];
for(const suite of suites){const report=JSON.parse(await readFile(path.join(resultsDirectory,suite.result),'utf8'));rows.push(normalize(suite,report));}
const totals={modules:rows.length,validationUnits:rows.reduce((sum,row)=>sum+row.validation_units,0),passed:rows.reduce((sum,row)=>sum+row.passed,0),failed:rows.reduce((sum,row)=>sum+row.failed,0),durationMs:rows.reduce((sum,row)=>sum+row.duration_ms,0)};totals.passRate=totals.validationUnits?totals.passed/totals.validationUnits:0;
const environment={timestampUtc:new Date().toISOString(),applicationVersion:JSON.parse(await readFile(path.join(projectDirectory,'package.json'),'utf8')).version,node:process.version,platform:process.platform,architecture:process.arch,osRelease:os.release(),cpu:os.cpus()[0]?.model??'unavailable',logicalCpus:os.cpus().length,totalMemoryBytes:os.totalmem()};
const report={schemaVersion:1,benchmarkType:'Padarthkhoj unified validation benchmark',environment,summary:totals,modules:rows,interpretation:{validationUnit:'A validation unit is a suite-defined independent rule, case, channel metric, or accepted/rejected dataset check.',workbookDeviation:'The Excel comparison records deviation from the user workbook, which uses rounded constants; it is not the analytical-reference error.',timing:'Durations are single-run wall-clock measurements on the recorded environment and should not be treated as formal microbenchmarks.'}};
const csvCell=value=>`"${String(value??'').replaceAll('"','""')}"`,headers=Object.keys(rows[0]),csv=[headers,...rows.map(row=>headers.map(header=>row[header]))].map(row=>row.map(csvCell).join(',')).join('\n')+'\n';
const fmt=value=>value===null||value===undefined?'—':typeof value==='number'?(Math.abs(value)>0&&Math.abs(value)<1e-4?value.toExponential(3):Number(value.toPrecision(6)).toString()):String(value);
const markdown=`# Padarthkhoj unified benchmark summary\n\nGenerated: ${environment.timestampUtc}  \nApplication: v${environment.applicationVersion}  \nEnvironment: ${environment.platform} ${environment.architecture}, Node ${environment.node}\n\n## Overall result\n\n**${totals.passed}/${totals.validationUnits} validation units passed (${(totals.passRate*100).toFixed(2)}%) across ${totals.modules} benchmark suites.**\n\n| Module | Workload | Scale | Passed | Pass rate | Reported error | Runtime (ms) |\n|---|---|---|---:|---:|---|---:|\n${rows.map(row=>`| ${row.module} | ${row.workload} | ${row.scale} | ${row.passed}/${row.validation_units} | ${row.pass_rate_percent.toFixed(2)}% | ${fmt(row.reported_error)} ${row.error_unit} (${row.error_label}) | ${row.duration_ms.toFixed(3)} |`).join('\n')}\n\n## Interpretation notes\n\n- A validation unit is a suite-defined independent rule, analytical case, channel metric, or dataset acceptance/rejection check.\n- The workbook deviation is a comparison with the supplied Excel workbook and includes differences caused by rounded constants. The analytical ZPE reference is reported separately.\n- Runtime values are single-run wall-clock measurements on the recorded machine; use repeated trials for formal performance claims.\n- Every module-specific JSON report contains its detailed provenance, tolerances, cases, and diagnostics.\n`;
await mkdir(resultsDirectory,{recursive:true});const stamp=environment.timestampUtc.replaceAll(':','-').replaceAll('.','-'),base=`unified-benchmark-${stamp}`,json=JSON.stringify(report,null,2)+'\n';await Promise.all([writeFile(path.join(resultsDirectory,'latest-unified.json'),json),writeFile(path.join(resultsDirectory,'latest-unified.csv'),csv),writeFile(path.join(resultsDirectory,'latest-unified.md'),markdown),writeFile(path.join(resultsDirectory,`${base}.json`),json),writeFile(path.join(resultsDirectory,`${base}.csv`),csv),writeFile(path.join(resultsDirectory,`${base}.md`),markdown)]);
console.log(`\nUnified result: ${totals.passed}/${totals.validationUnits} validation units passed across ${totals.modules} suites.`);console.log(`Reports: benchmarks/results/latest-unified.{json,csv,md}`);if(totals.failed)process.exitCode=1;
