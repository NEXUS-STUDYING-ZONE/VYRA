#!/usr/bin/env bash
# Reproducible build of public/ozz/ozz_combat.{js,wasm}.
#   bash build.sh       production build (ENVIRONMENT=web,worker)
#   bash build.sh --test adds the node environment so tests/run.mjs can load the module
# Requires: Emscripten 3.1.58 (tested), CMake >= 3.30, git, curl.
set -euo pipefail
cd "$(dirname "$0")"

OZZ_TAG=0.17.0
OZZ_COMMIT=744eb9d99f606eda849acb0b1204f7a3dc20bca1
UFBX_TAG=v0.25.0
UFBX_C_SHA256=fec0fc4fc19b5448bda73107a55ad3a64f84a05db87137f00d1cb06e77216f97
UFBX_H_SHA256=8143498efaf5d79b78366e1c5017cf6a43302b0d3f80837d051530571ba9ce65
ENVIRONMENT="web,worker"
[[ "${1:-}" == "--test" ]] && ENVIRONMENT="web,worker,node"

command -v emcc >/dev/null   || { echo "emcc not found (activate Emscripten first)"; exit 1; }
command -v cmake >/dev/null  || { echo "cmake not found"; exit 1; }
echo "emcc:  $(emcc --version | head -1)"
echo "cmake: $(cmake --version | head -1)"

mkdir -p third_party
if [[ ! -d third_party/ozz-animation/.git ]]; then
  git clone --quiet https://github.com/guillaumeblanc/ozz-animation.git third_party/ozz-animation
fi
git -C third_party/ozz-animation fetch --quiet --tags
git -C third_party/ozz-animation checkout --quiet "$OZZ_TAG"
[[ "$(git -C third_party/ozz-animation rev-parse HEAD)" == "$OZZ_COMMIT" ]] \
  || { echo "ozz-animation $OZZ_TAG does not match the pinned commit $OZZ_COMMIT"; exit 1; }

mkdir -p third_party/ufbx
for f in ufbx.c ufbx.h; do
  [[ -s third_party/ufbx/$f ]] || curl -fsSL -o third_party/ufbx/$f \
    "https://raw.githubusercontent.com/ufbx/ufbx/$UFBX_TAG/$f"
done
echo "$UFBX_C_SHA256  third_party/ufbx/ufbx.c" | sha256sum -c -
echo "$UFBX_H_SHA256  third_party/ufbx/ufbx.h" | sha256sum -c -

emcmake cmake -S . -B build -G "Unix Makefiles" -DCMAKE_BUILD_TYPE=Release -DOZZ_WASM_ENV="$ENVIRONMENT"
cmake --build build --target ozz_combat -j"$(nproc)"

for f in ../public/ozz/ozz_combat.js ../public/ozz/ozz_combat.wasm; do
  [[ -s "$f" ]] || { echo "MISSING OUTPUT: $f"; exit 1; }
  ls -l "$f"
done
echo "OK ($ENVIRONMENT)"
