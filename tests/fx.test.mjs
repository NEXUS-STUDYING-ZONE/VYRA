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

import { SFX_PRESETS, renderSfx, encodeWav, validateSfx, defaultSfx, defaultLayer } from '../src/studio/fx/sfx.js';
test('every SFX preset validates, renders finite non-silent audio under 0 dBFS', () => {
  for (const [k, f] of Object.entries(SFX_PRESETS)) {
    const d = f(); assert.deepEqual(validateSfx(d), [], k);
    const pcm = renderSfx(d, 22050); let peak = 0;
    for (const x of pcm) { assert.ok(Number.isFinite(x), k); peak = Math.max(peak, Math.abs(x)); }
    assert.ok(peak > 0.05 && peak <= 1, `${k} peak ${peak}`);
  }
});
test('SFX render is deterministic and WAV header is valid', () => {
  const d = SFX_PRESETS['Sword Hit'](), a = renderSfx(d, 8000), b = renderSfx(d, 8000);
  assert.deepEqual(Array.from(a.slice(0, 200)), Array.from(b.slice(0, 200)));
  const wav = encodeWav(a, 8000), dv = new DataView(wav.buffer);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF'); assert.equal(dv.getUint32(24, true), 8000); assert.equal(wav.length, 44 + a.length * 2);
  assert.ok(validateSfx(defaultSfx({ layers: [] })).length);
});
test('pitch sweep goes down: zero-crossing rate falls over a descending tone', () => {
  const d = defaultSfx({ duration: 0.5, layers: [{ ...defaultSfx().layers[0], freq: [2000, 200], length: 0.5, env: { a: 0, d: 0, s: 1, r: 0.01 } }] });
  const p = renderSfx(d, 16000), zc = (s, e) => { let c = 0; for (let i = s + 1; i < e; i++) if ((p[i - 1] < 0) !== (p[i] < 0)) c++; return c; };
  assert.ok(zc(0, 2000) > zc(5000, 7000));
});

import { SKILL_PRESETS, SkillPlayer, validateSkill, shakeAt, defaultSkill } from '../src/studio/fx/skill.js';
test('skill preset validates and a bad clip is caught', () => {
  const s = SKILL_PRESETS.Fireball(); assert.deepEqual(validateSkill(s), []);
  s.tracks[1].clips[0].ref = ''; s.tracks[2].clips[0].t = 5;
  const e = validateSkill(s); assert.ok(e.some(x => /no reference/.test(x)) && e.some(x => /ends after/.test(x)));
});
test('SkillPlayer fires every clip exactly once in order, ends them, finishes', () => {
  const s = SKILL_PRESETS.Fireball(), log = [], p = new SkillPlayer(s, { onStart: ({ clip }) => log.push('s:' + clip.ref), onEnd: ({ clip }) => log.push('e:' + clip.ref), onFinish: () => log.push('done') });
  p.play(); for (let i = 0; i < 120; i++) p.update(1 / 60);
  const total = s.tracks.reduce((n, t) => n + t.clips.length, 0);
  assert.equal(log.filter(x => x.startsWith('s:')).length, total); assert.equal(log.at(-1), 'done');
  assert.ok(log.indexOf('s:Cast') < log.indexOf('s:spawn_projectile')); assert.ok(log.indexOf('s:Fire') < log.indexOf('e:Fire'));
});
test('seeking does not replay earlier clips; muted tracks are silent; shake fades out', () => {
  const s = SKILL_PRESETS.Fireball(), log = [], p = new SkillPlayer(s, { onStart: ({ clip }) => log.push(clip.ref) });
  p.seek(1.0); p.play(); p.update(1 / 60); assert.ok(!log.includes('Cast') && !log.includes('Magic Burst'));
  s.tracks[1].mute = true; p.seek(0); p.update(0.5); assert.ok(!log.includes('Fire'));
  assert.ok(Math.hypot(...shakeAt(s, 0.71)) > Math.hypot(...shakeAt(s, 0.99))); assert.deepEqual(shakeAt(s, 0.1), [0, 0]);
  assert.equal(defaultSkill().tracks.length, 3);
});

