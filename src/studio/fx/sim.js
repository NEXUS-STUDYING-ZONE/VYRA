/* CPU particle simulation. No three.js / DOM: runs in Node (tests, batch tooling) and in the browser.
   One ParticleSim per emitter. Structure-of-arrays, fixed capacity (maxParticles), deterministic via seed.
   Modules (Niagara-style, applied in this order each step): emission (rate x rateCurve, bursts, shape + direction) ->
   forces (gravity, acceleration, noise, vortex, attractor) -> drag -> integrate (x speedCurve x timeScale) -> ground collision -> death events. */
import { rng, sampleCurve, sampleGradient, clamp } from './curves.js';

const D2R = Math.PI / 180;
const FL = { none: 1, '2x2': 2, '4x4': 4, '8x8': 8 };

/** rotation taking +Y to unit vector d (Rodrigues), written to a 3x3 row-major array */
function basisFromY(d, m) {
  const [x, y, z] = d, l = Math.hypot(x, y, z) || 1, dx = x / l, dy = y / l, dz = z / l;
  if (dy > 0.9999) { m.set([1, 0, 0, 0, 1, 0, 0, 0, 1]); return m; }
  if (dy < -0.9999) { m.set([1, 0, 0, 0, -1, 0, 0, 0, -1]); return m; }
  const ax = dz, az = -dx, s = Math.hypot(ax, az), c = dy, k = (1 - c) / (s * s), ux = ax / s, uz = az / s;   // axis = Y x d, u.y = 0
  m.set([c + ux * ux * (1 - c), -uz * s, ux * uz * (1 - c), uz * s, c, -ux * s, ux * uz * (1 - c), ux * s, c + uz * uz * (1 - c)]);
  return m;
}
const nz = (x, y, z) => Math.sin(x * 1.7 + Math.sin(y * 2.3 + z)) * Math.cos(z * 1.3 + Math.sin(x * 0.9)) ;   // cheap smooth pseudo-noise in [-1,1]

