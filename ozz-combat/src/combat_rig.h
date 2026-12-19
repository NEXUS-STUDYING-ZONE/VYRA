// Combat runtime: upper/lower body layering, Aim IK, Two-Bone IK, root motion,
// zero-copy model matrices. Built on ozz-animation runtime jobs.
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
  float x = 0, y = 0, z = 0;  // translation delta this frame (skeleton space)
  float yaw = 0;              // rotation delta around Y, radians
};

class CombatRig {
 public:
  bool LoadSkeleton(uintptr_t ptr, size_t size);
  int AddAnimation(uintptr_t ptr, size_t size);  // returns id or -1

  int NumJoints() const;
  emscripten::val JointNames() const;
  float AnimationDuration(int id) const;

  bool SetUpperBodyRoot(const std::string& joint_name);
  void SetLowerClip(int id, float speed);
  void SetUpperClip(int id, float speed);
  void SetUpperWeight(float w);

  bool SetRootJoint(const std::string& joint_name);
  void SetStripRootMotion(bool strip);
  RootMotion GetRootMotion() const { return root_motion_; }

  bool SetAimChain(const std::string& comma_joint_names, float fx, float fy, float fz);
  void SetAimTarget(float x, float y, float z, float weight);

  bool SetLimbChain(int slot, const std::string& start, const std::string& mid,
                    const std::string& end, float mid_ax, float mid_ay, float mid_az);
  void SetLimbTarget(int slot, float tx, float ty, float tz, float px, float py, float pz,
                     float weight);
  void SetLimbGround(int slot, float ground_y, float px, float py, float pz, float weight);

  void Update(float dt);
  emscripten::val ModelMatrices() const;  // Float32Array view, 16 floats per joint (column-major)

 private:
  struct Player {
    int id = -1;
    float speed = 1.f, time = 0.f;
    ozz::animation::SamplingJob::Context ctx;
    ozz::vector<ozz::math::SoaTransform> locals;
  };
  struct Limb {
    bool enabled = false, ground_mode = false;
    int s = -1, m = -1, e = -1;
    float mid_axis[3] = {0, 0, 1}, pole[3] = {0, 0, 1};
    float target[3] = {0, 0, 0}, ground_y = 0, weight = 0;
  };
  struct Pose { float x = 0, y = 0, z = 0, yaw = 0; };

  int FindJoint(const std::string& name) const;
  void RebuildMasks();
  bool Advance(Player& p, float dt);
  void Sample(Player& p, float ratio);
  Pose RootPoseOf(const ozz::vector<ozz::math::SoaTransform>& locals) const;
  void StripRoot();
  void ApplyAim();
  void ApplyLimbs();
  void RunL2M(int from);

  ozz::animation::Skeleton skeleton_;
  bool ready_ = false;
  std::vector<std::unique_ptr<ozz::animation::Animation>> anims_;

  Player lower_, upper_;
  ozz::animation::SamplingJob::Context scratch_ctx_;
  ozz::vector<ozz::math::SoaTransform> scratch_locals_, blended_;
  ozz::vector<ozz::math::Float4x4> models_;

  std::vector<char> is_upper_;
  ozz::vector<ozz::math::SimdFloat4> lower_mask_, upper_mask_;
  float upper_weight_ = 1.f;
  int upper_root_ = -1;

  int root_joint_ = 0;
  bool strip_root_ = true, has_prev_root_ = false;
  Pose prev_root_;
  RootMotion root_motion_;

  std::vector<int> aim_chain_;
  float aim_forward_[3] = {0, 0, 1}, aim_target_[3] = {0, 1, 1}, aim_weight_ = 0.f;

  Limb limbs_[4];
};