import { FxLibrary } from '../src/studio/fx/library.js';
import { History } from '../src/studio/core/history.js';
const mkStudio = () => { const s = { dirty: 0, markDirty() { this.dirty++; }, emit() {} }; s.history = new History(s); s.history._changed = () => {}; s.fx = new FxLibrary(s); return s; };
test('FxLibrary: add / edit (merged) / undo / redo / delete / duplicate', () => {
  const s = mkStudio(), L = s.fx, fx = L.add('effect', FX_PRESETS.Fire());
  assert.equal(L.effects.length, 1); assert.equal(L.current('effect').id, fx.id);
  for (let i = 1; i <= 5; i++) L.edit('effect', fx.id, 'Rate', d => { d.emitters[0].rate = 100 + i; });      // one drag = one step
  assert.equal(L.get('effect', fx.id).emitters[0].rate, 105); assert.equal(s.history.undos.length, 2);
  s.history.undo(); assert.equal(L.get('effect', fx.id).emitters[0].rate, 60);
  s.history.redo(); assert.equal(L.get('effect', fx.id).emitters[0].rate, 105);
  const cp = L.duplicate('effect', fx.id); assert.equal(L.effects.length, 2); assert.notEqual(cp.emitters[0].id, fx.emitters[0].id);
  L.remove('effect', cp.id); assert.equal(L.effects.length, 1); s.history.undo(); assert.equal(L.effects.length, 2);
  assert.ok(s.dirty > 0);
});
test('FxLibrary: round trip through JSON; invalid docs are skipped, not fatal', () => {
  const s = mkStudio(); s.fx.add('effect', FX_PRESETS['Magic Burst']()); s.fx.add('sound', SFX_PRESETS['Heal Chime']()); s.fx.add('skill', SKILL_PRESETS.Fireball());
  const j = JSON.parse(JSON.stringify(s.fx.toJSON())); j.effects.push({ format: 'vyra-fx', name: 'broken', duration: -1, emitters: [] });
  const t = mkStudio(), skipped = t.fx.load(j);
  assert.equal(skipped.length, 1); assert.equal(t.fx.effects.length, 1); assert.equal(t.fx.sounds.length, 1); assert.equal(t.fx.skills.length, 1);
  assert.equal(t.fx.current('effect').name, 'Magic Burst');
  assert.throws(() => t.fx.add('skill', { format: 'x' }));
});

import { getPath, setPath, mergePatch } from '../src/studio/script/paths.js';
test('script paths: names, indexes, negatives, errors', () => {
  const fx = FX_PRESETS.Fire();
  assert.equal(getPath(fx, 'emitters.Flames.rate'), 60); assert.equal(getPath(fx, 'emitters.-1.name'), 'Embers');
  setPath(fx, 'emitters.Embers.size', [0.1, 0.2]); assert.deepEqual(fx.emitters[1].size, [0.1, 0.2]);
  setPath(fx, 'emitters.0.shape.radius', 0.9); assert.equal(fx.emitters[0].shape.radius, 0.9);
  assert.throws(() => setPath(fx, 'emitters.Nope.rate', 1), /no item named "Nope"/); assert.throws(() => getPath(fx, 'emitters.9.rate'), /out of range/);
  mergePatch(fx, { name: 'Hot', emitters: { Flames: { rate: 99, shape: { radius: 0.5 } } } });
  assert.equal(fx.name, 'Hot'); assert.equal(fx.emitters[0].rate, 99); assert.equal(fx.emitters[0].shape.radius, 0.5); assert.equal(fx.emitters[0].shape.type, 'disc');
  const sk = SKILL_PRESETS.Fireball(); assert.equal(getPath(sk, 'tracks.VFX.clips.0.ref'), 'Magic Burst');
});