const ZERO = [0, 0, 0];
export class ParticleSim {
  constructor(em) { this.em = em; this.reset(); }
  reset() {
    const n = this.em.maxParticles;
    this.cap = n; this.count = 0; this.time = 0; this.acc = 0; this.burstDone = new Set(); this.deaths = []; this.hits = []; this.pending = 0; this.colliders = []; this.origin = null; this.mods = { scale: 1, speed: 1, intensity: 1, rate: 1, life: 1, tint: [1, 1, 1] };
    this.rand = rng(this.em.seed || 1); this.basis = basisFromY(this.em.direction || [0, 1, 0], new Float32Array(9));
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n); this.life = new Float32Array(n);
    this.size0 = new Float32Array(n); this.rot = new Float32Array(n); this.spin = new Float32Array(n); this.seed = new Float32Array(n);
    this.frame0 = new Float32Array(n); this.fps = new Float32Array(n);
    this.lastOrigin = null;
    const T = this.em.trail; this.S = T?.enabled ? Math.max(1, Math.min(48, T.segments | 0)) : 0;      // trail history: S past positions per particle, newest first
    this.hist = this.S ? new Float32Array(n * this.S * 3) : null; this.hn = this.S ? new Uint8Array(n) : null; this.hacc = 0;
  }

  /** emission position + direction for the emitter shape, in emitter-local space (before the `direction` rotation) */
  shapePoint(out) {
    const { shape: s } = this.em, r = this.rand, partial = clamp(s.partial ?? 1, 0.01, 1);
    const a = r() * Math.PI * 2 * partial, u = r() * 2 - 1, surf = s.style === 'surface', rr = surf ? 1 : Math.sqrt(r());
    let px = 0, py = 0, pz = 0, dx = 0, dy = 1, dz = 0, radial = false;
    switch (s.type) {
      case 'sphere': case 'hemisphere': {
        const y = s.type === 'hemisphere' ? Math.abs(u) : u, q = Math.sqrt(1 - y * y);
        dx = q * Math.cos(a); dy = y; dz = q * Math.sin(a); const k = s.radius * (surf ? 1 : Math.cbrt(r())); px = dx * k; py = dy * k; pz = dz * k; radial = true; break; }
      case 'cone': {
        const ang = s.angle * D2R * Math.sqrt(r()), sa = Math.sin(ang);
        dx = sa * Math.cos(a); dy = Math.cos(ang); dz = sa * Math.sin(a); px = Math.cos(a) * s.radius * rr; pz = Math.sin(a) * s.radius * rr; break; }
      case 'box': { px = (r() - .5) * s.size[0]; py = (r() - .5) * s.size[1]; pz = (r() - .5) * s.size[2];
        if (surf) { const f = Math.floor(r() * 3), sg = r() < .5 ? -.5 : .5; if (f === 0) px = sg * s.size[0]; else if (f === 1) py = sg * s.size[1]; else pz = sg * s.size[2]; } break; }
      case 'disc': px = Math.cos(a) * s.radius * rr; pz = Math.sin(a) * s.radius * rr; break;
      case 'ring': px = Math.cos(a) * s.radius; pz = Math.sin(a) * s.radius; dx = Math.cos(a); dy = 0; dz = Math.sin(a); break;
      default: { const q = Math.sqrt(1 - u * u); dx = q * Math.cos(a); dy = u; dz = q * Math.sin(a); radial = true; }
    }
    if (radial && s.type !== 'point' && s.inout === 'inward') { dx = -dx; dy = -dy; dz = -dz; }
    else if (radial && s.type !== 'point' && s.inout === 'both' && r() < 0.5) { dx = -dx; dy = -dy; dz = -dz; }
    out[0] = px; out[1] = py; out[2] = pz; out[3] = dx; out[4] = dy; out[5] = dz; return out;
  }

  spawn(origin, ownerVel = null, at = null) {
    if (this.count >= this.cap) return false;
    const i = this.count++, e = this.em, r = this.rand, p = this._p || (this._p = new Float32Array(6)), B = this.basis;
    this.shapePoint(p);
    const rot = (x, y, z, o) => { o[0] = B[0] * x + B[1] * y + B[2] * z; o[1] = B[3] * x + B[4] * y + B[5] * z; o[2] = B[6] * x + B[7] * y + B[8] * z; };
    const P = this._q || (this._q = [0, 0, 0]), V = this._v || (this._v = [0, 0, 0]);
    rot(p[0], p[1], p[2], P); rot(p[3], p[4], p[5], V);
    const M = this.mods, sp = r.range(e.speed[0], e.speed[1]) * M.speed * M.scale, w = e.space === 'world' && origin, j = i * 3, inh = e.velocityInheritance || 0;
    const ox = at ? at[0] : w ? origin[0] : 0, oy = at ? at[1] : w ? origin[1] : 0, oz = at ? at[2] : w ? origin[2] : 0;
    this.pos[j] = P[0] * M.scale + ox; this.pos[j + 1] = P[1] * M.scale + oy; this.pos[j + 2] = P[2] * M.scale + oz;
    this.vel[j] = V[0] * sp + (ownerVel ? ownerVel[0] * inh : 0); this.vel[j + 1] = V[1] * sp + (ownerVel ? ownerVel[1] * inh : 0); this.vel[j + 2] = V[2] * sp + (ownerVel ? ownerVel[2] * inh : 0);
    if (this.S) this.hn[i] = 0;
    this.age[i] = 0; this.life[i] = Math.max(1e-3, r.range(e.life[0], e.life[1]) * M.life);
    this.size0[i] = r.range(e.size[0], e.size[1]) * M.scale; this.rot[i] = r.range(e.rotation[0], e.rotation[1]) * D2R; this.spin[i] = r.range(e.spin[0], e.spin[1]) * D2R; this.seed[i] = r();
    const fb = e.flipbook, N = (FL[fb?.layout] || 1) ** 2; this.frame0[i] = fb?.startRandom ? Math.floor(r() * N) : 0; this.fps[i] = fb ? r.range(fb.fps[0], fb.fps[1]) : 0;
    return true;
  }
  kill(i) {                                               // swap-remove keeps arrays dense
    const l = --this.count; if (i === l) return;
    for (const a of [this.pos, this.vel]) { a[i * 3] = a[l * 3]; a[i * 3 + 1] = a[l * 3 + 1]; a[i * 3 + 2] = a[l * 3 + 2]; }
    for (const a of [this.age, this.life, this.size0, this.rot, this.spin, this.seed, this.frame0, this.fps]) a[i] = a[l];
    if (this.S) { this.hn[i] = this.hn[l]; this.hist.copyWithin(i * this.S * 3, l * this.S * 3, (l + 1) * this.S * 3); }
  }

  /** Scene colliders in WORLD space: { type:'sphere', c:[x,y,z], r } | { type:'box', c:[x,y,z], h:[hx,hy,hz], R:[9 numbers, row-major world->local rows = box axes] }.
      Returns true when the particle was killed. Resolves penetration, reflects velocity (bounce), damps tangential velocity (friction), bleeds spin, reports hits to onCollision. */
  collideScene(i, hasHit, hasDeath, off) {
    const cd = this.em.collide, j = i * 3, P = this.pos, V = this.vel; let hit = false, vn0 = 0;
    for (const c of this.colliders) {
      const px = P[j] + off[0], py = P[j + 1] + off[1], pz = P[j + 2] + off[2]; let nx, ny, nz, pen;
      if (c.type === 'sphere') { const dx = px - c.c[0], dy = py - c.c[1], dz = pz - c.c[2], l = Math.hypot(dx, dy, dz); if (l >= c.r) continue; const inv = l > 1e-6 ? 1 / l : 0; nx = inv ? dx * inv : 0; ny = inv ? dy * inv : 1; nz = inv ? dz * inv : 0; pen = c.r - l; }
      else {
        const R = c.R, dx = px - c.c[0], dy = py - c.c[1], dz = pz - c.c[2];                       // R rows are the box axes in world space
        const lx = R[0] * dx + R[1] * dy + R[2] * dz, ly = R[3] * dx + R[4] * dy + R[5] * dz, lz = R[6] * dx + R[7] * dy + R[8] * dz;
        const ax = c.h[0] - Math.abs(lx), ay = c.h[1] - Math.abs(ly), az = c.h[2] - Math.abs(lz); if (ax <= 0 || ay <= 0 || az <= 0) continue;
        let lnx = 0, lny = 0, lnz = 0; if (ax <= ay && ax <= az) { lnx = lx < 0 ? -1 : 1; pen = ax; } else if (ay <= az) { lny = ly < 0 ? -1 : 1; pen = ay; } else { lnz = lz < 0 ? -1 : 1; pen = az; }
        nx = R[0] * lnx + R[3] * lny + R[6] * lnz; ny = R[1] * lnx + R[4] * lny + R[7] * lnz; nz = R[2] * lnx + R[5] * lny + R[8] * lnz;   // local normal -> world (R^T)
      }
      P[j] += nx * pen; P[j + 1] += ny * pen; P[j + 2] += nz * pen;
      const vn = V[j] * nx + V[j + 1] * ny + V[j + 2] * nz;
      if (vn < 0) {
        vn0 = Math.min(vn0, vn); hit = true; const k = 1 + cd.bounce;
        V[j] -= k * vn * nx; V[j + 1] -= k * vn * ny; V[j + 2] -= k * vn * nz;
        const f = 1 - cd.friction, tn = V[j] * nx + V[j + 1] * ny + V[j + 2] * nz;
        V[j] = (V[j] - tn * nx) * f + tn * nx; V[j + 1] = (V[j + 1] - tn * ny) * f + tn * ny; V[j + 2] = (V[j + 2] - tn * nz) * f + tn * nz;
        this.spin[i] *= 0.6;
      }
    }
    if (!hit) return false;
    if (cd.kill) { if (hasDeath) this.deaths.push(P[j], P[j + 1], P[j + 2]); this.kill(i); return true; }
    if (hasHit && vn0 < -0.5) this.hits.push(P[j], P[j + 1], P[j + 2]);
    return false;
  }

  /** advance by dt seconds. `effectTime` is the time inside the effect (start/duration/bursts); origin = emitter world position (world space + sub-emitters) */
  step(dt, effectTime = this.time + dt, origin = null) {
    this.origin = origin;
    const e = this.em; this.time += dt;
    let ownerVel = null;
    if (origin) { if (this.lastOrigin && dt > 0) ownerVel = [(origin[0] - this.lastOrigin[0]) / dt, (origin[1] - this.lastOrigin[1]) / dt, (origin[2] - this.lastOrigin[2]) / dt]; this.lastOrigin = [origin[0], origin[1], origin[2]]; }
    const active = e.enabled && effectTime >= e.start && (e.loop || effectTime <= e.start + e.duration);
    if (active) {
      const ph = e.duration > 0 ? clamp((effectTime - e.start) / e.duration) : 0;
      this.acc += e.rate * this.mods.rate * sampleCurve(e.rateCurve || [[0, 1]], ph) * dt;
      while (this.acc >= 1) { this.acc -= 1; this.spawn(origin, ownerVel); }
      e.bursts.forEach((b, bi) => { if (effectTime >= e.start + b.t && !this.burstDone.has(bi)) { this.burstDone.add(bi); for (let k = 0; k < b.count; k++) this.spawn(origin, ownerVel); } });
    }
    while (this.pending > 0) { this.pending--; this.spawn(origin, ownerVel, this._at?.shift()); }   // sub-emitter requests from another emitter
    const sdt = dt * (e.timeScale ?? 1), drag = Math.max(0, 1 - e.drag * sdt), g = e.gravity * sdt, tu = e.turbulence, ac = e.acceleration || [0, 0, 0];
    const nzs = e.noise?.strength || 0, nzf = e.noise?.frequency || 1, vs = e.vortex?.strength || 0, at = e.attractor, gr = e.ground, hasDeath = !!e.onDeath?.spawn, hasHit = !!e.onCollision?.spawn, cd = e.collide, off = e.space === 'world' || !this.origin ? ZERO : this.origin;
    const vax = e.vortex?.axis || [0, 1, 0], vl = Math.hypot(vax[0], vax[1], vax[2]) || 1, vn = [vax[0] / vl, vax[1] / vl, vax[2] / vl];
    for (let i = 0; i < this.count; i++) {
      this.age[i] += sdt; const j = i * 3, k = this.age[i] / this.life[i];
      if (k >= 1) { if (hasDeath) this.deaths.push(this.pos[j], this.pos[j + 1], this.pos[j + 2]); this.kill(i); i--; continue; }
      if (tu) {
        const ph = this.seed[i] * 6.2831 + this.age[i] * 3;
        this.vel[j] += Math.sin(ph * 1.3) * tu * sdt * 4; this.vel[j + 2] += Math.cos(ph * 0.9) * tu * sdt * 4; this.vel[j + 1] += Math.sin(ph * 0.7) * tu * sdt * 2;
      }
      if (nzs && e.noise.mode === 'curl') {
        const x = this.pos[j] * nzf, y = this.pos[j + 1] * nzf, z = this.pos[j + 2] * nzf, t = this.time * 0.5, q = 0.05;
        const P = (a, b, c) => [nz(b + t, c, a), nz(c, a + t, b), nz(a, b, c + t)];
        const px = P(x + q, y, z), mx = P(x - q, y, z), py = P(x, y + q, z), my = P(x, y - q, z), pz = P(x, y, z + q), mz = P(x, y, z - q), k = nzs * sdt / (2 * q) * 0.35;
        this.vel[j] += ((py[2] - my[2]) - (pz[1] - mz[1])) * k; this.vel[j + 1] += ((pz[0] - mz[0]) - (px[2] - mx[2])) * k; this.vel[j + 2] += ((px[1] - mx[1]) - (py[0] - my[0])) * k;
      } else if (nzs) { const x = this.pos[j] * nzf, y = this.pos[j + 1] * nzf, z = this.pos[j + 2] * nzf, t = this.time * 0.7;
        this.vel[j] += nz(y + t, z, x) * nzs * sdt; this.vel[j + 1] += nz(z, x + t, y) * nzs * sdt; this.vel[j + 2] += nz(x, y, z + t) * nzs * sdt; }
      if (vs) { const rx = this.pos[j], ry = this.pos[j + 1], rz = this.pos[j + 2];        // tangent = axis x r
        this.vel[j] += (vn[1] * rz - vn[2] * ry) * vs * sdt; this.vel[j + 1] += (vn[2] * rx - vn[0] * rz) * vs * sdt; this.vel[j + 2] += (vn[0] * ry - vn[1] * rx) * vs * sdt; }
      if (at && at.strength) { const dx = at.pos[0] - this.pos[j], dy = at.pos[1] - this.pos[j + 1], dz = at.pos[2] - this.pos[j + 2], d = Math.hypot(dx, dy, dz);
        if (d < at.radius && d > 1e-4) { const f = at.strength * (1 - d / at.radius) * sdt / d; this.vel[j] += dx * f; this.vel[j + 1] += dy * f; this.vel[j + 2] += dz * f; } }
      this.vel[j] += ac[0] * sdt; this.vel[j + 1] += ac[1] * sdt - g; this.vel[j + 2] += ac[2] * sdt;
      this.vel[j] *= drag; this.vel[j + 1] *= drag; this.vel[j + 2] *= drag;
      const sc = sampleCurve(e.speedCurve || [[0, 1]], k) * sdt;
      this.pos[j] += this.vel[j] * sc; this.pos[j + 1] += this.vel[j + 1] * sc; this.pos[j + 2] += this.vel[j + 2] * sc;
      if (gr?.enabled && this.pos[j + 1] < gr.y) {
        if (gr.kill) { if (hasDeath) this.deaths.push(this.pos[j], gr.y, this.pos[j + 2]); this.kill(i); i--; continue; }
        if (hasHit && this.vel[j + 1] < -0.5) this.hits.push(this.pos[j], gr.y, this.pos[j + 2]);   // once per real landing, not while resting
        this.pos[j + 1] = gr.y; this.vel[j + 1] = Math.abs(this.vel[j + 1]) * gr.bounce; this.vel[j] *= 1 - gr.friction; this.vel[j + 2] *= 1 - gr.friction;
        this.spin[i] *= 0.6;                                                                    // impacts bleed spin
        if (this.vel[j + 1] < 0.6) { this.vel[j + 1] = 0; const k = Math.max(0, 1 - 7 * sdt); this.spin[i] *= k; this.vel[j] *= Math.max(0, 1 - 3 * sdt); this.vel[j + 2] *= Math.max(0, 1 - 3 * sdt); }   // resting: roll to a stop
      }
      if (cd?.enabled && this.colliders.length && this.collideScene(i, hasHit, hasDeath, off)) { i--; continue; }
      this.rot[i] += this.spin[i] * sdt;
    }
    if (this.S) {                                          // record trail points every `interval` seconds of effect time
      this.hacc += dt;
      if (this.hacc >= (e.trail.interval || 0.03)) {
        this.hacc = 0; const S = this.S, L = S * 3;
        for (let i = 0; i < this.count; i++) { const b = i * L; this.hist.copyWithin(b + 3, b, b + L - 3); this.hist[b] = this.pos[i * 3]; this.hist[b + 1] = this.pos[i * 3 + 1]; this.hist[b + 2] = this.pos[i * 3 + 2]; if (this.hn[i] < S) this.hn[i]++; }
      }
    }
    return this.count;
  }

  get done() { const e = this.em; return !e.loop && this.count === 0 && this.time > e.start + e.duration + 0.01; }

  /** per-particle render values -> out: width/height (size + squash + stretch handled by renderer), premultiplied rgb, alpha, flipbook frame */
  evalParticle(i, out) {
    const e = this.em, k = clamp(this.age[i] / this.life[i]);
    const s = this.size0[i] * sampleCurve(e.sizeCurve, k) * (e.sizeBySpeed?.enabled ? (() => { const v = this.vel, q = Math.hypot(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]) / (e.sizeBySpeed.max || 1), sc = e.sizeBySpeed.scale; return sc[0] + (sc[1] - sc[0]) * clamp(q); })() : 1), a = sampleCurve(e.alphaCurve, k), sq = e.squash ? sampleCurve(e.squash, k) : 0;
    sampleGradient(e.gradient, k, out.c);
    let spd = 0; const cs = e.colorBySpeed, ss = e.sizeBySpeed;
    if (cs?.enabled || ss?.enabled) spd = Math.hypot(this.vel[i * 3], this.vel[i * 3 + 1], this.vel[i * 3 + 2]);
    if (cs?.enabled) { const c2 = this._c2 || (this._c2 = [0, 0, 0, 1]); sampleGradient(cs.gradient, clamp(spd / (cs.max || 1)), c2); out.c[0] = c2[0]; out.c[1] = c2[1]; out.c[2] = c2[2]; }
    out.w = sq < 0 ? s * (1 - sq) : s; out.h = sq > 0 ? s * (1 + sq) : s; out.size = s;
    const le = clamp(e.lightEmission ?? (e.blend === 'additive' ? 1 : 0)), al = a * out.c[3];
    const m = al * e.intensity * this.mods.intensity, T = this.mods.tint;                                      // premultiplied colour: additive part comes from lightEmission, alpha-blend part from (1-le)
    out.alpha = al * (1 - le); out.r = out.c[0] * m * T[0]; out.g = out.c[1] * m * T[1]; out.b = out.c[2] * m * T[2];
    const fb = e.flipbook, N = (FL[fb?.layout] || 1) ** 2; let f = 0;
    if (N > 1) {
      const t = this.age[i] * this.fps[i];
      f = fb.mode === 'oneshot' ? Math.min(N - 1e-3, k * N) : fb.mode === 'pingpong' ? (() => { const c = (this.frame0[i] + t) % (2 * (N - 1) || 1); return c < N ? c : 2 * (N - 1) - c; })() : fb.mode === 'random' ? this.frame0[i] : (this.frame0[i] + t) % N;
      if (!fb.blendFrames) f = Math.floor(f);
    }
    out.frame = f; return out;
  }
}

