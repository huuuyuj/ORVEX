#include "Engine/Animation/AnimationSystem.h"
#include "Engine/Scene/Scene.h"

#include <glm/gtc/matrix_transform.hpp>
#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstddef>

namespace Orvex {

namespace {

float EvaluateCurveAlpha(float rawAlpha, KeyframeCurveMode mode) {
    const float u = std::clamp(rawAlpha, 0.0f, 1.0f);
    if (mode == KeyframeCurveMode::Step) {
        return u >= 0.9999f ? 1.0f : 0.0f;
    }
    if (mode == KeyframeCurveMode::Smooth) {
        return u * u * (3.0f - 2.0f * u);
    }
    if (mode == KeyframeCurveMode::Bezier) {
        // Cubic ease-in-out control points (0.42, 0.0, 0.58, 1.0)
        return u < 0.5f ? (4.0f * u * u * u) : (1.0f - std::pow(-2.0f * u + 2.0f, 3.0f) * 0.5f);
    }
    return u;
}

float LerpAngleDegShortest(float aDeg, float bDeg, float alpha) {
    float delta = std::fmod(bDeg - aDeg + 180.0f, 360.0f);
    if (delta < 0.0f) delta += 360.0f;
    delta -= 180.0f;
    return aDeg + delta * alpha;
}

glm::vec3 LerpEulerDegShortest(const glm::vec3& a, const glm::vec3& b, float alpha) {
    return {
        LerpAngleDegShortest(a.x, b.x, alpha),
        LerpAngleDegShortest(a.y, b.y, alpha),
        LerpAngleDegShortest(a.z, b.z, alpha)
    };
}

float WrapAngleDeg180(float angleDeg) {
    float delta = std::fmod(angleDeg + 180.0f, 360.0f);
    if (delta < 0.0f) delta += 360.0f;
    return delta - 180.0f;
}

float BlendAngleDegWeighted(float aDeg, float wa, float bDeg, float wb, float cDeg, float wc) {
    const float a = glm::radians(aDeg);
    const float b = glm::radians(bDeg);
    const float c = glm::radians(cDeg);
    const float s = std::sin(a) * wa + std::sin(b) * wb + std::sin(c) * wc;
    const float cs = std::cos(a) * wa + std::cos(b) * wb + std::cos(c) * wc;
    if (std::abs(s) < 1e-6f && std::abs(cs) < 1e-6f) return aDeg;
    return glm::degrees(std::atan2(s, cs));
}

KeyframeSample SampleTrackAt(const std::vector<KeyframeSample>& keys, float time, float duration, bool loop) {
    if (keys.empty()) return KeyframeSample{};
    if (!std::isfinite(time) || !std::isfinite(duration) || keys.size() == 1 || duration <= 1e-5f) return keys.front();

    std::vector<KeyframeSample> sorted = keys;
    std::sort(sorted.begin(), sorted.end(), [](const KeyframeSample& a, const KeyframeSample& b) {
        return a.Time < b.Time;
    });

    float t = loop ? std::fmod(time, duration) : std::clamp(time, 0.0f, duration);
    if (loop && t < 0.0f) t += duration;

    if (t <= sorted.front().Time) return sorted.front();
    if (t >= sorted.back().Time) return sorted.back();

    for (std::size_t i = 0; i + 1 < sorted.size(); ++i) {
        if (t >= sorted[i].Time && t <= sorted[i + 1].Time) {
            const float span = std::max(1e-5f, sorted[i + 1].Time - sorted[i].Time);
            const float alpha = EvaluateCurveAlpha((t - sorted[i].Time) / span, sorted[i].Curve);
            KeyframeSample out;
            out.Time = t;
            out.Position = glm::mix(sorted[i].Position, sorted[i + 1].Position, alpha);
            out.RotationEulerDeg = LerpEulerDegShortest(sorted[i].RotationEulerDeg, sorted[i + 1].RotationEulerDeg, alpha);
            out.Scale = glm::mix(sorted[i].Scale, sorted[i + 1].Scale, alpha);
            out.Curve = sorted[i].Curve;
            return out;
        }
    }
    return sorted.back();
}

} // namespace

glm::vec3 AnimationClip::SamplePosition(float time) const {
    return SampleTrackAt(Keys, time, Duration, Loop).Position;
}

glm::vec3 AnimationClip::SampleRotation(float time) const {
    return SampleTrackAt(Keys, time, Duration, Loop).RotationEulerDeg;
}

glm::vec3 AnimationClip::SampleScale(float time) const {
    return SampleTrackAt(Keys, time, Duration, Loop).Scale;
}

std::vector<glm::mat4> SkeletonRig::ComputeSkinMatrices(const std::vector<glm::mat4>& localPoses) const {
    std::vector<glm::mat4> globalPoses(Bones.size(), glm::mat4(1.0f));
    std::vector<glm::mat4> skin(Bones.size(), glm::mat4(1.0f));
    for (std::size_t i = 0; i < Bones.size(); ++i) {
        const glm::mat4 local = i < localPoses.size() ? localPoses[i] : Bones[i].LocalBindPose;
        const int p = Bones[i].ParentIndex;
        globalPoses[i] = (p >= 0 && static_cast<std::size_t>(p) < i) ? (globalPoses[static_cast<std::size_t>(p)] * local) : local;
        skin[i] = globalPoses[i] * Bones[i].InverseBindMatrix;
    }
    return skin;
}

glm::mat4 SkeletonRig::ComputeBoneSocketWorld(int boneIndex,
                                              const std::vector<glm::mat4>& localPoses,
                                              const glm::mat4& entityWorld) const {
    if (boneIndex < 0 || static_cast<std::size_t>(boneIndex) >= Bones.size()) {
        return entityWorld;
    }
    std::vector<glm::mat4> globalPoses(Bones.size(), glm::mat4(1.0f));
    for (std::size_t i = 0; i <= static_cast<std::size_t>(boneIndex); ++i) {
        const glm::mat4 local = i < localPoses.size() ? localPoses[i] : Bones[i].LocalBindPose;
        const int p = Bones[i].ParentIndex;
        globalPoses[i] = (p >= 0 && static_cast<std::size_t>(p) < i) ? (globalPoses[static_cast<std::size_t>(p)] * local) : local;
    }
    return entityWorld * globalPoses[static_cast<std::size_t>(boneIndex)];
}

AnimationSystem::AnimationSystem() {
    AnimationClip idle;
    idle.Name = "Idle";
    idle.Duration = 2.0f;
    idle.Loop = true;
    idle.Keys = {
        {0.0f, {0.0f, 0.0f, 0.0f}, {0.0f, 0.0f, 0.0f}, {1.0f, 1.0f, 1.0f}, KeyframeCurveMode::Smooth},
        {1.0f, {0.0f, 0.06f, 0.0f}, {0.0f, 4.0f, 0.0f}, {1.0f, 1.0f, 1.0f}, KeyframeCurveMode::Smooth},
        {2.0f, {0.0f, 0.0f, 0.0f}, {0.0f, 0.0f, 0.0f}, {1.0f, 1.0f, 1.0f}, KeyframeCurveMode::Smooth}
    };
    RegisterClip(idle);

    AnimationClip run;
    run.Name = "Run";
    run.Duration = 0.8f;
    run.Loop = true;
    run.Keys = {
        {0.0f, {0.0f, 0.0f, 0.0f}, {8.0f, 0.0f, 0.0f}, {1.0f, 1.0f, 1.0f}, KeyframeCurveMode::Smooth},
        {0.4f, {0.0f, 0.16f, 0.0f}, {10.0f, -6.0f, 0.0f}, {1.0f, 1.0f, 1.0f}, KeyframeCurveMode::Smooth},
        {0.8f, {0.0f, 0.0f, 0.0f}, {8.0f, 0.0f, 0.0f}, {1.0f, 1.0f, 1.0f}, KeyframeCurveMode::Smooth}
    };
    run.Events = {{0.4f, "Footstep"}};
    RegisterClip(run);

    AddTransition({"Idle", "Run", "IsMoving", true, 0.15f});
    AddTransition({"Run", "Idle", "IsMoving", false, 0.2f});
}

void AnimationSystem::RegisterClip(const AnimationClip& clip) {
    m_Clips[clip.Name] = clip;
}

void AnimationSystem::AddTransition(const AnimatorTransition& transition) {
    m_Transitions.push_back(transition);
}

void AnimationSystem::SetBoolParam(const std::string& name, bool value) {
    m_BoolParams[name] = value;
}

AnimationClip AnimationSystem::EvaluateBlendTree(const AnimationClip& clipA, const AnimationClip& clipB, float blendWeight) {
    AnimationClip blended;
    blended.Name = clipA.Name + "+" + clipB.Name;
    blended.Duration = glm::mix(clipA.Duration, clipB.Duration, std::clamp(blendWeight, 0.0f, 1.0f));
    blended.Loop = clipA.Loop || clipB.Loop;
    const float w = std::clamp(blendWeight, 0.0f, 1.0f);
    for (int i = 0; i <= 4; ++i) {
        const float frac = static_cast<float>(i) / 4.0f;
        const float tA = frac * clipA.Duration;
        const float tB = frac * clipB.Duration;
        KeyframeSample sample;
        sample.Time = frac * blended.Duration;
        sample.Position = glm::mix(clipA.SamplePosition(tA), clipB.SamplePosition(tB), w);
        sample.RotationEulerDeg = LerpEulerDegShortest(clipA.SampleRotation(tA), clipB.SampleRotation(tB), w);
        sample.Scale = glm::mix(clipA.SampleScale(tA), clipB.SampleScale(tB), w);
        blended.Keys.push_back(sample);
    }
    return blended;
}

std::vector<KeyframeSample> AnimationSystem::EvaluateBlendTree(const AnimationClip& clipA,
                                                                 const AnimationClip& clipB,
                                                                 float time,
                                                                 float blendWeight) {
    const float w = std::clamp(blendWeight, 0.0f, 1.0f);
    std::vector<KeyframeSample> out;
    const std::size_t trackCount = std::max(clipA.JointTracks.size(), clipB.JointTracks.size());
    if (trackCount == 0) {
        KeyframeSample s;
        s.Time = time;
        s.Position = glm::mix(clipA.SamplePosition(time), clipB.SamplePosition(time), w);
        s.RotationEulerDeg = LerpEulerDegShortest(clipA.SampleRotation(time), clipB.SampleRotation(time), w);
        s.Scale = glm::mix(clipA.SampleScale(time), clipB.SampleScale(time), w);
        out.push_back(s);
        return out;
    }

    out.reserve(trackCount);
    for (std::size_t i = 0; i < trackCount; ++i) {
        const KeyframeSample a = (i < clipA.JointTracks.size())
            ? SampleTrackAt(clipA.JointTracks[i].Keys, time, clipA.Duration, clipA.Loop)
            : KeyframeSample{};
        const KeyframeSample b = (i < clipB.JointTracks.size())
            ? SampleTrackAt(clipB.JointTracks[i].Keys, time, clipB.Duration, clipB.Loop)
            : KeyframeSample{};
        KeyframeSample s;
        s.Time = time;
        s.Position = glm::mix(a.Position, b.Position, w);
        s.RotationEulerDeg = LerpEulerDegShortest(a.RotationEulerDeg, b.RotationEulerDeg, w);
        s.Scale = glm::mix(a.Scale, b.Scale, w);
        out.push_back(s);
    }
    return out;
}

KeyframeSample AnimationSystem::EvaluateBlendTree2D(const AnimationClip& centerClip,
                                                      const AnimationClip& rightClip,
                                                      const AnimationClip& forwardClip,
                                                      float time,
                                                      float paramX,
                                                      float paramY) {
    const float wx = std::clamp(std::abs(paramX), 0.0f, 1.0f);
    const float wy = std::clamp(std::abs(paramY), 0.0f, 1.0f);
    const float total = wx + wy;
    const float wc = std::max(0.0f, 1.0f - total);
    const float norm = std::max(1.0f, total + wc);
    const float nwC = wc / norm;
    const float nwX = wx / norm;
    const float nwY = wy / norm;

    const glm::vec3 cPos = centerClip.SamplePosition(time);
    const glm::vec3 rPos = rightClip.SamplePosition(time) * (paramX >= 0.0f ? 1.0f : -1.0f);
    const glm::vec3 fPos = forwardClip.SamplePosition(time) * (paramY >= 0.0f ? 1.0f : -1.0f);

    const glm::vec3 cRot = centerClip.SampleRotation(time);
    const glm::vec3 rRot = rightClip.SampleRotation(time);
    const glm::vec3 fRot = forwardClip.SampleRotation(time);

    const glm::vec3 cScale = centerClip.SampleScale(time);
    const glm::vec3 rScale = rightClip.SampleScale(time);
    const glm::vec3 fScale = forwardClip.SampleScale(time);

    KeyframeSample out;
    out.Time = time;
    out.Position = cPos * nwC + rPos * nwX + fPos * nwY;
    out.RotationEulerDeg = {
        BlendAngleDegWeighted(cRot.x, nwC, rRot.x, nwX, fRot.x, nwY),
        BlendAngleDegWeighted(cRot.y, nwC, rRot.y, nwX, fRot.y, nwY),
        BlendAngleDegWeighted(cRot.z, nwC, rRot.z, nwX, fRot.z, nwY)
    };
    out.Scale = cScale * nwC + rScale * nwX + fScale * nwY;
    return out;
}

KeyframeSample AnimationSystem::ApplyAdditivePose(const KeyframeSample& basePose,
                                                    const KeyframeSample& additivePose,
                                                    float weight) {
    const float w = std::clamp(weight, 0.0f, 1.0f);
    KeyframeSample out = basePose;
    out.Position += additivePose.Position * w;
    out.RotationEulerDeg += additivePose.RotationEulerDeg * w;
    return out;
}

TwoBoneIKResult AnimationSystem::SolveTwoBoneIK(const glm::vec3& rootPos,
                                                  const glm::vec3& midPos,
                                                  const glm::vec3& endPos,
                                                  const glm::vec3& targetPos,
                                                  const glm::vec3& poleHint) {
    TwoBoneIKResult res;
    const float len1 = std::max(1e-3f, glm::distance(rootPos, midPos));
    const float len2 = std::max(1e-3f, glm::distance(midPos, endPos));
    glm::vec3 toTarget = targetPos - rootPos;
    const float rawDist = glm::length(toTarget);
    const float maxReach = std::max(1e-4f, (len1 + len2) - 1e-4f);
    const float minReach = std::min(std::abs(len1 - len2) + 1e-4f, maxReach);
    const float safeDist = std::isfinite(rawDist) ? rawDist : maxReach;
    const float clampedDist = std::clamp(safeDist, minReach, maxReach);
    const glm::vec3 dir = (std::isfinite(rawDist) && rawDist > 1e-5f) ? (toTarget / rawDist) : glm::vec3(0.0f, -1.0f, 0.0f);

    const float cosRoot = std::clamp((len1 * len1 + clampedDist * clampedDist - len2 * len2) / (2.0f * len1 * clampedDist), -1.0f, 1.0f);
    const float rootAngle = std::acos(cosRoot);
    const float cosMid = std::clamp((len1 * len1 + len2 * len2 - clampedDist * clampedDist) / (2.0f * len1 * len2), -1.0f, 1.0f);
    res.BendAngleDeg = glm::degrees(std::acos(cosMid));

    glm::vec3 orthoPole = poleHint - dir * glm::dot(poleHint, dir);
    if (glm::length(orthoPole) < 1e-4f) orthoPole = glm::vec3(0.0f, 0.0f, 1.0f);
    else orthoPole = glm::normalize(orthoPole);

    res.MidJointPos = rootPos + (dir * std::cos(rootAngle) + orthoPole * std::sin(rootAngle)) * len1;
    res.EndEffectorPos = rootPos + dir * clampedDist;
    res.RootToMidEulerDeg = glm::vec3(glm::degrees(rootAngle), 0.0f, 0.0f);
    return res;
}

glm::vec3 AnimationSystem::SolveLookAtEulerDeg(const glm::vec3& headPos,
                                                 const glm::vec3& targetPos,
                                                 const glm::vec3& currentEulerDeg,
                                                 float weight) {
    const float w = std::clamp(weight, 0.0f, 1.0f);
    const glm::vec3 diff = targetPos - headPos;
    if (glm::length(diff) < 1e-4f || w <= 1e-4f) return currentEulerDeg;
    const float xz = std::max(1e-4f, std::hypot(diff.x, diff.z));
    const float pitch = std::clamp(glm::degrees(std::atan2(diff.y, xz)), -65.0f, 65.0f);
    const float yaw = glm::degrees(std::atan2(-diff.x, -diff.z));
    return LerpEulerDegShortest(currentEulerDeg, glm::vec3(pitch, yaw, currentEulerDeg.z), w);
}

void AnimationSystem::StepSecondarySpringMotion(SpringMotionState& state,
                                                  const glm::vec3& anchorTarget,
                                                  float stiffness,
                                                  float damping,
                                                  float gravityScale,
                                                  float deltaTime) {
    if (!std::isfinite(deltaTime) || deltaTime <= 0.0f ||
        !std::isfinite(anchorTarget.x) || !std::isfinite(anchorTarget.y) || !std::isfinite(anchorTarget.z)) {
        return;
    }
    const float dt = std::clamp(deltaTime, 0.0f, 0.05f);
    const float k = std::isfinite(stiffness) ? std::clamp(stiffness, 1.0f, 2000.0f) : 120.0f;
    const float c = std::isfinite(damping) ? std::clamp(damping, 0.5f, 200.0f) : 14.0f;
    const float g = std::isfinite(gravityScale) ? gravityScale : 0.25f;
    const glm::vec3 disp = anchorTarget - state.Position;
    const glm::vec3 accel = disp * k - state.Velocity * c + glm::vec3(0.0f, -9.81f * g, 0.0f);
    state.Velocity = glm::clamp(state.Velocity + accel * dt, glm::vec3(-500.0f), glm::vec3(500.0f));
    state.Position += state.Velocity * dt;
    if (!std::isfinite(state.Position.x) || !std::isfinite(state.Position.y) || !std::isfinite(state.Position.z)) {
        state.Position = anchorTarget;
        state.Velocity = glm::vec3(0.0f);
    }
}

void AnimationSystem::StepAnimators(Scene& scene, float deltaTime) {
    if (deltaTime <= 0.0f) return;

    for (auto& [id, entity] : scene.GetAllEntitiesMutable()) {
        if (!entity.Active || !entity.Animator || !entity.Animator->Enabled || !entity.Animator->Playing) continue;
        auto& anim = *entity.Animator;

        // State machine condition evaluation
        for (const auto& tr : m_Transitions) {
            if (tr.FromState == anim.CurrentState) {
                const auto it = m_BoolParams.find(tr.BoolParam);
                if (it != m_BoolParams.end() && it->second == tr.ExpectedValue) {
                    anim.CurrentState = tr.ToState;
                    break;
                }
            }
        }

        const auto clipIt = m_Clips.find(anim.CurrentState);
        if (clipIt == m_Clips.end()) continue;
        const auto& clip = clipIt->second;
        const float prevTime = anim.NormalizedTime * clip.Duration;
        const float nextTime = prevTime + deltaTime * std::max(0.0f, anim.Speed);

        if (clip.Duration > 1e-5f) {
            anim.NormalizedTime = clip.Loop
                ? std::fmod(nextTime / clip.Duration, 1.0f)
                : std::clamp(nextTime / clip.Duration, 0.0f, 1.0f);
        }

        const float evalTime = anim.NormalizedTime * clip.Duration;
        if (m_EventCallback && clip.Duration > 1e-5f) {
            const bool wrapped = clip.Loop && nextTime >= clip.Duration;
            for (const auto& ev : clip.Events) {
                const bool inLinearRange = ev.TriggerTime >= prevTime && ev.TriggerTime <= std::min(nextTime, clip.Duration);
                const bool inWrappedTail = wrapped && ev.TriggerTime >= 0.0f && ev.TriggerTime <= evalTime;
                if (inLinearRange || inWrappedTail) {
                    m_EventCallback(id, ev.EventName);
                }
            }
        }

        KeyframeSample evaluated;
        evaluated.Position = clip.SamplePosition(evalTime);
        evaluated.RotationEulerDeg = clip.SampleRotation(evalTime);

        if (anim.BlendMode == BlendTreeMode::Blend2D && m_Clips.count("Idle") && m_Clips.count("Run")) {
            evaluated = EvaluateBlendTree2D(m_Clips.at("Idle"), m_Clips.at("Run"), m_Clips.at("Run"), evalTime, anim.BlendParamX, anim.BlendParamY);
            entity.Transform.RotationEulerDeg.z = evaluated.RotationEulerDeg.x;
        } else if (anim.BlendWeight > 0.01f && m_Clips.count("Idle") && m_Clips.count("Run")) {
            const auto tree = EvaluateBlendTree(m_Clips.at("Idle"), m_Clips.at("Run"), anim.BlendWeight);
            const glm::vec3 rotDelta = tree.SampleRotation(evalTime);
            entity.Transform.RotationEulerDeg.z = rotDelta.x;
        } else if (anim.RootMotion) {
            entity.Transform.Position.y = std::max(0.5f, entity.Transform.Position.y + evaluated.Position.y * deltaTime);
        }

        if (anim.AdditiveWeight > 0.01f && !anim.AdditiveClipName.empty() && m_Clips.count(anim.AdditiveClipName)) {
            const auto& addClip = m_Clips.at(anim.AdditiveClipName);
            KeyframeSample addSample;
            addSample.Position = addClip.SamplePosition(evalTime);
            addSample.RotationEulerDeg = addClip.SampleRotation(evalTime);
            evaluated = ApplyAdditivePose(evaluated, addSample, anim.AdditiveWeight);
            entity.Transform.RotationEulerDeg.x += evaluated.RotationEulerDeg.x * 0.1f;
        }

        if (anim.IKEnabled) {
            if (anim.LookAtTargetId.IsValid() && anim.LookAtWeight > 0.01f) {
                if (const EntityData* lookTarget = scene.FindEntityData(anim.LookAtTargetId)) {
                    entity.Transform.RotationEulerDeg = SolveLookAtEulerDeg(
                        entity.Transform.Position, lookTarget->Transform.Position,
                        entity.Transform.RotationEulerDeg, anim.LookAtWeight);
                }
            }
            if (anim.SpringStiffness > 0.0f && anim.SpringGravityScale > 0.0f) {
                auto& spr = m_SpringStates[id.Value()];
                StepSecondarySpringMotion(spr, entity.Transform.Position,
                                          anim.SpringStiffness, anim.SpringDamping, anim.SpringGravityScale, deltaTime);
            }
        }
    }
}

void AnimationSystem::StepCharacterControllers(Scene& scene, const Input& input, float deltaTime, float gravity) {
    if (deltaTime <= 0.0f) return;

    for (auto& [id, entity] : scene.GetAllEntitiesMutable()) {
        if (!entity.Active || !entity.CharacterController || !entity.CharacterController->Enabled) continue;
        auto& cc = *entity.CharacterController;

        glm::vec3 wish{0.0f};
        if (input.IsKeyDown(KeyCode::W)) wish.z -= 1.0f;
        if (input.IsKeyDown(KeyCode::S)) wish.z += 1.0f;
        if (input.IsKeyDown(KeyCode::A)) wish.x -= 1.0f;
        if (input.IsKeyDown(KeyCode::D)) wish.x += 1.0f;

        const bool moving = glm::length(wish) > 1e-3f;
        if (moving) wish = glm::normalize(wish);

        const float spd = cc.MoveSpeed * (input.IsKeyDown(KeyCode::LeftShift) ? cc.SprintMultiplier : 1.0f);
        cc.MoveVelocity.x = wish.x * spd;
        cc.MoveVelocity.z = wish.z * spd;

        if (cc.Grounded && input.IsKeyDown(KeyCode::Space)) {
            cc.MoveVelocity.y = cc.JumpForce;
            cc.Grounded = false;
        } else if (!cc.Grounded) {
            cc.MoveVelocity.y += gravity * deltaTime;
        }

        entity.Transform.Position += cc.MoveVelocity * deltaTime;
        const float minY = cc.Height * 0.5f;
        if (entity.Transform.Position.y <= minY) {
            entity.Transform.Position.y = minY;
            cc.MoveVelocity.y = 0.0f;
            cc.Grounded = true;
        }

        if (moving) {
            entity.Transform.RotationEulerDeg.y = glm::degrees(std::atan2(wish.x, wish.z));
        }

        SetBoolParam("IsMoving", moving);
        if (entity.Animator) {
            entity.Animator->BlendWeight = moving ? 1.0f : 0.0f;
            entity.Animator->CurrentState = moving ? "Run" : "Idle";
        }
    }
}

void AnimationSystem::StepCameraFollow(Scene& scene, float deltaTime) {
    if (deltaTime <= 0.0f) return;
    for (auto& [id, entity] : scene.GetAllEntitiesMutable()) {
        if (!entity.Active || !entity.Camera || !entity.Camera->Enabled) continue;
        auto& cam = *entity.Camera;
        if (!cam.FollowTargetId.IsValid()) continue;
        const EntityData* target = scene.FindEntityData(cam.FollowTargetId);
        if (!target || !target->Active) continue;

        const glm::vec3 desiredPos = target->Transform.Position + cam.FollowOffset;
        const float alpha = 1.0f - std::exp(-std::max(0.5f, cam.FollowDamping) * deltaTime);
        entity.Transform.Position = glm::mix(entity.Transform.Position, desiredPos, alpha);

        if (cam.LookAtTarget) {
            const glm::vec3 toTarget = target->Transform.Position - entity.Transform.Position;
            const float xz = std::max(1e-4f, std::hypot(toTarget.x, toTarget.z));
            const float pitch = glm::degrees(std::atan2(toTarget.y, xz));
            const float yaw = glm::degrees(std::atan2(-toTarget.x, -toTarget.z));
            entity.Transform.RotationEulerDeg = {pitch, yaw, 0.0f};
        }
    }
}

FullBodyIKPose AnimationSystem::SolveFullBodyIK(const glm::vec3& pelvisPos,
                                                const glm::vec3& leftFootGoal,
                                                const glm::vec3& rightFootGoal,
                                                float legLength) {
    FullBodyIKPose pose;
    const float lowestFootY = std::min(leftFootGoal.y, rightFootGoal.y);
    const float desiredPelvisY = lowestFootY + std::max(0.35f, legLength * 0.88f);
    pose.PelvisOffset = {0.0f, desiredPelvisY - pelvisPos.y, 0.0f};

    const glm::vec3 adjustedPelvis = pelvisPos + pose.PelvisOffset;
    const glm::vec3 leftHip = adjustedPelvis + glm::vec3(-0.14f, 0.0f, 0.0f);
    const glm::vec3 rightHip = adjustedPelvis + glm::vec3(0.14f, 0.0f, 0.0f);
    const auto leftIK = SolveTwoBoneIK(leftHip, leftHip + glm::vec3(0.0f, -legLength * 0.5f, 0.0f),
                                       leftHip + glm::vec3(0.0f, -legLength, 0.0f), leftFootGoal);
    const auto rightIK = SolveTwoBoneIK(rightHip, rightHip + glm::vec3(0.0f, -legLength * 0.5f, 0.0f),
                                        rightHip + glm::vec3(0.0f, -legLength, 0.0f), rightFootGoal);
    pose.LeftFootTarget = leftIK.EndEffectorPos;
    pose.RightFootTarget = rightIK.EndEffectorPos;
    pose.LeftKneePos = leftIK.MidJointPos;
    pose.RightKneePos = rightIK.MidJointPos;
    pose.SpineLeanDeg = std::clamp((leftFootGoal.z - rightFootGoal.z) * 14.0f, -22.0f, 22.0f);
    return pose;
}

ProceduralGaitPose AnimationSystem::EvaluateProceduralGait(float phaseSeconds, float speed) {
    ProceduralGaitPose gait;
    const float normSpeed = std::clamp(speed / 6.0f, 0.0f, 1.5f);
    const float omega = phaseSeconds * (2.5f + normSpeed * 5.2f);
    const float swingAmp = 34.0f * normSpeed;
    gait.PelvisBobY = std::abs(std::sin(omega)) * 0.075f * normSpeed;
    gait.LeftLegSwingDeg = std::sin(omega) * swingAmp;
    gait.RightLegSwingDeg = -std::sin(omega) * swingAmp;
    gait.LeftArmSwingDeg = -std::sin(omega) * swingAmp * 0.7f;
    gait.RightArmSwingDeg = std::sin(omega) * swingAmp * 0.7f;
    return gait;
}

AnimationClip AnimationSystem::RetargetClip(const AnimationClip& sourceClip, float heightScaleRatio) {
    AnimationClip out = sourceClip;
    const float ratio = std::clamp(heightScaleRatio, 0.25f, 4.0f);
    for (auto& k : out.Keys) {
        k.Position *= ratio;
    }
    for (auto& tr : out.JointTracks) {
        for (auto& k : tr.Keys) {
            k.Position *= ratio;
        }
    }
    return out;
}

CameraShotKeyframe AnimationSystem::EvaluateCameraSequencer(const std::vector<CameraShotKeyframe>& shots, float timeSeconds) {
    if (shots.empty()) return CameraShotKeyframe{};
    if (shots.size() == 1) return shots.front();
    std::vector<CameraShotKeyframe> ordered = shots;
    std::sort(ordered.begin(), ordered.end(), [](const CameraShotKeyframe& a, const CameraShotKeyframe& b) {
        return a.Time < b.Time;
    });
    if (timeSeconds <= ordered.front().Time) return ordered.front();
    if (timeSeconds >= ordered.back().Time) return ordered.back();
    for (std::size_t i = 0; i + 1 < ordered.size(); ++i) {
        if (timeSeconds >= ordered[i].Time && timeSeconds <= ordered[i + 1].Time) {
            const float span = std::max(1e-4f, ordered[i + 1].Time - ordered[i].Time);
            const float u = std::clamp((timeSeconds - ordered[i].Time) / span, 0.0f, 1.0f);
            const float s = u * u * (3.0f - 2.0f * u);
            CameraShotKeyframe out;
            out.Time = timeSeconds;
            out.Position = glm::mix(ordered[i].Position, ordered[i + 1].Position, s);
            out.LookAt = glm::mix(ordered[i].LookAt, ordered[i + 1].LookAt, s);
            out.FieldOfView = glm::mix(ordered[i].FieldOfView, ordered[i + 1].FieldOfView, s);
            return out;
        }
    }
    return ordered.back();
}

bool AvatarMask::AllowsBone(const std::string& boneName, const SkeletonRig& rig) const {
    if (IncludedBones.empty()) return true;
    for (const auto& entry : IncludedBones) {
        if (entry == boneName) return true;
    }
    int cur = -1;
    for (std::size_t i = 0; i < rig.Bones.size(); ++i) {
        if (rig.Bones[i].Name == boneName) {
            cur = static_cast<int>(i);
            break;
        }
    }
    int guard = 0;
    while (cur >= 0 && static_cast<std::size_t>(cur) < rig.Bones.size() && guard < 64) {
        const auto& bone = rig.Bones[static_cast<std::size_t>(cur)];
        for (const auto& entry : IncludedBones) {
            if (entry == bone.Name) return true;
        }
        cur = bone.ParentIndex;
        ++guard;
    }
    return false;
}

std::vector<KeyframeSample> AnimationSystem::EvaluateAnimationLayers(
    const SkeletonRig& rig,
    const std::vector<KeyframeSample>& baseBonePoses,
    const std::vector<AnimationLayer>& layers,
    const std::vector<std::vector<KeyframeSample>>& layerBonePoses) {
    std::vector<KeyframeSample> result = baseBonePoses;
    if (result.size() < rig.Bones.size()) {
        result.resize(rig.Bones.size());
    }
    for (std::size_t lIdx = 0; lIdx < layers.size() && lIdx < layerBonePoses.size(); ++lIdx) {
        const auto& layer = layers[lIdx];
        const float w = std::clamp(layer.Weight, 0.0f, 1.0f);
        if (w <= 1e-4f) continue;
        const auto& srcPoses = layerBonePoses[lIdx];
        for (std::size_t bIdx = 0; bIdx < rig.Bones.size() && bIdx < srcPoses.size(); ++bIdx) {
            if (!layer.Mask.AllowsBone(rig.Bones[bIdx].Name, rig)) continue;
            if (layer.Additive) {
                result[bIdx] = ApplyAdditivePose(result[bIdx], srcPoses[bIdx], w);
            } else {
                result[bIdx].Position = glm::mix(result[bIdx].Position, srcPoses[bIdx].Position, w);
                result[bIdx].RotationEulerDeg = LerpEulerDegShortest(result[bIdx].RotationEulerDeg, srcPoses[bIdx].RotationEulerDeg, w);
                result[bIdx].Scale = glm::mix(result[bIdx].Scale, srcPoses[bIdx].Scale, w);
            }
        }
    }
    return result;
}

ActiveRagdollState AnimationSystem::GenerateHumanoidRagdoll(const SkeletonRig& rig) {
    ActiveRagdollState state;
    state.Enabled = true;
    state.KnockedOut = false;
    state.Bones.reserve(rig.Bones.size());
    for (const auto& bone : rig.Bones) {
        RagdollBoneJoint joint;
        joint.BoneName = bone.Name;
        if (bone.ParentIndex >= 0 && static_cast<std::size_t>(bone.ParentIndex) < rig.Bones.size()) {
            joint.ParentBoneName = rig.Bones[static_cast<std::size_t>(bone.ParentIndex)].Name;
        }
        joint.Mass = bone.ParentIndex < 0 ? 14.0f : 4.5f;
        const bool isHinge = bone.Name.find("Leg") != std::string::npos || bone.Name.find("ForeArm") != std::string::npos;
        joint.MinAngleDeg = isHinge ? -120.0f : -55.0f;
        joint.MaxAngleDeg = isHinge ? 120.0f : 55.0f;
        state.Bones.push_back(joint);
    }
    return state;
}

void AnimationSystem::StepActiveRagdoll(ActiveRagdollState& state,
                                        const std::vector<glm::vec3>& targetAnglesDeg,
                                        float externalImpulse,
                                        float deltaTime) {
    if (externalImpulse >= state.KnockoutImpulseThreshold) {
        state.KnockedOut = true;
    }
    const float h = std::clamp(deltaTime, 0.0f, 0.033f);
    if (h <= 0.0f) return;
    const float gain = (state.Enabled && !state.KnockedOut) ? std::max(0.0f, state.Stiffness) : 0.0f;
    const float damp = std::max(0.5f, state.Damping);

    for (std::size_t i = 0; i < state.Bones.size(); ++i) {
        auto& joint = state.Bones[i];
        const glm::vec3 target = i < targetAnglesDeg.size() ? targetAnglesDeg[i] : glm::vec3(0.0f);
        const glm::vec3 pdTorque = (gain > 0.0f) ? (target - joint.AngleDeg) * gain : glm::vec3(0.0f);
        const glm::vec3 dampTorque = -joint.AngularVelocityDeg * damp;
        const glm::vec3 gravityTorque(state.KnockedOut ? 42.0f : 4.0f, 0.0f, 0.0f);
        const glm::vec3 impactTorque(externalImpulse > 0.1f ? externalImpulse * 8.0f : 0.0f, 0.0f, 0.0f);
        const glm::vec3 accel = (pdTorque + dampTorque + gravityTorque + impactTorque) / std::max(0.5f, joint.Mass);
        joint.AngularVelocityDeg += accel * h;
        joint.AngleDeg = glm::clamp(joint.AngleDeg + joint.AngularVelocityDeg * h, joint.MinAngleDeg, joint.MaxAngleDeg);
    }
}

void MotionMatchingDatabase::Clear() {
    m_Features.clear();
}

void MotionMatchingDatabase::AddFeature(const MotionPoseFeature& feature) {
    m_Features.push_back(feature);
}

void MotionMatchingDatabase::BuildFromClips(const std::vector<AnimationClip>& clips, float sampleStepSec) {
    m_Features.clear();
    const float step = std::clamp(sampleStepSec, 0.02f, 0.5f);
    for (const auto& clip : clips) {
        const float dur = std::max(step, clip.Duration);
        for (float t = 0.0f; t < dur - 1e-4f; t += step) {
            const glm::vec3 p0 = clip.SamplePosition(t);
            const glm::vec3 pNext = clip.SamplePosition(t + step);
            const glm::vec3 p03 = clip.SamplePosition(t + 0.3f);
            const glm::vec3 p06 = clip.SamplePosition(t + 0.6f);

            MotionPoseFeature feat;
            feat.ClipName = clip.Name;
            feat.TimeSeconds = t;
            feat.Velocity = (pNext - p0) / step;
            if (glm::length(feat.Velocity) < 1e-4f && (clip.Name == "Run" || clip.Name == "Walk" || clip.Name == "Sprint")) {
                feat.Velocity = (clip.Name == "Run" || clip.Name == "Sprint") ? glm::vec3(0.0f, 0.0f, 5.0f) : glm::vec3(0.0f, 0.0f, 2.2f);
            }
            feat.FutureOffset03s = (glm::length(p03 - p0) > 1e-4f) ? (p03 - p0) : (feat.Velocity * 0.3f);
            feat.FutureOffset06s = (glm::length(p06 - p0) > 1e-4f) ? (p06 - p0) : (feat.Velocity * 0.6f);
            feat.LeftFootPhase = std::fmod(t / dur, 1.0f);
            feat.RightFootPhase = std::fmod(feat.LeftFootPhase + 0.5f, 1.0f);
            feat.PelvisHeight = 0.9f + p0.y;
            m_Features.push_back(std::move(feat));
        }
    }
}

MotionMatchingResult MotionMatchingDatabase::Query(const MotionMatchingQuery& query) const {
    MotionMatchingResult best;
    if (m_Features.empty()) return best;

    const glm::vec3 desiredFuture03 = query.DesiredVelocity * 0.3f;
    const glm::vec3 desiredFuture06 = query.DesiredVelocity * 0.6f;
    float minCost = 1e30f;

    for (const auto& feat : m_Features) {
        const float velDiff = glm::length(feat.Velocity - query.CurrentVelocity);
        const float traj03Diff = glm::length(feat.FutureOffset03s - desiredFuture03);
        const float traj06Diff = glm::length(feat.FutureOffset06s - desiredFuture06);
        const float pelvisDiff = std::abs(feat.PelvisHeight - query.CurrentPelvisHeight);
        const float phaseDiff = std::abs(feat.LeftFootPhase - query.LeftFootPhase);

        const float cost =
            velDiff * query.VelocityWeight +
            (traj03Diff + traj06Diff) * query.TrajectoryWeight +
            (pelvisDiff + phaseDiff * 0.35f) * query.PoseWeight;

        if (cost < minCost) {
            minCost = cost;
            best.Found = true;
            best.ClipName = feat.ClipName;
            best.BestTimeSeconds = feat.TimeSeconds;
            best.Cost = cost;
            best.BlendDuration = (cost > 3.0f) ? 0.12f : 0.18f;
        }
    }
    return best;
}

std::string AnimationSystem::ResolveHumanoidBoneAlias(const std::string& rawBoneName) {
    std::string low = rawBoneName;
    std::transform(low.begin(), low.end(), low.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });
    if (const auto colon = low.find(':'); colon != std::string::npos) {
        low = low.substr(colon + 1);
    }

