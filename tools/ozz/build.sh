#!/bin/sh
# Rebuilds src/vendor/ozz.wasm from the ORIGINAL ozz-animation sources and converts the character's animation.
# Needs: git, python3 (pip install ziglang cmake), a native C++ compiler.
set -e
git clone --depth 1 https://github.com/guillaumeblanc/ozz-animation.git ozz
S=$PWD/ozz
SRC="$S/src/base/memory/allocator.cc $S/src/base/platform.cc $S/src/base/log.cc $S/src/base/containers/string_archive.cc $S/src/base/encode/group_varint.cc $S/src/base/io/archive.cc $S/src/base/io/stream.cc $S/src/base/maths/box.cc $S/src/base/maths/simd_math.cc $S/src/base/maths/math_archive.cc $S/src/base/maths/soa_math_archive.cc $S/src/base/maths/simd_math_archive.cc $S/src/animation/runtime/animation.cc $S/src/animation/runtime/blending_job.cc $S/src/animation/runtime/local_to_model_job.cc $S/src/animation/runtime/sampling_job.cc $S/src/animation/runtime/skeleton.cc $S/src/animation/runtime/skeleton_utils.cc"
python3 -m ziglang c++ -target wasm32-wasi -Oz -std=c++17 -fno-exceptions -fno-rtti -DNDEBUG -I$S/include -I$S/src \
  -mexec-model=reactor -Wl,--no-entry -Wl,--export-dynamic -Wl,--gc-sections -Wl,--strip-all ozz_api.cc $SRC -o ../../src/vendor/ozz.wasm
# animation conversion (native tool from the same repo):
#   cmake -G Ninja -DCMAKE_BUILD_TYPE=Release -Dozz_build_samples=OFF -Dozz_build_tests=OFF -Dozz_build_fbx=OFF -Dozz_build_gltf=ON -Dozz_build_tools=ON ozz -B ozz_build && ninja -C ozz_build gltf2ozz
#   ozz_build/src/animation/offline/gltf/gltf2ozz --file=model.glb   # writes skeleton.ozz + <clip>.ozz
