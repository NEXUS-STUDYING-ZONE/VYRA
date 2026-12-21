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

## Verified (Chromium headless, WebGL2 fallback, swiftshader)
VFX: add preset, particles render with gradient, edit number + undo/redo, add curve point, serialize. SFX: waveform, play call, real 16-bit WAV download. Skill: preset plays, VFX spawned, gameplay event fired, clip drag changes `t`.

## NOT verified / not built (next steps)
- Real audio output (headless has no speaker); touch input; WebGPU backend; layout below 980 px (Panels drawer exists, untested).
- Skill `anim` clips only play clips that exist on an object in the scene (character GLB). No in-Studio retargeting yet.
- No per-document **export to file / import** buttons yet (data lives in the project JSON; use `project` CLI or copy `fx` from it). The game does not load skills yet — a small `SkillPlayer` + `FxInstance` wiring in the game is the missing piece (do not import Studio UI code into the game; use `src/studio/fx/*` only).
- VFX: no mesh particles, trails/ribbons, sub-emitters, collision, soft particles (depth fade), or sprite-sheet textures (sprites are procedural). SFX: no sample import, no spectrum view. Skill: no camera-path track, no snapping/zoom-to-fit, no copy/paste of clips.
- Reordering of tracks / emitters by drag.
