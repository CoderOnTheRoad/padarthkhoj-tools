import { openCite } from './lib/paper.js';
import { adoptV1Settings } from './lib/ownStorage.js';
import { countTool, countVisit } from './lib/visitCount.js';
import { bindVersionMenu, versionMenu } from './lib/versionMenu.js';
import { enhanceSidePanel } from './lib/sidePanel.js';
import { applyPendingReset, openResetDialog } from './lib/appReset.js';
import { showMessage } from './lib/notify.js';
import { addToInbox } from './lib/figureHandoff.js';
import { setupSidebarNav } from './lib/sidebarNav.js';
import { watchMainAction } from './lib/mainAction.js';
import { watchStartScreen } from './lib/startScreen.js';
import { setupPolish, watchPolish } from './lib/polish.js';
import { setupThemes, markGroup } from './lib/themes.js';
import { HomePage } from './pages/Home.js';
import { setupAssistant } from './lib/assistant/assistantPanel.js';

// Only the start page is bundled up front; every other tool's code is
// downloaded the first time it is opened (review item 15).
import { installDisabledHints } from './lib/disabledHints.js';
import { installColourSwatches } from './lib/colourSwatches.js';
// ─── Global App State ─────────────────────────────────────────────────────────
const appState = {
  cifData: null,
  cifFilename: null,
  selectedAtom: -1,
  pendingProtocol: null,
  generatedInput: null,   // { text, filename } — passed from CIF Editor to Input Editor
  generatedInputs: null,  // DOS workflow: four coordinated editor files
};

