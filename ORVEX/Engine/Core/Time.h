#pragma once

#include <chrono>
#include <cstdint>

namespace Orvex {

class Time {
public:
    Time();

    void Reset();
    void Tick();
    void StepFixed(float deltaSeconds);

    void SetFixedDeltaTime(float fixedSeconds) noexcept;
    void SetTimeScale(float scale) noexcept;
    void SetPaused(bool paused) noexcept { m_Paused = paused; }

    [[nodiscard]] bool ConsumeFixedStep(int maxSubsteps = 8);
    void ResetAccumulator() noexcept { m_FixedAccumulator = 0.0f; }

    [[nodiscard]] float DeltaTime() const noexcept { return m_DeltaTime; }
    [[nodiscard]] float UnscaledDeltaTime() const noexcept { return m_UnscaledDeltaTime; }
    [[nodiscard]] float FixedDeltaTime() const noexcept { return m_FixedDeltaTime; }
    [[nodiscard]] float TimeScale() const noexcept { return m_TimeScale; }
    [[nodiscard]] bool IsPaused() const noexcept { return m_Paused; }

    [[nodiscard]] double GameTime() const noexcept { return m_GameTime; }
    [[nodiscard]] double ElapsedTime() const noexcept { return m_ElapsedTime; }
    [[nodiscard]] float InterpolationAlpha() const noexcept;
    [[nodiscard]] float FramesPerSecond() const noexcept { return m_Fps; }
    [[nodiscard]] uint64_t FrameCount() const noexcept { return m_FrameCount; }

private:
    using Clock = std::chrono::steady_clock;
    Clock::time_point m_StartTime;
    Clock::time_point m_LastFrameTime;

    float m_UnscaledDeltaTime = 0.0f;
    float m_DeltaTime = 0.0f;
    float m_FixedDeltaTime = 1.0f / 60.0f;
    float m_FixedAccumulator = 0.0f;
    float m_TimeScale = 1.0f;
    bool m_Paused = false;
    int m_SubstepsThisFrame = 0;

    double m_ElapsedTime = 0.0;
    double m_GameTime = 0.0;
    float m_Fps = 0.0f;
    uint64_t m_FrameCount = 0;
};

} // namespace Orvex
