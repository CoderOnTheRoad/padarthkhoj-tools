// Hover reasons for buttons that are disabled until a step is done (review
// item 10). The reason is shown only while the button is disabled; once it is
// enabled the tooltip we added is removed again, so no stale hints remain.

const REASONS = {
  'btn-create-input': 'Load a CIF file first',
  'im-reset-site': 'Click one active-site atom first',
  'im-lock-view': 'Click one active-site atom first',
  'im-to-anchor': 'Click one active-site atom first',
  'cpb-export': 'Name the pathway and add at least one intermediate first',
  'cpb-use': 'Name the pathway and finish adding intermediates first',
  'bca-xlsx': 'Load ACF.dat with a structure and choose a mode first',
  'pdos-reset-view': 'Load PDOS files first',
  'pdos-csv': 'Load PDOS files first',
  'pdos-png': 'Load PDOS files first',
  'omc-calculate': 'Load PDOS CSV files and choose at least one metric first',
  'omc-csv': 'Calculate first',
  'omc-xlsx': 'Calculate first',
  'zts-csv': 'Calculate first',
  'zts-xlsx': 'Calculate first',
  'qp-zip-cif': 'Load QE output files with a final structure first',
  'qp-zip-pos': 'Load QE output files with a final structure first',
};
const SEND_REASON = 'Select a structure first';

function reasonFor(button) {
  if (REASONS[button.id]) return REASONS[button.id];
  if (button.matches('[data-send]')) return SEND_REASON;
  return '';
}

function update(button) {
  const ours = button.dataset.pkWhy === '1';
  if (button.disabled) {
    if (button.title && !ours) return; // the page set its own tooltip
    const reason = reasonFor(button);
    if (reason) { button.title = reason; button.dataset.pkWhy = '1'; }
  } else if (ours) {
    button.removeAttribute('title');
    delete button.dataset.pkWhy;
  }
}

export function installDisabledHints(root = document) {
  // Disabled buttons still receive mouseover (the shared style keeps
  // pointer-events on), so one delegated listener covers every tool.
  root.addEventListener('mouseover', event => {
    const button = event.target.closest?.('button');
    if (button) update(button);
  });
  // A button enabled while the pointer is still on it gets no new mouseover,
  // so also clear our hint as soon as its disabled state changes.
  new MutationObserver(records => records.forEach(record => {
    if (record.target.tagName === 'BUTTON') update(record.target);
  })).observe(root.body || root, { subtree: true, attributes: true, attributeFilter: ['disabled'] });
}