import { defaultEmitter } from '../src/studio/fx/fxdoc.js';
const burst = (o = {}) => defaultEmitter({ rate: 0, loop: false, bursts: [{ t: 0, count: 200 }], speed: [2, 2], life: [5, 5], maxParticles: 500, shape: { type: 'point', radius: 0, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 }, ...o });
const mean = (a, off, n) => { let s = 0; for (let i = 0; i < n; i++) s += a[i * 3 + off]; return s / n; };
test('v2: direction rotates the emission axis; cone follows it', () => {
  const s = new ParticleSim(burst({ direction: [1, 0, 0], shape: { type: 'cone', radius: 0, angle: 10, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 } })); s.step(1 / 60, 0);
  assert.ok(mean(s.vel, 0, s.count) > 1.9); assert.ok(Math.abs(mean(s.vel, 1, s.count)) < 0.3);
  const dn = new ParticleSim(burst({ direction: [0, -1, 0], shape: { type: 'cone', radius: 0, angle: 10, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 } })); dn.step(1 / 60, 0); assert.ok(mean(dn.vel, 1, dn.count) < -1.9);
});
test('v2: sphere surface style puts every particle on the radius; inward flips velocity', () => {
  const sh = { type: 'sphere', radius: 1, angle: 0, size: [1, 1, 1], style: 'surface', inout: 'inward', partial: 1 };
  const s = new ParticleSim(burst({ shape: sh, speed: [0, 0] })); s.step(0, 0); for (let i = 0; i < s.count; i++) assert.ok(Math.abs(Math.hypot(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]) - 1) < 1e-4);
  const v = new ParticleSim(burst({ shape: sh })); v.step(0, 0); for (let i = 0; i < 20; i++) { const d = v.pos[i * 3] * v.vel[i * 3] + v.pos[i * 3 + 1] * v.vel[i * 3 + 1] + v.pos[i * 3 + 2] * v.vel[i * 3 + 2]; assert.ok(d < 0); }
});
test('v2: acceleration, noise, vortex and attractor move particles; ground bounces and can kill', () => {
  const fall = new ParticleSim(burst({ speed: [0, 0], acceleration: [0, -10, 0], ground: { enabled: true, y: -1, bounce: 0.5, friction: 0, kill: false } }));
  for (let i = 0; i < 180; i++) fall.step(1 / 60, i / 60); assert.ok(mean(fall.pos, 1, fall.count) >= -1.001 && mean(fall.pos, 1, fall.count) < -0.5);
  const dead = new ParticleSim(burst({ speed: [0, 0], acceleration: [0, -10, 0], ground: { enabled: true, y: -1, bounce: 0, friction: 0, kill: true } })); for (let i = 0; i < 180; i++) dead.step(1 / 60, i / 60); assert.equal(dead.count, 0);
  const sw = new ParticleSim(burst({ speed: [0, 0], shape: { type: 'ring', radius: 1, angle: 0, size: [1, 1, 1], style: 'volume', inout: 'outward', partial: 1 }, vortex: { strength: 3, axis: [0, 1, 0] } })); sw.step(1 / 60, 0); sw.step(1 / 60, 0.02);
  let tang = 0; for (let i = 0; i < sw.count; i++) tang += Math.abs(sw.pos[i * 3] * sw.vel[i * 3 + 2] - sw.pos[i * 3 + 2] * sw.vel[i * 3]); assert.ok(tang > 1);
  const at = new ParticleSim(burst({ speed: [0, 0], attractor: { strength: 5, pos: [3, 0, 0], radius: 10 } })); for (let i = 0; i < 30; i++) at.step(1 / 60, i / 60); assert.ok(mean(at.pos, 0, at.count) > 0.05);
  const nzp = new ParticleSim(burst({ speed: [0, 0], noise: { strength: 4, frequency: 1 } })); for (let i = 0; i < 30; i++) nzp.step(1 / 60, i / 60); let mv = 0; for (let i = 0; i < nzp.count; i++) mv += Math.abs(nzp.vel[i * 3]); assert.ok(mv > 0.1);
});
test('v2: sub-emitter spawns at death positions', () => {
  const fx = defaultEffect({ duration: 3, loop: false, emitters: [
    burst({ name: 'Rocket', bursts: [{ t: 0, count: 5 }], life: [0.3, 0.3], speed: [3, 3], onDeath: { spawn: 'Boom', count: 10 } }),
    defaultEmitter({ name: 'Boom', rate: 0, bursts: [], loop: false, speed: [0, 0], life: [2, 2], maxParticles: 200 })] });
  assert.deepEqual(validateEffect(fx), []); const sim = new EffectSim(fx); for (let i = 0; i < 40; i++) sim.step(1 / 60);
  assert.equal(sim.sims[1].count, 50); assert.ok(validateEffect(defaultEffect({ emitters: [defaultEmitter({ name: 'A', onDeath: { spawn: 'Nope', count: 1 } })] })).some(e => /not found/.test(e)));
});
test('v2: rateCurve gates emission, flipbook frames advance, lightEmission premultiplies, old docs still load', () => {
  const off = new ParticleSim(defaultEmitter({ rate: 100, rateCurve: [[0, 0], [1, 0]], maxParticles: 100 })); off.step(0.5, 0.2); assert.equal(off.count, 0);
  const fb = new ParticleSim(defaultEmitter({ rate: 0, bursts: [{ t: 0, count: 1 }], life: [10, 10], speed: [0, 0], flipbook: { layout: '4x4', mode: 'loop', fps: [8, 8], startRandom: false, blendFrames: false } }));
  const o = { c: [0, 0, 0, 1] }; fb.step(0.01, 0); fb.evalParticle(0, o); const f0 = o.frame; for (let i = 0; i < 30; i++) fb.step(1 / 60, 0.1); fb.evalParticle(0, o); assert.ok(o.frame > f0 && o.frame < 16 && Number.isInteger(o.frame));
  const add = new ParticleSim(defaultEmitter({ lightEmission: 1, bursts: [{ t: 0, count: 1 }], rate: 0 })); add.step(0.2, 0); add.evalParticle(0, o); assert.equal(o.alpha, 0); assert.ok(o.r > 0);
  const nrm = new ParticleSim(defaultEmitter({ lightEmission: 0, bursts: [{ t: 0, count: 1 }], rate: 0 })); nrm.step(0.2, 0); nrm.evalParticle(0, o); assert.ok(o.alpha > 0);
  const legacy = normalizeEffect({ name: 'old', emitters: [{ name: 'e', blend: 'normal', rate: 5 }] }); assert.equal(legacy.emitters[0].lightEmission, 0); assert.deepEqual(validateEffect(legacy), []);
});

