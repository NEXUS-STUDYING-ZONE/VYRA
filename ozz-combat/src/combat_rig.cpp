#include "combat_rig.h"

#include <emscripten/bind.h>
#include <emscripten/val.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <sstream>

#include "ozz/animation/runtime/blending_job.h"
#include "ozz/animation/runtime/ik_aim_job.h"
#include "ozz/animation/runtime/ik_two_bone_job.h"
#include "ozz/animation/runtime/local_to_model_job.h"
#include "ozz/base/io/archive.h"
#include "ozz/base/io/stream.h"
#include "ozz/base/maths/simd_quaternion.h"

using emscripten::val;
namespace m = ozz::math;
namespace oa = ozz::animation;

namespace {

// ------------------------------------------------------------------ small helpers
struct V3 { float x, y, z; };
V3 operator+(V3 a, V3 b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
V3 operator-(V3 a, V3 b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
V3 operator*(V3 a, float s) { return {a.x * s, a.y * s, a.z * s}; }
float Dot(V3 a, V3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
V3 Cross(V3 a, V3 b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
float Len(V3 a) { return std::sqrt(Dot(a, a)); }
V3 Norm(V3 a, V3 fallback) { const float l = Len(a); return l > 1e-6f ? a * (1.f / l) : fallback; }

V3 ToV3(const m::SimdFloat4& v) {
  alignas(16) float f[4];
  m::StorePtr(v, f);
  return {f[0], f[1], f[2]};
}
m::SimdFloat4 ToSimd(V3 v) { return m::simd_float4::Load(v.x, v.y, v.z, 0.f); }
m::SimdFloat4 ToSimd(const float* v) { return m::simd_float4::Load(v[0], v[1], v[2], 0.f); }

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

struct Q { float x, y, z, w; };
Q operator*(Q a, Q b) {  // Hamilton product (apply b, then a)
  return {a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
          a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z};
}
Q Conj(Q a) { return {-a.x, -a.y, -a.z, a.w}; }
// Twist (rotation about model Y) of q, as a unit quaternion + angle.
Q TwistY(Q q, float* angle) {
  const float l = std::sqrt(q.y * q.y + q.w * q.w);
  if (l < 1e-6f) { *angle = 0.f; return {0, 0, 0, 1}; }
  Q t = {0, q.y / l, 0, q.w / l};
  *angle = 2.f * std::atan2(t.y, t.w);
  if (*angle > 3.14159265f) *angle -= 6.2831853f;
  if (*angle < -3.14159265f) *angle += 6.2831853f;
  return t;
}
float WrapPi(float a) {
  const float pi = 3.14159265358979f;
  while (a > pi) a -= 2 * pi;
  while (a < -pi) a += 2 * pi;
  return a;
}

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

// Official ozz helper (samples/framework/utils.cc): local rotation *= IK correction.
// Corrections are multiplied on the RIGHT of the local-space quaternion.
void MultiplySoATransformQuaternion(int index, const m::SimdQuaternion& quat,
                                    const ozz::span<m::SoaTransform>& transforms) {
  m::SoaTransform& soa = transforms[index / 4];
  m::SimdQuaternion aos[4];
  m::Transpose4x4(&soa.rotation.x, &aos->xyzw);
  aos[index & 3] = aos[index & 3] * quat;
  m::Transpose4x4(&aos->xyzw, &soa.rotation.x);
}

bool IsAncestor(const oa::Skeleton& sk, int ancestor, int joint) {
  auto parents = sk.joint_parents();
  for (int p = parents[joint]; p != oa::Skeleton::kNoParent; p = parents[p])
    if (p == ancestor) return true;
  return false;
}


float Smooth(float current, float target, float dt, float rate = 6.f) {
  return current + (target - current) * (1.f - std::exp(-rate * dt));
}

}  // namespace

// ------------------------------------------------------------------ signature
std::string SkeletonSignatureOf(const oa::Skeleton& sk) {
  uint64_t h = 1469598103934665603ull;
  auto mix = [&](const void* data, size_t n) {
    const uint8_t* p = static_cast<const uint8_t*>(data);
    for (size_t i = 0; i < n; ++i) { h ^= p[i]; h *= 1099511628211ull; }
  };
  const int n = sk.num_joints();
  mix(&n, sizeof(n));
  auto names = sk.joint_names();
  auto parents = sk.joint_parents();
  for (int i = 0; i < n; ++i) {
    mix(names[i], std::char_traits<char>::length(names[i]) + 1);
    const int p = parents[i];
    mix(&p, sizeof(p));
  }
  char buf[40];
  std::snprintf(buf, sizeof(buf), "%d-%016llx", n, static_cast<unsigned long long>(h));
  return buf;
}
std::string SkeletonSignature(uintptr_t ptr, size_t size) {
  oa::Skeleton sk;
  if (!LoadObject(ptr, size, &sk)) return "";
  return SkeletonSignatureOf(sk);
}

// ------------------------------------------------------------------ lifecycle
CombatRig::CombatRig() = default;
CombatRig::~CombatRig() = default;

bool CombatRig::Fail(const std::string& msg) { error_ = msg; return false; }

bool CombatRig::LoadSkeleton(uintptr_t ptr, size_t size) {
  ready_ = false;
  error_.clear();
  anims_.clear();
  lower_ = Player();
  upper_ = Player();
  oa::Skeleton sk;
  if (!LoadObject(ptr, size, &sk)) return Fail("Not a valid ozz skeleton archive.");
  skeleton_ = std::move(sk);
  signature_ = SkeletonSignatureOf(skeleton_);

  const int n = skeleton_.num_joints(), soa = skeleton_.num_soa_joints();
  lower_.locals.resize(soa);
  upper_.locals.resize(soa);
  scratch_locals_.resize(soa);
  blended_.resize(soa);
  models_.resize(n);
  rest_models_.resize(n);
  scratch_ctx_ = std::make_unique<oa::SamplingJob::Context>(n);
  is_upper_.assign(n, 0);
  upper_root_ = -1;
  root_joint_ = 0;
  has_prev_root_ = false;
  aim_chain_.clear();
  aim_up_.clear();
  for (auto& l : limbs_) l = Limb();

  // rest-pose model matrices (used for axis auto-detection and ground height)
  oa::LocalToModelJob ltm;
  ltm.skeleton = &skeleton_;
  ltm.input = skeleton_.joint_rest_poses();
  ltm.output = ozz::make_span(rest_models_);
  if (!ltm.Run()) return Fail("LocalToModelJob failed on the rest pose.");
  rest_root_ = RootPoseOf(ozz::vector<m::SoaTransform>(skeleton_.joint_rest_poses().begin(),
                                                      skeleton_.joint_rest_poses().end()));
  RebuildMasks();
  ready_ = true;
  return Update(0.f);
}

int CombatRig::AddAnimation(uintptr_t ptr, size_t size) {
  if (!ready_) { Fail("No skeleton loaded."); return -1; }
  auto a = std::make_unique<oa::Animation>();
  if (!LoadObject(ptr, size, a.get())) { Fail("Not a valid ozz animation archive."); return -1; }
  if (a->num_tracks() != skeleton_.num_joints()) {
    Fail("Animation has " + std::to_string(a->num_tracks()) + " tracks but the skeleton has " +
         std::to_string(skeleton_.num_joints()) + " joints.");
    return -1;
  }
  anims_.push_back(std::move(a));
  return static_cast<int>(anims_.size()) - 1;
}

int CombatRig::NumJoints() const { return ready_ ? skeleton_.num_joints() : 0; }

int CombatRig::FindJointIndex(const std::string& name) const {
  if (!ready_) return -1;
  auto names = skeleton_.joint_names();
  for (int i = 0; i < static_cast<int>(names.size()); ++i)
    if (name == names[i]) return i;
  return -1;
}

val CombatRig::JointNames() const {
  val arr = val::array();
  if (!ready_) return arr;
  auto names = skeleton_.joint_names();
  for (size_t i = 0; i < names.size(); ++i) arr.call<void>("push", std::string(names[i]));
  return arr;
}
val CombatRig::JointParents() const {
  val arr = val::array();
  if (!ready_) return arr;
  for (int16_t p : skeleton_.joint_parents()) arr.call<void>("push", static_cast<int>(p));
  return arr;
}
val CombatRig::JointPosition(int j) const {
  val arr = val::array();
  if (!ready_ || j < 0 || j >= skeleton_.num_joints()) return arr;
  const V3 p = ToV3(models_[j].cols[3]);
  arr.call<void>("push", p.x); arr.call<void>("push", p.y); arr.call<void>("push", p.z);
  return arr;
}
float CombatRig::AnimationDuration(int id) const {
  return (id >= 0 && id < static_cast<int>(anims_.size())) ? anims_[id]->duration() : 0.f;
}

// ------------------------------------------------------------------ layering
bool CombatRig::SetUpperBodyRoot(const std::string& name) {
  const int j = FindJointIndex(name);
  if (j < 0) return Fail("Upper-body root joint not found: " + name);
  upper_root_ = j;
  auto parents = skeleton_.joint_parents();  // parents always precede children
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
// 100% lower everywhere else (no rest-pose leaking when w == 0).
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
  if (id < 0 || id >= static_cast<int>(anims_.size())) { lower_.id = -1; return; }
  lower_.id = id; lower_.speed = speed; lower_.time = 0;
  lower_.ctx = std::make_unique<oa::SamplingJob::Context>(skeleton_.num_joints());
  has_prev_root_ = false;
}
void CombatRig::SetUpperClip(int id, float speed) {
  if (id < 0 || id >= static_cast<int>(anims_.size())) { upper_.id = -1; return; }
  upper_.id = id; upper_.speed = speed; upper_.time = 0;
  upper_.ctx = std::make_unique<oa::SamplingJob::Context>(skeleton_.num_joints());
}

// ------------------------------------------------------------------ sampling
bool CombatRig::Sample(Player& p, float ratio) {
  oa::SamplingJob job;
  job.animation = anims_[p.id].get();
  job.context = p.ctx.get();
  job.ratio = ratio;
  job.output = ozz::make_span(p.locals);
  return job.Run();
}

bool CombatRig::Advance(Player& p, float dt, int* loops) {
  *loops = 0;
  if (p.id < 0) return true;
  const float dur = anims_[p.id]->duration();
  float t = p.time + dt * p.speed;
  if (dur <= 0.f) return Fail("Animation with zero duration.");
  if (t >= dur) { *loops = static_cast<int>(std::floor(t / dur)); t -= *loops * dur; }
  else if (t < 0.f) { *loops = -static_cast<int>(std::ceil(-t / dur)); t -= *loops * dur; }
  p.time = t;
  if (!Sample(p, t / dur)) return Fail("SamplingJob failed.");
  return true;
}

// ------------------------------------------------------------------ root motion
CombatRig::Pose CombatRig::RootPoseOf(const ozz::vector<m::SoaTransform>& locals) const {
  const int soa = root_joint_ / 4, lane = root_joint_ % 4;
  const m::SoaTransform& t = locals[soa];
  Pose p;
  p.t[0] = GetLane(t.translation.x, lane);
  p.t[1] = GetLane(t.translation.y, lane);
  p.t[2] = GetLane(t.translation.z, lane);
  p.q[0] = GetLane(t.rotation.x, lane);
  p.q[1] = GetLane(t.rotation.y, lane);
  p.q[2] = GetLane(t.rotation.z, lane);
  p.q[3] = GetLane(t.rotation.w, lane);
  return p;
}

// Removes ONLY what is reported as root motion: horizontal translation and yaw (twist about model Y).
// Vertical bob, pitch and roll of the root stay in the pose.
void CombatRig::StripRoot() {
  const int soa = root_joint_ / 4, lane = root_joint_ % 4;
  m::SoaTransform& t = blended_[soa];
  SetLane(t.translation.x, lane, rest_root_.t[0]);
  SetLane(t.translation.z, lane, rest_root_.t[2]);
  Q q = {GetLane(t.rotation.x, lane), GetLane(t.rotation.y, lane), GetLane(t.rotation.z, lane),
         GetLane(t.rotation.w, lane)};
  const Q rest = {rest_root_.q[0], rest_root_.q[1], rest_root_.q[2], rest_root_.q[3]};
  float ang;
  const Q tw = TwistY(q * Conj(rest), &ang);  // yaw of (anim relative to rest), model space
  const Q out = Conj(tw) * q;
  SetLane(t.rotation.x, lane, out.x);
  SetLane(t.rotation.y, lane, out.y);
  SetLane(t.rotation.z, lane, out.z);
  SetLane(t.rotation.w, lane, out.w);
}

bool CombatRig::SetRootJoint(const std::string& name) {
  const int j = FindJointIndex(name);
  if (j < 0) return Fail("Root joint not found: " + name);
  root_joint_ = j;
  has_prev_root_ = false;
  const auto rest = skeleton_.joint_rest_poses();
  rest_root_ = RootPoseOf(ozz::vector<m::SoaTransform>(rest.begin(), rest.end()));
  return true;
}
void CombatRig::SetStripRootMotion(bool s) { strip_root_ = s; }

// ------------------------------------------------------------------ IK configuration
void CombatRig::DetectAimAxes() {
  // Candidate local axes (+/-X,+/-Y,+/-Z) scored against model +Z (forward) and +Y (up) at rest.
  auto axis_world = [&](int joint, int k, float sign) {
    const V3 a = ToV3(rest_models_[joint].cols[k]);
    return Norm(a, {0, 0, 0}) * sign;
  };
  auto local_axis = [](int k, float sign) {
    return V3{k == 0 ? sign : 0.f, k == 1 ? sign : 0.f, k == 2 ? sign : 0.f};
  };
  aim_up_.assign(aim_chain_.size(), std::vector<float>{0, 1, 0});
  for (size_t i = 0; i < aim_chain_.size(); ++i) {
    const int j = aim_chain_[i];
    int fk = 2; float fs = 1.f, best = -2.f;
    for (int k = 0; k < 3; ++k)
      for (float s : {1.f, -1.f}) {
        const float d = Dot(axis_world(j, k, s), {0, 0, 1});
        if (d > best) { best = d; fk = k; fs = s; }
      }
    if (i + 1 == aim_chain_.size() && aim_auto_forward_) {
      const V3 f = local_axis(fk, fs);
      aim_forward_[0] = f.x; aim_forward_[1] = f.y; aim_forward_[2] = f.z;
    }
    int uk = 1; float us = 1.f; float ubest = -2.f;
    for (int k = 0; k < 3; ++k) {
      if (k == fk) continue;
      for (float s : {1.f, -1.f}) {
        const float d = Dot(axis_world(j, k, s), {0, 1, 0});
        if (d > ubest) { ubest = d; uk = k; us = s; }
      }
    }
    const V3 u = aim_auto_up_ ? local_axis(uk, us) : V3{aim_up_manual_[0], aim_up_manual_[1], aim_up_manual_[2]};
    aim_up_[i] = {u.x, u.y, u.z};
  }
}

bool CombatRig::SetAimChain(const std::string& csv, float fx, float fy, float fz, float ux,
                            float uy, float uz) {
  aim_chain_.clear();
  aim_up_.clear();
  std::stringstream ss(csv);
  std::string tok;
  while (std::getline(ss, tok, ',')) {
    if (tok.empty()) continue;
    const int j = FindJointIndex(tok);
    if (j < 0) return Fail("Aim chain joint not found: " + tok);
    aim_chain_.push_back(j);
  }
  std::sort(aim_chain_.begin(), aim_chain_.end());  // joints are stored parent-first
  aim_chain_.erase(std::unique(aim_chain_.begin(), aim_chain_.end()), aim_chain_.end());
  if (aim_chain_.empty()) return Fail("Aim chain is empty.");
  for (size_t i = 1; i < aim_chain_.size(); ++i)
    if (!IsAncestor(skeleton_, aim_chain_[i - 1], aim_chain_[i])) {
      aim_chain_.clear();
      return Fail("Aim chain joints do not form a parent->child line.");
    }
  const bool has_f = (fx * fx + fy * fy + fz * fz) > 1e-6f, has_u = (ux * ux + uy * uy + uz * uz) > 1e-6f;
  aim_auto_forward_ = !has_f;
  aim_auto_up_ = !has_u;
  if (has_f) { const V3 f = Norm({fx, fy, fz}, {0, 0, 1}); aim_forward_[0] = f.x; aim_forward_[1] = f.y; aim_forward_[2] = f.z; }
  if (has_u) { const V3 u = Norm({ux, uy, uz}, {0, 1, 0}); aim_up_manual_[0] = u.x; aim_up_manual_[1] = u.y; aim_up_manual_[2] = u.z; }
  DetectAimAxes();
  return true;
}
void CombatRig::SetAimOffset(float x, float y, float z) { aim_offset_[0] = x; aim_offset_[1] = y; aim_offset_[2] = z; }
void CombatRig::SetAimJointWeight(float w) { aim_joint_weight_ = std::min(1.f, std::max(0.f, w)); }
void CombatRig::SetAimTarget(float x, float y, float z, float w) {
  aim_target_[0] = x; aim_target_[1] = y; aim_target_[2] = z;
  aim_weight_ = std::min(1.f, std::max(0.f, w));
}


// Tries every local axis (+-X,+-Y,+-Z) of the mid joint on the rest pose with a probe target that forces
// a clear bend, runs the real IKTwoBoneJob and keeps the axis with the smallest end-effector error whose
// knee moves toward the pole. Works for any rig because it measures instead of assuming conventions.
bool CombatRig::CalibrateLimbAxis(const Limb& l, const float pole_f[3], float out_f[3]) {
  const V3 pole = {pole_f[0], pole_f[1], pole_f[2]};
  const int n = skeleton_.num_joints();
  const V3 hip = ToV3(rest_models_[l.s].cols[3]), knee0 = ToV3(rest_models_[l.m].cols[3]),
           ank = ToV3(rest_models_[l.e].cols[3]);
  const float chain = Len(knee0 - hip) + Len(ank - knee0);
  const V3 d = Norm(ank - hip, {0, -1, 0});
  const V3 probe = hip + d * (0.78f * chain);
  float best = 1e9f;
  bool found = false;
  const V3 cands[6] = {{1, 0, 0}, {-1, 0, 0}, {0, 1, 0}, {0, -1, 0}, {0, 0, 1}, {0, 0, -1}};
  ozz::vector<m::SoaTransform> tmp;
  ozz::vector<m::Float4x4> tm(n);
  for (const V3& axis : cands) {
    tmp.assign(skeleton_.joint_rest_poses().begin(), skeleton_.joint_rest_poses().end());
    oa::IKTwoBoneJob job;
    job.target = ToSimd(probe);
    job.pole_vector = ToSimd(pole);
    job.mid_axis = ToSimd(axis);
    job.weight = 1.f;
    job.soften = 1.f;
    job.start_joint = &rest_models_[l.s];
    job.mid_joint = &rest_models_[l.m];
    job.end_joint = &rest_models_[l.e];
    m::SimdQuaternion cs, cm;
    job.start_joint_correction = &cs;
    job.mid_joint_correction = &cm;
    if (!job.Run()) continue;
    MultiplySoATransformQuaternion(l.s, cs, ozz::make_span(tmp));
    MultiplySoATransformQuaternion(l.m, cm, ozz::make_span(tmp));
    oa::LocalToModelJob ltm;
    ltm.skeleton = &skeleton_;
    ltm.input = ozz::make_span(tmp);
    ltm.output = ozz::make_span(tm);
    if (!ltm.Run()) continue;
    const V3 h = ToV3(tm[l.s].cols[3]), k = ToV3(tm[l.m].cols[3]), a = ToV3(tm[l.e].cols[3]);
    const V3 dd = Norm(a - h, d), kv = k - h, perp = kv - dd * Dot(kv, dd);
    float score = Len(a - probe);                       // reach error (metres)
    if (Dot(perp, pole) <= 0.f) score += 1.f;            // knee must bend toward the pole
    if (score < best) { best = score; out_f[0] = axis.x; out_f[1] = axis.y; out_f[2] = axis.z; found = true; }
  }
  return found;
}

bool CombatRig::SetLimbChain(int slot, const std::string& s, const std::string& md, const std::string& e) {
  if (slot < 0 || slot > 3) return Fail("Limb slot must be 0..3.");
  Limb& l = limbs_[slot];
  l = Limb();
  const int si = FindJointIndex(s), mi = FindJointIndex(md), ei = FindJointIndex(e);
  if (si < 0 || mi < 0 || ei < 0) return Fail("Limb joint not found (" + s + ", " + md + ", " + e + ").");
  auto parents = skeleton_.joint_parents();
  if (parents[mi] != si || parents[ei] != mi)
    return Fail("Limb joints must be start -> mid -> end with direct parent links.");
  l.s = si; l.m = mi; l.e = ei;
  l.enabled = true;
  l.rest_end_y = ToV3(rest_models_[ei].cols[3]).y;
  // Initial mid axis / pole from the rest pose. Same rule as at runtime: only a clearly bent limb
  // (> ~8 deg) defines the bend plane; a (nearly) straight rest leg uses "knee points to model +Z".
  const V3 hip = ToV3(rest_models_[si].cols[3]), knee = ToV3(rest_models_[mi].cols[3]),
           ank = ToV3(rest_models_[ei].cols[3]);
  const V3 ru = knee - hip, rv = ank - knee;
  const float rlu = Len(ru), rlv = Len(rv);
  if (rlu < 1e-5f || rlv < 1e-5f) { l.enabled = false; return Fail("Degenerate limb (zero-length bone)."); }
  V3 pole = {0, 0, 1};
  const V3 d = Norm(ank - hip, {0, -1, 0});
  if (Len(Cross(ru, rv)) / (rlu * rlv) > 0.14f) {  // clearly bent at rest: its bend direction is the pole
    const V3 k = knee - hip;
    pole = Norm(k - d * Dot(k, d), pole);
  }
  // Hinge axis: calibrated on the rest pose (see CalibrateLimbAxis) instead of guessed from names/axes.
  const float pole_arr[3] = {pole.x, pole.y, pole.z};
  if (!CalibrateLimbAxis(l, pole_arr, l.mid_axis_local)) return Fail("Could not calibrate the limb hinge axis.");
  l.pole_ms[0] = pole.x; l.pole_ms[1] = pole.y; l.pole_ms[2] = pole.z;
  return true;
}
void CombatRig::SetLimbMidAxis(int slot, float x, float y, float z) {
  if (slot < 0 || slot > 3) return;
  const V3 a = Norm({x, y, z}, {0, 0, 1});
  Limb& l = limbs_[slot];
  l.mid_axis_local[0] = a.x; l.mid_axis_local[1] = a.y; l.mid_axis_local[2] = a.z;
  l.axis_override = true;
}
void CombatRig::SetLimbTarget(int slot, float x, float y, float z, float w) {
  if (slot < 0 || slot > 3) return;
  Limb& l = limbs_[slot];
  l.ground_mode = false;
  l.target[0] = x; l.target[1] = y; l.target[2] = z;
  l.weight = std::min(1.f, std::max(0.f, w));
}
void CombatRig::SetLimbGround(int slot, float offset, float w) {
  if (slot < 0 || slot > 3) return;
  Limb& l = limbs_[slot];
  l.ground_mode = true;
  l.ground_offset = offset;
  l.weight = std::min(1.f, std::max(0.f, w));
}
float CombatRig::LimbErrorDistance(int slot) const {
  return (slot >= 0 && slot <= 3) ? limbs_[slot].error : 0.f;
}

// ------------------------------------------------------------------ IK execution
bool CombatRig::LocalToModel(int from) {
  oa::LocalToModelJob j;
  j.skeleton = &skeleton_;
  j.input = ozz::make_span(blended_);
  j.output = ozz::make_span(models_);
  j.from = from;
  return j.Run();
}

// Follows samples/look_at: joints are processed child -> parent, no model-space refresh between
// joints (previous correction is applied to forward/offset analytically), last joint gets weight 1
// so the target is reached, then model space is rebuilt from the top-most joint.
bool CombatRig::ApplyAim(float dt) {
  aim_error_deg_ = 0.f;
  aim_weight_smooth_ = Smooth(aim_weight_smooth_, aim_weight_, dt);
  if (aim_chain_.empty()) return true;
  const bool apply = aim_weight_smooth_ >= 1e-3f;

  oa::IKAimJob job;
  job.pole_vector = m::simd_float4::y_axis();
  job.target = ToSimd(aim_target_);
  m::SimdQuaternion correction;
  job.joint_correction = &correction;

  const int n = static_cast<int>(aim_chain_.size());
  int previous = oa::Skeleton::kNoParent;
  for (int i = 0; apply && i < n; ++i) {
    const int joint = aim_chain_[n - 1 - i];  // child first
    job.joint = &models_[joint];
    const auto& up = aim_up_[n - 1 - i];
    job.up = ToSimd(up.data());
    const bool last = (i == n - 1);
    job.weight = aim_weight_smooth_ * (last ? 1.f : aim_joint_weight_);
    if (i == 0) {
      job.offset = ToSimd(aim_offset_);
      job.forward = ToSimd(aim_forward_);
    } else {
      const m::SimdFloat4 fwd_ms =
          m::TransformVector(models_[previous], m::TransformVector(correction, job.forward));
      const m::SimdFloat4 off_ms =
          m::TransformPoint(models_[previous], m::TransformVector(correction, job.offset));
      const m::Float4x4 inv = m::Invert(models_[joint]);
      job.forward = m::TransformVector(inv, fwd_ms);
      job.offset = m::TransformPoint(inv, off_ms);
    }
    if (!job.Run()) return Fail("IKAimJob failed (check forward/up axes are normalised).");
    MultiplySoATransformQuaternion(joint, correction, ozz::make_span(blended_));
    previous = joint;
  }
  if (apply && !LocalToModel(previous)) return Fail("LocalToModelJob failed after aim IK.");

  // diagnostic: angle between the tip forward axis and the direction to the target
  const int tip = aim_chain_.back();
  const V3 fwd = Norm(ToV3(m::TransformVector(models_[tip], ToSimd(aim_forward_))), {0, 0, 1});
  const V3 origin = ToV3(m::TransformPoint(models_[tip], ToSimd(aim_offset_)));
  const V3 dir = Norm(V3{aim_target_[0], aim_target_[1], aim_target_[2]} - origin, fwd);
  aim_error_deg_ = std::acos(std::min(1.f, std::max(-1.f, Dot(fwd, dir)))) * 57.29578f;
  return true;
}

bool CombatRig::ApplyLimbs(float dt) {
  for (Limb& l : limbs_) {
    l.error = 0.f;
    if (!l.enabled) continue;
    l.weight_smooth = Smooth(l.weight_smooth, l.weight, dt);
    if (l.weight_smooth < 1e-3f) continue;

    const V3 hip = ToV3(models_[l.s].cols[3]), knee = ToV3(models_[l.m].cols[3]),
             ank = ToV3(models_[l.e].cols[3]);
    const V3 u = knee - hip, v = ank - knee;
    const float lu = Len(u), lv = Len(v);
    if (lu < 1e-5f || lv < 1e-5f) return Fail("Degenerate limb (zero-length bone).");

    // Refresh the pole (knee direction) from the animated pose when the limb is clearly bent (> ~8 deg);
    // otherwise keep the cached value so a straight leg cannot flip. The hinge axis is refreshed the same way; for a straight limb the rest-pose calibrated axis is kept.
    const V3 c = Cross(u, v);
    if (Len(c) / (lu * lv) > 0.14f) {
      if (!l.axis_override) {
        // Exact hinge for a bent limb: perpendicular to both bones; positive rotation opens the angle.
        const V3 axis_ms = Norm(Cross(v, u), {0, 0, 1});
        const m::Float4x4 inv = m::Invert(models_[l.m]);
        const V3 al = Norm(ToV3(m::TransformVector(inv, ToSimd(axis_ms))), {0, 0, 1});
        l.mid_axis_local[0] = al.x; l.mid_axis_local[1] = al.y; l.mid_axis_local[2] = al.z;
      }
      const V3 d = Norm(ank - hip, {0, -1, 0});
      const V3 k = knee - hip, perp = k - d * Dot(k, d);
      if (Len(perp) > 1e-4f) { const V3 p = Norm(perp, {0, 0, 1}); l.pole_ms[0] = p.x; l.pole_ms[1] = p.y; l.pole_ms[2] = p.z; }
    }

    V3 target;
    if (l.ground_mode) {
      const float min_y = l.rest_end_y + l.ground_offset;
      if (ank.y >= min_y - 1e-5f) continue;  // not penetrating: leave the animation untouched
      target = {ank.x, min_y, ank.z};
    } else {
      target = {l.target[0], l.target[1], l.target[2]};
    }

    oa::IKTwoBoneJob job;
    job.target = ToSimd(target);
    job.pole_vector = ToSimd(l.pole_ms);
    job.mid_axis = ToSimd(l.mid_axis_local);
    job.weight = l.weight_smooth;
    job.soften = 0.98f;
    job.start_joint = &models_[l.s];
    job.mid_joint = &models_[l.m];
    job.end_joint = &models_[l.e];
    m::SimdQuaternion cs, cm;
    job.start_joint_correction = &cs;
    job.mid_joint_correction = &cm;
    if (!job.Run()) return Fail("IKTwoBoneJob failed (mid axis not normalised?).");
    MultiplySoATransformQuaternion(l.s, cs, ozz::make_span(blended_));
    MultiplySoATransformQuaternion(l.m, cm, ozz::make_span(blended_));
    if (!LocalToModel(l.s)) return Fail("LocalToModelJob failed after two-bone IK.");
    l.error = Len(ToV3(models_[l.e].cols[3]) - target);
  }
  return true;
}

// ------------------------------------------------------------------ frame update
bool CombatRig::Update(float dt) {
  if (!ready_) return Fail("Rig not ready.");
  error_.clear();

  int lower_loops = 0, upper_loops = 0;
  if (!Advance(lower_, dt, &lower_loops)) return false;
  if (!Advance(upper_, dt, &upper_loops)) return false;

  // --- root motion from the lower-body clip (before it is stripped from the pose)
  root_motion_ = RootMotion();
  if (lower_.id >= 0) {
    const Pose cur = RootPoseOf(lower_.locals);
    if (has_prev_root_) {
      auto yaw_of = [&](const Pose& p) {
        float a;
        TwistY(Q{p.q[0], p.q[1], p.q[2], p.q[3]} * Conj(Q{rest_root_.q[0], rest_root_.q[1], rest_root_.q[2], rest_root_.q[3]}), &a);
        return a;
      };
      float dx, dy, dz, dyaw;
      if (lower_loops == 0) {
        dx = cur.t[0] - prev_root_.t[0]; dy = cur.t[1] - prev_root_.t[1]; dz = cur.t[2] - prev_root_.t[2];
        dyaw = WrapPi(yaw_of(cur) - yaw_of(prev_root_));
      } else {
        // crossed the loop boundary `loops` times: (end-prev) + (loops-1)*(end-start) + (cur-start)
        oa::SamplingJob job;
        job.animation = anims_[lower_.id].get();
        job.context = scratch_ctx_.get();
        job.output = ozz::make_span(scratch_locals_);
        job.ratio = 1.f;
        if (!job.Run()) return Fail("SamplingJob failed at loop end.");
        const Pose end = RootPoseOf(scratch_locals_);
        job.ratio = 0.f;
        if (!job.Run()) return Fail("SamplingJob failed at loop start.");
        const Pose start = RootPoseOf(scratch_locals_);
        const int dir = lower_loops > 0 ? 1 : -1;
        const float extra = static_cast<float>(std::abs(lower_loops) - 1);
        auto seg = [&](int a) {  // translation along axis a
          const float full = end.t[a] - start.t[a];
          return dir > 0 ? (end.t[a] - prev_root_.t[a]) + extra * full + (cur.t[a] - start.t[a])
                         : -((prev_root_.t[a] - start.t[a]) + extra * full + (end.t[a] - cur.t[a]));
        };
        dx = seg(0); dy = seg(1); dz = seg(2);
        const float full_yaw = WrapPi(yaw_of(end) - yaw_of(start));
        dyaw = dir > 0 ? WrapPi(yaw_of(end) - yaw_of(prev_root_)) + extra * full_yaw + WrapPi(yaw_of(cur) - yaw_of(start))
                       : -(WrapPi(yaw_of(prev_root_) - yaw_of(start)) + extra * full_yaw + WrapPi(yaw_of(end) - yaw_of(cur)));
      }
      root_motion_ = {dx, dy, dz, dyaw};
    }
    prev_root_ = cur;
    has_prev_root_ = true;
  }

  // --- layered blend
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
  if (!blend.Run()) return Fail("BlendingJob failed.");

  if (strip_root_ && lower_.id >= 0) StripRoot();

  if (!LocalToModel(oa::Skeleton::kNoParent)) return Fail("LocalToModelJob failed.");
  if (!ApplyAim(dt)) return false;
  if (!ApplyLimbs(dt)) return false;
  return true;
}

val CombatRig::ModelMatrices() const {
  // View over the Wasm heap: zero copy. Re-fetch each frame (memory growth detaches old views).
  return val(emscripten::typed_memory_view(models_.size() * 16,
                                           reinterpret_cast<const float*>(models_.data())));
}
