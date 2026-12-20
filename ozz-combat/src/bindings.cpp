#include <emscripten/bind.h>

#include "combat_rig.h"

int RunGltf2Ozz(const std::string& input_path);
emscripten::val ConvertFbx(uintptr_t ptr, size_t size, float sample_rate, bool optimize);

using namespace emscripten;

EMSCRIPTEN_BINDINGS(ozz_combat) {
  value_object<RootMotion>("RootMotion")
      .field("x", &RootMotion::x).field("y", &RootMotion::y)
      .field("z", &RootMotion::z).field("yaw", &RootMotion::yaw);

  class_<CombatRig>("CombatRig")
      .constructor<>()
      .function("loadSkeleton", &CombatRig::LoadSkeleton)
      .function("addAnimation", &CombatRig::AddAnimation)
      .function("signature", &CombatRig::Signature)
      .function("lastError", &CombatRig::LastError)
      .function("numJoints", &CombatRig::NumJoints)
      .function("findJoint", &CombatRig::FindJointIndex)
      .function("jointNames", &CombatRig::JointNames)
      .function("jointParents", &CombatRig::JointParents)
      .function("jointPosition", &CombatRig::JointPosition)
      .function("animationDuration", &CombatRig::AnimationDuration)
      .function("setUpperBodyRoot", &CombatRig::SetUpperBodyRoot)
      .function("setLowerClip", &CombatRig::SetLowerClip)
      .function("setUpperClip", &CombatRig::SetUpperClip)
      .function("setUpperWeight", &CombatRig::SetUpperWeight)
      .function("setRootJoint", &CombatRig::SetRootJoint)
      .function("setStripRootMotion", &CombatRig::SetStripRootMotion)
      .function("getRootMotion", &CombatRig::GetRootMotion)
      .function("setAimChain", &CombatRig::SetAimChain)
      .function("setAimOffset", &CombatRig::SetAimOffset)
      .function("setAimJointWeight", &CombatRig::SetAimJointWeight)
      .function("setAimTarget", &CombatRig::SetAimTarget)
      .function("aimErrorDegrees", &CombatRig::AimErrorDegrees)
      .function("setLimbChain", &CombatRig::SetLimbChain)
      .function("setLimbMidAxis", &CombatRig::SetLimbMidAxis)
      .function("setLimbTarget", &CombatRig::SetLimbTarget)
      .function("setLimbGround", &CombatRig::SetLimbGround)
      .function("limbErrorDistance", &CombatRig::LimbErrorDistance)
      .function("update", &CombatRig::Update)
      .function("modelMatrices", &CombatRig::ModelMatrices);

  function("runGltf2Ozz", &RunGltf2Ozz);
  function("convertFbx", &ConvertFbx);
  function("skeletonSignature", &SkeletonSignature);
}
