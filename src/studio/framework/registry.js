import { Emitter } from '../core/emitter.js';

/* Extension registry: the single place where the Studio learns about things it can do. Core features AND future
   systems (VFX, animation, map design) plug in through it, so adding a feature never means editing the shell.

   kinds (see docs/STUDIO_ARCHITECTURE.md):
     workspace  { label, icon?, status:'ready'|'planned', dockTab?, onEnter?, onExit?, order }
     dockTab    { label, render(body, ctx), order, workspaces?:[ids] }
     modifier   { label, defaults, params:[...], apply(mesh, params) }
     objectType { label, create(), category }          // e.g. emitters, spawn points, triggers, terrain patches
     importer / exporter { label, ext:[...], run(...) }
     editTool   { label, key, mode }                    // tools active inside an edit mode                      */
export class Registry extends Emitter {
  constructor() { super(); this.kinds = new Map(); }
  register(kind, id, def) {
    let m = this.kinds.get(kind); if (!m) this.kinds.set(kind, (m = new Map()));
    if (m.has(id)) throw new Error(`Registry: ${kind}/${id} is already registered`);
    m.set(id, { order: 100, ...def, id, kind });
    this.emit('changed', kind);
    return () => { m.delete(id); this.emit('changed', kind); };
  }
  has(kind, id) { return !!this.kinds.get(kind)?.has(id); }
  get(kind, id) { return this.kinds.get(kind)?.get(id) ?? null; }
  list(kind) { return [...(this.kinds.get(kind)?.values() ?? [])].sort((a, b) => a.order - b.order); }
}