import { applyEffects, defaultEffectOf, tailOf, validateEffects, EFFECT_TYPES } from '../src/studio/fx/dsp.js';
const SR = 16000, tone = (f, n = SR, a = 0.5) => Float32Array.from({ length: n }, (_, i) => a * Math.sin(2 * Math.PI * f * i / SR));
const rms = (x, s = 0, e = x.length) => { let v = 0; for (let i = s; i < e; i++) v += x[i] * x[i]; return Math.sqrt(v / (e - s)); };
const gz = (x, f) => { let re = 0, im = 0; for (let i = 0; i < x.length; i++) { re += x[i] * Math.cos(2 * Math.PI * f * i / SR); im += x[i] * Math.sin(2 * Math.PI * f * i / SR); } return Math.hypot(re, im) / x.length * 2; };
const zcr = x => { let c = 0; for (let i = 1; i < x.length; i++) if ((x[i - 1] < 0) !== (x[i] < 0)) c++; return c; };
const burstSig = (n = SR * 2) => { const x = new Float32Array(n); for (let i = 0; i < 400; i++) x[i] = Math.sin(i * 0.9) * 0.8 * (1 - i / 400); return x; };
test('dsp: every effect type runs, stays finite and deterministic', () => {
  const x = tone(440);
  for (const t of Object.keys(EFFECT_TYPES)) { const a = applyEffects(x, [defaultEffectOf(t)], SR), b = applyEffects(x, [defaultEffectOf(t)], SR); assert.equal(a.length, x.length, t); assert.ok(a.every(Number.isFinite), t); assert.deepEqual(Array.from(a.slice(100, 140)), Array.from(b.slice(100, 140)), t); }
  assert.deepEqual(validateEffects([defaultEffectOf('reverb')]), []); assert.ok(validateEffects([{ type: 'nope' }, { type: 'echo', time: 'x' }]).length >= 2);
});
test('dsp: reverb leaves a decaying tail after the source stops; bigger size = longer tail', () => {
  const dry = burstSig(), small = applyEffects(dry, [{ ...defaultEffectOf('reverb'), size: 0.1, mix: 0.6 }], SR), big = applyEffects(dry, [{ ...defaultEffectOf('reverb'), size: 0.95, mix: 0.6 }], SR);
  assert.ok(rms(small, 2000, 6000) > 1e-4); assert.ok(rms(big, 12000, 16000) > rms(small, 12000, 16000) * 3); assert.ok(tailOf([defaultEffectOf('reverb')]) > 1);
});
test('dsp: compressor reduces a loud tone, EQ boosts only its band, tremolo modulates, pitch shifts', () => {
  const loud = tone(300, SR, 0.9), c = applyEffects(loud, [{ ...defaultEffectOf('compressor'), threshold: -30, ratio: 8 }], SR); assert.ok(rms(c, 8000) < rms(loud, 8000) * 0.6);
  const t = tone(100); const e = applyEffects(t, [{ ...defaultEffectOf('eq'), low: 12 }], SR); assert.ok(gz(e.slice(4000), 100) > gz(t.slice(4000), 100) * 2.5);
  const t2 = tone(3000); const e2 = applyEffects(t2, [{ ...defaultEffectOf('eq'), low: 12 }], SR); assert.ok(Math.abs(gz(e2.slice(4000), 3000) / gz(t2.slice(4000), 3000) - 1) < 0.25);
  const tr = applyEffects(tone(500), [{ type: 'tremolo', rate: 8, depth: 1 }], SR); assert.ok(rms(tr, 0, 400) !== rms(tr, 1000, 1400) || Math.abs(rms(tr, 0, 1000) - rms(tr, 1000, 2000)) > 0.01);
  const up = applyEffects(tone(500, SR * 2), [{ type: 'pitch', semitones: 12 }], SR); const z0 = zcr(tone(500, SR * 2).slice(8000, 24000)), z1 = zcr(up.slice(8000, 24000)); assert.ok(z1 > z0 * 1.8 && z1 < z0 * 2.2, `zcr ${z0} -> ${z1}`);
});
test('dsp: echo repeats, distortion adds harmonics, bitcrush quantises, chain order matters', () => {
  const b = burstSig(), e = applyEffects(b, [{ type: 'echo', time: 0.25, feedback: 0.5, mix: 1 }], SR); assert.ok(rms(e, 4000, 4400) > 0.05 && rms(b, 4000, 4400) === 0);
  const d = applyEffects(tone(200, SR, 0.5), [{ type: 'distortion', drive: 10, level: 1, tone: 1 }], SR); assert.ok(gz(d.slice(2000), 600) > 0.05);
  const bc = applyEffects(tone(200), [{ type: 'bitcrush', bits: 3, rate: 1 }], SR); assert.ok(new Set(Array.from(bc, v => v.toFixed(4))).size <= 9);
  const ab = applyEffects(tone(300), [defaultEffectOf('distortion'), defaultEffectOf('echo')], SR), ba = applyEffects(tone(300), [defaultEffectOf('echo'), defaultEffectOf('distortion')], SR); assert.ok(Math.abs(rms(ab) - rms(ba)) > 1e-4);
});

