#include "Engine/Core/Time.h"

#include <algorithm>

namespace Orvex {

Time::Time() {
    Reset();
}

void Time::Reset() {
    const auto now = Clock::now();
    m_StartTime = now;
    m_LastFrameTime = now;
    m_UnscaledDeltaTime = 0.0f;
    m_DeltaTime = 0.0f;
    m_FixedAccumulator = 0.0f;
    m_SubstepsThisFrame = 0;
    m_ElapsedTime = 0.0;
    m_GameTime = 0.0;
    m_Fps = 0.0f;
    m_FrameCount = 0;
}

void Time::SetFixedDeltaTime(float fixedSeconds) noexcept {
    m_FixedDeltaTime = std::clamp(fixedSeconds, 1.0f / 240.0f, 0.1f);
}

void Time::SetTimeScale(float scale) noexcept {
    m_TimeScale = std::clamp(scale, 0.0f, 10.0f);
}

void Time::Tick() {
    const auto now = Clock::now();
    const std::chrono::duration<double> rawDt = now - m_LastFrameTime;
    const std::chrono::duration<double> total = now - m_StartTime;

    m_LastFrameTime = now;
    m_FrameCount += 1;
    m_SubstepsThisFrame = 0;

    m_UnscaledDeltaTime = static_cast<float>(std::clamp(rawDt.count(), 0.0, 0.1));
    m_DeltaTime = m_Paused ? 0.0f : (m_UnscaledDeltaTime * m_TimeScale);
    m_ElapsedTime = total.count();
    m_GameTime += static_cast<double>(m_DeltaTime);
    m_FixedAccumulator = std::min(m_FixedAccumulator + m_DeltaTime, m_FixedDeltaTime * 8.0f);
    m_Fps = (rawDt.count() > 1e-6) ? static_cast<float>(1.0 / rawDt.count()) : 0.0f;
}

bool Time::ConsumeFixedStep(int maxSubsteps) {
    if (m_Paused || m_SubstepsThisFrame >= maxSubsteps) {
        return false;
    }
    if (m_FixedAccumulator + 1e-6f >= m_FixedDeltaTime) {
        m_FixedAccumulator = std::max(0.0f, m_FixedAccumulator - m_FixedDeltaTime);
        m_SubstepsThisFrame += 1;
        return true;
    }
    return false;
}

void Time::StepFixed(float deltaSeconds) {
    const float clamped = std::clamp(deltaSeconds, 0.0f, 0.25f);
    m_UnscaledDeltaTime = clamped;
    m_DeltaTime = clamped * m_TimeScale;
    m_ElapsedTime += static_cast<double>(clamped);
    m_GameTime += static_cast<double>(m_DeltaTime);
    m_FixedAccumulator = std::min(m_FixedAccumulator + m_DeltaTime, m_FixedDeltaTime * 8.0f);
    m_FrameCount += 1;
    m_SubstepsThisFrame = 0;
    m_Fps = (clamped > 1e-6f) ? (1.0f / clamped) : 0.0f;
}

float Time::InterpolationAlpha() const noexcept {
    if (m_FixedDeltaTime <= 1e-6f) return 0.0f;
    return std::clamp(m_FixedAccumulator / m_FixedDeltaTime, 0.0f, 1.0f);
}

} // namespace Orvex