// ─── Page Registry ────────────────────────────────────────────────────────────
const PAGE_CONFIG = {
  'home': {
    hint: 'Choose a tool to start',
    title: 'Home',
    mode: 'HOME',
    modeClass: 'mode-cif',
    load: () => Promise.resolve(HomePage),
  },
  'cif-editor': {
    hint: 'Load a CIF, edit atoms, export QE input',
    title: 'Structure-to-QE Studio',
    mode: 'CIF',
    modeClass: 'mode-cif',
    load: () => import('./pages/CifEditor.js').then(m => m.CifEditorPage),
  },
  'input-editor': {
    hint: 'Edit and check a pw.x input file',
    title: 'QE Input Studio',
    mode: '.in',
    modeClass: 'mode-in',
    load: () => import('./pages/InputEditor.js').then(m => m.InputEditorPage),
  },
  'output-processor': {
    hint: 'Turn QE output into CIF and coordinates',
    title: 'QE Output Studio',
    mode: 'OUT',
    modeClass: 'mode-out',
    load: () => import('./pages/OutputProcessor.js').then(m => m.OutputProcessorPage),
  },
  'vis-multi-cif-generator': {
    hint: 'Generate substitution variants of a structure',
    title: 'Crystal Variant Generator',
    mode: 'VIS',
    modeClass: 'mode-vis',
    load: () => import('./pages/VisMultiCifGenerator.js').then(m => m.VisMultiCifGeneratorPage),
  },
  'structure-gallery': {
    hint: 'View and compare many structures at once',
    title: 'Structure Gallery',
    mode: 'GAL',
    modeClass: 'mode-vis',
    load: () => import('./pages/StructureGallery.js').then(m => m.StructureGalleryPage),
  },
  'image-studio': {
    hint: 'Publication-quality images of crystal structures (PNG, TIFF, JPG)',
    title: 'Structure Image Studio',
    mode: 'IMG',
    modeClass: 'mode-vis',
    load: () => import('./pages/ImageStudio.js').then(m => m.ImageStudioPage),
  },
  'xrd-simulator': {
    hint: 'Theoretical powder XRD patterns from CIF, POSCAR or QE files',
    title: 'Powder XRD Simulator',
    mode: 'XRD',
    modeClass: 'mode-vis',
    load: () => import('./pages/XrdSimulator.js').then(m => m.XrdSimulatorPage),
  },
  'structure-builder': {
    hint: 'Slabs, molecules, clusters and heterostructures',
    title: 'Surface & Molecule Builder',
    mode: 'BLD',
    modeClass: 'mode-cif',
    load: () => import('./pages/StructureBuilder.js').then(m => m.StructureBuilderPage),
  },
  'intermediate-maker': {
    hint: 'Built-in catalytic pathways with anchor placement',
    title: 'Preset Reaction Pathways',
    mode: 'INT',
    modeClass: 'mode-cif',
    load: () => import('./pages/IntermediateMaker.js').then(m => m.IntermediateMakerPage),
  },
  'custom-pathway-builder': {
    hint: 'Reusable user-defined molecular pathways',
    title: 'Custom Pathway Designer',
    mode: 'CPB',
    modeClass: 'mode-cif',
    load: () => import('./pages/CustomPathwayBuilder.js').then(m => m.CustomPathwayBuilderPage),
  },
  'bader-charge-analysis': {
    hint: 'ACF.dat → Excel and charge visualization',
    title: 'Bader Charge Studio',
    mode: 'ACF',
    modeClass: 'mode-out',
    load: () => import('./pages/BaderChargeAnalysis.js').then(m => m.BaderChargeAnalysisPage),
  },
  'free-energy-plotter': {
    hint: 'Plot reaction free-energy diagrams',
    title: 'Free Energy Diagram Studio',
    mode: 'PLT',
    modeClass: 'mode-plt',
    load: () => import('./pages/FreeEnergyPlotter.js').then(m => m.FreeEnergyPlotterPage),
  },
  'pdos-analysis': {
    hint: 'Sum and visualize atom-, species- and orbital-resolved DOS · files stay in your browser',
    title: 'QE & VASP PDOS Analyzer',
    mode: 'PDOS',
    modeClass: 'mode-plt',
    load: () => import('./pages/PdosAnalysis.js').then(m => m.PdosAnalysisPage),
  },
  'scientific-dos-plotter': {
    hint: 'Compare, customize and export DOS/PDOS figures',
    title: 'DOS Plotter',
    mode: 'FIG',
    modeClass: 'mode-plt',
    load: () => import('./pages/ScientificDosPlotter.js').then(m => m.ScientificDosPlotterPage),
  },
  'data-plotter': {
    hint: 'Origin-style worksheet and graphs: import CSV, text or Excel, paste columns, plot and export journal figures',
    title: 'Data Plotter',
    mode: 'PLT',
    modeClass: 'mode-plt',
    load: () => import('./pages/DataPlotter.js').then(m => m.DataPlotterPage),
  },
  'figure-maker': {
    hint: 'Whole figures on a page: lines, arrows, shapes and LaTeX text, with rulers, guides, snapping and layers',
    title: 'Figure Maker',
    mode: 'FIG',
    modeClass: 'mode-plt',
    load: () => import('./pages/FigureMaker.js').then(m => m.FigureMakerPage),
  },
  'orbital-metrics-calculator': {
    hint: 'Occupancy, DOS centre and custom formulas',
    title: 'Orbital Metrics Calculator',
    mode: 'MET',
    modeClass: 'mode-plt',
    load: () => import('./pages/OrbitalMetricsCalculator.js').then(m => m.OrbitalMetricsCalculatorPage),
  },
  'zpe-ts-calculator': {
    hint: 'Quantum harmonic vibrational thermochemistry from frequencies',
    title: 'ZPE & TS Calculator',
    mode: 'VIB',
    modeClass: 'mode-plt',
    load: () => import('./pages/ZpeTsCalculator.js').then(m => m.ZpeTsCalculatorPage),
  },
  'developer-profile': {
    hint: '',
    title: 'Developer',
    mode: 'DEV',
    modeClass: 'mode-cif',
    load: () => import('./pages/DeveloperProfile.js').then(m => m.DeveloperProfilePage),
  },
  'protocol-selector': {
    hint: '',
    title: 'Select Protocol',
    mode: 'PRT',
    modeClass: 'mode-cif',
    load: () => import('./pages/ProtocolSelector.js').then(m => m.ProtocolSelectorPage),
  },
};

// ─── Router ───────────────────────────────────────────────────────────────────
let currentPage = null;
let panelChrome = null;   // resize + hide/show of the open tool's settings panel
let mainActions = null;   // one main button per screen
let startScreen = null;   // what a tool shows before anything is loaded
let polish = null;        // line icons + busy state on the main button
let assistant = null;     // ✦ Assistant panel (every page)

