// App-styled messages that replace the browser's alert() pop-up. They stack in
// the bottom-right corner, do not block the page, can be selected and copied,
// and close on ✕ or after a few seconds (errors stay longer).

const LIFETIME = { error: 9000, warning: 6000, success: 3500, info: 4500 };
const ICON = { error: '⚠', warning: '!', success: '✓', info: 'i' };

function stack() {
  let host = document.getElementById('app-messages');
  if (!host) {
    host = document.createElement('div');
    host.id = 'app-messages';
    host.className = 'app-messages';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  return host;
}

/** Show a message. kind: 'error' | 'warning' | 'success' | 'info'. action: { label, run } adds a button. */
export function showMessage(text, kind = 'error', { action = null, lifetime = null } = {}) {
  if (typeof document === 'undefined') return null;
  const box = document.createElement('div');
  box.className = `app-message app-message-${kind}`;
  if (kind === 'error') box.setAttribute('role', 'alert');
  const icon = document.createElement('span');
  icon.className = 'app-message-icon';
  icon.textContent = ICON[kind] || ICON.info;
  const body = document.createElement('div');
  body.className = 'app-message-text';
  body.textContent = String(text ?? '');
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'app-message-close';
  close.setAttribute('aria-label', 'Close message');
  close.textContent = '✕';
  box.append(icon, body, close);
  if (action?.label) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'app-message-action'; b.textContent = action.label;
    b.addEventListener('click', () => { box.remove(); action.run?.(); });
    body.append(document.createElement('br'), b);
  }

  let timer = null;
  const remove = () => { clearTimeout(timer); box.classList.add('leaving'); setTimeout(() => box.remove(), 180); };
  const arm = () => { clearTimeout(timer); timer = setTimeout(remove, lifetime || LIFETIME[kind] || LIFETIME.info); };
  close.addEventListener('click', remove);
  // Selecting text (to copy it) pauses the timer; plain hovering does not, so a
  // message never stays parked over the controls underneath it.
  box.addEventListener('pointerdown', () => clearTimeout(timer));
  box.addEventListener('pointerleave', () => { if (!window.getSelection()?.toString()) arm(); });
  stack().appendChild(box);
  arm();
  return box;
}
