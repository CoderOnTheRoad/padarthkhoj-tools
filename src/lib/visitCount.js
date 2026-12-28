// Counts visits and opened tools on the public website (GoatCounter, no cookies). Nothing else is sent: no file names,
// structures, results or typed text. Home shows the number of visits. The downloaded app and local copies never count.
export const COUNTER = 'https://padarthkhojtools.goatcounter.com/count';
const OFF = 'skipgc';   // GoatCounter's own name for "do not count me"; the download and installation pages read it too

/** Is this the public website? */
export const isWebsite = (href = globalThis.location?.href || '') => /^https:\/\/coderontheroad\.github\.io\/padarthkhoj-tools\//i.test(href);

/** Browsers can ask websites not to track; then nothing is counted. */
export const browserSaysNo = (nav = globalThis.navigator) => nav?.globalPrivacyControl === true || nav?.doNotTrack === '1';

export function countingOff(storage) { try { return (storage || globalThis.localStorage).getItem(OFF) === 't'; } catch { return false; } }
export function setCountingOff(off, storage) {
  try { const s = storage || globalThis.localStorage; if (off) s.setItem(OFF, 't'); else s.removeItem(OFF); return true; } catch { return false; }
}

/** The complete address of one count. `referrer` is cut to the website it names. */
export function countURL({ path, title, event = false, referrer = '' }) {
  const q = new URLSearchParams({ p: path, t: title });
  if (event) q.set('e', 'true');
  try { if (referrer) q.set('r', new URL(referrer).origin); } catch { /* no usable address */ }
  q.set('rnd', Math.random().toString(36).slice(2, 7));   // so that no answer comes from a cache
  return `${COUNTER}?${q}`;
}

const counted = new Set();
function count(entry) {
  if (!isWebsite() || browserSaysNo() || countingOff() || globalThis.navigator?.webdriver || counted.has(entry.path)) return false;
  counted.add(entry.path);   // once for each time the app is loaded
  try { return navigator.sendBeacon(countURL(entry)); } catch { return false; }   // blocked or offline: the app does not mind
}

/** The website the visitor came from. The main address forwards to this version and leaves the source in `pk-came-from`. */
export function cameFrom(referrer, session) {
  let from = referrer;
  try { const s = session || globalThis.sessionStorage; from = s.getItem('pk-came-from') ?? referrer; s.removeItem('pk-came-from'); } catch { /* storage blocked */ }
  return isWebsite(from) || /^https:\/\/coderontheroad\.github\.io\/?$/i.test(from) ? '' : from;
}
export const countVisit = () => count({ path: '/v2/', title: 'Padarthkhoj Tools 2', referrer: cameFrom(document.referrer) });
export const countTool = (id, name) => count({ path: `tool-${id}`, title: name, event: true });

/** The line on Home that says what is counted, with the switch. Empty where nothing is counted. */
export function countNote() {
  if (!isWebsite()) return '';
  if (browserSaysNo()) return '<p class="home-count">This website counts visits and opened tools. Your browser asks not to be tracked, so you are not counted.</p>';
  return `<p class="home-count"><span>${noteText()}</span><button type="button" data-count-switch>${switchText()}</button></p>`;
}
const noteText = () => countingOff() ? 'Your visits are not counted.' : 'This website counts visits and opened tools, without cookies. Your files are never sent.';
const switchText = () => countingOff() ? 'Count my visits' : 'Do not count my visits';

/** GoatCounter sends a number as text such as "1 240"; anything unreadable is 0. */
const readCount = answer => { const digits = String(answer?.count ?? '').replace(/[\s\u202f\u00a0,.'’]/g, ''); return /^\d+$/.test(digits) ? Number(digits) : 0; };
/** The line with the numbers. `all` adds up every count: visits, other pages, opened tools and downloads, so one person is in it several times. */
export function visitsText(visitAnswer, allAnswer) {
  const visits = readCount(visitAnswer), all = readCount(allAnswer), n = x => x.toLocaleString('en-US');
  if (!visits) return '';
  return `${n(visits)} ${visits === 1 ? 'visit' : 'visits'}${all > visits ? ` · ${n(all)} page views, tool opens and downloads` : ''} since 28 December 2026`;
}
const ask = path => fetch(`${COUNTER.replace(/count$/, 'counter/')}${encodeURIComponent(path)}.json`, { credentials: 'omit', referrerPolicy: 'no-referrer' })
  .then(r => (r.ok ? r.json() : null)).catch(() => null);   // switched off, blocked or offline: no number
let numbers = null;   // asked once for each time the app is loaded; asking counts nothing
const loadVisits = () => (numbers ??= Promise.all([ask('/v2/'), ask('TOTAL')]).then(answers => visitsText(...answers)));
async function showVisits(root) {
  const line = root.querySelector('.home-count'); if (!line || !isWebsite()) return;
  const text = await loadVisits(); if (text && line.isConnected) line.prepend(Object.assign(document.createElement('span'), { className: 'home-visits', textContent: text }));
}

export function bindCountNote(root) {
  showVisits(root);
  const button = root.querySelector('[data-count-switch]');
  button?.addEventListener('click', () => {
    if (!setCountingOff(!countingOff())) { button.previousElementSibling.textContent = 'Your browser blocks saved settings, so this choice cannot be kept.'; return; }
    button.previousElementSibling.textContent = noteText(); button.textContent = switchText();
  });
}
