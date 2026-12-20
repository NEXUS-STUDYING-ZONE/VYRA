import { h, icon, clear } from './dom.js';

/* Menus. An item is { label, run, shortcut, disabled(), checked(), children:[...], sep:true, icon }.
   Groups (children) expand INLINE (works the same with a mouse or a finger; nothing depends on hover). */
let openPop = null;
export function closeMenus() { if (openPop) { openPop.el.remove(); openPop.cleanup(); openPop = null; } }

function renderItems(items, close) {
  const box = h('div', { class: 'menu-list', role: 'menu' });
  for (const it of items) {
    if (it.sep) { box.append(h('div', { class: 'menu-sep', role: 'separator' })); continue; }
    if (it.hidden?.()) continue;
    if (it.children) {
      const sub = h('div', { class: 'menu-sub', hidden: true });
      const row = h('button', { class: 'menu-item group', type: 'button', role: 'menuitem', 'aria-expanded': 'false' },
        h('span', { class: 'mi-l', text: it.label }), icon('chevron', 14));
      row.addEventListener('click', e => { e.stopPropagation(); sub.hidden = !sub.hidden; row.setAttribute('aria-expanded', String(!sub.hidden)); row.classList.toggle('open', !sub.hidden); });
      sub.append(renderItems(it.children, close));
      box.append(row, sub);
      continue;
    }
    const dis = it.disabled?.() ?? false, chk = it.checked?.();
    const b = h('button', { class: 'menu-item' + (dis ? ' disabled' : ''), type: 'button', role: it.checked ? 'menuitemcheckbox' : 'menuitem', 'aria-checked': chk == null ? null : String(!!chk), disabled: dis },
      h('span', { class: 'mi-c' }, chk ? icon('check', 14) : null),
      h('span', { class: 'mi-l', text: it.label }),
      it.shortcut ? h('span', { class: 'mi-s', text: it.shortcut }) : null);
    b.addEventListener('click', e => { e.stopPropagation(); close(); try { Promise.resolve(it.run?.()).catch(err => console.error(err)); } catch (err) { console.error(err); } });
    box.append(b);
  }
  return box;
}

/** open a popup menu anchored under `anchor` (a button) or at a point {x,y} */
export function openMenu(items, anchor, { x, y, align = 'left', onClose } = {}) {
  closeMenus();
  const el = h('div', { class: 'menu-pop', tabindex: '-1' });
  el.append(renderItems(items, closeMenus));
  document.body.append(el);
  const place = () => {
    const vw = innerWidth, vh = innerHeight, r = el.getBoundingClientRect();
    let px, py;
    if (anchor) { const a = anchor.getBoundingClientRect(); px = align === 'right' ? a.right - r.width : a.left; py = a.bottom + 2; }
    else { px = x; py = y; }
    px = Math.max(6, Math.min(px, vw - r.width - 6));
    if (py + r.height > vh - 6) py = Math.max(6, (anchor ? anchor.getBoundingClientRect().top - r.height - 2 : vh - r.height - 6));
    el.style.left = px + 'px'; el.style.top = py + 'px'; el.style.maxHeight = (vh - 12) + 'px';
  };
  place();
  const away = e => { if (!el.contains(e.target) && !(anchor && anchor.contains(e.target))) closeMenus(); };
  const esc = e => { if (e.key === 'Escape') closeMenus(); };
  setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
  document.addEventListener('keydown', esc, true);
  addEventListener('resize', closeMenus);
  openPop = { el, cleanup() { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc, true); removeEventListener('resize', closeMenus); onClose?.(); } };
  return el;
}

/** desktop menubar: File Edit ... ; hovering another title while one is open switches menus */
export function buildMenubar(menus) {
  const bar = h('nav', { class: 'menubar', 'aria-label': 'Main menu' });
  let current = null;
  const show = (btn, m) => { current = btn; bar.querySelectorAll('.mb').forEach(b => b.classList.toggle('on', b === btn)); openMenu(typeof m.items === 'function' ? m.items() : m.items, btn, { onClose: () => { bar.querySelectorAll('.mb').forEach(b => b.classList.remove('on')); current = null; } }); };
  for (const m of menus) {
    const btn = h('button', { class: 'mb', type: 'button', text: m.label, 'aria-haspopup': 'menu' });
    btn.addEventListener('click', () => (current === btn ? closeMenus() : show(btn, m)));
    btn.addEventListener('pointerenter', e => { if (current && current !== btn && e.pointerType === 'mouse') show(btn, m); });
    bar.append(btn);
  }
  return bar;
}

/** compact (tablet) menu: one hamburger button that lists every menu as an expandable group */
export function buildHamburger(menus) {
  const btn = h('button', { class: 'icon-btn menu-burger', type: 'button', 'aria-label': 'Menu', title: 'Menu', 'aria-haspopup': 'menu' }, icon('menu', 20));
  btn.addEventListener('click', () => {
    const items = menus.map(m => ({ label: m.label, children: typeof m.items === 'function' ? m.items() : m.items }));
    openMenu(items, btn);
  });
  return btn;
}