function navigate(pageId) {
  if (!PAGE_CONFIG[pageId]) return;
  const config = PAGE_CONFIG[pageId];
  const previous = document.getElementById('page-content');

  // Destroy previous page
  if (currentPage && currentPage.destroy) currentPage.destroy();
  panelChrome?.dispose(); panelChrome = null; mainActions?.dispose(); mainActions = null; startScreen?.dispose(); startScreen = null; polish?.dispose(); polish = null;
  // A fresh, empty page area for every tool: any listener a tool left on the old one goes with it,
  // so a closed tool can never react to the next tool's clicks or files.
  const content = previous.cloneNode(false);
  previous.replaceWith(content);
  document.body.dataset.page = pageId;   // the toolbar and panel remember their layout per tool
  markGroup(pageId);                       // the tool group's colour (themes with group colours)

  // Update sidebar active state
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.page === pageId);
  });

  // Update topbar
  document.getElementById('topbar-page-title').textContent = config.title;
  const statusTool = document.getElementById('global-status');
  if (statusTool) statusTool.textContent = config.title;
  const statusExtra = document.getElementById('global-status-extra');
  if (statusExtra) statusExtra.textContent = '';
  // Subtitle: the open file where a tool has one, otherwise what the tool does.
  const fileName = pageId === 'cif-editor' ? appState.cifFilename
    : pageId === 'input-editor' ? appState.generatedInput?.filename : null;
  const crumb = document.getElementById('topbar-breadcrumb');
  crumb.textContent = fileName || config.hint || '';
  crumb.title = crumb.textContent;
  document.querySelector('.topbar-sep')?.style.setProperty('visibility', crumb.textContent ? 'visible' : 'hidden');
  if (pageId !== 'cif-editor') {
    // Reset action button for non-CIF pages
    document.getElementById('topbar-action-btn').style.display = 'none';
    document.getElementById('topbar-mode').style.display = 'none';
  }

  // Load the tool's code (first visit only), then instantiate and render it.
  const token = ++navigationToken;
  currentPage = null;
  const show = Factory => {
    if (token !== navigationToken) return; // another tool was picked meanwhile
    content.innerHTML = '';
    const page = new Factory(content, appState, navigate);
    currentPage = page;
    content.pkPage = page;   // the open tool, for debugging and the browser tests
    page.render();
    if (pageId !== 'home' && pageId !== 'developer-profile') countTool(pageId, config.title);
    panelChrome?.dispose(); panelChrome = enhanceSidePanel(content, pageId);
    mainActions?.dispose(); mainActions = watchMainAction(content, pageId);
    startScreen?.dispose(); startScreen = watchStartScreen(content, pageId);
    polish?.dispose(); polish = watchPolish(content);
    assistant?.pageChanged();
    // Add fade-in
    content.classList.remove('fade-in');
    void content.offsetWidth; // reflow
    content.classList.add('fade-in');
  };
  const cached = loadedPages.get(pageId);
  if (cached) { show(cached); return; }
  content.innerHTML = '<div class="page-loading" role="status"><span class="page-loading-spin"></span>Loading ' + config.title + '…</div>';
  loadPage(pageId).then(show).catch(error => {
    if (token !== navigationToken) return;
    console.error(error);
    content.innerHTML = '<div class="pk-empty" style="height:100%"><b>!</b><h3>This tool could not be loaded</h3><p>Check your connection and try again.</p></div>';
  });
}

const loadedPages = new Map();
let navigationToken = 0;
function loadPage(pageId) {
  return PAGE_CONFIG[pageId].load().then(Factory => { loadedPages.set(pageId, Factory); return Factory; });
}
/** Start downloading a tool's code early (hover / focus on its menu item). */
function prefetchPage(pageId) {
  if (PAGE_CONFIG[pageId] && !loadedPages.has(pageId)) loadPage(pageId).catch(() => {});
}

// ─── Global Modal Events ──────────────────────────────────────────────────────
function setupGlobalModals() {
  document.getElementById('btn-proto-cancel').addEventListener('click', () => {
    document.getElementById('proto-modal').classList.remove('open');
  });

  document.getElementById('btn-elem-cancel').addEventListener('click', () => {
    document.getElementById('change-elem-modal').classList.remove('open');
  });

  // Close modals on overlay click
  ['proto-modal', 'change-elem-modal'].forEach(id => {
    document.getElementById(id).addEventListener('click', e => {
      if (e.target.id === id) document.getElementById(id).classList.remove('open');
    });
  });
}

