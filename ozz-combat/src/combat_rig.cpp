#include "combat_rig.h"

#include <emscripten/bind.h>
#include <emscripten/val.h>

#include <algorithm>
#include <cctype>
#include <cmath>
#include <sstream>

#include "ozz/animation/runtime/blending_job.h"
#include "ozz/animation/runtime/ik_aim_job.h"
#include "ozz/animation/runtime/ik_two_bone_job.h"
#include "ozz/animation/runtime/local_to_model_job.h"
#include "ozz/animation/runtime/skeleton_utils.h"
#include "ozz/base/io/archive.h"
#include "ozz/base/io/stream.h"
#include "ozz/base/maths/simd_quaternion.h"
#include "ozz/base/maths/vec_float.h"

using emscripten::val;
namespace m = ozz::math;
namespace oa = ozz::animation;

namespace {

template <class T>
bool LoadObject(uintptr_t ptr, size_t size, T* obj) {
  ozz::io::MemoryStream s;
  if (s.Write(reinterpret_cast<const void*>(ptr), size) != size) return false;
  s.Seek(0, ozz::io::Stream::kSet);
  ozz::io::IArchive ar(&s);
  if (!ar.TestTag<T>()) return false;
  ar >> *obj;
  return true;
}

float GetLane(const m::SimdFloat4& v, int lane) {
  alignas(16) float t[4];
  m::StorePtr(v, t);
  return t[lane];
}
void SetLane(m::SimdFloat4& v, int lane, float x) {
  alignas(16) float t[4];
  m::StorePtr(v, t);
  t[lane] = x;
  v = m::simd_float4::LoadPtr(t);
}
std::string Lower(std::string s) {
  for (auto& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  return s;
}
float WrapPi(float a) {
  const float pi = 3.14159265358979f;
  while (a > pi) a -= 2 * pi;
  while (a < -pi) a += 2 * pi;
  return a;
}
m::Float3 F3(const float* v) { return m::Float3(v[0], v[1], v[2]); }

}  // namespace

bool CombatRig::LoadSkeleton(uintptr_t ptr, size_t size) {
  ready_ = false;
  anims_.clear();
  lower_ = Player();
  upper_ = Player();
  if (!LoadObject(ptr, size, &skeleton_)) return false;

  const int n = skeleton_.num_joints(), soa = skeleton_.num_soa_joints();
  lower_.locals.resize(soa);
  upper_.locals.resize(soa);
  scratch_locals_.resize(soa);
  blended_.resize(soa);
  models_.resize(n);
  scratch_ctx_.Resize(n);
  is_upper_.assign(n, 0);
  root_joint_ = 0;
  has_prev_root_ = false;
  aim_chain_.clear();
  for (auto& l : limbs_) l = Limb();
  RebuildMasks();
  ready_ = true;
  Update(0.f);
  return true;
}

int CombatRig::AddAnimation(uintptr_t ptr, size_t size) {
  if (!ready_) return -1;
  auto a = std::make_unique<oa::Animation>();
  if (!LoadObject(ptr, size, a.get())) return -1;
  if (a->num_tracks() != skeleton_.num_joints()) return -1;
  anims_.push_back(std::move(a));
  return static_cast<int>(anims_.size()) - 1;
}

int CombatRig::NumJoints() const { return ready_ ? skeleton_.num_joints() : 0; }

val CombatRig::JointNames() const {
  val arr = val::array();
  if (!ready_) return arr;
  auto names = skeleton_.joint_names();
  for (size_t i = 0; i < names.size(); ++i) arr.call<void>("push", std::string(names[i]));
  return arr;
}

float CombatRig::AnimationDuration(int id) const {
  return (id >= 0 && id < (int)anims_.size()) ? anims_[id]->duration() : 0.f;
}

int CombatRig::FindJoint(const std::string& name) const {
  if (!ready_) return -1;
  auto names = skeleton_.joint_names();
  for (int i = 0; i < (int)names.size(); ++i)
    if (name == names[i]) return i;
  const std::string q = Lower(name);
  for (int i = 0; i < (int)names.size(); ++i) {
    const std::string n = Lower(names[i]);
    if (n.size() >= q.size() && n.compare(n.size() - q.size(), q.size(), q) == 0) return i;
  }
  return -1;
}

bool CombatRig::SetUpperBodyRoot(const std::string& name) {
  const int j = FindJoint(name);
  if (j < 0) return false;
  upper_root_ = j;
  auto parents = skeleton_.joint_parents();
  for (int i = 0; i < skeleton_.num_joints(); ++i) {
    const int p = parents[i];
    is_upper_[i] = (i == j) || (p >= 0 && is_upper_[p]);
  }
  RebuildMasks();
  return true;
}

void CombatRig::SetUpperWeight(float w) {
  upper_weight_ = std::min(1.f, std::max(0.f, w));
  RebuildMasks();
}

// Masks make the normalised blend equal lerp(lower, upper, w) on upper-body joints and
// 100% lower elsewhere (no T-pose leaking when w == 0).
void CombatRig::RebuildMasks() {
  const int n = skeleton_.num_joints(), soa = skeleton_.num_soa_joints();
  lower_mask_.resize(soa);
  upper_mask_.resize(soa);
  for (int i = 0; i < soa; ++i) {
    float lo[4], up[4];
    for (int k = 0; k < 4; ++k) {
      const int j = i * 4 + k;
      const bool u = j < n && is_upper_[j];
      lo[k] = j < n ? (u ? 1.f - upper_weight_ : 1.f) : 0.f;
      up[k] = u ? upper_weight_ : 0.f;
    }
    lower_mask_[i] = m::simd_float4::Load(lo[0], lo[1], lo[2], lo[3]);
    upper_mask_[i] = m::simd_float4::Load(up[0], up[1], up[2], up[3]);
  }
}

void CombatRig::SetLowerClip(int id, float speed) {
  if (id < 0 || id >= (int)anims_.size()) { lower_.id = -1; return; }
  lower_.id = id; lower_.speed = speed; lower_.time = 0;
  lower_.ctx.Resize(skeleton_.num_joints());
  has_prev_root_ = false;
}
void CombatRig::SetUpperClip(int id, float speed) {
  if (id < 0 || id >= (int)anims_.size()) { upper_.id = -1; return; }
  upper_.id = id; upper_.speed = speed; upper_.time = 0;
  upper_.ctx.Resize(skeleton_.num_joints());
}

bool CombatRig::Advance(Player& p, float dt) {
  if (p.id < 0) return false;
  const float dur = anims_[p.id]->duration();
  float t = p.time + dt * p.speed;
  bool looped = false;
  if (t >= dur || t < 0.f) {
    looped = dt != 0.f;
    t = std::fmod(t, dur);
    if (t < 0.f) t += dur;
  }
  p.time = t;
  Sample(p, t / dur);
  return looped;
}

void CombatRig::Sample(Player& p, float ratio) {
  oa::SamplingJob job;
  job.animation = anims_[p.id].get();
  job.context = &p.ctx;
  job.ratio = ratio;
  job.output = ozz::make_span(p.locals);
  job.Run();
}

CombatRig::Pose CombatRig::RootPoseOf(const ozz::vector<m::SoaTransform>& locals) const {
  const int soa = root_joint_ / 4, lane = root_joint_ % 4;
  const m::SoaTransform& t = locals[soa];
  Pose p;
  p.x = GetLane(t.translation.x, lane);
  p.y = GetLane(t.translation.y, lane);
  p.z = GetLane(t.translation.z, lane);
  const float qx = GetLane(t.rotation.x, lane), qy = GetLane(t.rotation.y, lane),
              qz = GetLane(t.rotation.z, lane), qw = GetLane(t.rotation.w, lane);
  p.yaw = std::atan2(2.f * (qw * qy + qx * qz), 1.f - 2.f * (qy * qy + qz * qz));
  return p;
}

void CombatRig::StripRoot() {
  const int soa = root_joint_ / 4, lane = root_joint_ % 4;
  const m::SoaTransform& rest = skeleton_.joint_rest_poses()[soa];
  m::SoaTransform& t = blended_[soa];
  SetLane(t.translation.x, lane, GetLane(rest.translation.x, lane));
  SetLane(t.translation.z, lane, GetLane(rest.translation.z, lane));
  SetLane(t.rotation.x, lane, GetLane(rest.rotation.x, lane));
  SetLane(t.rotation.y, lane, GetLane(rest.rotation.y, lane));
  SetLane(t.rotation.z, lane, GetLane(rest.rotation.z, lane));
  SetLane(t.rotation.w, lane, GetLane(rest.rotation.w, lane));
}

bool CombatRig::SetRootJoint(const std::string& name) {
  const int j = FindJoint(name);
  if (j < 0) return false;
  root_joint_ = j;
  has_prev_root_ = false;
  return true;
}
void CombatRig::SetStripRootMotion(bool s) { strip_root_ = s; }

bool CombatRig::SetAimChain(const std::string& csv, float fx, float fy, float fz) {
  aim_chain_.clear();
  std::stringstream ss(csv);
  std::string tok;
  while (std::getline(ss, tok, ',')) {
    const int j = FindJoint(tok);
    if (j >= 0) aim_chain_.push_back(j);
  }
  std::sort(aim_chain_.begin(), aim_chain_.end());
  aim_chain_.erase(std::unique(aim_chain_.begin(), aim_chain_.end()), aim_chain_.end());
  aim_forward_[0] = fx; aim_forward_[1] = fy; aim_forward_[2] = fz;
  return !aim_chain_.empty();
}
void CombatRig::SetAimTarget(float x, float y, float z, float w) {
  aim_target_[0] = x; aim_target_[1] = y; aim_target_[2] = z;
  aim_weight_ = std::min(1.f, std::max(0.f, w));
}

bool CombatRig::SetLimbChain(int slot, const std::string& s, const std::string& md,
                             const std::string& e, float ax, float ay, float az) {
  if (slot < 0 || slot > 3) return false;
  Limb& l = limbs_[slot];
  l.s = FindJoint(s); l.m = FindJoint(md); l.e = FindJoint(e);
  l.mid_axis[0] = ax; l.mid_axis[1] = ay; l.mid_axis[2] = az;
  l.enabled = l.s >= 0 && l.m >= 0 && l.e >= 0;
  return l.enabled;
}
void CombatRig::SetLimbTarget(int slot, float tx, float ty, float tz, float px, float py,
                              float pz, float w) {
  if (slot < 0 || slot > 3) return;
  Limb& l = limbs_[slot];
  l.ground_mode = false;
  l.target[0] = tx; l.target[1] = ty; l.target[2] = tz;
  l.pole[0] = px; l.pole[1] = py; l.pole[2] = pz;
  l.weight = std::min(1.f, std::max(0.f, w));
}
void CombatRig::SetLimbGround(int slot, float gy, float px, float py, float pz, float w) {
  if (slot < 0 || slot > 3) return;
  Limb& l = limbs_[slot];
  l.ground_mode = true;
  l.ground_y = gy;
  l.pole[0] = px; l.pole[1] = py; l.pole[2] = pz;
  l.weight = std::min(1.f, std::max(0.f, w));
}

void CombatRig::RunL2M(int from) {
  oa::LocalToModelJob j;
  j.skeleton = &skeleton_;
  j.input = ozz::make_span(blended_);
  j.output = ozz::make_span(models_);
  j.from = from;
  j.from_excluded = false;
  j.Run();
}

void CombatRig::ApplyAim() {
  if (aim_weight_ <= 0.f || aim_chain_.empty()) return;
  // each joint removes a fraction k of the remaining error so the chain removes `weight` overall
  const float n = static_cast<float>(aim_chain_.size());
  const float k = 1.f - std::pow(1.f - std::min(aim_weight_, 0.999f), 1.f / n);
  const m::SimdFloat4 target = m::simd_float4::Load(aim_target_[0], aim_target_[1], aim_target_[2], 0.f);
  const bool fwd_is_y = std::fabs(aim_forward_[1]) > 0.9f;
  for (int j : aim_chain_) {
    oa::IKAimJob job;
    job.target = target;
    job.forward = F3(aim_forward_);
    job.offset = m::Float3::zero();
    job.up = fwd_is_y ? m::Float3::z_axis() : m::Float3::y_axis();
    job.pole_vector = m::simd_float4::y_axis();
    job.weight = k;
    job.joint = &models_[j];
    m::SimdQuaternion corr;
    job.joint_correction = &corr;
    if (!job.Run()) continue;
    oa::MultiplySoATransformQuaternion(j, corr, ozz::make_span(blended_));
    RunL2M(j);
  }
}

void CombatRig::ApplyLimbs() {
  for (Limb& l : limbs_) {
    if (!l.enabled || l.weight <= 0.f) continue;
    float tgt[3] = {l.target[0], l.target[1], l.target[2]};
    if (l.ground_mode) {
      alignas(16) float c[4];
      m::StorePtr(models_[l.e].cols[3], c);
      tgt[0] = c[0]; tgt[1] = std::max(c[1], l.ground_y); tgt[2] = c[2];
    }
    oa::IKTwoBoneJob job;
    job.target = m::simd_float4::Load(tgt[0], tgt[1], tgt[2], 0.f);
    job.pole_vector = m::simd_float4::Load(l.pole[0], l.pole[1], l.pole[2], 0.f);
    job.mid_axis = F3(l.mid_axis);
    job.weight = l.weight;
    job.soften = 1.f;
    job.twist_angle = 0.f;
    job.start_joint = &models_[l.s];
    job.mid_joint = &models_[l.m];
    job.end_joint = &models_[l.e];
    m::SimdQuaternion cs, cm;
    job.start_joint_correction = &cs;
    job.mid_joint_correction = &cm;
    if (!job.Run()) continue;
    oa::MultiplySoATransformQuaternion(l.s, cs, ozz::make_span(blended_));
    oa::MultiplySoATransformQuaternion(l.m, cm, ozz::make_span(blended_));
    RunL2M(l.s);
  }
}

void CombatRig::Update(float dt) {
  if (!ready_) return;

  const bool looped = Advance(lower_, dt);
  Advance(upper_, dt);

  root_motion_ = RootMotion();
  if (lower_.id >= 0) {
    const Pose cur = RootPoseOf(lower_.locals);
    if (has_prev_root_) {
      if (!looped) {
        root_motion_ = {cur.x - prev_root_.x, cur.y - prev_root_.y, cur.z - prev_root_.z,
                        WrapPi(cur.yaw - prev_root_.yaw)};
      } else {  // crossed the loop point: (end - prev) + (cur - start)
        oa::SamplingJob job;
        job.animation = anims_[lower_.id].get();
        job.context = &scratch_ctx_;
        job.output = ozz::make_span(scratch_locals_);
        job.ratio = 1.f; job.Run();
        const Pose end = RootPoseOf(scratch_locals_);
        job.ratio = 0.f; job.Run();
        const Pose start = RootPoseOf(scratch_locals_);
        root_motion_ = {(end.x - prev_root_.x) + (cur.x - start.x),
                        (end.y - prev_root_.y) + (cur.y - start.y),
                        (end.z - prev_root_.z) + (cur.z - start.z),
                        WrapPi((end.yaw - prev_root_.yaw) + (cur.yaw - start.yaw))};
      }
    }
    prev_root_ = cur;
    has_prev_root_ = true;
  }

  oa::BlendingJob::Layer layers[2];
  int nl = 0;
  if (lower_.id >= 0) {
    layers[nl].weight = 1.f;
    layers[nl].transform = ozz::make_span(lower_.locals);
    layers[nl].joint_weights = ozz::make_span(lower_mask_);
    ++nl;
  }
  if (upper_.id >= 0 && upper_weight_ > 0.f && upper_root_ >= 0) {
    layers[nl].weight = 1.f;
    layers[nl].transform = ozz::make_span(upper_.locals);
    layers[nl].joint_weights = ozz::make_span(upper_mask_);
    ++nl;
  }
  oa::BlendingJob blend;
  blend.layers = ozz::span<const oa::BlendingJob::Layer>(layers, nl);
  blend.rest_pose = skeleton_.joint_rest_poses();
  blend.output = ozz::make_span(blended_);
  blend.Run();

  if (strip_root_ && lower_.id >= 0) StripRoot();

  RunL2M(oa::Skeleton::kNoParent);
  ApplyAim();
  ApplyLimbs();
}

val CombatRig::ModelMatrices() const {
  // View over the Wasm heap: zero copy. Re-fetch every frame (memory growth detaches old views).
  return val(emscripten::typed_memory_view(models_.size() * 16,
                                           reinterpret_cast<const float*>(models_.data())));
}
