# VYRA Studio — VFX / SFX / Skill workspaces

Tabs in the top bar: **Layout** (3D scene) · **VFX** · **SFX** · **Skill**. Everything is saved inside the Studio project under `fx` and is undoable (same history as the 3D scene).

## Code map (`src/studio/fx/` is headless, no DOM — runs in Node)
| file | what |
|---|---|
| `curves.js` | curve / gradient sampling, seeded RNG |
| `fxdoc.js` | VFX document (`vyra-fx`): emitters, shapes, presets, validate/normalize |
| `sim.js` | deterministic CPU particle sim (`ParticleSim`, `EffectSim`) |
| `sfx.js` | SFX synth (`vyra-sfx`): osc/noise layers, ADSR, swept filter, drive, vibrato, echo → PCM / WAV |
| `skill.js` | Skill timeline (`vyra-skill`): tracks vfx / sfx / anim / shake / flash / event, `SkillPlayer`, `shakeAt` |
| `library.js` | `studio.fx`: effects / sounds / skills lists, undoable edits, load with validation |
| `render.js` | three.js instanced billboards (shared renderer, WebGPU + WebGL2 via node materials) |
| `runtime.js` | preview instances in the viewport + WebAudio playback (cached) |
| `ui/fxui.js` `vfxpanel.js` `sfxpanel.js` `skillpanel.js` `workspaces.js` | the UI |

## Fast headless authoring (no browser, no GPU)
```
node tools/fx-cli.mjs presets
node tools/fx-cli.mjs preset effect "Fire" > fire.json      # edit the JSON, then:
node tools/fx-cli.mjs validate fire.json
node tools/fx-cli.mjs sim fire.json 3                       # peak particles etc.
node tools/fx-cli.mjs wav "Sword Hit" hit.wav
node tools/fx-cli.mjs project saved-studio-project.json     # validates the fx inside a project
npm test                                                    # fx.test.mjs: 15 tests (43 with the mesh tests)
```

See also: [VFX-GUIDE.md](VFX-GUIDE.md) (building effects from scratch, UI and Python).

## v2 features (all in `src/studio/fx/`)
- **VFX emitters** (Roblox ParticleEmitter + Niagara-style modules): lightEmission (additive↔alpha), orientation, squash, zOffset, direction/acceleration, velocityInheritance, timeScale, speed/rate curves, flipbook (layout/mode/fps), noise, vortex, attractor, ground collision, sub-emitters (`onDeath`), shape (style/in-out/partial), 13 procedural textures + custom imported images (`custom:<id>`, stored in project `fx.assets`).
- **SFX engine** (`sfx.js` + `dsp.js`): osc (+FM ratio/depth, pulse width), noise, **sample layers** (imported audio, mono ≤22.05 kHz, ≤10 s, stored in project `fx.audio`), per-layer filter/envelope, effects chain (distortion, reverb, compressor, echo, flange, …; reorder/enable in UI), reverb/echo tails, 3D audio (PannerNode: rolloff, min/max distance; listener = Studio camera).
- Effect parameter names are standard DSP names; they are **not** claimed to match Roblox SoundEffect property names (the Roblox docs fetched did not list them).

- **Engine modules added later:** curl noise (`noise.mode:'curl'`), colour/size by speed, `onCollision` sub-emitter (ground hits), ribbon trails, per-emitter point light; SFX per-layer **LFO** (pitch in semitones / gain 0..1 / filter in octaves; sine, triangle, square, saw, random); `analysis.js` (FFT, magnitude, spectrogram) behind the SFX Spectrogram view.

- **Billow dust**: texture `billow` (4x4 flipbook, per-pixel fbm with baked lighting). Reference effect: preset `Ground Slam` (dust ring + plume + fine dust + rocks with on-hit puffs + shock ring + flash).

## Verified (Chromium headless, WebGL2 fallback, swiftshader)
VFX: presets render, edit + undo/redo, curve points, serialize. SFX: waveform, effects chain UI (3 cards on Explosion), add Flange, switch layer to Sample, import WAV (asset stored, layer linked), export WAV (RIFF, 340 KB). Skill: preset plays, VFX spawned, event fired, clip drag. Script console and JSON export/import. `npm test`: 61/61.

## NOT verified / not built (next steps)
- Real audio output (headless has no speaker), 3D panning by ear, MP3/OGG import; touch; WebGPU; Safari; layout below 980 px.
- Game does not load skills yet — `SkillPlayer` + `FxInstance` wiring is the missing piece (use `src/studio/fx/*` only, never Studio UI code).
- VFX: ribbon trails exist (per-emitter Trail section; verified visually on Slash Arc sparks only). Per-emitter point light (Light section, Torch Flame uses it): confirmed a PointLight exists in the scene with non-zero intensity; NOT visually checked on lit geometry. Mesh particles exist (Renderer section; shapes rock/chunk (procedural irregular, mottled, faceted), cube/sphere/shard/cone/ico; irregular + colour variation; rocks roll to a stop on the ground; cube/sphere/shard/cone/ico, lit, tumble; verified visually with Fire Explosion debris). No soft particles, GPU sim . SFX: no spectrum view, per-layer LFO. Skill: no camera-path track, snapping, clip copy/paste.
- Animation editor is intentionally postponed; Skill `anim` clips play only clips that exist on a scene object.
