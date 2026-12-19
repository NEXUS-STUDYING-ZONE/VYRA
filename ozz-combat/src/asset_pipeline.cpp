// In-browser asset pipeline:
//   * RunGltf2Ozz : calls the upstream gltf2ozz importer (main renamed) on a MEMFS file.
//   * ConvertFbx  : ufbx -> ozz RawSkeleton/RawAnimation -> optimised .ozz bytes (no Autodesk SDK).
#include <emscripten/bind.h>
#include <emscripten/val.h>
#include <unistd.h>

#include <algorithm>
#include <cmath>
#include <functional>
#include <string>
#include <vector>

#include "ozz/animation/offline/animation_builder.h"
#include "ozz/animation/offline/animation_optimizer.h"
#include "ozz/animation/offline/raw_animation.h"
#include "ozz/animation/offline/raw_skeleton.h"
#include "ozz/animation/offline/skeleton_builder.h"
#include "ozz/animation/runtime/animation.h"
#include "ozz/animation/runtime/skeleton.h"
#include "ozz/base/io/archive.h"
#include "ozz/base/io/stream.h"
#include "ufbx.h"

using emscripten::val;
namespace off = ozz::animation::offline;

// Upstream importer entry point (its `main` is renamed by CMake).
int gltf2ozz_main(int argc, const char** argv);

namespace {

template <class T>
val Serialize(const T& obj) {
  ozz::io::MemoryStream s;
  ozz::io::OArchive ar(&s);
  ar << obj;
  const size_t n = s.Size();
  std::vector<uint8_t> buf(n);
  s.Seek(0, ozz::io::Stream::kSet);
  s.Read(buf.data(), n);
  // .slice() copies into JS-owned memory before `buf` dies.
  return val(emscripten::typed_memory_view(n, buf.data())).call<val>("slice");
}

ozz::math::Transform ToOzz(const ufbx_transform& t) {
  ozz::math::Transform o;
  o.translation = ozz::math::Float3((float)t.translation.x, (float)t.translation.y, (float)t.translation.z);
  o.rotation = ozz::math::Quaternion((float)t.rotation.x, (float)t.rotation.y, (float)t.rotation.z, (float)t.rotation.w);
  o.scale = ozz::math::Float3((float)t.scale.x, (float)t.scale.y, (float)t.scale.z);
  return o;
}

}  // namespace

// glTF / GLB: runs inside /work of MEMFS. Outputs skeleton.ozz and <clip>.ozz.
int RunGltf2Ozz(const std::string& input_path) {
  if (chdir("/work") != 0) return -100;
  const std::string file = "--file=" + input_path;
  const std::string cfg =
      "--config={\"skeleton\":{\"filename\":\"skeleton.ozz\"},"
      "\"animations\":[{\"clip\":\"*\",\"filename\":\"*.ozz\"}]}";
  const char* argv[] = {"gltf2ozz", file.c_str(), cfg.c_str()};
  return gltf2ozz_main(3, argv);
}