// ─── Global Statusbar ─────────────────────────────────────────────────────────
function setupStatusbar() {
  const bar = document.createElement('div');
  bar.className = 'global-statusbar';
  bar.innerHTML = `
    <span class="status-item ok">
      <span class="status-dot ok"></span>Ready
    </span>
    <span class="status-item" id="global-status">Padarthkhoj Tools</span>
    <span class="status-item status-extra" id="global-status-extra"></span>
    <span class="status-item status-version">${versionMenu('2.0.0')}</span>
  `;
  bindVersionMenu(bar);
  document.querySelector('.main-area').appendChild(bar);
  // Any tool can report its open file or selection: dispatch 'pk-status' with { text }
  window.addEventListener('pk-status', e => { bar.querySelector('#global-status-extra').textContent = e.detail?.text || ''; });
}

// ─── Sidebar Navigation ───────────────────────────────────────────────────────
function setupSidebar() {
  document.querySelectorAll('.nav-item').forEach(el => {
    el.addEventListener('click', e => {
      e.preventDefault();
      navigate(el.dataset.page);
    });
    // Fetch the tool's code while the pointer is on its way to the click.
    el.addEventListener('pointerenter', () => prefetchPage(el.dataset.page));
    el.addEventListener('focus', () => prefetchPage(el.dataset.page));
  });
  document.getElementById('developer-top-button')?.addEventListener('click', () => navigate('developer-profile'));
  document.getElementById('cite-btn')?.addEventListener('click', openCite);
  // The logo and the name lead Home (the lab's website is linked on Home and in Settings).
  document.querySelectorAll('.app-logo, .sb-brand-name').forEach(el => el.addEventListener('click', e => { e.preventDefault(); navigate('home'); setDrawer(false); }));

  // Small screens: the sidebar becomes a slide-in drawer opened from the ☰ button.
  const root = document.documentElement, menuButton = document.getElementById('nav-menu-btn');
  const backdrop = document.getElementById('nav-backdrop'), sidebar = document.getElementById('sidebar');
  const setDrawer = open => {
    root.classList.toggle('nav-open', open);
    backdrop.hidden = !open;
    menuButton?.setAttribute('aria-expanded', String(open));
    if (open) sidebar.querySelector('.nav-item.active, .nav-item')?.focus({ preventScroll: true });
  };
  menuButton?.addEventListener('click', () => {
    // Wide screens with the menu hidden: ☰ brings the panel back instead of opening the drawer
    if (root.classList.contains('sidebar-hidden')) { window.dispatchEvent(new CustomEvent('pk-sidebar', { detail: 'restore' })); return; }
    setDrawer(!root.classList.contains('nav-open'));
  });
  // Minimal menu shows icons only, so give every tool its name on hover
  document.querySelectorAll('.sidebar-nav .nav-item').forEach(el => { if (!el.title) el.title = el.querySelector('span:nth-child(2)')?.textContent.trim() || ''; });
  backdrop?.addEventListener('click', () => setDrawer(false));
  document.querySelectorAll('.nav-item').forEach(el => el.addEventListener('click', () => setDrawer(false)));
  document.getElementById('developer-top-button')?.addEventListener('click', () => setDrawer(false));
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && root.classList.contains('nav-open')) { setDrawer(false); menuButton?.focus(); } });
  matchMedia('(min-width: 901px)').addEventListener('change', event => { if (event.matches) setDrawer(false); });

  // Fade the bottom of the tool menu only while more items are hidden below.
  const nav = document.querySelector('.sidebar-nav');
  if (nav) {
    const updateFade = () => nav.classList.toggle('has-more', nav.scrollTop + nav.clientHeight < nav.scrollHeight - 4);
    nav.addEventListener('scroll', updateFade, { passive: true });
    new ResizeObserver(updateFade).observe(nav);
    updateFade();
  }
}

