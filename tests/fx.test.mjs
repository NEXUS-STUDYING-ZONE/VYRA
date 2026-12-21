import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleCurve, sampleGradient, rng, hex } from '../src/studio/fx/curves.js';
import { FX_PRESETS, defaultEffect, validateEffect, normalizeEffect } from '../src/studio/fx/fxdoc.js';
import { ParticleSim, EffectSim } from '../src/studio/fx/sim.js';

test('curve + gradient sampling', () => {
  assert.equal(sampleCurve([[0, 0], [1, 10]], 0.5), 5);
  assert.equal(sampleCurve([[0, 3]], 0.9), 3);
  const g = sampleGradient([{ t: 0, c: [0, 0, 0], a: 0 }, { t: 1, c: [1, 1, 1], a: 1 }], 0.5);
  assert.deepEqual(g.map(x => +x.toFixed(2)), [0.5, 0.5, 0.5, 0.5]);
  assert.deepEqual(hex('#ff0000'), [1, 0, 0]);
});
test('rng is deterministic', () => { const a = rng(7), b = rng(7); assert.equal(a(), b()); assert.notEqual(rng(7)(), rng(8)()); });
test('all presets validate, bad docs are rejected', () => {
  for (const [k, f] of Object.entries(FX_PRESETS)) assert.deepEqual(validateEffect(f()), [], k);
  assert.ok(validateEffect({}).length);
  const bad = defaultEffect(); bad.emitters[0].life = [1]; assert.ok(validateEffect(bad).some(e => /life/.test(e)));
  assert.deepEqual(validateEffect(normalizeEffect({ name: 'x', emitters: [{ name: 'e' }] })), []);
});
test('continuous emission reaches steady state and never exceeds capacity', () => {
  const fx = FX_PRESETS.Fire(), sim = new EffectSim(fx);
  for (let i = 0; i < 300; i++) sim.step(1 / 60);
  assert.ok(sim.liveCount > 20);
  for (const s of sim.sims) assert.ok(s.count <= s.cap);
  const tiny = new ParticleSim({ ...fx.emitters[0], maxParticles: 5, rate: 1000 });
  tiny.step(0.1); assert.equal(tiny.count, 5);
});
test('burst fires once, then particles die and a non-loop effect finishes', () => {
  const fx = FX_PRESETS['Slash Hit'](), sim = new EffectSim(fx);
  sim.step(1 / 60); const first = sim.liveCount; assert.ok(first >= 41);
  for (let i = 0; i < 240; i++) sim.step(1 / 60);
  assert.equal(sim.liveCount, 0); assert.ok(sim.done);
});
test('determinism: same seed gives identical positions', () => {
  const run = () => { const s = new EffectSim(FX_PRESETS['Magic Burst']()); for (let i = 0; i < 20; i++) s.step(1 / 60); return Array.from(s.sims[0].pos.slice(0, 30)); };
  assert.deepEqual(run(), run());
});
test('gravity pulls down, world space spawns at origin', () => {
  const e = { ...defaultEffect().emitters[0], rate: 0, bursts: [{ t: 0, count: 1 }], gravity: 10, speed: [0, 0], life: [5, 5], space: 'world', shape: { type: 'point', radius: 0, angle: 0, size: [1, 1, 1] } };
  const s = new ParticleSim(e); s.step(1 / 60, 0, [5, 2, 0]);
  const y0 = s.pos[1]; assert.ok(Math.abs(s.pos[0] - 5) < 0.1); for (let i = 0; i < 30; i++) s.step(1 / 60, 0.1 + i / 60, [5, 2, 0]);
  assert.ok(s.pos[1] < y0);
});
