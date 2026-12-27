/* Python inside the Studio. Pyodide (CPython compiled to WebAssembly, MPL-2.0, vendored in public/vendor/pyodide) runs in the page,
   loaded on first use (about 14 MB, then cached by the browser). Python sees one module, `studio`, which forwards to StudioApi.call. */
export const SIG = {
  list: ['kind'], get: ['kind', 'name'], add: ['kind', 'doc'], set: ['kind', 'name', 'path', 'value'], read: ['kind', 'name', 'path'], patch: ['kind', 'name', 'patch'],
  remove: ['kind', 'name'], select: ['kind', 'name'], duplicate: ['kind', 'name'], add_emitter: ['effect', 'fields'], add_layer: ['sound', 'fields'],
  add_track: ['skill', 'type', 'name'], add_clip: ['skill', 'track', 'clip'], validate: ['kind', 'name'], play: ['kind', 'name'], workspace: ['name'],
  scene_add: ['type', 'fields'], scene_set: ['name', 'fields'], scene_remove: ['name'], scene_select: ['name'], log: ['message', 'level'],
};
const MODULE = `
import json, js
_SIG = ${JSON.stringify(SIG)}
class _Studio:
    """VYRA Studio control. studio.help() lists every method. Positional or keyword args: studio.set('effect','Fire','emitters.Flames.rate',90)"""
    def __getattr__(self, m):
        if m.startswith('_'): raise AttributeError(m)
        def call(*a, **kw):
            args = dict(zip(_SIG.get(m, []), a)); args.update(kw)
            r = json.loads(str(js.vyra_call(m, json.dumps(args))))
            if 'error' in r: raise RuntimeError(r['error'])
            return r['ok']
        call.__name__ = m
        return call
    def __dir__(self): return list(self.help().keys())
studio = _Studio()
`;

let loading = null;
export function loadPython(onStatus = () => {}) {
  if (loading) return loading;
  loading = (async () => {
    const base = new URL('../vendor/pyodide/', document.baseURI).href;
    onStatus('Loading Python (first time only, ~14 MB)…');
    const mod = await import(/* @vite-ignore */ base + 'pyodide.mjs');
    const py = await mod.loadPyodide({ indexURL: base });
    py.FS.writeFile('/home/pyodide/studio.py', MODULE);
    await py.runPythonAsync('from studio import studio');
    return py;
  })();
  loading.catch(() => { loading = null; });
  return loading;
}
