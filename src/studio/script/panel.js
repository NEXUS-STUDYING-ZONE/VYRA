/* Script panel: paste Python (or JavaScript) and press Run (Ctrl+Enter). Works in every workspace; Ctrl+` toggles it. */
import { h, icon } from '../ui/dom.js';
import { loadPython, SIG } from './python.js';
import { toast } from '../ui/dialogs.js';

export const EXAMPLES = {
  'Create a fire effect and tune it': `# new effect from a preset, then tweak it. Everything is undoable (Ctrl+Z).
name = studio.add('effect', 'Fire')
studio.set('effect', name, 'emitters.Flames.rate', 90)
studio.patch('effect', name, {'emitters': {'Embers': {'speed': [1, 3], 'intensity': 3}}})
studio.workspace('vfx')
print(name, studio.read('effect', name, 'emitters.Flames.rate'))`,
  'Add a custom emitter': `fx = studio.add('effect', 'Magic Burst')
em = studio.add_emitter(fx, {'name': 'Sparkles', 'rate': 80, 'texture': 'star', 'life': [0.4, 0.9],
                             'gradient': [{'t': 0, 'c': [1, 1, 1], 'a': 1}, {'t': 1, 'c': [0.4, 0.2, 1], 'a': 1}]})
print('added', em, '->', studio.validate('effect', fx) or 'valid')`,
  'Build a skill from scratch': `fx = studio.add('effect', 'Slash Hit'); snd = studio.add('sound', 'Sword Hit')
sk = studio.add('skill', {'format': 'vyra-skill', 'version': 1, 'name': 'Slash', 'duration': 1, 'tracks': []})
for t in ('vfx', 'sfx', 'shake'): studio.add_track(sk, t)
studio.add_clip(sk, 'vfx', {'t': 0.1, 'dur': 0.5, 'ref': fx})
studio.add_clip(sk, 'sfx', {'t': 0.1, 'dur': 0.4, 'ref': snd})
studio.add_clip(sk, 'shake', {'t': 0.1, 'dur': 0.2, 'params': {'amount': 0.2, 'freq': 30}})
studio.play('skill', sk)`,
  'Scene objects': `n = studio.scene_add('cube', {'name': 'Pillar', 'position': [2, 1, 0], 'scale': [0.5, 2, 0.5], 'color': '#8899aa'})
studio.scene_add('light:point', {'position': [0, 3, 2]})
print(studio.scene_list())`,
  'Project state / list methods': `print(studio.state())
for k, v in studio.help().items(): print(k, '-', v)`,
};
const KEY = 'vyra.studio.script';

export class ScriptPanel {
  constructor({ studio, api, root, topbar }) {
    this.s = studio; this.api = api; this.busy = false;
    window.vyra_call = (m, a) => { try { return JSON.stringify({ ok: this.api.call(m, JSON.parse(a || '{}')) ?? null }); } catch (e) { return JSON.stringify({ error: e.message }); } };
    window.VYRA_API = { call: (m, a) => this.api.call(m, a), run: c => this.run(c), runJS: c => this.runJS(c) };
    this.ed = h('textarea', { class: 'sp-ed', spellcheck: 'false', autocapitalize: 'off', 'aria-label': 'Script editor', placeholder: '# Python. Paste a script here and press Run (Ctrl+Enter).\n# studio.help() lists everything you can control.' });
    try { this.ed.value = localStorage.getItem(KEY) || ''; } catch (_) {}
    this.ed.addEventListener('input', () => { try { localStorage.setItem(KEY, this.ed.value); } catch (_) {} });
    this.ed.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.run(); }
      if (e.key === 'Tab') { e.preventDefault(); const a = this.ed.selectionStart; this.ed.setRangeText('    ', a, this.ed.selectionEnd, 'end'); this.ed.dispatchEvent(new Event('input')); }
    });
    this.out = h('pre', { class: 'sp-out', role: 'log', 'aria-live': 'polite' });
    this.lang = h('select', { class: 'field sm', 'aria-label': 'Language' }, h('option', { value: 'py', text: 'Python' }), h('option', { value: 'js', text: 'JavaScript' }));
    const ex = h('select', { class: 'field', 'aria-label': 'Examples' }, h('option', { value: '', text: 'Examples…' }), Object.keys(EXAMPLES).map(k => h('option', { value: k, text: k })));
    ex.addEventListener('change', () => { if (ex.value) { this.ed.value = EXAMPLES[ex.value]; this.lang.value = 'py'; this.ed.dispatchEvent(new Event('input')); ex.value = ''; this.ed.focus(); } });
    this.runBtn = h('button', { class: 'btn sm primary', type: 'button', onclick: () => this.run() }, icon('chevron', 14), ' Run');
    this.el = h('section', { class: 'scriptpanel', hidden: true, 'aria-label': 'Script console' },
      h('div', { class: 'sp-head' }, h('b', { text: 'Script' }), this.lang, ex, this.runBtn, h('button', { class: 'btn sm', type: 'button', text: 'Clear output', onclick: () => { this.out.textContent = ''; } }),
        h('span', { class: 'grow' }), h('span', { class: 'dim', text: 'Ctrl+Enter run · Ctrl+` toggle' }), h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close script panel', onclick: () => this.toggle(false) }, icon('close', 16))),
      h('div', { class: 'sp-body' }, this.ed, this.out));
    root.append(this.el);
    this.btn = h('button', { class: 'btn sm', type: 'button', title: 'Script console: control the Studio with Python (Ctrl+`)', 'aria-label': 'Script console', onclick: () => this.toggle() }, icon('code', 15), ' Script');
    topbar.querySelector('.grow').after(this.btn);
    addEventListener('keydown', e => { if (e.key === '`' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.toggle(); } });
  }
  toggle(on = this.el.hidden) { this.el.hidden = !on; this.btn.classList.toggle('on', on); if (on) this.ed.focus(); setTimeout(() => this.s.emit('viewChanged'), 0); }
  print(t, cls = '') { const l = h('div', { class: 'sp-line ' + cls, text: t }); this.out.append(l); this.out.scrollTop = this.out.scrollHeight; }
  async run(code = this.ed.value, lang = this.lang.value) {
    if (this.busy || !code.trim()) return; this.busy = true; this.runBtn.disabled = true; this.print(`> ${lang === 'js' ? 'JavaScript' : 'Python'} run`, 'dim');
    try {
      if (lang === 'js') return await this.runJS(code);
      const py = await loadPython(m => this.print(m, 'dim'));
      py.setStdout({ batched: t => this.print(t) }); py.setStderr({ batched: t => this.print(t, 'err') });
      const r = await py.runPythonAsync(code);
      if (r !== undefined && r !== null) this.print(String(py.runPython('repr')(r)));
      this.print('✓ done', 'ok'); return r;
    } catch (e) { const m = String(e.message || e).trim().split('\n').slice(-6).join('\n'); this.print(m, 'err'); toast('Script error: ' + m.split('\n').pop(), 'error', 5000); }
    finally { this.busy = false; this.runBtn.disabled = false; }
  }
  async runJS(code) {
    const log = (...a) => this.print(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
    const r = await new Function('studio', 'print', `return (async()=>{${code}\n})()`)(new Proxy({}, { get: (_, m) => (...a) => { const sig = SIG[m] || []; return this.api.call(m, a.length === 1 && typeof a[0] === 'object' && !Array.isArray(a[0]) ? a[0] : Object.fromEntries(a.map((v, i) => [sig[i] || 'arg' + i, v]))); } }), log);
    this.print('✓ done', 'ok'); return r;
  }
}
