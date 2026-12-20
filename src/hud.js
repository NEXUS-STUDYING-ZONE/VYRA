/* HUD behaviour that must work even if the game bundle fails: menu, idle fade, shortcuts. */
const $ = id => document.getElementById(id);
const app = $('app'), menu = $('menu'), btn = $('menuBtn');

function setMenu(open) {
  menu.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (open) menu.querySelector('button')?.focus();
  else if (menu.contains(document.activeElement)) btn.focus();
}
btn.addEventListener('click', () => setMenu(menu.hidden));
document.addEventListener('pointerdown', e => {
  if (!menu.hidden && !menu.contains(e.target) && !btn.contains(e.target)) setMenu(false);
});

/* Contextual HUD: dim the action clusters after 4 s without input; any input restores them. */
let idleT = 0;
const wake = () => { app.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => app.classList.add('idle'), 4000); };
['pointerdown', 'pointermove', 'keydown', 'wheel'].forEach(n => window.addEventListener(n, wake, { passive: true }));
wake();

window.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if (e.code === 'Escape' && !menu.hidden) { setMenu(false); return; }
  if (!e.repeat) {
    if (e.code === 'KeyM') setMenu(menu.hidden);
    else if (e.code === 'KeyC') $('reset').click();
    else if (e.code === 'KeyF') $('fs').click();
  }
  const zoom = d => $('c').dispatchEvent(new WheelEvent('wheel', { deltaY: d, bubbles: true, cancelable: true }));
  if (e.code === 'Equal' || e.code === 'NumpadAdd') zoom(-150);
  if (e.code === 'Minus' || e.code === 'NumpadSubtract') zoom(150);
});

/* Studio entry: opens studio/index.html once the Studio page ships; until then say so instead of landing on a 404. */
$('studio').addEventListener('click', async function () {
  const label = this.textContent;
  try {
    const r = await fetch('studio/index.html', { method: 'HEAD', cache: 'no-store' });
    if (r.ok) { location.href = 'studio/index.html'; return; }
  } catch (_) { /* offline: fall through */ }
  this.textContent = 'الاستوديو قيد التجهيز';
  setTimeout(() => { this.textContent = label; }, 2500);
});
