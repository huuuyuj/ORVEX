#pragma once

#include "Engine/Core/Input.h"
#include "Engine/Core/UUID.h"

#include <glm/glm.hpp>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <string>
#include <unordered_map>
#include <vector>

namespace Orvex {

class Scene;

enum class KeyframeCurveMode {
    Linear = 0,
    Smooth,
    Bezier,
    Step
};

struct KeyframeSample {
    float Time = 0.0f;
    glm::vec3 Position{0.0f};
    glm::vec3 RotationEulerDeg{0.0f};
    glm::vec3 Scale{1.0f};
    KeyframeCurveMode Curve = KeyframeCurveMode::Smooth;
};

struct AnimationTrack {
    int JointIndex = 0;
    std::vector<KeyframeSample> Keys;
};

struct AnimationEvent {
    float TriggerTime = 0.0f;
    std::string EventName;
};

struct AnimationClip {
    std::string Name = "Idle";
    float Duration = 1.0f;
    bool Loop = true;
    std::vector<KeyframeSample> Keys;
    std::vector<AnimationEvent> Events;
    std::vector<AnimationTrack> JointTracks;
    glm::vec3 SamplePosition(float time) const;
    glm::vec3 SampleRotation(float time) const;
    glm::vec3 SampleScale(float time) const;
};

struct AnimatorTransition {
    std::string FromState;
    std::string ToState;
    std::string BoolParam;
    bool ExpectedValue = true;
    float BlendDuration = 0.18f;
};

struct BoneNode {
    std::string Name;
    int ParentIndex = -1;
    glm::mat4 LocalBindPose{1.0f};
    glm::mat4 InverseBindMatrix{1.0f};
};

struct SkeletonRig {
    std::vector<BoneNode> Bones;
    [[nodiscard]] std::vector<glm::mat4> ComputeSkinMatrices(const std::vector<glm::mat4>& localPoses) const;
    [[nodiscard]] glm::mat4 ComputeBoneSocketWorld(int boneIndex,
                                                   const std::vector<glm::mat4>& localPoses,
                                                   const glm::mat4& entityWorld) const;
};

struct AvatarMask {
    std::string Name = "UpperBody";
    std::vector<std::string> IncludedBones;
    [[nodiscard]] bool AllowsBone(const std::string& boneName, const SkeletonRig& rig) const;
};

struct AnimationLayer {
    std::string Name = "BaseLayer";
    std::string ClipName = "Idle";
    float Weight = 1.0f;
    bool Additive = false;
    AvatarMask Mask;
};

struct RagdollBoneJoint {
    std::string BoneName;
    std::string ParentBoneName;
    float Mass = 5.0f;
    float MinAngleDeg = -55.0f;
    float MaxAngleDeg = 55.0f;
    glm::vec3 AngleDeg{0.0f};
    glm::vec3 AngularVelocityDeg{0.0f};
};

struct ActiveRagdollState {
    bool Enabled = false;
    bool KnockedOut = false;
    float Stiffness = 180.0f;
    float Damping = 18.0f;
    float KnockoutImpulseThreshold = 12.0f;
    std::vector<RagdollBoneJoint> Bones;
};

struct TwoBoneIKResult {
    glm::vec3 RootToMidEulerDeg{0.0f};
    glm::vec3 MidJointPos{0.0f};
    glm::vec3 EndEffectorPos{0.0f};
    float BendAngleDeg = 0.0f;
};

struct SpringMotionState {
    glm::vec3 Position{0.0f};
    glm::vec3 Velocity{0.0f};
};

struct FullBodyIKPose {
    glm::vec3 PelvisOffset{0.0f};
    glm::vec3 LeftFootTarget{0.0f};
    glm::vec3 RightFootTarget{0.0f};
    glm::vec3 LeftKneePos{0.0f};
    glm::vec3 RightKneePos{0.0f};
    float SpineLeanDeg = 0.0f;
};

struct ProceduralGaitPose {
    float PelvisBobY = 0.0f;
    float LeftLegSwingDeg = 0.0f;
    float RightLegSwingDeg = 0.0f;
    float LeftArmSwingDeg = 0.0f;
    float RightArmSwingDeg = 0.0f;
};

struct CameraShotKeyframe {
    float Time = 0.0f;
    glm::vec3 Position{0.0f, 3.0f, 8.0f};
    glm::vec3 LookAt{0.0f, 0.0f, 0.0f};
    float FieldOfView = 55.0f;
};

struct MotionPoseFeature {
    std::string ClipName;
    float TimeSeconds = 0.0f;
    glm::vec3 Velocity{0.0f};
    glm::vec3 FutureOffset03s{0.0f};
    glm::vec3 FutureOffset06s{0.0f};
    float LeftFootPhase = 0.0f;
    float RightFootPhase = 0.5f;
    float PelvisHeight = 0.9f;
};

struct MotionMatchingQuery {
    glm::vec3 CurrentVelocity{0.0f};
    glm::vec3 DesiredVelocity{0.0f};
    float CurrentPelvisHeight = 0.9f;
    float LeftFootPhase = 0.0f;
    float VelocityWeight = 1.4f;
    float TrajectoryWeight = 1.8f;
    float PoseWeight = 0.6f;
};

struct MotionMatchingResult {
    bool Found = false;
    std::string ClipName;
    float BestTimeSeconds = 0.0f;
    float Cost = 0.0f;
    float BlendDuration = 0.16f;
};

class MotionMatchingDatabase {
public:
    void Clear();
    void AddFeature(const MotionPoseFeature& feature);
    void BuildFromClips(const std::vector<AnimationClip>& clips, float sampleStepSec = 0.1f);
    [[nodiscard]] MotionMatchingResult Query(const MotionMatchingQuery& query) const;
    [[nodiscard]] std::size_t Size() const noexcept { return m_Features.size(); }

private:
    std::vector<MotionPoseFeature> m_Features;
};

struct RootMotionDelta {
    glm::vec3 DeltaPosition{0.0f};
    float DeltaYawDeg = 0.0f;
};

class AnimationSystem {
public:
    using EventCallback = std::function<void(UUID entityId, const std::string& eventName)>;

