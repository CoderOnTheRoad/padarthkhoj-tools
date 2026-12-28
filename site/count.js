// Counts visits and downloads on the download and installation pages (GoatCounter, no cookies). Nothing personal is sent.
// Version 2 has the same rules in src/lib/visitCount.js; both read the same "do not count me" choice.
(() => {
  const COUNTER = 'https://padarthkhojtools.goatcounter.com/count', OFF = 'skipgc', note = document.querySelector('.count-note');
  if (!/^https:\/\/coderontheroad\.github\.io\/padarthkhoj-tools\//i.test(location.href) || !note) return;
  const off = () => { try { return localStorage.getItem(OFF) === 't'; } catch { return false; } };
  const browserSaysNo = navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';
  const count = (path, title, event, referrer) => {
    if (browserSaysNo || off() || navigator.webdriver) return;
    const q = new URLSearchParams({ p: path, t: title });
    if (event) q.set('e', 'true');
    try { if (referrer && new URL(referrer).host !== location.host) q.set('r', new URL(referrer).origin); } catch { /* no usable address */ }
    q.set('rnd', Math.random().toString(36).slice(2, 7));
    try { navigator.sendBeacon(`${COUNTER}?${q}`); } catch { /* blocked: the page does not mind */ }
  };

  const page = /\/(versions|install)\//.exec(location.pathname)?.[1];
  if (page) count(`/${page}/`, document.title, false, document.referrer);
  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[href]'); if (!link) return;
    const file = /\/downloads\/([\w.-]+)$/.exec(link.pathname)?.[1], branch = /\/archive\/refs\/heads\/(\w+)\.zip$/.exec(link.pathname)?.[1];
    // The Mac and Linux rows share one file, so the row's system is part of the name.
    const os = link.closest('[data-os]')?.dataset.os;
    if (file) count(`download-${file}${os ? `-${os}` : ''}`, `Download ${file}${os ? ` (${os})` : ''}`, true);
    else if (branch) count(`source-${branch}`, `Source code ${branch}`, true);
  });

  const text = document.createElement('span'), button = Object.assign(document.createElement('button'), { type: 'button' });
  const show = () => {
    text.textContent = browserSaysNo ? 'This website counts visits and downloads. Your browser asks not to be tracked, so you are not counted.' : off() ? 'Your visits are not counted. ' : 'This website counts visits and downloads, without cookies. ';
    button.textContent = off() ? 'Count my visits' : 'Do not count my visits';
  };
  button.addEventListener('click', () => { try { if (off()) localStorage.removeItem(OFF); else localStorage.setItem(OFF, 't'); show(); } catch { text.textContent = 'Your browser blocks saved settings, so this choice cannot be kept. '; } });
  show(); note.append(text); if (!browserSaysNo) note.append(button); note.hidden = false;
})();
