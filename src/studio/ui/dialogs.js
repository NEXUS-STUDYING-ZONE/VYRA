import { h, icon } from './dom.js';

/* modal dialogs + toasts. Dialogs fit small screens (max-height, scroll inside) and trap Escape/Enter. */
export function dialog({ title, body, buttons = [{ label: 'Close', primary: true }], width = 440, onClose }) {
  return new Promise(resolve => {
    const prev = document.activeElement;
    const close = v => { back.remove(); document.removeEventListener('keydown', key, true); prev?.focus?.({ preventScroll: true }); onClose?.(); resolve(v); };
    const key = e => {
      if (e.key === 'Escape') { e.stopPropagation(); close(null); }
      else if (e.key === 'Enter' && !e.target.closest('textarea,button') && !e.isComposing) { const p = buttons.find(b => b.primary); if (p) { e.preventDefault(); p.run ? Promise.resolve(p.run()).then(v => v !== false && close(p.value ?? true)) : close(p.value ?? true); } }
    };
    const btns = buttons.map(b => h('button', {
      class: 'btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : ''), type: 'button', text: b.label,
      onclick: async () => { if (b.run) { const r = await b.run(); if (r === false) return; } close(b.value ?? (b.primary ? true : null)); },
    }));
    const box = h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, style: { maxWidth: width + 'px' } },
      h('header', {}, h('b', { text: title }), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => close(null) }, icon('close', 16))),
      h('div', { class: 'dialog-body' }, body),
      buttons.length ? h('footer', {}, btns) : null);
    const back = h('div', { class: 'dialog-back', onpointerdown: e => { if (e.target === back) close(null); } }, box);
    document.body.appendChild(back);
    document.addEventListener('keydown', key, true);
    (box.querySelector('input,select') || btns.find(b => b.classList.contains('primary')) || btns[0])?.focus?.({ preventScroll: true });
  });
}

export async function promptText(title, label, value = '', ok = 'OK') {
  const input = h('input', { type: 'text', value, class: 'field wide', 'aria-label': label, maxlength: 80 });
  const r = await dialog({ title, body: [h('label', { class: 'dlg-label', text: label }), input], buttons: [{ label: 'Cancel' }, { label: ok, primary: true, value: 'ok' }], width: 380 });
  return r === 'ok' ? input.value.trim() : null;
}
export async function confirmDialog(title, message, ok = 'Continue', danger = false) {
  const r = await dialog({ title, body: h('p', { class: 'dlg-text', text: message }), buttons: [{ label: 'Cancel' }, { label: ok, primary: true, danger, value: 'ok' }], width: 400 });
  return r === 'ok';
}

let toastBox;
export function toast(msg, kind = 'info', ms = 3200) {
  if (!toastBox) toastBox = document.body.appendChild(h('div', { class: 'toasts', 'aria-live': 'polite' }));
  const t = h('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status', text: msg });
  toastBox.appendChild(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}