    if (low.find("hips") != std::string::npos || low.find("pelvis") != std::string::npos) return "Hips";
    if (low.find("spine") != std::string::npos || low.find("chest") != std::string::npos) return "Spine";
    if (low.find("neck") != std::string::npos) return "Neck";
    if (low.find("head") != std::string::npos) return "Head";
    if (low.find("leftshoulder") != std::string::npos || low.find("clavicle_l") != std::string::npos) return "LeftShoulder";
    if (low.find("rightshoulder") != std::string::npos || low.find("clavicle_r") != std::string::npos) return "RightShoulder";
    if (low.find("leftarm") != std::string::npos || low.find("upperarm_l") != std::string::npos) return "LeftUpperArm";
    if (low.find("rightarm") != std::string::npos || low.find("upperarm_r") != std::string::npos) return "RightUpperArm";
    if (low.find("leftforearm") != std::string::npos || low.find("lowerarm_l") != std::string::npos) return "LeftLowerArm";
    if (low.find("rightforearm") != std::string::npos || low.find("lowerarm_r") != std::string::npos) return "RightLowerArm";
    if (low.find("lefthand") != std::string::npos || low.find("hand_l") != std::string::npos) return "LeftHand";
    if (low.find("righthand") != std::string::npos || low.find("hand_r") != std::string::npos) return "RightHand";
    if (low.find("leftupleg") != std::string::npos || low.find("thigh_l") != std::string::npos) return "LeftUpperLeg";
    if (low.find("rightupleg") != std::string::npos || low.find("thigh_r") != std::string::npos) return "RightUpperLeg";
    if (low.find("leftleg") != std::string::npos || low.find("calf_l") != std::string::npos) return "LeftLowerLeg";
    if (low.find("rightleg") != std::string::npos || low.find("calf_r") != std::string::npos) return "RightLowerLeg";
    if (low.find("leftfoot") != std::string::npos || low.find("foot_l") != std::string::npos) return "LeftFoot";
    if (low.find("rightfoot") != std::string::npos || low.find("foot_r") != std::string::npos) return "RightFoot";
    return rawBoneName;
}