// ─── Theme Management ──────────────────────────────────────────────────────────
function setupTheme() {
  const toggleBtn = document.getElementById('theme-toggle');
  const icon = toggleBtn.querySelector('.moon-icon');
  const styleBtn = document.getElementById('style-toggle');
  const styleIcon = styleBtn.querySelector('.style-icon');
  const textSizeBtn = document.getElementById('text-size-toggle');
  const textSizeIcon = textSizeBtn.querySelector('.text-size-icon');
  const textSizes = ['compact', 'standard', 'large', 'adaptive'];
  
  // Load preference
  const isLight = localStorage.getItem('pk-theme-light') === 'true';
  if (isLight) {
    document.documentElement.classList.add('light-mode');
    icon.textContent = '☼';
  }
  const isNotebook = localStorage.getItem('pk-style') === 'notebook';
  document.documentElement.classList.toggle('notebook-theme', isNotebook);
  styleBtn.setAttribute('aria-pressed', String(isNotebook));
  styleBtn.title = isNotebook ? 'Switch back to Classic style' : 'Switch to Scientific Notebook style';
  styleIcon.textContent = isNotebook ? '▣' : '✎';

  styleBtn.addEventListener('click', () => {
    const enabled = document.documentElement.classList.toggle('notebook-theme');
    localStorage.setItem('pk-style', enabled ? 'notebook' : 'classic');
    styleBtn.setAttribute('aria-pressed', String(enabled));
    styleBtn.title = enabled ? 'Switch back to Classic style' : 'Switch to Scientific Notebook style';
    styleIcon.textContent = enabled ? '▣' : '✎';
    window.dispatchEvent(new CustomEvent('style-changed', { detail: { style: enabled ? 'notebook' : 'classic' } }));
  });

  const applyTextSize = value => {
    const size = textSizes.includes(value) ? value : 'standard';
    textSizes.forEach(item => document.documentElement.classList.toggle(`text-${item}`, item === size));
    const labels = { compact:'Compact', standard:'Standard', large:'Large', adaptive:'Adaptive' };
    const icons = { compact:'A⁻', standard:'A', large:'A⁺', adaptive:'A↔' };
    textSizeBtn.title = `Text size: ${labels[size]} · click to change`;
    textSizeBtn.setAttribute('aria-label', `Interface text size is ${labels[size]}. Click to change.`);
    textSizeIcon.textContent = icons[size];
    return size;
  };
  let textSize = applyTextSize(localStorage.getItem('pk-text-size') || 'standard');
  textSizeBtn.addEventListener('click', () => {
    textSize = applyTextSize(textSizes[(textSizes.indexOf(textSize) + 1) % textSizes.length]);
    localStorage.setItem('pk-text-size', textSize);
    window.dispatchEvent(new CustomEvent('text-size-changed', { detail: { size: textSize } }));
  });
  
  toggleBtn.addEventListener('click', () => {
    const isNowLight = document.documentElement.classList.toggle('light-mode');
    localStorage.setItem('pk-theme-light', isNowLight);
    icon.textContent = isNowLight ? '☼' : '☾';
    
    // Dispatch event so active components (like ThreeViewer) can update
    window.dispatchEvent(new CustomEvent('theme-changed', { detail: { isLight: isNowLight } }));
  });
}

