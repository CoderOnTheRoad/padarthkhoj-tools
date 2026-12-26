// The one text of the installation guide. build-site.mjs makes the web page /install/ and the PDF manual from it.
import { drawings as d } from './drawings.mjs';

const REPO = 'https://github.com/CoderOnTheRoad/padarthkhoj-tools', NODE_PAGE = 'https://nodejs.org/en/download';
const nodeLink = `<a href="${NODE_PAGE}">nodejs.org/en/download</a>`;
/** Commands to type; the web page adds a Copy button to each line. */
const cmd = (...lines) => lines.map(line => `<div class="cmd"><code>${line}</code></div>`).join('');
const OS = { mac: 'Mac', windows: 'Windows' };

/** v: { number, port, zip, size, winZip, winSize, online, source, sourceFolder } of the version that the guide is written for. */
export function guide(v) {
  const steps = {
    mac: [
      { title: 'Check your Mac', art: d.aboutMac(), text: `<p>Open the Apple menu (top left) and choose <b>About This Mac</b>. You need <b>macOS 13.5 or newer</b>. Macs with an Apple chip and with an Intel chip both work.</p><p>You also need about 500 MB of free space and a current browser: Chrome, Edge, Firefox or Safari.</p>` },
      { title: 'Download Node.js', art: d.nodeSite('mac'), text: `<p>Node.js is a free program that starts the app on your Mac. npm comes with it.</p><p>Open ${nodeLink}. Keep the version marked <b>LTS</b> and choose <b>macOS</b>. Click <b>macOS Installer (.pkg)</b>.</p>` },
      { title: 'Install Node.js', art: d.nodeMac(), text: `<p>Open the downloaded <code>.pkg</code> file. Click <b>Continue</b>, agree to the licence, and click <b>Install</b>. Type the password of your Mac when it asks, then click <b>Close</b>.</p>` },
      { title: 'Check that Node.js works', art: d.checkMac(), text: `<p>Press <kbd>Cmd</kbd> + <kbd>Space</kbd>, type <b>Terminal</b> and press <kbd>Enter</kbd>. Type each line and press <kbd>Enter</kbd>:</p>${cmd('node -v', 'npm -v')}<p>You should see two version numbers. Yours can be newer than in the picture.</p>` },
      { title: 'Download the app', text: `<p><a class="btn main" href="${v.zip}">Download for Mac (${v.size})</a></p><p>Safari unzips the file by itself. With another browser, double-click the zip file in <b>Downloads</b>. Move the new folder to where you want to keep it, for example <b>Documents</b>.</p>` },
      { title: 'Start the app', art: d.folderMac(v.number), text: `<p>Open the folder and double-click <b>start-mac.command</b>. If your Mac blocks it, do step 7 once.</p>` },
      { title: 'If your Mac blocks the file', art: d.blockedMac(), text: `<p>Apple does not know this start file, so macOS stops it the first time. Continue only if you downloaded the zip from this website. Choose one way:</p>
        <p><b>With Terminal</b> (no setting is changed): open Terminal, type <code>cd</code> and a space, drag the app folder into the window and press <kbd>Enter</kbd>. Then type:</p>${cmd('node server.mjs')}
        <p><b>With System Settings:</b> click <b>Done</b> in the warning. Open <b>System Settings › Privacy &amp; Security</b>, scroll down and click <b>Open Anyway</b>. Confirm with your password. Your Mac remembers this.</p>` },
      { title: 'Use the app', art: d.running('mac', v.port), text: `<p>Your browser opens the app at <code>http://localhost:${v.port}</code>. Keep the small Terminal window open while you work.</p><p>If Terminal asks to use files in your Downloads or Documents folder, click <b>Allow</b>. The app is in that folder.</p>` },
    ],
    windows: [
      { title: 'Check your computer', art: d.aboutWindows(), text: `<p>Open <b>Settings › System › About</b>. You need <b>Windows 10 or 11, 64-bit</b>.</p><p>You also need about 500 MB of free space and a current browser: Edge, Chrome or Firefox.</p>` },
      { title: 'Download the app', text: `<p><a class="btn main" href="${v.winZip}">Download for Windows (${v.winSize})</a></p><p>This zip has <b>Node.js inside</b>. You do not need to install anything, and you do not need administrator rights.</p>` },
      { title: 'Extract the zip file', art: d.extract(v.number), text: `<p>Open <b>Downloads</b>. Right-click the zip file, choose <b>Extract All…</b> and click <b>Extract</b>.</p><p>Do not start the app inside the zip file. It works only after extracting.</p>` },
      { title: 'Start the app', art: d.folderWindows(v.number), text: `<p>Open the new folder until you see <b>start-windows.bat</b>. Double-click it. Windows may show the name without <code>.bat</code>.</p>` },
      { title: 'If Windows shows a warning', art: d.blockedWindows(), text: `<p>Windows does not know this start file, so it can warn you the first time. Continue only if you downloaded the zip from this website.</p><p>In the blue window, click <b>More info</b>, then <b>Run anyway</b>. In a small window with the title “Open File – Security Warning”, click <b>Run</b>.</p>` },
      { title: 'Use the app', art: d.running('windows', v.port), text: `<p>Your browser opens the app at <code>http://localhost:${v.port}</code>. Keep the small black window open while you work.</p>` },
    ],
  };
  const everyDay = {
    mac: [['Stop', 'Close the browser tab. In the Terminal window press <kbd>Control</kbd> + <kbd>C</kbd>, then close the window.'], ['Start again', 'Double-click <b>start-mac.command</b>. You do not need the internet; without it, the app uses the fonts of your Mac.'],
      ['Remove', 'Move the app folder to the Trash. Node.js can stay: it does not run by itself.']],
    windows: [['Stop', 'Close the browser tab and the small black window.'], ['Start again', 'Double-click <b>start-windows.bat</b>. You do not need the internet; without it, the app uses the fonts of your computer.'],
      ['Remove', 'Delete the app folder. Nothing else was installed.']],
  };
  const update = ['Update', 'Download the new zip file and start it as before. Then delete the old folder. Your settings stay in the browser. Save your work as project files before you update.'];

  const source = {
    mac: [
      { title: 'Install Node.js', text: `<p>Do steps 2 to 4 of the Mac installation. The source code needs Node.js 20.19 or newer.</p>` },
      { title: 'Download the source code', text: `<p><a class="btn" href="${v.source}">Source code (.zip)</a></p><p>Unzip it. The folder is called <code>${v.sourceFolder}</code>.</p>` },
      { title: 'Open the folder in Terminal', text: `<p>Open Terminal, type <code>cd</code> and a space, drag the folder into the window and press <kbd>Enter</kbd>.</p>` },
      { title: 'Install the packages and start', art: d.sourceRun('mac', v.sourceFolder), text: `${cmd('npm ci', 'npm run dev')}<p>The first line downloads the packages, needs the internet and can take a few minutes. The second starts the app. Open the address it shows, usually <code>http://localhost:5173</code>.</p>` },
    ],
    windows: [
      { title: 'Download Node.js', art: d.nodeSite('windows'), text: `<p>Open ${nodeLink}. Keep the version marked <b>LTS</b> and choose <b>Windows</b>. Click <b>Windows Installer (.msi)</b>. npm comes with it. The source code needs Node.js 20.19 or newer.</p>` },
      { title: 'Install Node.js', art: d.nodeWindows(), text: `<p>Open the downloaded <code>.msi</code> file. Click <b>Next</b>, accept the licence, and keep the folder and the features as they are. Leave the box for extra tools empty. Click <b>Install</b>, then <b>Yes</b> and <b>Finish</b>.</p>` },
      { title: 'Check that Node.js works', art: d.checkWindows(), text: `<p>Open the Start menu, type <b>cmd</b> and open <b>Command Prompt</b>. Type each line and press <kbd>Enter</kbd>:</p>${cmd('node -v', 'npm -v')}<p>You should see two version numbers. Yours can be newer than in the picture.</p>` },
      { title: 'Download the source code', text: `<p><a class="btn" href="${v.source}">Source code (.zip)</a></p><p>Right-click it and choose <b>Extract All</b>. Open the new folder until you see the file <code>package.json</code>.</p>` },
      { title: 'Install the packages and start', art: d.sourceRun('windows', v.sourceFolder), text: `<p>Click the address bar of the folder window, type <b>cmd</b> and press <kbd>Enter</kbd>. Command Prompt opens in this folder. Type:</p>${cmd('npm ci', 'npm run dev')}<p>The first line downloads the packages, needs the internet and can take a few minutes. The second starts the app. Open the address it shows, usually <code>http://localhost:5173</code>.</p>` },
    ],
  };

  const fixes = [   // [systems, what you see, what to do]
    ['mac', '“command not found: node”', 'Close Terminal and open it again. If the message stays, install Node.js again (step 3).'],
    ['windows', '“node is not recognized as an internal or external command”', 'This concerns the source code only. Close Command Prompt and open it again. If the message stays, restart the computer, then install Node.js again.'],
    ['windows', '“npm.ps1 cannot be loaded because running scripts is disabled”', 'You are in PowerShell. Use <b>Command Prompt</b> instead, or type <code>npm.cmd</code> in place of <code>npm</code>.'],
    ['windows', '“The app folder is missing”', 'The start file was opened inside the zip file. Right-click the zip file, choose <b>Extract All…</b> and use the new folder.'],
    ['windows', 'Windows blocks the file and there is no “Run anyway”', `Your computer or your IT department allows only known programs. Do not switch the protection off. <a href="${v.online}">Use the app online</a>.`],
    ['mac windows', 'The browser does not open, or the page is empty', 'Look at the small window: it shows the address, such as <code>http://localhost:' + v.port + '</code>. Type this address in the browser. Opening <code>app/index.html</code> by double-click does not work.'],
    ['mac windows', 'The address has another number', 'The usual port was busy, so the app took the next free one. Use the address in the small window. Saved settings belong to one address: close other copies of the app to get the usual one back.'],
    ['mac windows', '3D structures do not appear', 'The browser needs WebGL. Update the browser, switch on <b>graphics (hardware) acceleration</b> in its settings and restart it. On a remote desktop WebGL is often missing.'],
    ['mac', 'You have no administrator password', `Node.js cannot be installed without it. <a href="${v.online}">Use the app online</a>, or ask your IT department to install Node.js.`],
    ['mac windows', '<code>npm ci</code> stops with an error', 'Check that you are in the folder with <code>package.json</code> and that the internet works, then type <code>npm ci</code> again. Do not use <code>sudo</code>.'],
    ['mac windows', '<code>npm ci</code> cannot connect at a university or company', `The network may use a proxy. Ask the IT department for its address, then type (with your address and port):${cmd('npm config set proxy http://address:port', 'npm config set https-proxy http://address:port')}`],
  ];
  const help = `<p>Open an <a href="${REPO}/issues">issue on GitHub</a>. Write which system you use, the version of the app, the step, and the exact message. A picture of the window helps.</p>`;
  return { steps, everyDay, update, source, fixes, help };
}

