// C API over the original ozz-animation runtime, for use from JavaScript (WebAssembly).
#include <cstdlib>
#include <cstring>
#include <vector>
#include "ozz/animation/runtime/animation.h"
#include "ozz/animation/runtime/blending_job.h"
#include "ozz/animation/runtime/local_to_model_job.h"
#include "ozz/animation/runtime/sampling_job.h"
#include "ozz/animation/runtime/skeleton.h"
#include "ozz/base/io/archive.h"
#include "ozz/base/io/stream.h"
#include "ozz/base/maths/simd_math.h"
#include "ozz/base/maths/soa_transform.h"
#include "ozz/base/maths/simd_math.h"

#define EXPORT extern "C" __attribute__((visibility("default")))
namespace {
const int kMaxLayers = 6;
ozz::animation::Skeleton g_skel;
bool g_skel_ok = false;
std::vector<ozz::animation::Animation*> g_anims;
ozz::animation::SamplingJob::Context g_ctx[kMaxLayers];
std::vector<ozz::math::SoaTransform> g_locals[kMaxLayers], g_blend;
std::vector<ozz::math::Float4x4> g_models;
}  // namespace

EXPORT void* ozz_malloc(size_t n) { return malloc(n); }
EXPORT void ozz_free(void* p) { free(p); }

EXPORT int ozz_load_skeleton(const uint8_t* data, int len) {
  ozz::io::MemoryStream s;
  s.Write(data, len);
  s.Seek(0, ozz::io::Stream::kSet);
  ozz::io::IArchive a(&s);
  if (!a.TestTag<ozz::animation::Skeleton>()) return -1;
  a >> g_skel;
  const int n = g_skel.num_joints(), soa = g_skel.num_soa_joints();
  for (int i = 0; i < kMaxLayers; i++) { g_ctx[i].Resize(n); g_locals[i].resize(soa); }
  g_blend.resize(soa);
  g_models.resize(n);
  g_skel_ok = true;
  return n;
}
EXPORT int ozz_load_animation(const uint8_t* data, int len) {
  ozz::io::MemoryStream s;
  s.Write(data, len);
  s.Seek(0, ozz::io::Stream::kSet);
  ozz::io::IArchive a(&s);
  if (!a.TestTag<ozz::animation::Animation>()) return -1;
  auto* an = new ozz::animation::Animation();
  a >> *an;
  g_anims.push_back(an);
  return (int)g_anims.size() - 1;
}
EXPORT float ozz_duration(int id) { return g_anims[id]->duration(); }
EXPORT int ozz_num_joints() { return g_skel.num_joints(); }
EXPORT const char* ozz_joint_name(int i) { return g_skel.joint_names()[i]; }
EXPORT int ozz_joint_parent(int i) { return g_skel.joint_parents()[i]; }

// Samples `n` animations (ids/ratios/weights), blends them, and writes
//   locals: joints * 10 floats (tx ty tz, qx qy qz qw, sx sy sz)  (may be null)
//   models: joints * 16 floats (column-major matrices)           (may be null)
EXPORT int ozz_evaluate(int n, const int* ids, const float* ratios, const float* weights, float* locals, float* models) {
  if (!g_skel_ok) return 0;
  if (n > kMaxLayers) n = kMaxLayers;
  ozz::animation::BlendingJob::Layer layers[kMaxLayers];
  for (int i = 0; i < n; i++) {
    ozz::animation::SamplingJob sj;
    sj.animation = g_anims[ids[i]];
    sj.context = &g_ctx[i];
    sj.ratio = ratios[i] - (float)(int)ratios[i];  // loop
    if (sj.ratio < 0) sj.ratio += 1.f;
    sj.output = ozz::make_span(g_locals[i]);
    if (!sj.Run()) return 0;
    layers[i].transform = ozz::make_span(g_locals[i]);
    layers[i].weight = weights[i];
  }
  ozz::animation::BlendingJob bj;
  bj.threshold = 0.1f;
  bj.layers = ozz::span<const ozz::animation::BlendingJob::Layer>(layers, (size_t)n);
  bj.rest_pose = g_skel.joint_rest_poses();
  bj.output = ozz::make_span(g_blend);
  if (!bj.Run()) return 0;
  const int nj = g_skel.num_joints();
  if (locals) {
    for (int j = 0; j < nj; j++) {
      const ozz::math::SoaTransform& t = g_blend[j / 4];
      const int l = j % 4;
      float v[4];
      float* o = locals + j * 10;
      ozz::math::StorePtrU(t.translation.x, v); o[0] = v[l];
      ozz::math::StorePtrU(t.translation.y, v); o[1] = v[l];
      ozz::math::StorePtrU(t.translation.z, v); o[2] = v[l];
      ozz::math::StorePtrU(t.rotation.x, v); o[3] = v[l];
      ozz::math::StorePtrU(t.rotation.y, v); o[4] = v[l];
      ozz::math::StorePtrU(t.rotation.z, v); o[5] = v[l];
      ozz::math::StorePtrU(t.rotation.w, v); o[6] = v[l];
      ozz::math::StorePtrU(t.scale.x, v); o[7] = v[l];
      ozz::math::StorePtrU(t.scale.y, v); o[8] = v[l];
      ozz::math::StorePtrU(t.scale.z, v); o[9] = v[l];
    }
  }
  if (models) {
    ozz::animation::LocalToModelJob lj;
    lj.skeleton = &g_skel;
    lj.input = ozz::make_span(g_blend);
    lj.output = ozz::make_span(g_models);
    if (!lj.Run()) return 0;
    for (int j = 0; j < nj; j++) {
      float* o = models + j * 16;
      for (int c = 0; c < 4; c++) ozz::math::StorePtrU(g_models[j].cols[c], o + c * 4);
    }
  }
  return 1;
}
