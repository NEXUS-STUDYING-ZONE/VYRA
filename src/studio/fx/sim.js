/* CPU particle simulation. No three.js / DOM: runs in Node (tests, batch tooling) and in the browser.
   One ParticleSim per emitter. Structure-of-arrays, fixed capacity (maxParticles), deterministic via seed. */
import { rng, sampleCurve, sampleGradient, clamp } from './curves.js';

const D2R = Math.PI / 180;

export class ParticleSim {
  constructor(em) { this.em = em; this.reset(); }
  reset() {
    const n = this.em.maxParticles;
    this.cap = n; this.count = 0; this.time = 0; this.acc = 0; this.burstDone = new Set();
    this.rand = rng(this.em.seed || 1);
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n); this.life = new Float32Array(n);
    this.size0 = new Float32Array(n); this.rot = new Float32Array(n); this.spin = new Float32Array(n); this.seed = new Float32Array(n);
  }

  /** emission position + direction for the emitter shape, in emitter-local space */
  shapePoint(out) {
    const { shape: s } = this.em, r = this.rand;
    const a = r() * Math.PI * 2, u = r() * 2 - 1, rr = Math.sqrt(r());
    let px = 0, py = 0, pz = 0, dx = 0, dy = 1, dz = 0;
    switch (s.type) {
      case 'sphere': case 'hemisphere': {
        const y = s.type === 'hemisphere' ? Math.abs(u) : u, q = Math.sqrt(1 - y * y);
        dx = q * Math.cos(a); dy = y; dz = q * Math.sin(a);
        const k = s.radius * Math.cbrt(r()); px = dx * k; py = dy * k; pz = dz * k; break; }
      case 'cone': {
        const ang = s.angle * D2R * Math.sqrt(r()), sa = Math.sin(ang);
        dx = sa * Math.cos(a); dy = Math.cos(ang); dz = sa * Math.sin(a);
        px = Math.cos(a) * s.radius * rr; pz = Math.sin(a) * s.radius * rr; break; }
      case 'box': px = (r() - .5) * s.size[0]; py = (r() - .5) * s.size[1]; pz = (r() - .5) * s.size[2]; break;
      case 'disc': px = Math.cos(a) * s.radius * rr; pz = Math.sin(a) * s.radius * rr; break;
      case 'ring': px = Math.cos(a) * s.radius; pz = Math.sin(a) * s.radius; dx = Math.cos(a); dy = 0; dz = Math.sin(a); break;
      default: { const y = u, q = Math.sqrt(1 - y * y); dx = q * Math.cos(a); dy = y; dz = q * Math.sin(a); }   // point: random direction
    }
    out[0] = px; out[1] = py; out[2] = pz; out[3] = dx; out[4] = dy; out[5] = dz; return out;
  }

  spawn(origin) {
    if (this.count >= this.cap) return false;
    const i = this.count++, e = this.em, r = this.rand, p = this._p || (this._p = new Float32Array(6));
    this.shapePoint(p);
    const sp = r.range(e.speed[0], e.speed[1]), w = e.space === 'world' && origin;
    this.pos[i * 3] = p[0] + (w ? origin[0] : 0); this.pos[i * 3 + 1] = p[1] + (w ? origin[1] : 0); this.pos[i * 3 + 2] = p[2] + (w ? origin[2] : 0);
    this.vel[i * 3] = p[3] * sp; this.vel[i * 3 + 1] = p[4] * sp; this.vel[i * 3 + 2] = p[5] * sp;
    this.age[i] = 0; this.life[i] = Math.max(1e-3, r.range(e.life[0], e.life[1]));
    this.size0[i] = r.range(e.size[0], e.size[1]); this.rot[i] = r.range(e.rotation[0], e.rotation[1]) * D2R; this.spin[i] = r.range(e.spin[0], e.spin[1]) * D2R; this.seed[i] = r();
    return true;
  }
  kill(i) {                                               // swap-remove keeps arrays dense
    const l = --this.count; if (i === l) return;
    for (const a of [this.pos, this.vel]) { a[i * 3] = a[l * 3]; a[i * 3 + 1] = a[l * 3 + 1]; a[i * 3 + 2] = a[l * 3 + 2]; }
    for (const a of [this.age, this.life, this.size0, this.rot, this.spin, this.seed]) a[i] = a[l];
  }

  /** advance by dt seconds. `t` is the time inside the effect (for start/duration/bursts); origin only matters for world space */
  step(dt, effectTime = this.time + dt, origin = null) {
    const e = this.em; this.time += dt;
    const active = e.enabled && effectTime >= e.start && (e.loop || effectTime <= e.start + e.duration);
    if (active) {
      this.acc += e.rate * dt;
      while (this.acc >= 1) { this.acc -= 1; this.spawn(origin); }
      e.bursts.forEach((b, bi) => { const key = bi; if (effectTime >= e.start + b.t && !this.burstDone.has(key)) { this.burstDone.add(key); for (let k = 0; k < b.count; k++) this.spawn(origin); } });
    }
    const drag = Math.max(0, 1 - e.drag * dt), g = e.gravity * dt, tu = e.turbulence;
    for (let i = 0; i < this.count; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) { this.kill(i); i--; continue; }
      const j = i * 3;
      if (tu) {                                            // cheap divergence-free-ish wobble, per-particle phase
        const ph = this.seed[i] * 6.2831 + this.age[i] * 3;
        this.vel[j] += Math.sin(ph * 1.3) * tu * dt * 4; this.vel[j + 2] += Math.cos(ph * 0.9) * tu * dt * 4; this.vel[j + 1] += Math.sin(ph * 0.7) * tu * dt * 2;
      }
      this.vel[j + 1] -= g;
      this.vel[j] *= drag; this.vel[j + 1] *= drag; this.vel[j + 2] *= drag;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      this.rot[i] += this.spin[i] * dt;
    }
    return this.count;
  }

  /** is this emitter finished (non-looping, past its duration, no live particles)? */
  get done() { const e = this.em; return !e.loop && this.count === 0 && this.time > e.start + e.duration + 0.01; }

  /** per-particle render values: size, rgb (premultiplied by alpha*intensity for additive) -> out arrays */
  evalParticle(i, out) {
    const e = this.em, k = clamp(this.age[i] / this.life[i]);
    const s = this.size0[i] * sampleCurve(e.sizeCurve, k), a = sampleCurve(e.alphaCurve, k);
    sampleGradient(e.gradient, k, out.c);
    const m = e.blend === 'additive' ? a * out.c[3] * e.intensity : 1;
    out.size = s; out.alpha = a * out.c[3]; out.r = out.c[0] * m; out.g = out.c[1] * m; out.b = out.c[2] * m; return out;
  }
}

/** a whole effect: one sim per emitter + a clock; loops or reports done */
export class EffectSim {
  constructor(fx) { this.fx = fx; this.sims = fx.emitters.map(e => new ParticleSim(e)); this.time = 0; this.playing = true; }
  reset() { this.time = 0; this.sims.forEach(s => s.reset()); }
  step(dt, origin = null) {
    if (!this.playing) return;
    this.time += dt;
    for (const s of this.sims) s.step(dt, this.time, origin);
    if (this.fx.loop && this.time > this.fx.duration) { this.time -= this.fx.duration; this.sims.forEach(s => { s.burstDone.clear(); s.time = s.em.start; }); }
  }
  get done() { return !this.fx.loop && this.time > this.fx.duration && this.sims.every(s => s.count === 0); }
  get liveCount() { return this.sims.reduce((n, s) => n + s.count, 0); }
}