std::unordered_map<std::string, KeyframeSample> AnimationSystem::RetargetNamedPose(
    const std::unordered_map<std::string, KeyframeSample>& sourceBonePoses,
    float heightScaleRatio) {
    const float scaleRatio = std::clamp(heightScaleRatio, 0.25f, 4.0f);
    std::unordered_map<std::string, KeyframeSample> out;
    out.reserve(sourceBonePoses.size());
    for (const auto& [name, sample] : sourceBonePoses) {
        const std::string canonical = ResolveHumanoidBoneAlias(name);
        KeyframeSample copy = sample;
        if (canonical == "Hips") {
            copy.Position *= scaleRatio;
        }
        out[canonical] = copy;
    }
    return out;
}

RootMotionDelta AnimationSystem::ExtractRootMotionDelta(const AnimationClip& clip,
                                                        float prevTime,
                                                        float nextTime,
                                                        float scale) {
    RootMotionDelta delta;
    if (clip.Keys.empty() || clip.Duration <= 1e-5f) return delta;
    const float s = std::clamp(scale, 0.0f, 10.0f);

    if (clip.Loop && nextTime < prevTime) {
        const glm::vec3 toEndPos = clip.SamplePosition(clip.Duration) - clip.SamplePosition(prevTime);
        const glm::vec3 fromStartPos = clip.SamplePosition(nextTime) - clip.SamplePosition(0.0f);
        delta.DeltaPosition = (toEndPos + fromStartPos) * s;

        const float yEnd = WrapAngleDeg180(clip.SampleRotation(clip.Duration).y - clip.SampleRotation(prevTime).y);
        const float yStart = WrapAngleDeg180(clip.SampleRotation(nextTime).y - clip.SampleRotation(0.0f).y);
        delta.DeltaYawDeg = WrapAngleDeg180(yEnd + yStart);
        return delta;
    }

    delta.DeltaPosition = (clip.SamplePosition(nextTime) - clip.SamplePosition(prevTime)) * s;
    delta.DeltaYawDeg = WrapAngleDeg180(clip.SampleRotation(nextTime).y - clip.SampleRotation(prevTime).y);
    return delta;
}

} // namespace Orvex