const stepList = (steps, id) => `<ol class="steps">${steps.map((s, i) => `<li class="step${s.art ? '' : ' plain'}"${id ? ` id="${id}-${i + 1}"` : ''}><div class="step-text"><h3><span class="n">${i + 1}</span>${s.title}</h3>${s.text}</div>${s.art ? `<figure>${s.art}</figure>` : ''}</li>`).join('')}</ol>`;
const rows = list => `<dl class="rows">${list.map(([name, text]) => `<div><dt>${name}</dt><dd>${text}</dd></div>`).join('')}</dl>`;
const fixList = (g, os) => rows(g.fixes.filter(([systems]) => systems.includes(os)).map(([, see, todo]) => [see, todo]));

/** The part of the web page that belongs to one system. */
export const webPart = (g, os) => `<div class="os-part" data-os="${os}" id="${os}">
  <section><h2>Install on ${OS[os]}</h2>${stepList(g.steps[os], os)}</section>
  <section><h2>Stop, start, update, remove</h2>${rows([...g.everyDay[os].slice(0, 2), g.update, g.everyDay[os][2]])}</section>
  <section id="${os}-problems"><h2>Problems and fixes</h2>${fixList(g, os)}</section>
  <section id="${os}-source"><h2>From the source code</h2><p>Only for people who want to read or change the code.</p>${stepList(g.source[os])}</section>
</div>`;

