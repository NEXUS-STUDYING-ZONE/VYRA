# ozz-combat — ozz-animation 0.17.0 → WebAssembly

Runtime used by `src/ozz/ozz-api.js` (3D studio and game). Layered upper/lower body blending, Aim IK chain,
Two-Bone IK limbs, root motion and zero-copy model matrices, plus an in-browser asset pipeline
(GLB/glTF through the upstream `gltf2ozz`, FBX through ufbx).

## Pinned dependencies

| Component | Version |
|-----------|---------|
| ozz-animation | tag `0.17.0` (commit `744eb9d99f606eda849acb0b1204f7a3dc20bca1`, verified by `build.sh`) |
| tinygltf | bundled by ozz in `src/animation/offline/gltf/extern` (no separate dependency) |
| ufbx | `v0.25.0` (`ufbx.c` / `ufbx.h` SHA-256 verified by `build.sh`) |
| Emscripten | 3.1.58 (tested) |
| CMake | >= 3.30 (required by ozz 0.17.0) |

## Build (one script)

```bash
source /path/to/emsdk/emsdk_env.sh        # Emscripten 3.1.58
cd ozz-combat
bash build.sh            # -> ../public/ozz/ozz_combat.js + ../public/ozz/ozz_combat.wasm   (web,worker)
bash build.sh --test     # same, plus the node environment so the tests can load it
node tests/joint-map.test.mjs
node tests/run.mjs       # needs the --test build; writes tests/results.json
```

`build.sh` clones/pins the dependencies, fails if a hash or commit differs, builds, and fails if the two
output files are missing or empty. Commit the generated `public/ozz/ozz_combat.{js,wasm}` (production build); Vite serves `public/` as-is.

## Design notes

* **Aim IK** follows `samples/look_at`: chain processed child → parent, previous correction applied to
  forward/offset, last joint weight 1, then local→model from the top-most joint. Forward/up axes are
  auto-detected from the rest pose (axis closest to model +Z / +Y) unless given explicitly.
* **Two-bone IK** uses `IKTwoBoneJob` with the mid-joint axis derived from the bone plane (positive
  rotation opens the angle) and the pole vector from the knee direction; a straight rest leg falls back to
  a hinge axis calibrated on the rest pose (the real job is run on 6 candidate axes and the best is kept).
* **IK corrections** are multiplied on the right of the local rotation (`MultiplySoATransformQuaternion`
  copied from the official samples).
* **Root motion** reports translation (x,y,z) and yaw deltas, handles any number of loop crossings, and only
  removes horizontal translation + yaw from the pose (vertical bob, pitch and roll stay).
* **Compatibility**: every skeleton gets a signature (joint count + names + parent indices, FNV-1a). Clips
  from another file are only accepted if their skeleton signature matches; track count alone is not trusted.
* All ozz jobs are checked; `rig.update(dt)` returns false and `rig.lastError()` explains why.