test('sfx v2: effects extend the render with a tail, FM changes the spectrum, sample layers play assets, validation', () => {
  const dry = defaultSfx({ duration: 0.3, layers: [{ ...defaultSfx().layers[0], length: 0.1, env: { a: 0, d: 0.05, s: 0, r: 0.02 } }] });
  const wet = { ...dry, effects: [{ ...defaultEffectOf('reverb'), size: 0.8, mix: 0.6 }] };
  const a = renderSfx(dry, 16000), b = renderSfx(wet, 16000); assert.equal(a.length, 4800); assert.ok(b.length > a.length + 16000); assert.ok(rms(b, 6000, 9000) > 1e-4);
  const sine = defaultSfx({ duration: 0.3, layers: [{ ...defaultSfx().layers[0], freq: [500, 500], length: 0.3, env: { a: 0, d: 0, s: 1, r: 0.01 } }] }), fm = JSON.parse(JSON.stringify(sine)); fm.layers[0].fm = { ratio: 1, index: 3 };
  const s0 = renderSfx(sine, 16000), s1 = renderSfx(fm, 16000); assert.ok(gz(s0, 1000) < 0.02 && gz(s1, 1000) > 0.05);
  const smp = defaultSfx({ duration: 0.2, layers: [{ ...defaultSfx().layers[0], type: 'sample', sample: 'a1', length: 0.2, gain: 1, env: { a: 0, d: 0, s: 1, r: 0.01 } }] });
  assert.equal(validateSfx(defaultSfx({ layers: [{ ...smp.layers[0], sample: '' }] })).length, 0) // empty sample slot is allowed (renders silent) so the UI can switch Source first;
  const pcm = renderSfx(smp, 16000, { a1: { pcm: tone(1000, 3200, 0.8), rate: 16000 } }); assert.ok(gz(pcm.slice(200, 2800), 1000) > 0.3); assert.equal(rms(renderSfx(smp, 16000, {})), 0);
  assert.ok(validateSfx({ ...dry, effects: [{ type: 'zz' }] }).length);
  for (const k of ['Explosion', 'Ice Shatter', 'Portal Whoosh', 'Robot Voice']) { const d = SFX_PRESETS[k](); assert.deepEqual(validateSfx(d), [], k); const p = renderSfx(d, 16000); assert.ok(p.every(Number.isFinite) && p.some(v => Math.abs(v) > 0.05), k); }
});

