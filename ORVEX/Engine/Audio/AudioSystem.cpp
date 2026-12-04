#include "Engine/Audio/AudioSystem.h"
#include "Engine/Core/Logger.h"

#include <algorithm>
#include <cmath>
#include <vector>

namespace Orvex {

AudioSystem::AudioSystem(Logger& logger)
    : m_Logger(logger) {
}

AudioSystem::~AudioSystem() {
    m_Voices.clear();
}

void AudioSystem::OnRuntimeStart(Scene& scene) {
    m_Voices.clear();
    m_Paused = false;

    for (auto& [id, entity] : scene.GetAllEntitiesMutable()) {
        if (!entity.Active || !entity.AudioSource || !entity.AudioSource->Enabled) continue;
        auto& audio = *entity.AudioSource;
        if (audio.PlayOnAwake && !audio.ClipPath.empty()) {
            audio.IsPlaying = true;
            m_Voices.emplace(id, AudioVoiceState{
                .Playing = true,
                .EffectiveVolume = std::clamp(audio.Volume, 0.0f, 1.0f),
                .EffectivePitch = std::clamp(audio.Pitch, 0.25f, 3.0f),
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
        const float dist = glm::length(sourcePos - listenerPosition);
        const float atten = 1.0f / (1.0f + 0.08f * dist * dist);

        auto& voice = it->second;
        voice.EffectiveVolume = std::clamp(audio.Volume, 0.0f, 1.0f) * atten;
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
