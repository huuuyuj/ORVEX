#pragma once

#include "Engine/Core/UUID.h"
#include "Engine/Scene/Scene.h"

#include <glm/glm.hpp>
#include <string>
#include <unordered_map>

namespace Orvex {

class Logger;

struct AudioVoiceState {
    bool Playing = false;
    float EffectiveVolume = 0.0f;
    float EffectivePitch = 1.0f;
    float OcclusionFactor = 1.0f;
    bool Occluded = false;
    double PlaybackCursorSeconds = 0.0;
};

class AudioSystem {
public:
    explicit AudioSystem(Logger& logger);
    ~AudioSystem();

    AudioSystem(const AudioSystem&) = delete;
    AudioSystem& operator=(const AudioSystem&) = delete;

    void OnRuntimeStart(Scene& scene);
    void Update(Scene& scene, const glm::vec3& listenerPosition, float deltaTime);
    void SetPaused(bool paused) noexcept { m_Paused = paused; }
    void StopAll(Scene* scene = nullptr);

    void SetBusGain(const std::string& busName, float gain);
    [[nodiscard]] float GetBusGain(const std::string& busName) const;

    [[nodiscard]] const std::unordered_map<UUID, AudioVoiceState>& GetActiveVoices() const noexcept { return m_Voices; }
    [[nodiscard]] bool IsPaused() const noexcept { return m_Paused; }

private:
    Logger& m_Logger;
    std::unordered_map<UUID, AudioVoiceState> m_Voices;
    std::unordered_map<std::string, float> m_BusGains{
        {"Master", 1.0f},
        {"BGM", 0.85f},
        {"Music", 0.85f},
        {"SFX", 1.0f},
        {"UI", 1.0f},
        {"Voice", 1.0f},
        {"Ambient", 0.85f}
    };
    bool m_Paused = false;
};

} // namespace Orvex