function setupComfort() {
  const root=document.documentElement,backdrop=document.getElementById('comfort-backdrop');
  const typePresets={current:{page:17,panel:14,section:11,label:10,input:10,button:10,helper:9,table:10,filename:10,badge:9,editor:13,toolbar:10},standard:{page:20,panel:16,section:13,label:12,input:13,button:13,helper:11,table:12,filename:12,badge:10,editor:14,toolbar:11},comfortable:{page:22,panel:18,section:14,label:13,input:14,button:14,helper:12,table:13,filename:13,badge:11,editor:15,toolbar:12},presentation:{page:24,panel:20,section:16,label:14,input:16,button:16,helper:13,table:15,filename:15,badge:12,editor:17,toolbar:14},accessibility:{page:26,panel:22,section:18,label:16,input:18,button:18,helper:15,table:17,filename:17,badge:14,editor:19,toolbar:16}};
  const defaults={density:'standard',uploadtext:'standard',sidebar:'full',accent:'mineral',contrast:'standard',motion:'reduced',guidance:'standard',mono:'code',numbers:'tabular',sticky:true,typography:{enabled:false,preset:'current',sizes:{...typePresets.current}}};
  let saved;try{saved=JSON.parse(localStorage.getItem('pk-comfort')||'{}');}catch{saved={};}let prefs={...defaults,...saved,typography:{...defaults.typography,...saved.typography,sizes:{...defaults.typography.sizes,...saved.typography?.sizes}}};
  const groups={density:['comfortable','standard','compact','dense'],uploadtext:['small','standard','large','adaptive'],sidebar:['full','compact','hidden'],accent:['mineral','teal','copper','indigo','burgundy','graphite'],contrast:['soft','standard','high'],motion:['full','reduced','none'],guidance:['beginner','standard','expert'],mono:['code','data','technical'],numbers:['standard','tabular','emphasized']};
  const narrow=matchMedia('(max-width: 900px)');const apply=()=>{Object.entries(groups).forEach(([key,values])=>values.forEach(value=>root.classList.toggle(`${key}-${value}`,(key==='sidebar'&&narrow.matches?'full':prefs[key])===value)));document.querySelectorAll('[data-sidebar-mode]').forEach(b=>{const on=b.dataset.sidebarMode===prefs.sidebar;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));});root.classList.toggle('sticky-actions',Boolean(prefs.sticky));root.classList.toggle('custom-typography',Boolean(prefs.typography.enabled));Object.entries(prefs.typography.sizes).forEach(([key,value])=>root.style.setProperty(`--type-${key}`,`${value}px`));localStorage.setItem('pk-comfort',JSON.stringify(prefs));backdrop.querySelectorAll('[data-comfort]').forEach(control=>{const key=control.dataset.comfort;if(control.type==='checkbox')control.checked=Boolean(prefs[key]);else control.value=prefs[key];});backdrop.querySelector('#typography-enabled').checked=Boolean(prefs.typography.enabled);backdrop.querySelector('#typography-preset').value=prefs.typography.preset;backdrop.querySelectorAll('[data-type-size]').forEach(input=>input.value=prefs.typography.sizes[input.dataset.typeSize]);};
  const open=()=>{apply();backdrop.hidden=false;backdrop.querySelector('select,button')?.focus();};
  const close=()=>{backdrop.hidden=true;};
  document.getElementById('comfort-toggle').addEventListener('click',open);document.getElementById('comfort-float').addEventListener('click',open);document.getElementById('comfort-close').addEventListener('click',close);document.getElementById('comfort-done').addEventListener('click',close);backdrop.addEventListener('click',event=>{if(event.target===backdrop)close();});
  backdrop.querySelectorAll('[data-comfort]').forEach(control=>control.addEventListener('change',()=>{prefs[control.dataset.comfort]=control.type==='checkbox'?control.checked:control.value;apply();}));
  document.getElementById('comfort-reset').addEventListener('click',()=>{prefs={...defaults,typography:{...defaults.typography,sizes:{...typePresets.current}}};root.classList.remove('focus-mode');apply();});
  backdrop.querySelector('#typography-enabled').addEventListener('change',event=>{prefs.typography.enabled=event.target.checked;apply();});
  backdrop.querySelector('#typography-preset').addEventListener('change',event=>{const preset=event.target.value;prefs.typography.preset=preset;if(typePresets[preset])prefs.typography.sizes={...typePresets[preset]};apply();});
  backdrop.querySelectorAll('[data-type-size]').forEach(input=>input.addEventListener('input',()=>{const key=input.dataset.typeSize,value=Math.max(Number(input.min),Math.min(Number(input.max),Number(input.value)||Number(input.min)));prefs.typography.enabled=true;prefs.typography.preset='custom';prefs.typography.sizes[key]=value;apply();}));
  backdrop.querySelector('#typography-reset').addEventListener('click',()=>{prefs.typography={enabled:false,preset:'current',sizes:{...typePresets.current}};apply();});
  const focusButton=document.getElementById('comfort-focus');const syncFocus=()=>{focusButton.textContent=root.classList.contains('focus-mode')?'Exit focus mode':'Enter focus mode';};focusButton.addEventListener('click',()=>{root.classList.toggle('focus-mode');syncFocus();close();});
  window.addEventListener('keydown',event=>{if(event.key==='Escape'){if(!backdrop.hidden)close();else if(root.classList.contains('focus-mode')){root.classList.remove('focus-mode');syncFocus();}}if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='b'){event.preventDefault();setSidebar(prefs.sidebar==='hidden'?'restore':'hidden');}});
  // Panel size switch (Full / Minimal / Hidden); the last visible size is remembered for ☰ and Ctrl+B
  const setSidebar=mode=>{if(mode==='restore')mode=prefs.sidebarLast||'full';if(mode!=='hidden')prefs.sidebarLast=mode;prefs.sidebar=mode;apply();};
  document.querySelectorAll('[data-sidebar-mode]').forEach(b=>b.addEventListener('click',()=>setSidebar(b.dataset.sidebarMode)));
  window.addEventListener('pk-sidebar',event=>setSidebar(event.detail));
  narrow.addEventListener('change',apply);
  backdrop.querySelector('[data-comfort="sidebar"]')?.addEventListener('change',()=>{if(prefs.sidebar!=='hidden')prefs.sidebarLast=prefs.sidebar;});
  apply();syncFocus();
}

