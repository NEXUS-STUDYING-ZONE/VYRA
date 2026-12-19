cmake_minimum_required(VERSION 3.16)
project(ozz_combat_web LANGUAGES C CXX)

if(NOT EMSCRIPTEN)
  message(FATAL_ERROR "Configure with: emcmake cmake -S . -B build -DCMAKE_BUILD_TYPE=Release")
endif()

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

set(OZZ_DIR      ${CMAKE_SOURCE_DIR}/third_party/ozz-animation CACHE PATH "ozz-animation checkout")
set(UFBX_DIR     ${CMAKE_SOURCE_DIR}/third_party/ufbx          CACHE PATH "ufbx.c / ufbx.h")
set(TINYGLTF_DIR ${CMAKE_SOURCE_DIR}/third_party/tinygltf      CACHE PATH "tinygltf headers")

# Flags are applied BEFORE add_subdirectory so ozz is built with the same ones.
# -msimd128 + -msse2 : ozz's SSE2 path is mapped to WebAssembly SIMD128.
# -fwasm-exceptions  : jsoncpp / tinygltf may throw.
set(OZZ_WASM_FLAGS -O3 -flto -msimd128 -msse2 -fwasm-exceptions)
add_compile_options(${OZZ_WASM_FLAGS})
add_link_options(${OZZ_WASM_FLAGS})

set(ozz_build_tools   OFF CACHE BOOL "" FORCE)
set(ozz_build_fbx     OFF CACHE BOOL "" FORCE)
set(ozz_build_gltf    OFF CACHE BOOL "" FORCE)
set(ozz_build_samples OFF CACHE BOOL "" FORCE)
set(ozz_build_howtos  OFF CACHE BOOL "" FORCE)
set(ozz_build_tests   OFF CACHE BOOL "" FORCE)
set(ozz_build_data    OFF CACHE BOOL "" FORCE)
set(ozz_build_postfix OFF CACHE BOOL "" FORCE)
add_subdirectory(${OZZ_DIR} ${CMAKE_BINARY_DIR}/ozz EXCLUDE_FROM_ALL)

# gltf2ozz: upstream importer compiled in, main() renamed.
# NOTE: file list mirrors ozz 0.15/0.16 (src/animation/offline/tools/CMakeLists.txt).
set(OZZ_TOOLS ${OZZ_DIR}/src/animation/offline/tools)
set(GLTF2OZZ_SRC
  ${OZZ_DIR}/src/animation/offline/gltf/gltf2ozz.cc
  ${OZZ_TOOLS}/import2ozz.cc
  ${OZZ_TOOLS}/import2ozz_anim.cc
  ${OZZ_TOOLS}/import2ozz_config.cc
  ${OZZ_TOOLS}/import2ozz_skel.cc
  ${OZZ_TOOLS}/import2ozz_track.cc
  ${OZZ_DIR}/src/options/options.cc
  ${OZZ_DIR}/extern/jsoncpp/dist/jsoncpp.cpp
)
set_source_files_properties(${OZZ_DIR}/src/animation/offline/gltf/gltf2ozz.cc
  PROPERTIES COMPILE_DEFINITIONS "main=gltf2ozz_main")

set_source_files_properties(${UFBX_DIR}/ufbx.c PROPERTIES LANGUAGE C)

add_executable(ozz_combat
  src/combat_rig.cpp
  src/asset_pipeline.cpp
  src/bindings.cpp
  ${GLTF2OZZ_SRC}
  ${UFBX_DIR}/ufbx.c
)
target_include_directories(ozz_combat PRIVATE
  ${CMAKE_SOURCE_DIR}/src
  ${OZZ_DIR}/include
  ${OZZ_DIR}/src
  ${OZZ_DIR}/extern/jsoncpp/dist
  ${TINYGLTF_DIR}
  ${UFBX_DIR}
)
target_link_libraries(ozz_combat PRIVATE
  ozz_animation_offline ozz_animation ozz_geometry ozz_base embind)

# Output goes straight into the editor page folder.
set_target_properties(ozz_combat PROPERTIES
  OUTPUT_NAME ozz_combat
  RUNTIME_OUTPUT_DIRECTORY ${CMAKE_SOURCE_DIR}/../editor
  SUFFIX ".js")

target_link_options(ozz_combat PRIVATE
  -lembind
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=OzzCombat
  -sENVIRONMENT=web,worker
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sSTACK_SIZE=2MB
  -sFORCE_FILESYSTEM=1
  -sEXPORTED_FUNCTIONS=_malloc,_free
  -sEXPORTED_RUNTIME_METHODS=FS,HEAPU8,HEAPF32
  -sASSERTIONS=0
  -sNO_EXIT_RUNTIME=1)