// FBX via ufbx. Returns { ok, error, skeleton:Uint8Array, animations:[{name,data}] }
val ConvertFbx(uintptr_t ptr, size_t size, float sample_rate, bool optimize) {
  val result = val::object();
  result.set("ok", false);

  ufbx_load_opts opts = {};
  opts.target_axes = ufbx_axes_right_handed_y_up;
  opts.target_unit_meters = 1.0f;
  opts.space_conversion = UFBX_SPACE_CONVERSION_ADJUST_TRANSFORMS;
  ufbx_error err;
  ufbx_scene* scene = ufbx_load_memory(reinterpret_cast<const void*>(ptr), size, &opts, &err);
  if (!scene) {
    char msg[512];
    ufbx_format_error(msg, sizeof(msg), &err);
    result.set("error", std::string(msg));
    return result;
  }

  // keep bone nodes and their ancestors (scene->nodes is parent-first: iterate backwards)
  std::vector<char> keep(scene->nodes.count, 0);
  bool any_bone = false;
  for (size_t i = 0; i < scene->nodes.count; ++i)
    if (scene->nodes.data[i]->bone) { keep[scene->nodes.data[i]->typed_id] = 1; any_bone = true; }
  if (!any_bone) std::fill(keep.begin(), keep.end(), 1);
  for (size_t i = scene->nodes.count; i-- > 0;) {
    const ufbx_node* n = scene->nodes.data[i];
    if (keep[n->typed_id] && n->parent) keep[n->parent->typed_id] = 1;
  }

  // skeleton (depth-first; `order` mirrors the joint order SkeletonBuilder produces)
  off::RawSkeleton raw_skel;
  std::vector<const ufbx_node*> order;
  std::function<void(const ufbx_node*, off::RawSkeleton::Joint&)> fill =
      [&](const ufbx_node* node, off::RawSkeleton::Joint& joint) {
        joint.name = node->name.data;
        joint.transform = ToOzz(node->local_transform);
        order.push_back(node);
        for (size_t c = 0; c < node->children.count; ++c) {
          const ufbx_node* ch = node->children.data[c];
          if (!keep[ch->typed_id]) continue;
          joint.children.emplace_back();
          fill(ch, joint.children.back());
        }
      };
  for (size_t c = 0; c < scene->root_node->children.count; ++c) {
    const ufbx_node* ch = scene->root_node->children.data[c];
    if (!keep[ch->typed_id]) continue;
    raw_skel.roots.emplace_back();
    fill(ch, raw_skel.roots.back());
  }
  if (!raw_skel.Validate()) {
    result.set("error", std::string("RawSkeleton invalid (more than 1024 joints or no joints)."));
    ufbx_free_scene(scene);
    return result;
  }
  off::SkeletonBuilder skel_builder;
  auto skeleton = skel_builder(raw_skel);
  if (!skeleton) {
    result.set("error", std::string("SkeletonBuilder failed."));
    ufbx_free_scene(scene);
    return result;
  }
  result.set("skeleton", Serialize(*skeleton));

  // animations: bake every anim stack at `sample_rate`
  val anims = val::array();
  const double rate = sample_rate > 0 ? sample_rate : 30.0;
  for (size_t si = 0; si < scene->anim_stacks.count; ++si) {
    const ufbx_anim_stack* stack = scene->anim_stacks.data[si];
    const double t0 = stack->time_begin, dur = std::max(stack->time_end - stack->time_begin, 1.0 / rate);
    const int frames = (int)std::ceil(dur * rate) + 1;

    off::RawAnimation raw;
    raw.name = stack->name.data;
    raw.duration = (float)dur;
    raw.tracks.resize(order.size());
    for (size_t j = 0; j < order.size(); ++j) {
      auto& tr = raw.tracks[j];
      ozz::math::Quaternion prev(0, 0, 0, 1);
      for (int f = 0; f < frames; ++f) {
        const float rel = std::min((float)(f / rate), raw.duration);
        const ufbx_transform t = ufbx_evaluate_transform(stack->anim, order[j], t0 + rel);
        const ozz::math::Transform o = ToOzz(t);
        ozz::math::Quaternion q = o.rotation;
        if (f > 0 && (q.x * prev.x + q.y * prev.y + q.z * prev.z + q.w * prev.w) < 0)
          q = ozz::math::Quaternion(-q.x, -q.y, -q.z, -q.w);
        prev = q;
        tr.translations.push_back({rel, o.translation});
        tr.rotations.push_back({rel, q});
        tr.scales.push_back({rel, o.scale});
      }
    }
    if (optimize) {  // key-frame reduction: big win for 60+ FPS
      off::AnimationOptimizer optimizer;
      off::RawAnimation reduced;
      if (optimizer(raw, *skeleton, &reduced)) raw = std::move(reduced);
    }
    if (!raw.Validate()) continue;
    off::AnimationBuilder anim_builder;
    auto anim = anim_builder(raw);
    if (!anim) continue;
    val item = val::object();
    item.set("name", std::string(stack->name.data));
    item.set("data", Serialize(*anim));
    anims.call<void>("push", item);
  }
  result.set("animations", anims);
  result.set("ok", true);
  ufbx_free_scene(scene);
  return result;
}