// ─── Init ─────────────────────────────────────────────────────────────────────
function init() {
  const resetMode = applyPendingReset();   // must run before anything reads saved settings
  adoptV1Settings();
  setupThemes();                           // colour theme first, so nothing flashes in the wrong colours
  setupTheme();
  setupComfort();
  setupGlobalModals();
  setupStatusbar();
  setupSidebar();
  setupSidebarNav();
  setupPolish();
  installDisabledHints();
  installColourSwatches();
  document.getElementById('app-reset')?.addEventListener('click', openResetDialog);
  assistant = setupAssistant({ pageConfig: PAGE_CONFIG, navigate, pageId: () => document.body.dataset.page, page: () => currentPage });
  if (resetMode) setTimeout(() => showMessage(resetMode === 'all' ? 'App reset: all saved data deleted.' : 'App reset: layout & look restored to the defaults.', 'success'), 400);
  // Every 3D viewer's dock has an "Open in Image Studio" button.
  window.addEventListener('pk-open-image-studio', event => { appState.pendingStudio = event.detail; navigate('image-studio'); });
  // "Open in Builder" from any tool: the structure opens as a new window of the Surface & Molecule Builder
  window.addEventListener('pk-open-plotter', event => { appState.pendingPlot = event.detail; navigate('data-plotter'); });
  // "Send to Figure Maker": graphs wait here until the Figure Maker opens (the sending tool stays open)
  window.addEventListener('pk-send-figure', event => {
    appState.figureInbox = addToInbox(appState.figureInbox, event.detail);
    const n = appState.figureInbox.length;
    showMessage(`“${event.detail.name}” is ready for the Figure Maker${n > 1 ? ` (${n} waiting)` : ''}. Send more, or open it now.`, 'success', { action: { label: 'Open Figure Maker', run: () => navigate('figure-maker') } });
  });
  // Figure Maker → "Edit in <tool>": open the tool and hand it the graph's project
  window.addEventListener('pk-edit-in-tool', event => {
    const edit = event.detail; navigate(edit.page);
    setTimeout(() => { try { currentPage?.openFromFigure?.(edit); } catch (err) { showMessage(err.message || String(err)); } }, 60);
  });
  // "Send to DOS Plotter": DOS tables wait here until the DOS Plotter opens (the sending tool stays open)
  window.addEventListener('pk-send-dos', event => {
    const names = new Set(event.detail.map(item => item.name));
    appState.dosInbox = [...(appState.dosInbox || []).filter(item => !names.has(item.name)), ...event.detail];
    const n = appState.dosInbox.length;
    const what = event.detail.length === 1 ? `“${event.detail[0].name}” is` : `${event.detail.length} DOS tables are`;
    showMessage(`${what} ready for the DOS Plotter${n > event.detail.length ? ` (${n} waiting)` : ''}. Send more, or open it now.`, 'success', { action: { label: 'Open DOS Plotter', run: () => navigate('scientific-dos-plotter') } });
  });
  window.addEventListener('pk-open-builder', event => { appState.pendingStructure = { target: 'structure-builder', ...event.detail }; navigate('structure-builder'); });
  // a builder window popped out into its own browser window
  if (/^#builder-popout=/.test(location.hash)) { document.documentElement.classList.add('pk-popout'); navigate('structure-builder'); }
  else { countVisit(); navigate('home'); }  // default page
}

init();
