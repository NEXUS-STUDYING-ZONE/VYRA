// Combat runtime on top of ozz-animation 0.17: upper/lower body layering, Aim IK chain,
// Two-Bone IK limbs, root motion extraction, zero-copy model matrices.
#pragma once
#include <cstdint>
#include <memory>
#include <string>
#include <vector>

#include <emscripten/val.h>

#include "ozz/animation/runtime/animation.h"
#include "ozz/animation/runtime/sampling_job.h"
#include "ozz/animation/runtime/skeleton.h"
#include "ozz/base/containers/vector.h"
#include "ozz/base/maths/simd_math.h"
#include "ozz/base/maths/soa_transform.h"

struct RootMotion {
  // Model-space deltas of the root joint for the last Update().
  float x = 0, y = 0, z = 0;  // translation
  float yaw = 0;              // rotation around model Y (radians)
};

// FNV-1a over (joint count, every joint name + parent index in order).
std::string SkeletonSignatureOf(const ozz::animation::Skeleton& skeleton);
std::string SkeletonSignature(uintptr_t ptr, size_t size);  // "" if not a valid skeleton

class CombatRig {
 public:
  CombatRig();
  ~CombatRig();

  bool LoadSkeleton(uintptr_t ptr, size_t size);
  int AddAnimation(uintptr_t ptr, size_t size);  // id, or -1 (see LastError)
  std::string Signature() const { return signature_; }
  std::string LastError() const { return error_; }

  int NumJoints() const;
  int FindJointIndex(const std::string& name) const;  // exact name only, -1 if absent
  emscripten::val JointNames() const;
  emscripten::val JointParents() const;
  emscripten::val JointPosition(int joint) const;  // model-space [x,y,z] of the last Update()
  float AnimationDuration(int id) const;

  // layering
  bool SetUpperBodyRoot(const std::string& joint);
  void SetLowerClip(int id, float speed);
  void SetUpperClip(int id, float speed);
  void SetUpperWeight(float w);

  // root motion
  bool SetRootJoint(const std::string& joint);
  void SetStripRootMotion(bool strip);
  RootMotion GetRootMotion() const { return root_motion_; }

  // Aim IK. `csv` lists chain joints (any order; must form a parent->child line).
  // (fx,fy,fz)/(ux,uy,uz) are joint-local axes; a zero vector selects auto-detection from the rest pose
  // (forward = local axis closest to model +Z, up = local axis closest to model +Y).
  bool SetAimChain(const std::string& csv, float fx, float fy, float fz, float ux, float uy, float uz);
  void SetAimOffset(float x, float y, float z);        // tip-joint local space
  void SetAimJointWeight(float w);                       // weight of non-last chain joints (default .5)
  void SetAimTarget(float x, float y, float z, float weight);  // model space
  float AimErrorDegrees() const { return aim_error_deg_; }

  // Two-bone IK, slot 0..3. Mid axis and pole vector are derived from the pose (override optional).
  bool SetLimbChain(int slot, const std::string& start, const std::string& mid, const std::string& end);
  void SetLimbMidAxis(int slot, float x, float y, float z);  // mid-joint local axis (override)
  void SetLimbTarget(int slot, float x, float y, float z, float weight);  // model space
  void SetLimbGround(int slot, float ground_offset, float weight);  // keeps end joint >= rest height + offset
  float LimbErrorDistance(int slot) const;  // |end - target| after IK (0 when not driven)

  bool Update(float dt);  // false on any failed job; see LastError()
  emscripten::val ModelMatrices() const;  // Float32Array view over wasm memory: 16 floats/joint

 private:
  struct Player {
    int id = -1;
    float speed = 1.f, time = 0.f;
    std::unique_ptr<ozz::animation::SamplingJob::Context> ctx;
    ozz::vector<ozz::math::SoaTransform> locals;
  };
  struct Limb {
    bool enabled = false, ground_mode = true, axis_override = false;
    int s = -1, m = -1, e = -1;
    float target[3] = {0, 0, 0}, ground_offset = 0.f, weight = 0.f, weight_smooth = 0.f;
    float mid_axis_local[3] = {0, 0, 1};  // cached / overridden
    float pole_ms[3] = {0, 0, 1};
    float rest_end_y = 0.f, error = 0.f;
  };
  struct Pose { float t[3] = {0, 0, 0}; float q[4] = {0, 0, 0, 1}; };

  bool Fail(const std::string& msg);
  void RebuildMasks();
  bool Advance(Player& p, float dt, int* loops);
  bool Sample(Player& p, float ratio);
  Pose RootPoseOf(const ozz::vector<ozz::math::SoaTransform>& locals) const;
  void StripRoot();
  bool LocalToModel(int from);
  bool ApplyAim(float dt);
  bool ApplyLimbs(float dt);
  void DetectAimAxes();
  bool CalibrateLimbAxis(const Limb& limb, const float pole[3], float out[3]);

  ozz::animation::Skeleton skeleton_;
  bool ready_ = false;
  std::string signature_, error_;
  std::vector<std::unique_ptr<ozz::animation::Animation>> anims_;

  Player lower_, upper_;
  std::unique_ptr<ozz::animation::SamplingJob::Context> scratch_ctx_;
  ozz::vector<ozz::math::SoaTransform> scratch_locals_, blended_;
  ozz::vector<ozz::math::Float4x4> models_, rest_models_;

  std::vector<char> is_upper_;
  ozz::vector<ozz::math::SimdFloat4> lower_mask_, upper_mask_;
  float upper_weight_ = 1.f;
  int upper_root_ = -1;

  int root_joint_ = 0;
  bool strip_root_ = true, has_prev_root_ = false;
  Pose prev_root_, rest_root_;
  RootMotion root_motion_;

  std::vector<int> aim_chain_;               // parent -> child
  std::vector<std::vector<float>> aim_up_;   // per chain joint local up (3 floats)
  float aim_forward_[3] = {0, 0, 1}, aim_offset_[3] = {0, 0, 0};
  bool aim_auto_forward_ = true, aim_auto_up_ = true;
  float aim_up_manual_[3] = {0, 1, 0};
  float aim_target_[3] = {0, 1, 1}, aim_weight_ = 0.f, aim_weight_smooth_ = 0.f, aim_joint_weight_ = .5f;
  float aim_error_deg_ = 0.f;

  Limb limbs_[4];
};