test('ribbon trails: history follows the particle, survives swap-remove, old docs get trail defaults', () => {
  const fx = normalizeEffect(defaultEffect({ emitters: [{ name: 'T', rate: 0, bursts: [{ t: 0, count: 3 }], life: [5, 5], speed: [2, 2], shape: { type: 'point' }, trail: { enabled: true, segments: 5, interval: 0.05, width: 1, fade: 1 } }] }));
  const sim = new ParticleSim(fx.emitters[0]); assert.equal(sim.S, 5);
  for (let i = 0; i < 20; i++) sim.step(0.05, 0.05 * (i + 1));
  assert.equal(sim.count, 3); assert.equal(sim.hn[0], 5);
  const d = Math.hypot(sim.hist[0] - sim.hist[3], sim.hist[1] - sim.hist[4], sim.hist[2] - sim.hist[5]);   // consecutive history points are spaced by speed*interval
  assert.ok(d > 0.05 && d < 0.3, 'spacing ' + d);
  sim.kill(0); assert.equal(sim.count, 2); assert.equal(sim.hn[0], 5);
  const old = normalizeEffect(defaultEffect({ emitters: [{ name: 'Old' }] })); delete old.emitters[0].trail;
  assert.equal(normalizeEffect(old).emitters[0].trail.enabled, false);
});

test('sim modules: curl noise is deterministic + swirls, colour/size by speed, onCollision sub-emitter', () => {
  const mk = noise => normalizeEffect(defaultEffect({ emitters: [{ name: 'A', rate: 0, bursts: [{ t: 0, count: 20 }], life: [3, 3], speed: [0.1, 0.2], shape: { type: 'sphere', radius: 0.3 }, noise }] }));
  const run = fx => { const s = new ParticleSim(fx.emitters[0]); for (let i = 0; i < 60; i++) s.step(1 / 60, (i + 1) / 60); return Array.from(s.pos.slice(0, 60)); };
  const a = run(mk({ strength: 6, frequency: 1, mode: 'curl' })), b = run(mk({ strength: 6, frequency: 1, mode: 'curl' })), c = run(mk({ strength: 0, frequency: 1, mode: 'curl' }));
  assert.deepEqual(a, b); assert.ok(a.some((v, i) => Math.abs(v - c[i]) > 0.01), 'curl moved particles');
  assert.ok(a.every(Number.isFinite));
  // colour/size by speed
  const fx = normalizeEffect(defaultEffect({ emitters: [{ name: 'S', rate: 0, bursts: [{ t: 0, count: 1 }], life: [2, 2], speed: [4, 4], size: [1, 1], sizeCurve: [[0, 1], [1, 1]], colorBySpeed: { enabled: true, max: 4, gradient: [{ t: 0, c: [0, 0, 1], a: 1 }, { t: 1, c: [1, 0, 0], a: 1 }] }, sizeBySpeed: { enabled: true, max: 4, scale: [0.5, 2] } }] }));
  const sp = new ParticleSim(fx.emitters[0]); sp.step(0.01, 0.01); const o = { c: [0, 0, 0, 1] }; sp.evalParticle(0, o);
  assert.ok(o.size > 1.8 && o.r > 0.01 && o.b < o.r * 0.01, `size ${o.size} rgb ${o.r},${o.g},${o.b}`);
  // collision -> sub-emitter
  const ef = normalizeEffect(defaultEffect({ loop: false, duration: 3, emitters: [
    { name: 'Rock', rate: 0, bursts: [{ t: 0, count: 5 }], life: [3, 3], speed: [0, 0], shape: { type: 'point' }, acceleration: [0, -20, 0], ground: { enabled: true, y: -2, bounce: 0, friction: 0, kill: false }, onCollision: { spawn: 'Dust', count: 4 } },
    { name: 'Dust', rate: 0, life: [1, 1], speed: [0, 0], shape: { type: 'point' } }] }));
  const es = new EffectSim(ef); let mx = 0; for (let i = 0; i < 90; i++) { es.step(1 / 60); mx = Math.max(mx, es.byName.get('Dust').count); }
  assert.equal(mx, 20, 'dust spawned (5 rocks x 4) ' + mx);
});

