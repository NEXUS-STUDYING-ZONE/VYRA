# Studio scripting (Python / JavaScript console)

Open with the **Script** button in the top bar or **Ctrl+`**. Paste code, press **Run** (Ctrl+Enter). Works in every workspace; every change is undoable and validated like the UI. The code is kept in localStorage; the **Examples** menu has 5 working scripts.

Python = Pyodide 0.27.7 (CPython in WebAssembly, MPL-2.0), vendored in `public/vendor/pyodide/` (14 MB, loaded on first Run, no network needed). Python sees one object, `studio`:

```python
name = studio.add('effect', 'Fire')                          # preset name or a full dict
studio.set('effect', name, 'emitters.Flames.rate', 90)       # dotted path; list items by name, index or -1
studio.patch('effect', name, {'emitters': {'Embers': {'intensity': 3}}})
studio.add_emitter(name, {'name': 'Sparks', 'texture': 'spark'})
studio.add_track(sk, 'vfx'); studio.add_clip(sk, 'vfx', {'t': 0.2, 'dur': 0.5, 'ref': name})
studio.play('skill', sk); studio.workspace('vfx'); studio.undo(); studio.help()
```
Same API from JavaScript (browser console or tests): `VYRA_API.call('set', {kind:'effect', name:'Fire', path:'emitters.Flames.rate', value:90})`, `await VYRA_API.run(pythonCode)`.

Files: `src/studio/script/{paths,api,python,panel}.js`. `paths.js` is pure and tested (`npm test`). Add a method = add `m_<name>` in `api.js` + a line in `DOCS` (+ argument names in `SIG` of `python.js` if it takes positional args).

Verified (Chromium headless): all 5 example scripts, error message for a wrong path, undo of script edits through the Studio history. Not verified: skill auto-play started from a script, iOS Safari (Pyodide memory), very long scripts.
