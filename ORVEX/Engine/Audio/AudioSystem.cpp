#include "Engine/Audio/AudioSystem.h"
#include "Engine/Core/Logger.h"

#include <algorithm>
#include <cmath>
#include <vector>

namespace Orvex {

namespace {

bool SegmentIntersectsAABB(const glm::vec3& p0, const glm::vec3& p1, const glm::vec3& bmin, const glm::vec3& bmax) {
    const glm::vec3 dir = p1 - p0;
    float tmin = 0.0f;
    float tmax = 1.0f;
    for (int axis = 0; axis < 3; ++axis) {
        if (std::abs(dir[axis]) < 1e-6f) {
            if (p0[axis] < bmin[axis] || p0[axis] > bmax[axis]) return false;
        } else {
            const float invD = 1.0f / dir[axis];
            float t1 = (bmin[axis] - p0[axis]) * invD;
            float t2 = (bmax[axis] - p0[axis]) * invD;
            if (t1 > t2) std::swap(t1, t2);
            tmin = std::max(tmin, t1);
            tmax = std::min(tmax, t2);
            if (tmin > tmax) return false;
        }
    }
    return tmin > 0.01f && tmin < 0.99f;
}

float EvaluateOcclusionFactor(const Scene& scene, UUID sourceEntityId, const glm::vec3& sourcePos, const glm::vec3& listenerPos) {
    int blockers = 0;
    for (const auto& [id, ent] : scene.GetAllEntities()) {
        if (id == sourceEntityId || !ent.Active || !ent.Collider || !ent.Collider->Enabled || ent.Collider->IsTrigger) continue;
        const glm::vec3 absScale = glm::max(glm::abs(ent.Transform.Scale), glm::vec3(0.01f));
        const glm::vec3 half = (ent.Collider->Shape == ColliderShape::Box)
            ? 0.5f * glm::max(ent.Collider->Size, glm::vec3(0.01f)) * absScale
            : glm::vec3(std::max(0.05f, ent.Collider->Radius) * std::max({absScale.x, absScale.y, absScale.z}));
        const glm::vec3 center = ent.Transform.Position + ent.Collider->Center * absScale;
        if (SegmentIntersectsAABB(listenerPos, sourcePos, center - half, center + half)) {
            ++blockers;
        }
    }
    if (blockers <= 0) return 1.0f;
    return std::max(0.18f, std::pow(0.5f, static_cast<float>(blockers)));
}

} // namespace

AudioSystem::AudioSystem(Logger& logger)
    : m_Logger(logger) {
}

AudioSystem::~AudioSystem() {
    m_Voices.clear();
}

void AudioSystem::SetBusGain(const std::string& busName, float gain) {
    const float clamped = std::clamp(gain, 0.0f, 1.5f);
    m_BusGains[busName] = clamped;
    if (busName == "BGM") m_BusGains["Music"] = clamped;
    else if (busName == "Music") m_BusGains["BGM"] = clamped;
}

float AudioSystem::GetBusGain(const std::string& busName) const {
    const auto it = m_BusGains.find(busName);
    return it != m_BusGains.end() ? it->second : 1.0f;
}

void AudioSystem::OnRuntimeStart(Scene& scene) {
    m_Voices.clear();
    m_Paused = false;

    const float master = GetBusGain("Master");
    for (auto& [id, entity] : scene.GetAllEntitiesMutable()) {
        if (!entity.Active || !entity.AudioSource || !entity.AudioSource->Enabled) continue;
        auto& audio = *entity.AudioSource;
        if (audio.PlayOnAwake && !audio.ClipPath.empty()) {
            const float busGain = GetBusGain(audio.MixerGroup.empty() ? "SFX" : audio.MixerGroup);
            audio.IsPlaying = true;
            m_Voices.emplace(id, AudioVoiceState{
                .Playing = true,
                .EffectiveVolume = std::clamp(audio.Volume, 0.0f, 1.0f) * master * busGain,
                .EffectivePitch = std::clamp(audio.Pitch, 0.25f, 3.0f),
                .OcclusionFactor = 1.0f,
                .Occluded = false,
                .PlaybackCursorSeconds = 0.0
            });
            m_Logger.Info("AudioSystem", "Started PlayOnAwake voice '" + audio.ClipPath + "' on " + entity.Name);
        } else {
            audio.IsPlaying = false;
        }
    }
}

void AudioSystem::Update(Scene& scene, const glm::vec3& listenerPosition, float deltaTime) {
    if (m_Paused || deltaTime <= 0.0f) return;

    // Prune voices whose entity was destroyed or disabled
    std::vector<UUID> toRemove;
    for (const auto& [id, voice] : m_Voices) {
        (void)voice;
        const EntityData* e = scene.FindEntityData(id);
        if (!e || !e->Active || !e->AudioSource || !e->AudioSource->Enabled) {
            toRemove.push_back(id);
        }
    }
    for (UUID id : toRemove) {
        m_Voices.erase(id);
    }

    const float masterGain = GetBusGain("Master");

    for (auto& [id, entity] : scene.GetAllEntitiesMutable()) {
        if (!entity.Active || !entity.AudioSource || !entity.AudioSource->Enabled) continue;
        auto& audio = *entity.AudioSource;
        auto it = m_Voices.find(id);

        if (audio.IsPlaying && it == m_Voices.end()) {
            it = m_Voices.emplace(id, AudioVoiceState{.Playing = true}).first;
        }
        if (it == m_Voices.end()) continue;

        if (!audio.IsPlaying) {
            m_Voices.erase(it);
            continue;
        }

        const glm::mat4 world = scene.GetWorldTransformMatrix(id);
        const glm::vec3 sourcePos = glm::vec3(world[3]);
        const float rawDist = glm::length(sourcePos - listenerPosition);
        const float dist = std::isfinite(rawDist) ? rawDist : audio.MaxDistance;
        float atten = 1.0f;
        if (audio.Spatial3D) {
            const float minD = std::max(0.0f, audio.MinDistance);
            const float maxD = std::max(minD + 0.01f, audio.MaxDistance);
            if (dist >= maxD) {
                atten = 0.0f;
            } else {
                const float d = std::max(0.0f, dist - minD);
                const float edgeFade = 1.0f - std::clamp(d / (maxD - minD), 0.0f, 1.0f);
                atten = (1.0f / (1.0f + 0.08f * d * d)) * (edgeFade * edgeFade);
            }
        }
        const float busGain = GetBusGain(audio.MixerGroup.empty() ? "SFX" : audio.MixerGroup);
        const float occlusion = (audio.Spatial3D && audio.OcclusionEnabled)
            ? EvaluateOcclusionFactor(scene, id, sourcePos, listenerPosition)
            : 1.0f;

        auto& voice = it->second;
        voice.OcclusionFactor = occlusion;
        voice.Occluded = occlusion < 0.99f;
        voice.EffectiveVolume = std::clamp(audio.Volume, 0.0f, 1.0f) * atten * masterGain * busGain * occlusion;
        voice.EffectivePitch = std::clamp(audio.Pitch, 0.25f, 3.0f);
        voice.PlaybackCursorSeconds += static_cast<double>(deltaTime) * static_cast<double>(voice.EffectivePitch);

        constexpr double kNominalClipSeconds = 4.0;
        if (!audio.Loop && voice.PlaybackCursorSeconds >= kNominalClipSeconds) {
            audio.IsPlaying = false;
            m_Voices.erase(it);
        } else if (audio.Loop && voice.PlaybackCursorSeconds >= kNominalClipSeconds) {
            voice.PlaybackCursorSeconds = std::fmod(voice.PlaybackCursorSeconds, kNominalClipSeconds);
        }
    }
}

void AudioSystem::StopAll(Scene* scene) {
    m_Voices.clear();
    m_Paused = false;
    if (scene) {
        for (auto& [id, entity] : scene->GetAllEntitiesMutable()) {
            (void)id;
            if (entity.AudioSource) {
                entity.AudioSource->IsPlaying = false;
            }
        }
    }
}

} // namespace Orvex