/** The whole PDF manual (printed by the browser). */
export function manualHTML(g, v, { date, citation, status, logo, css, font, site }) {
  const chapters = [
    ['mac', 'Install on a Mac', stepList(g.steps.mac)], ['windows', 'Install on Windows', stepList(g.steps.windows)],
    ['daily', 'Stop, start, update, remove', `<h3>Mac</h3>${rows(g.everyDay.mac)}<h3>Windows</h3>${rows(g.everyDay.windows)}<h3>Mac and Windows</h3>${rows([g.update])}`],
    ['problems', 'Problems and fixes', `<h3>Mac</h3>${rows(g.fixes.filter(f => f[0] === 'mac').map(f => f.slice(1)))}<h3>Windows</h3>${rows(g.fixes.filter(f => f[0] === 'windows').map(f => f.slice(1)))}<h3>Mac and Windows</h3>${rows(g.fixes.filter(f => f[0] === 'mac windows').map(f => f.slice(1)))}<h3>Still not working?</h3>${g.help}`],
    ['cite', 'Version 1.0.0 and how to cite', `<p>Version 1.0.0 is installed in the same way. Its files and its address (<code>http://localhost:8101</code>) have other numbers. Both versions can stay on one computer, and each keeps its own settings.</p><h3>${status}</h3><p>${citation}</p><p>Please also give the version you used.</p><h3>Licence</h3><p>Padarthkhoj Tools is free software under the GNU General Public License, version 3. The Windows zip also holds Node.js with its own licence, in the folder <code>node</code>.</p>`],
    ['source', 'From the source code', `<p>Only for people who want to read or change the code.</p><h3 class="os">Mac</h3>${stepList(g.source.mac)}<h3 class="os">Windows</h3>${stepList(g.source.windows)}`],
  ];
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Padarthkhoj Tools ${v.number} — Installation manual</title><style>${css.replace('{{font}}', font)}</style></head><body>
  <header class="cover"><img src="${logo}" alt="Padarthkhoj"><h1>Installation manual</h1><p class="sub">Padarthkhoj Tools ${v.number} for Mac and Windows</p><p class="meta">${date}</p>
  <div class="note"><b>You can use the app without installing it.</b><p>Open <a href="${v.online}">${v.online.replace('https://', '')}</a> in your browser. Your files stay on your computer there too. Install the app when you want to work without the internet.</p></div>
  <nav><h2>Contents</h2><ol>${chapters.map(([id, title]) => `<li><a href="#${id}">${title}</a></li>`).join('')}</ol></nav><p class="meta">The drawings are simplified, so your screen can look a little different. The newest manual is at <a href="${site}install/">${site.replace('https://', '')}install/</a>.</p></header>
  ${chapters.map(([id, title, body], i) => `<section class="chapter${['daily', 'cite'].includes(id) ? ' flow' : ''}" id="${id}"><h2>${i + 1}  ${title}</h2>${body}</section>`).join('')}</body></html>`;
}