    AnimationSystem();
    void RegisterClip(const AnimationClip& clip);
    void AddTransition(const AnimatorTransition& transition);
    void SetBoolParam(const std::string& name, bool value);
    void SetEventCallback(EventCallback cb) { m_EventCallback = std::move(cb); }

    void StepAnimators(Scene& scene, float deltaTime);
    void StepCharacterControllers(Scene& scene, const Input& input, float deltaTime, float gravity = -9.81f);
    void StepCameraFollow(Scene& scene, float deltaTime);

    [[nodiscard]] static AnimationClip EvaluateBlendTree(const AnimationClip& clipA, const AnimationClip& clipB, float blendWeight);
    [[nodiscard]] static std::vector<KeyframeSample> EvaluateBlendTree(const AnimationClip& clipA,
                                                                       const AnimationClip& clipB,
                                                                       float time,
                                                                       float blendWeight);
    [[nodiscard]] static KeyframeSample EvaluateBlendTree2D(const AnimationClip& centerClip,
                                                            const AnimationClip& rightClip,
                                                            const AnimationClip& forwardClip,
                                                            float time,
                                                            float paramX,
                                                            float paramY);
    [[nodiscard]] static KeyframeSample ApplyAdditivePose(const KeyframeSample& basePose,
                                                          const KeyframeSample& additivePose,
                                                          float weight);
    [[nodiscard]] static std::vector<KeyframeSample> EvaluateAnimationLayers(
        const SkeletonRig& rig,
        const std::vector<KeyframeSample>& baseBonePoses,
        const std::vector<AnimationLayer>& layers,
        const std::vector<std::vector<KeyframeSample>>& layerBonePoses);
    [[nodiscard]] static ActiveRagdollState GenerateHumanoidRagdoll(const SkeletonRig& rig);
    static void StepActiveRagdoll(ActiveRagdollState& state,
                                  const std::vector<glm::vec3>& targetAnglesDeg,
                                  float externalImpulse,
                                  float deltaTime);
    [[nodiscard]] static TwoBoneIKResult SolveTwoBoneIK(const glm::vec3& rootPos,
                                                        const glm::vec3& midPos,
                                                        const glm::vec3& endPos,
                                                        const glm::vec3& targetPos,
                                                        const glm::vec3& poleHint = {0.0f, 0.0f, 1.0f});
    [[nodiscard]] static FullBodyIKPose SolveFullBodyIK(const glm::vec3& pelvisPos,
                                                        const glm::vec3& leftFootGoal,
                                                        const glm::vec3& rightFootGoal,
                                                        float legLength = 0.9f);
    [[nodiscard]] static ProceduralGaitPose EvaluateProceduralGait(float phaseSeconds, float speed);
    [[nodiscard]] static AnimationClip RetargetClip(const AnimationClip& sourceClip, float heightScaleRatio);
    [[nodiscard]] static std::string ResolveHumanoidBoneAlias(const std::string& rawBoneName);
    [[nodiscard]] static std::unordered_map<std::string, KeyframeSample> RetargetNamedPose(
        const std::unordered_map<std::string, KeyframeSample>& sourceBonePoses,
        float heightScaleRatio);
    [[nodiscard]] static RootMotionDelta ExtractRootMotionDelta(const AnimationClip& clip,
                                                                float prevTime,
                                                                float nextTime,
                                                                float scale = 1.0f);
    [[nodiscard]] static CameraShotKeyframe EvaluateCameraSequencer(const std::vector<CameraShotKeyframe>& shots, float timeSeconds);
    [[nodiscard]] static glm::vec3 SolveLookAtEulerDeg(const glm::vec3& headPos,
                                                       const glm::vec3& targetPos,
                                                       const glm::vec3& currentEulerDeg,
                                                       float weight);
    static void StepSecondarySpringMotion(SpringMotionState& state,
                                          const glm::vec3& anchorTarget,
                                          float stiffness,
                                          float damping,
                                          float gravityScale,
                                          float deltaTime);

private:
    std::unordered_map<std::string, AnimationClip> m_Clips;
    std::vector<AnimatorTransition> m_Transitions;
    std::unordered_map<std::string, bool> m_BoolParams;
    std::unordered_map<uint64_t, SpringMotionState> m_SpringStates;
    EventCallback m_EventCallback;
};

} // namespace Orvex