/** a whole effect: one sim per emitter + a clock; loops or reports done; routes onDeath sub-emitter spawns */
export class EffectSim {
  /** game-side tuning of one playing effect: { scale, speed, intensity, rate, life, tint:[r,g,b] } (all optional, 1 = authored). Applies to particles spawned after the call (intensity/tint: immediately). */
  setMods(m = {}) { for (const s of this.sims) s.mods = { scale: 1, speed: 1, intensity: 1, rate: 1, life: 1, ...m, tint: m.tint || [1, 1, 1] }; return this; }
  constructor(fx) { this.colliders = []; this.fx = fx; this.sims = fx.emitters.map(e => new ParticleSim(e)); this.time = 0; this.playing = true; this.byName = new Map(this.sims.map(s => [s.em.name, s])); }
  reset() { this.time = 0; this.sims.forEach(s => s.reset()); }
  step(dt, origin = null) {
    if (!this.playing) return;
    this.time += dt;
    for (const s of this.sims) { s.colliders = this.colliders; s.step(dt, this.time, origin); }
    for (const s of this.sims) {                           // deaths -> sub-emitters (spawned next step, positions in the target's space = same space)
      if (!s.deaths.length) continue; const tgt = this.byName.get(s.em.onDeath?.spawn), n = s.em.onDeath?.count || 1;
      if (tgt && tgt !== s) { tgt._at = tgt._at || []; for (let i = 0; i < s.deaths.length; i += 3) for (let c = 0; c < n && tgt.pending + 1 <= tgt.cap; c++) { tgt._at.push([s.deaths[i], s.deaths[i + 1], s.deaths[i + 2]]); tgt.pending++; } }
      s.deaths.length = 0;
    }
    for (const s of this.sims) {                           // collisions -> sub-emitters, same routing as deaths
      if (!s.hits.length) continue; const tgt = this.byName.get(s.em.onCollision?.spawn), n = s.em.onCollision?.count || 1;
      if (tgt && tgt !== s) { tgt._at = tgt._at || []; for (let i = 0; i < s.hits.length; i += 3) for (let c = 0; c < n && tgt.pending + 1 <= tgt.cap; c++) { tgt._at.push([s.hits[i], s.hits[i + 1], s.hits[i + 2]]); tgt.pending++; } }
      s.hits.length = 0;
    }
    if (this.fx.loop && this.time > this.fx.duration) { this.time -= this.fx.duration; this.sims.forEach(s => { s.burstDone.clear(); s.time = s.em.start; }); }
  }
  get done() { return !this.fx.loop && this.time > this.fx.duration && this.sims.every(s => s.count === 0); }
  get liveCount() { return this.sims.reduce((n, s) => n + s.count, 0); }
}
