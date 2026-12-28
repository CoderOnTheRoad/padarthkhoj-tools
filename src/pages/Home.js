// Home: what the app is, where to start, all tools, the article and how it is checked.
import { BENCHMARK, TASKS, TOOL_LINES } from '../lib/homeContent.js';
import { escapeHTML } from '../lib/html.js';
import { bindPaper, paperCard } from '../lib/paper.js';
import { siteLinks } from '../lib/versionMenu.js';
import { bindCountNote, countNote } from '../lib/visitCount.js';

/** Groups and tools as the sidebar shows them, so names and icons are the same in both places. */
function sidebarTools() {
  return [...document.querySelectorAll('#sidebar .nav-group')].map(group => ({
    name: group.getAttribute('aria-label'), colour: group.dataset.grp || 'build',
    tools: [...group.querySelectorAll('.nav-item')].map(el => ({ id: el.dataset.page, name: el.dataset.label || el.querySelector('span:nth-child(2)').textContent.trim(), icon: el.querySelector('.nav-icon').innerHTML })),
  }));
}

export class HomePage {
  constructor(container, appState, navigate) { this.container = container; this.appState = appState; this.navigate = navigate; }

  render() {
    const groups = sidebarTools(), all = new Map(groups.flatMap(g => g.tools.map(t => [t.id, t])));
    const version = document.querySelector('.sidebar-version')?.textContent.trim() || '', site = siteLinks(), away = (href, name, cls = '') => `<a href="${href}"${cls && ` class="${cls}"`} target="_blank" rel="noopener">${name}</a>`;
    this.container.innerHTML = `<div class="home"><div class="home-inner">
      <section class="home-hero" aria-labelledby="home-title">
        <div><h1 id="home-title">Padarthkhoj Tools</h1>
          <p class="home-lead">Prepare, check and analyse DFT work in your browser.</p>
          <div class="home-actions"><button type="button" class="home-btn is-main" data-go="cif-editor">Open a structure</button><button type="button" class="home-btn" data-example>Try an example</button>${away(site.download, 'Download', 'home-btn')}</div>
          <p class="home-facts">Free · Works online without installation · Files stay on your computer · ${away(site.install, 'Installation guide')}</p></div>
        <img class="home-logo" src="./padarthkhoj-logo.webp" width="1128" height="524" alt="Padarthkhoj: AI-DFT Platform for Materials Discovery">
      </section>
      <section aria-labelledby="home-tasks"><h2 id="home-tasks">What do you want to do?</h2>
        <div class="home-tasks">${TASKS.map(task => `<div class="home-task"><h3>${escapeHTML(task.title)}</h3><p>${escapeHTML(task.text)}</p>
          <ul>${task.tools.map(id => `<li><button type="button" data-go="${id}">${escapeHTML(all.get(id)?.name || id)}</button></li>`).join('')}</ul></div>`).join('')}</div></section>
      <section aria-labelledby="home-tools"><h2 id="home-tools">All tools</h2>
        ${groups.map(g => `<div class="home-group" data-grp="${g.colour}"><h3>${escapeHTML(g.name)}</h3><div class="home-grid">${g.tools.map(t => `
          <button type="button" class="home-tool" data-go="${t.id}"><span class="home-icon">${t.icon}</span><span><b>${escapeHTML(t.name)}</b><small>${escapeHTML(TOOL_LINES[t.id] || '')}</small></span></button>`).join('')}</div></div>`).join('')}</section>
      <section aria-labelledby="home-paper"><h2 id="home-paper">Cite this work</h2>${paperCard()}</section>
      <footer class="home-foot"><p>${BENCHMARK.checks} benchmark checks in ${BENCHMARK.suites} suites pass in this version.</p>
        <p>${away(site.download, 'Download')}${away(site.install, 'Installation guide')}${away(site.manual, 'PDF manual')}<a href="https://sites.google.com/view/ematailab/home" target="_blank" rel="noopener">Padarthkhoj Lab</a><button type="button" data-go="developer-profile">Developer</button><a href="https://github.com/CoderOnTheRoad/padarthkhoj-tools" target="_blank" rel="noopener">GitHub</a><span>${escapeHTML(version)}</span></p>${countNote()}</footer>
    </div></div>`;
    bindPaper(this.container); bindCountNote(this.container);
    this.container.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => this.navigate(b.dataset.go)));
    this.container.querySelector('[data-example]').addEventListener('click', () => { this.appState.openExample = true; this.navigate('cif-editor'); });
  }
}
