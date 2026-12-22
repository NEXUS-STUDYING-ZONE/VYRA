#!/usr/bin/env node
/* Headless FX tooling: author / check / render VFX, SFX and Skill documents without opening the Studio (fast, no GPU).
   node tools/fx-cli.mjs presets
   node tools/fx-cli.mjs preset <effect|sound|skill> "<name>"        prints the preset JSON
   node tools/fx-cli.mjs validate <file.json>                         validates a vyra-fx / vyra-sfx / vyra-skill document
   node tools/fx-cli.mjs wav <file.json | preset name> <out.wav>     renders a sound to a 16-bit WAV
   node tools/fx-cli.mjs sim <file.json | preset name> [seconds]     simulates an effect and prints particle stats
   node tools/fx-cli.mjs project <studio-project.json>                lists/validates the fx library inside a saved Studio project */
import fs from 'node:fs';
import { FX_PRESETS, validateEffect } from '../src/studio/fx/fxdoc.js';
import { SFX_PRESETS, validateSfx, renderSfx, encodeWav } from '../src/studio/fx/sfx.js';
import { SKILL_PRESETS, validateSkill } from '../src/studio/fx/skill.js';
import { EffectSim } from '../src/studio/fx/sim.js';

const P = { effect: FX_PRESETS, sound: SFX_PRESETS, skill: SKILL_PRESETS }, V = { 'vyra-fx': validateEffect, 'vyra-sfx': validateSfx, 'vyra-skill': validateSkill };
const [cmd, a, b, c] = process.argv.slice(2);
const load = x => { if (!x) throw new Error('missing document'); if (fs.existsSync(x)) return JSON.parse(fs.readFileSync(x, 'utf8')); for (const k in P) if (P[k][x]) return P[k][x](); throw new Error(`not a file or preset: ${x}`); };
const check = d => (V[d?.format] ? V[d.format](d) : ['unknown format']);
try {
  if (cmd === 'presets') for (const k in P) console.log(`${k}: ${Object.keys(P[k]).join(', ')}`);
  else if (cmd === 'preset') console.log(JSON.stringify(P[a]?.[b]?.() ?? (() => { throw new Error(`no ${a} preset "${b}"`); })(), null, 1));
  else if (cmd === 'validate') { const e = check(load(a)); console.log(e.length ? e.join('\n') : 'ok'); process.exitCode = e.length ? 1 : 0; }
  else if (cmd === 'wav') { const d = load(a), e = validateSfx(d); if (e.length) throw new Error(e[0]); const w = encodeWav(renderSfx(d, 44100), 44100); fs.writeFileSync(b, w); console.log(`${b}: ${w.length} bytes, ${d.duration}s`); }
  else if (cmd === 'sim') { const d = load(a), e = validateEffect(d); if (e.length) throw new Error(e[0]); const s = new EffectSim(d), T = +b || d.duration; let peak = 0; for (let t = 0; t < T; t += 1 / 60) { s.step(1 / 60); peak = Math.max(peak, s.liveCount); } console.log(JSON.stringify({ name: d.name, seconds: T, emitters: d.emitters.length, peakParticles: peak, liveAtEnd: s.liveCount, done: s.done })); }
  else if (cmd === 'project') { const p = JSON.parse(fs.readFileSync(a, 'utf8')), fx = p.fx || {}; let bad = 0; for (const [k, l] of [['effects', 'vyra-fx'], ['sounds', 'vyra-sfx'], ['skills', 'vyra-skill']]) for (const d of fx[k] || []) { const e = V[l](d); if (e.length) bad++; console.log(`${k.slice(0, -1)} "${d.name}": ${e.length ? e[0] : 'ok'}`); } process.exitCode = bad ? 1 : 0; }
  else console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]);
} catch (e) { console.error('error: ' + e.message); process.exitCode = 1; }
