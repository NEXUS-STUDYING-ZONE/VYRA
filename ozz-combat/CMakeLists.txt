# ozz-combat: ozz-animation 0.17.0 + combat runtime, compiled to WebAssembly.
# Do not call cmake directly; use ./build.sh (pins dependencies and verifies the output).
cmake_minimum_required(VERSION 3.30)   # ozz-animation 0.17.0 itself requires 3.30
project(ozz_combat_web LANGUAGES C CXX)

if(NOT EMSCRIPTEN)
  message(FATAL_ERROR "Use ./build.sh (emcmake) to configure this project.")
endif()

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

set(OZZ_DIR  ${CMAKE_SOURCE_DIR}/third_party/ozz-animation CACHE PATH "ozz-animation checkout")
set(UFBX_DIR ${CMAKE_SOURCE_DIR}/third_party/ufbx          CACHE PATH "ufbx.c / ufbx.h")
# "web,worker" for shipping. build.sh --test adds "node" so the module can be exercised headlessly.
set(OZZ_WASM_ENV "web,worker" CACHE STRING "Emscripten ENVIRONMENT")

# -msimd128 + -msse2 : ozz's SSE2 path is mapped to WebAssembly SIMD128.
# -fwasm-exceptions  : jsoncpp / tinygltf may throw.
# Flags are set BEFORE add_subdirectory so ozz itself is compiled with them.
set(OZZ_WASM_FLAGS -O3 -msimd128 -msse2 -fwasm-exceptions)
add_compile_options(${OZZ_WASM_FLAGS})
add_link_options(${OZZ_WASM_FLAGS})

set(ozz_build_tools   ON  CACHE BOOL "" FORCE)  # provides ozz_animation_tools (import2ozz) + jsoncpp
set(ozz_build_gltf    OFF CACHE BOOL "" FORCE)  # we compile gltf2ozz.cc ourselves (main renamed)
set(ozz_build_fbx     OFF CACHE BOOL "" FORCE)  # Autodesk SDK is not available: ufbx is used instead
set(ozz_build_samples OFF CACHE BOOL "" FORCE)
set(ozz_build_howtos  OFF CACHE BOOL "" FORCE)
set(ozz_build_tests   OFF CACHE BOOL "" FORCE)
set(ozz_build_data    OFF CACHE BOOL "" FORCE)
add_subdirectory(${OZZ_DIR} ${CMAKE_BINARY_DIR}/ozz EXCLUDE_FROM_ALL)

# gltf2ozz importer (tiny_gltf.h is bundled by ozz in gltf/extern), `main` renamed.
set(GLTF2OZZ_CC ${OZZ_DIR}/src/animation/offline/gltf/gltf2ozz.cc)
set_source_files_properties(${GLTF2OZZ_CC} PROPERTIES COMPILE_DEFINITIONS "main=gltf2ozz_main")
set_source_files_properties(${UFBX_DIR}/ufbx.c PROPERTIES LANGUAGE C)

add_executable(ozz_combat
  src/combat_rig.cpp
  src/asset_pipeline.cpp
  src/bindings.cpp
  ${GLTF2OZZ_CC}
  ${UFBX_DIR}/ufbx.c)
target_include_directories(ozz_combat PRIVATE
  ${CMAKE_SOURCE_DIR}/src ${OZZ_DIR}/include ${OZZ_DIR}/src ${UFBX_DIR})
target_link_libraries(ozz_combat PRIVATE
  ozz_animation_tools ozz_animation_offline ozz_animation ozz_geometry ozz_options ozz_base embind)

set_target_properties(ozz_combat PROPERTIES
  OUTPUT_NAME ozz_combat
  RUNTIME_OUTPUT_DIRECTORY ${CMAKE_SOURCE_DIR}/../public/ozz
  SUFFIX ".js")

target_link_options(ozz_combat PRIVATE
  -lembind
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=OzzCombat
  -sENVIRONMENT=${OZZ_WASM_ENV}
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sSTACK_SIZE=2MB
  -sFORCE_FILESYSTEM=1
  -sEXPORTED_FUNCTIONS=_malloc,_free
  -sEXPORTED_RUNTIME_METHODS=FS,HEAPU8,HEAPF32
  -sASSERTIONS=0
  -sNO_EXIT_RUNTIME=1)