test('sfx layer LFO: pitch LFO changes the spectrum, gain LFO makes tremolo, off = identical to no lfo', () => {
  const base = { wave: 'sine', freq: [440, 440], gain: 0.5, length: 1, env: { a: 0, d: 0, s: 1, r: 0 } };
  const mk = lfo => defaultSfx({ duration: 1, layers: [defaultLayer({ ...base, ...(lfo ? { lfo } : {}) })] });
  const R = d => renderSfx(d, 22050);
  const off = R(mk(null)), off2 = R(mk({ target: 'off', shape: 'sine', rate: 5, depth: 1 }));
  assert.deepEqual(Array.from(off.slice(0, 500)), Array.from(off2.slice(0, 500)));
  const gain = R(mk({ target: 'gain', shape: 'sine', rate: 4, depth: 1 }));
  const rms = (b, a, z) => { let s = 0; for (let i = a; i < z; i++) s += b[i] * b[i]; return Math.sqrt(s / (z - a)); };
  const seg = Array.from({ length: 8 }, (_, k) => rms(gain, k * 2756, (k + 1) * 2756)); assert.ok(Math.max(...seg) > 3 * Math.min(...seg), 'tremolo ' + seg.map(x => x.toFixed(2)));
  const pit = R(mk({ target: 'pitch', shape: 'sine', rate: 3, depth: 12 })); assert.ok(Array.from(pit.slice(0, 4000)).some((v, i) => Math.abs(v - off[i]) > 0.1));
});

import { magnitude, spectrogram } from '../src/studio/fx/analysis.js';
test('analysis: FFT finds the tone bin; spectrogram sees a pitch sweep rise', () => {
  const sr = 8192, n = 8192, tone = new Float32Array(n).map((_, i) => 0.5 * Math.sin(2 * Math.PI * 1000 * i / sr));
  const m = magnitude(tone, 0, 1024), pk = m.indexOf(Math.max(...m)); assert.ok(Math.abs(pk * sr / 1024 - 1000) <= 8, 'peak bin ' + pk * sr / 1024); assert.ok(Math.abs(Math.max(...m) - 0.5) < 0.06);
  let ph = 0; const sw = new Float32Array(n).map((_, i) => { ph += (500 + 2500 * i / n) / sr; return Math.sin(2 * Math.PI * ph); });
  const sp = spectrogram(sw, { size: 512, hop: 256 }), top = f => { let b = 0, v = -1e9; for (let k = 0; k < sp.bins; k++) if (sp.data[f * sp.bins + k] > v) { v = sp.data[f * sp.bins + k]; b = k; } return b; };
  assert.ok(top(sp.frames - 2) > top(1) + 20, `sweep ${top(1)} -> ${top(sp.frames - 2)}`);
});

test('mesh renderer fields default to sprite and survive normalize', () => {
  const e = normalizeEffect(defaultEffect({ emitters: [{ name: 'M', renderer: 'mesh', mesh: { shape: 'shard', lit: true, tumble: 2 } }] })).emitters[0];
  assert.equal(e.renderer, 'mesh'); assert.equal(e.mesh.shape, 'shard');
  assert.equal(normalizeEffect(defaultEffect({ emitters: [{ name: 'S' }] })).emitters[0].renderer, 'sprite');
});

test('partial nested emitter fields are completed with defaults (scripts / hand-written JSON)', () => {
  const e = defaultEmitter({ mesh: { shape: 'rock' }, shape: { type: 'ring' }, noise: { mode: 'curl' }, flipbook: { layout: '4x4' }, ground: { enabled: true } });
  assert.equal(e.mesh.shape, 'rock'); assert.equal(e.mesh.lit, true); assert.equal(e.shape.type, 'ring'); assert.equal(e.shape.radius, 0.2);
  assert.equal(e.noise.mode, 'curl'); assert.equal(e.noise.frequency, 1); assert.equal(e.flipbook.layout, '4x4'); assert.equal(e.flipbook.fps[0], 12);
  assert.deepEqual(validateEffect(normalizeEffect(defaultEffect({ emitters: [e] }))), []);
});

