# Building a VFX in VYRA 3D Studio (from scratch, no preset needed)

Everything below can be done with the mouse **or** with the Python console (`studio.*`). Presets and templates are only starting points: every value stays editable. Verified: the script in section 3 was run in the Studio console on a blank effect and produced a valid effect.

## 1. How an effect is built
An **effect** is a list of **emitters** playing together. Each emitter = *where particles start* (Shape) + *how they move* (speed, acceleration, drag, noise, ground) + *how they look over their life* (size curve, alpha curve, gradient, texture/flipbook, renderer). Realistic results come from **layers**, not from one clever emitter: a hit is dust ring + dust plume + fine grains + debris + flash.

**Add emitter** (VFX workspace, `+` in the Effect header) offers *Blank emitter* or a **template** (a normal emitter you then edit freely). In Python: `studio.add_emitter(effect, {fields}, template="Dust ring (expanding)")`; `studio.emitter_templates()` lists them.

## 2. Ground impact, step by step (UI values)
Start: New effect → *Empty effect*. Set Duration 3.5, Loop off. Add 4 emitters and set (only the values that differ from default are listed):

| Layer | Key settings (panel → field) | Why it looks right |
|---|---|---|
| **Dust ring** | Shape: *ring*, radius 0.35 · Burst 26 at t=0 · Speed 3.2–4.6 · **Drag 2.6** · Texture *billow* · Flipbook 4x4, mode *oneshot*, fps 8 · Noise mode **curl**, strength 1.4 · Light emission **0** (alpha blend, not glowing) · Size curve 0.55→1.45 · Alpha curve 0→0.9 (fast) →0.6→0 · Gradient earth browns | Drag makes it burst out then slow like a real shock wave; curl noise gives billowing swirl; growth + fade sells volume |
| **Dust plume** | Shape: disc · Burst 12 · Speed 0.7–1.8 · Accel Y +0.5 · same billow/flipbook · larger size | Rising core of the cloud |
| **Fine dust** | Texture *dust* · Burst 70 · size 0.07–0.16 · Speed 1–5 · Drag 2.2 · curl noise | Small grains give scale and detail |
| **Rocks** | **Renderer: mesh**, shape **rock**, Irregular 0.45, Colour var 0.3, Tumble 1.4 · Burst 16 · Shape cone angle 48 · Speed 4.5–9 · Accel Y **-24** (gravity feels heavier than 9.8 on screen) · Size 0.1–0.36 · Spin ±420 · **Collision: ground on**, y 0, Bounce 0.32, Friction 0.45 · *On ground hit → spawn* a small dust-puff emitter | Irregular rocks (non-uniform scale, mottled grain) bounce with energy loss, bleed spin, roll to a stop and kick a puff each landing |

Optional polish: a flat *Shock ring* (texture ring, orientation horizontal), and *Flash + light* (Light section) for a one-frame illumination.

## 3. The same thing from Python (paste in the Script panel, Ctrl+Enter)
```python
n = studio.add("effect", "empty")                       # blank effect, returns its name
studio.add_emitter(n, {"name": "Dust Ring", "texture": "billow", "rate": 0, "bursts": [{"t": 0, "count": 26}],
    "shape": {"type": "ring", "radius": 0.35}, "speed": [3.2, 4.6], "drag": 2.6, "lightEmission": 0,
    "noise": {"strength": 1.4, "mode": "curl"}, "flipbook": {"layout": "4x4", "mode": "oneshot", "fps": [8, 8]}})
studio.add_emitter(n, {"name": "Rocks", "renderer": "mesh", "mesh": {"shape": "rock", "irregular": 0.45, "colorVar": 0.3},
    "rate": 0, "bursts": [{"t": 0, "count": 16}], "speed": [4.5, 9], "size": [0.1, 0.36], "spin": [-420, 420],
    "acceleration": [0, -24, 0], "ground": {"enabled": True, "y": 0, "bounce": 0.32, "friction": 0.45}})
print(studio.validate("effect", n))                      # [] = valid
studio.play("effect", n)
```
Partial nested dicts are fine (`"mesh": {"shape": "rock"}` keeps the other mesh defaults). Tweak any field later with `studio.set("effect", n, "emitters.Rocks.speed", [6, 11])`.

## 4. Look-development rules that matter
- **Drag instead of constant speed** for blasts; **curl noise** for anything that billows; **size grows, alpha falls** over life.
- Dust/smoke: Light emission **0** (alpha blend). Additive is for fire, sparks, magic only.
- Use the baked-shading textures (`billow`) and earthy gradients; avoid pure grey or white.
- Debris: *rock/chunk* mesh with Irregular > 0.3, never cubes; give ground collision friction and bounce < 0.4 so they settle; spin is cut on impact automatically.
- Few large soft particles + many tiny ones beats many medium ones.

## 5. Known limits (honest)
Checked on a software WebGL2 renderer, not on WebGPU hardware; the appearance judgment is subjective and not compared against a reference game. Soft particles: per-emitter "Soft particles (m)" fades sprites near opaque geometry (verified on WebGL2 with a wall: hard cut-lines disappear); not checked on WebGPU. No particle-to-particle collision, collision: flat ground plane plus scene colliders (every visible mesh as an oriented box, sphere meshes as spheres; no concave or per-triangle collision, particles are points). Scene collision verified visually with a cube + sphere and in unit tests.

## 6. Colliding with your scene
Collision section → **Collide with scene objects** (bounce, friction, die-on-hit). It works for any emitter, sprite or mesh. Objects in the Studio scene become colliders automatically (box around each mesh, sphere for sphere meshes); mark an object `userData.noCollide = true` to exclude it. Python: `studio.set("effect", n, "emitters.Rocks.collide.enabled", True)`.