test('scene colliders: particles bounce off a box and a sphere, are pushed out, can die, and report hits', () => {
  const R = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const mk = (collide, extra = {}) => normalizeEffect(defaultEffect({ loop: false, duration: 3, emitters: [{ name: 'P', rate: 0, bursts: [{ t: 0, count: 12 }], life: [3, 3], speed: [0, 0], size: [0.1, 0.1], shape: { type: 'point' }, acceleration: [0, -20, 0], collide, ...extra }] }));
  const run = (fx, cols, n = 120) => { const es = new EffectSim(fx); es.colliders = cols; for (let i = 0; i < n; i++) es.step(1 / 60); return es; };
  // box top at y=0: particles start at y=2 (via spawn offset) and must stay above it
  const box = { type: 'box', c: [0, -1, 0], h: [3, 1, 3], R };
  const fx = mk({ enabled: true, bounce: 0.3, friction: 0.4, kill: false }, { shape: { type: 'point' }, direction: [0, 1, 0], speed: [0, 0], acceleration: [0, -20, 0] });
  fx.emitters[0].shape = { ...fx.emitters[0].shape }; const es = run(fx, [box]); const s = es.sims[0];
  for (let i = 0; i < s.count; i++) assert.ok(s.pos[i * 3 + 1] >= -1e-3, 'particle below the box top: ' + s.pos[i * 3 + 1]);
  // without colliding they fall through
  const free = run(mk({ enabled: false, bounce: 0.3, friction: 0.4, kill: false }), [box]); assert.ok(free.sims[0].pos[1] < -5);
  // sphere resolves penetration and kill works
  const sph = { type: 'sphere', c: [0, -2, 0], r: 2 }; const k = run(mk({ enabled: true, bounce: 0.3, friction: 0.4, kill: true }), [sph]); assert.equal(k.sims[0].count, 0);
  // hit routing
  const ef = normalizeEffect(defaultEffect({ loop: false, duration: 3, emitters: [{ name: 'P', rate: 0, bursts: [{ t: 0, count: 5 }], life: [3, 3], speed: [0, 0], shape: { type: 'point' }, acceleration: [0, -20, 0], collide: { enabled: true, bounce: 0.2, friction: 0.3, kill: false }, onCollision: { spawn: 'D', count: 2 } }, { name: 'D', rate: 0, life: [1, 1], speed: [0, 0], shape: { type: 'point' } }] }));
  const e2 = new EffectSim(ef); e2.colliders = [{ ...box, c: [0, -3, 0] }]; let mx = 0; for (let i = 0; i < 120; i++) { e2.step(1 / 60); mx = Math.max(mx, e2.byName.get('D').count); } assert.ok(mx >= 10 && mx % 2 === 0, 'sub-emitter spawns per landing: ' + mx);
});

test('runtime mods: scale/speed/life/rate/intensity/tint tune a playing effect without editing the document', () => {
  const doc = normalizeEffect(defaultEffect({ loop: false, duration: 2, emitters: [{ name: 'M', rate: 0, bursts: [{ t: 0, count: 20 }], life: [2, 2], speed: [3, 3], size: [0.5, 0.5], shape: { type: 'point' }, intensity: 1 }] }));
  const run = mods => { const es = new EffectSim(doc); if (mods) es.setMods(mods); es.step(1 / 60); const s = es.sims[0], o = { c: [0, 0, 0, 1] }; s.evalParticle(0, o); return { n: s.count, speed: Math.hypot(s.vel[0], s.vel[1], s.vel[2]), size: s.size0[0], life: s.life[0], o }; };
  const a = run(), b = run({ scale: 2, life: 0.5, intensity: 3, tint: [1, 0, 0] });
  assert.ok(Math.abs(b.speed / a.speed - 2) < 1e-6 && Math.abs(b.size / a.size - 2) < 1e-6 && Math.abs(b.life / a.life - 0.5) < 1e-6);
  assert.equal(b.o.g, 0); assert.ok(b.o.r > a.o.r * 2.5, 'intensity ' + a.o.r + ' -> ' + b.o.r);
  assert.equal(run({ rate: 0 }).n, a.n);          // rate only scales continuous emission, bursts stay
});

import { lodFactor } from '../src/studio/fx/fxdoc.js';
test('LOD: full amount near, thins linearly, culled beyond; disabled = always full; old docs get defaults', () => {
  const L = { enabled: true, fadeStart: 20, cullDistance: 60, minAmount: 0.2 };
  assert.deepEqual(lodFactor(L, 5), { visible: true, amount: 1 }); assert.equal(lodFactor(L, 60).visible, false);
  assert.ok(Math.abs(lodFactor(L, 40).amount - 0.6) < 1e-9); assert.deepEqual(lodFactor({ ...L, enabled: false }, 999), { visible: true, amount: 1 });
  const old = { ...defaultEffect() }; delete old.lod; assert.equal(normalizeEffect(old).lod.enabled, false);
});
