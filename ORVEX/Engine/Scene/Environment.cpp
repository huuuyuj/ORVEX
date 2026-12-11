#include "Engine/Scene/Environment.h"

#include <algorithm>
#include <cmath>
#include <numbers>

namespace Orvex {

namespace {

float SmoothStep(float edge0, float edge1, float x) {
    const float denom = std::max(1e-5f, edge1 - edge0);
    const float t = std::clamp((x - edge0) / denom, 0.0f, 1.0f);
    return t * t * (3.0f - 2.0f * t);
}

glm::vec3 LerpVec3(const glm::vec3& a, const glm::vec3& b, float t) {
    return a + (b - a) * std::clamp(t, 0.0f, 1.0f);
}

} // namespace

glm::vec3 EnvironmentSystem::KelvinToRGB(float kelvin) {
    const float temp = std::clamp(kelvin, 1500.0f, 15000.0f) / 100.0f;
    float r = 255.0f;
    float g = 255.0f;
    float b = 255.0f;

    if (temp <= 66.0f) {
        r = 255.0f;
        g = 99.4708025861f * std::log(temp) - 161.1195681661f;
        b = (temp <= 19.0f) ? 0.0f : (138.5177312231f * std::log(temp - 10.0f) - 305.0447927307f);
    } else {
        r = 329.698727446f * std::pow(temp - 60.0f, -0.1332047592f);
        g = 288.1221695283f * std::pow(temp - 60.0f, -0.0755148492f);
        b = 255.0f;
    }

    return glm::clamp(glm::vec3(r / 255.0f, g / 255.0f, b / 255.0f), 0.0f, 1.0f);
}

int EnvironmentSystem::GetMaxActiveLightsForPreset(QualityPreset preset) {
    switch (preset) {
        case QualityPreset::Low: return 16;
        case QualityPreset::Medium: return 48;
        case QualityPreset::High: return 128;
        case QualityPreset::Ultra: return 256;
        case QualityPreset::Custom: return 128;
    }
    return 128;
}

void EnvironmentSystem::ApplyShadowPreset(ShadowSettings& shadows, ShadowQualityPreset preset) {
    shadows.Preset = preset;
    if (preset == ShadowQualityPreset::Custom) return;
    switch (preset) {
        case ShadowQualityPreset::Off:
            shadows.Enabled = false;
            shadows.ContactShadows = false;
            break;
        case ShadowQualityPreset::Low:
            shadows.Enabled = true;
            shadows.CascadeCount = 1;
            shadows.Resolution = 512;
            shadows.MaxDistance = 40.0f;
            shadows.FadeDistance = 32.0f;
            shadows.SoftnessPCSS = 0.15f;
            shadows.ContactShadows = false;
            shadows.StaticCacheIntervalFrames = 24;
            break;
        case ShadowQualityPreset::Medium:
            shadows.Enabled = true;
            shadows.CascadeCount = 2;
            shadows.Resolution = 1024;
            shadows.MaxDistance = 65.0f;
            shadows.FadeDistance = 54.0f;
            shadows.SoftnessPCSS = 0.42f;
            shadows.ContactShadows = true;
            shadows.StaticCacheIntervalFrames = 12;
            break;
        case ShadowQualityPreset::High:
            shadows.Enabled = true;
            shadows.CascadeCount = 4;
            shadows.Resolution = 2048;
            shadows.MaxDistance = 90.0f;
            shadows.FadeDistance = 78.0f;
            shadows.SoftnessPCSS = shadows.CrispMode ? 0.28f : 0.62f;
            shadows.Bias = shadows.CrispMode ? 0.00028f : 0.00045f;
            shadows.NormalBias = shadows.CrispMode ? 0.012f : 0.024f;
            shadows.ContactShadows = true;
            shadows.StaticCacheIntervalFrames = 8;
            shadows.DynamicResolutionScale = false;
            break;
        case ShadowQualityPreset::Ultra:
            shadows.Enabled = true;
            shadows.CascadeCount = 4;
            shadows.Resolution = 4096;
            shadows.MaxDistance = 140.0f;
            shadows.FadeDistance = 125.0f;
            shadows.SoftnessPCSS = shadows.CrispMode ? 0.22f : 0.45f;
            shadows.Bias = shadows.CrispMode ? 0.00022f : 0.00035f;
            shadows.NormalBias = shadows.CrispMode ? 0.010f : 0.018f;
            shadows.ContactShadows = true;
            shadows.StaticCacheIntervalFrames = 4;
            shadows.DynamicResolutionScale = false;
            break;
        case ShadowQualityPreset::Custom:
            break;
    }
}

void EnvironmentSystem::ApplyQualityPreset(EnvironmentSettings& settings, QualityPreset preset) {
    settings.Quality = preset;
    if (preset == QualityPreset::Custom) return;

    switch (preset) {
        case QualityPreset::Low:
            ApplyShadowPreset(settings.Shadows, ShadowQualityPreset::Low);
            settings.PostProcess.BloomEnabled = false;
            settings.PostProcess.BloomIntensity = 0.0f;
            settings.PostProcess.SSAOEnabled = false;
            settings.PostProcess.SSAOIntensity = 0.0f;
            settings.PostProcess.SSAOHalfRes = true;
            settings.PostProcess.SSREnabled = false;
            settings.PostProcess.SSRIntensity = 0.0f;
            settings.PostProcess.GIStrength = 0.18f;
            settings.PostProcess.VolumetricHalfRes = true;
            settings.PostProcess.VolumetricFogEnabled = false;
            settings.PostProcess.VolumetricFogSteps = 8;
            settings.PostProcess.TaaEnabled = false;
            settings.PostProcess.GpuOcclusionCulling = true;
            settings.PostProcess.DynamicResolutionEnabled = true;
            settings.PostProcess.LightShaftsIntensity = 0.0f;
            settings.VolumetricFogStrength = 0.0f;
            break;
        case QualityPreset::Medium:
            ApplyShadowPreset(settings.Shadows, ShadowQualityPreset::Medium);
            settings.PostProcess.BloomEnabled = true;
            settings.PostProcess.BloomIntensity = 0.18f;
            settings.PostProcess.SSAOEnabled = true;
            settings.PostProcess.SSAOIntensity = 0.28f;
            settings.PostProcess.SSAOHalfRes = true;
            settings.PostProcess.SSREnabled = true;
            settings.PostProcess.SSRIntensity = 0.15f;
            settings.PostProcess.GIStrength = 0.35f;
            settings.PostProcess.VolumetricHalfRes = true;
            settings.PostProcess.VolumetricFogEnabled = true;
            settings.PostProcess.VolumetricFogSteps = 12;
            settings.PostProcess.TaaEnabled = true;
            settings.PostProcess.GpuOcclusionCulling = true;
            settings.PostProcess.DynamicResolutionEnabled = false;
            settings.PostProcess.LightShaftsIntensity = 0.12f;
            settings.VolumetricFogStrength = 0.20f;
            break;
        case QualityPreset::High:
            ApplyShadowPreset(settings.Shadows, ShadowQualityPreset::High);
            settings.PostProcess.BloomEnabled = true;
            settings.PostProcess.BloomIntensity = 0.24f;
            settings.PostProcess.SSAOEnabled = true;
            settings.PostProcess.SSAOIntensity = 0.42f;
            settings.PostProcess.SSAOHalfRes = true;
            settings.PostProcess.SSREnabled = true;
            settings.PostProcess.SSRIntensity = 0.30f;
            settings.PostProcess.GIStrength = 0.46f;
            settings.PostProcess.VolumetricHalfRes = true;
            settings.PostProcess.VolumetricFogEnabled = true;
            settings.PostProcess.VolumetricFogSteps = 16;
            settings.PostProcess.TaaEnabled = true;
            settings.PostProcess.GpuOcclusionCulling = true;
            settings.PostProcess.DynamicResolutionEnabled = false;
            settings.PostProcess.LightShaftsIntensity = 0.18f;
            settings.VolumetricFogStrength = 0.30f;
            break;
        case QualityPreset::Ultra:
            ApplyShadowPreset(settings.Shadows, ShadowQualityPreset::Ultra);
            settings.PostProcess.BloomEnabled = true;
            settings.PostProcess.BloomIntensity = 0.30f;
            settings.PostProcess.SSAOEnabled = true;
            settings.PostProcess.SSAOIntensity = 0.58f;
            settings.PostProcess.SSAOHalfRes = false;
            settings.PostProcess.SSREnabled = true;
            settings.PostProcess.SSRIntensity = 0.50f;
            settings.PostProcess.GIStrength = 0.68f;
            settings.PostProcess.VolumetricHalfRes = false;
            settings.PostProcess.VolumetricFogEnabled = true;
            settings.PostProcess.VolumetricFogSteps = 24;
            settings.PostProcess.TaaEnabled = true;
            settings.PostProcess.GpuOcclusionCulling = true;
            settings.PostProcess.DynamicResolutionEnabled = false;
            settings.PostProcess.LightShaftsIntensity = 0.28f;
            settings.VolumetricFogStrength = 0.48f;
            break;
        case QualityPreset::Custom:
            break;
    }
}

void EnvironmentSystem::Advance(EnvironmentSettings& settings, float deltaSeconds) {
    if (!settings.AutoAdvanceTime || deltaSeconds <= 0.0f || settings.DayLengthSeconds <= 0.01f) {
        return;
    }
    const float hoursPerSecond = (24.0f / settings.DayLengthSeconds) * std::max(0.0f, settings.TimeScale);
    settings.TimeOfDayHours = std::fmod(settings.TimeOfDayHours + hoursPerSecond * deltaSeconds, 24.0f);
    if (settings.TimeOfDayHours < 0.0f) {
        settings.TimeOfDayHours += 24.0f;
    }
}

std::array<float, 4> EnvironmentSystem::ComputeCascadeSplits(const ShadowSettings& shadows, float nearPlane) {
    std::array<float, 4> splits{10.0f, 26.0f, 52.0f, 90.0f};
    const int count = std::clamp(shadows.CascadeCount, 1, 4);
    const float nearDist = std::max(0.05f, nearPlane);
    const float farDist = std::max(nearDist + 5.0f, shadows.MaxDistance);
    const float lambda = std::clamp(shadows.CascadeSplitLambda, 0.0f, 1.0f);

    for (int i = 0; i < 4; ++i) {
        const float p = static_cast<float>(std::min(i + 1, count)) / static_cast<float>(count);
        const float logSplit = nearDist * std::pow(farDist / nearDist, p);
        const float uniformSplit = nearDist + (farDist - nearDist) * p;
        splits[static_cast<std::size_t>(i)] = lambda * logSplit + (1.0f - lambda) * uniformSplit;
    }
    return splits;
}

float EnvironmentSystem::EvaluateWaterHeight(const WaterSettings& water, float worldX, float worldZ, float timeSeconds) {
    if (!water.Enabled || water.WaveAmplitude <= 1e-5f) {
        return water.WaterLevel;
    }
    const float amp = water.WaveAmplitude;
    const float freq = std::max(0.05f, water.WaveFrequency);
    const float spd = water.WaveSpeed;

    const float w1 = std::sin((worldX * 0.9f + worldZ * 0.45f) * freq + timeSeconds * spd * 1.4f);
    const float w2 = std::cos((worldX * -0.55f + worldZ * 1.15f) * freq * 1.35f + timeSeconds * spd * 1.85f);
    const float w3 = std::sin((worldX * 0.35f - worldZ * 0.8f) * freq * 2.1f - timeSeconds * spd * 2.4f);
    return water.WaterLevel + amp * (0.52f * w1 + 0.33f * w2 + 0.15f * w3);
}

glm::vec3 EnvironmentSystem::EvaluateWaterNormal(const WaterSettings& water, float worldX, float worldZ, float timeSeconds) {
    constexpr float kEps = 0.08f;
    const float hL = EvaluateWaterHeight(water, worldX - kEps, worldZ, timeSeconds);
    const float hR = EvaluateWaterHeight(water, worldX + kEps, worldZ, timeSeconds);
    const float hD = EvaluateWaterHeight(water, worldX, worldZ - kEps, timeSeconds);
    const float hU = EvaluateWaterHeight(water, worldX, worldZ + kEps, timeSeconds);
    return glm::normalize(glm::vec3(hL - hR, 2.0f * kEps, hD - hU));
}

EnvironmentState EnvironmentSystem::Evaluate(const EnvironmentSettings& settings) {
    EnvironmentState out;
    out.FogEnabled = settings.FogEnabled;
    out.FogDensity = std::clamp(settings.FogDensity, 0.0f, 0.25f);
    out.FogHeightFalloff = std::clamp(settings.FogHeightFalloff, 0.005f, 1.0f);
    out.VolumetricFogStrength = std::clamp(settings.VolumetricFogStrength, 0.0f, 1.5f);
    out.Exposure = std::clamp(settings.Exposure, 0.2f, 4.0f);
    out.Weather = settings.Weather;
    out.WeatherIntensity = std::clamp(settings.WeatherIntensity, 0.0f, 1.0f);
    out.CloudCoverage = std::clamp(settings.CloudCoverage + (settings.Weather != WeatherType::Clear ? 0.35f * out.WeatherIntensity : 0.0f), 0.0f, 1.0f);
    out.CloudDensity = std::clamp(settings.CloudDensity, 0.0f, 2.0f);
    out.CloudSpeed = std::clamp(settings.CloudSpeed, 0.0f, 5.0f);
    out.CloudAltitude = std::clamp(settings.CloudAltitude, 0.25f, 3.0f);
    out.CloudTint = glm::clamp(settings.CloudTint, glm::vec3(0.05f), glm::vec3(2.0f));

    const glm::vec3 rawWind = glm::length(settings.WindDirection) > 1e-4f
        ? glm::normalize(settings.WindDirection)
        : glm::vec3(1.0f, 0.0f, 0.0f);
    out.WindVector = rawWind * std::max(0.0f, settings.WindSpeed);

    float hour = std::fmod(settings.TimeOfDayHours, 24.0f);
    if (hour < 0.0f) hour += 24.0f;

    if (settings.Mode == SkyMode::StudioOvercast) {
        hour = 11.5f;
    } else if (settings.Mode == SkyMode::NightClear) {
        hour = 23.0f;
    }

    constexpr float kPi = std::numbers::pi_v<float>;
    const float dayAngle = ((hour - 6.0f) / 24.0f) * 2.0f * kPi;
    const float sunSin = std::sin(dayAngle);
    const float sunCos = std::cos(dayAngle);
    const float azimuthRad = glm::radians(settings.SunAzimuthDeg + settings.SkyboxRotationDeg);

    glm::vec3 sunDir{
        sunCos * std::cos(azimuthRad),
        sunSin,
        sunCos * std::sin(azimuthRad)
    };
    if (glm::length(sunDir) < 1e-4f) {
        sunDir = glm::vec3(0.0f, 1.0f, 0.0f);
    } else {
        sunDir = glm::normalize(sunDir);
    }

    const float dayWeight = SmoothStep(-0.12f, 0.14f, sunSin);
    const float nightWeight = 1.0f - dayWeight;

    glm::vec3 moonDir = glm::normalize(glm::vec3(-sunDir.x, std::max(0.22f, -sunDir.y), -sunDir.z));
    glm::vec3 activeCasterDir = (sunSin >= -0.05f)
        ? glm::normalize(glm::vec3(sunDir.x, std::max(0.08f, sunDir.y), sunDir.z))
        : moonDir;

    out.SunDirection = sunDir;
    out.LightTravelDir = -activeCasterDir;

    const float horizonBand = std::exp(-std::pow(sunSin / 0.22f, 2.0f));
    const float noonFactor = SmoothStep(0.15f, 0.85f, sunSin);

    const glm::vec3 nightZenith{0.015f, 0.025f, 0.065f};
    const glm::vec3 twilightZenith{0.10f, 0.14f, 0.30f};
    const glm::vec3 dayZenith{0.14f, 0.34f, 0.72f};

    const glm::vec3 nightHorizon{0.035f, 0.05f, 0.10f};
    const glm::vec3 twilightHorizon{0.82f, 0.38f, 0.18f};
    const glm::vec3 dayHorizon{0.55f, 0.72f, 0.88f};

    glm::vec3 zenith = LerpVec3(nightZenith, dayZenith, dayWeight);
    zenith = LerpVec3(zenith, twilightZenith, horizonBand * 0.75f);

    glm::vec3 horizon = LerpVec3(nightHorizon, dayHorizon, dayWeight);
    horizon = LerpVec3(horizon, twilightHorizon, horizonBand * 0.85f);

    if (settings.Mode == SkyMode::StudioOvercast) {
        zenith = glm::vec3(0.16f, 0.20f, 0.27f);
        horizon = glm::vec3(0.32f, 0.36f, 0.43f);
    }

    if (settings.Weather == WeatherType::Storm || settings.Weather == WeatherType::Rain) {
        const float stormBlend = out.WeatherIntensity * (settings.Weather == WeatherType::Storm ? 0.75f : 0.45f);
        zenith = LerpVec3(zenith, glm::vec3(0.08f, 0.11f, 0.16f), stormBlend);
        horizon = LerpVec3(horizon, glm::vec3(0.20f, 0.24f, 0.30f), stormBlend);
        out.FogDensity = std::min(0.25f, out.FogDensity + stormBlend * 0.018f);
    }

    if (settings.UseCustomAmbientColors) {
        zenith = LerpVec3(zenith, settings.AmbientSkyColor, 0.75f);
        horizon = LerpVec3(horizon, settings.AmbientEquatorColor, 0.75f);
    }
    const float skyScale = std::clamp(settings.SkyboxIntensity, 0.1f, 3.0f);
    zenith *= skyScale;
    horizon *= skyScale;

    const glm::vec3 nightGround{0.025f, 0.03f, 0.045f};
    const glm::vec3 dayGround{0.16f, 0.17f, 0.19f};
    out.SkyZenithColor = zenith;
    out.SkyHorizonColor = horizon;
    out.GroundBounceColor = settings.UseCustomAmbientColors
        ? settings.AmbientGroundColor
        : LerpVec3(nightGround, dayGround, dayWeight);
    out.FogColor = horizon;

    const glm::vec3 twilightSunColor{1.0f, 0.50f, 0.22f};
    const glm::vec3 noonSunColor{1.0f, 0.96f, 0.90f};
    const glm::vec3 moonColor{0.46f, 0.62f, 0.92f};

    const glm::vec3 daySunColor = LerpVec3(twilightSunColor, noonSunColor, SmoothStep(0.0f, 0.45f, std::max(0.0f, sunSin)));
    out.SunColor = LerpVec3(moonColor, daySunColor, dayWeight);

    const float weatherAtten = (settings.Weather == WeatherType::Storm)
        ? (1.0f - 0.55f * out.WeatherIntensity)
        : (settings.Weather == WeatherType::Rain ? 1.0f - 0.35f * out.WeatherIntensity : 1.0f);

    const float daySunIntensity = (0.4f + 1.55f * SmoothStep(-0.02f, 0.55f, sunSin)) * settings.SunIntensityMultiplier * weatherAtten;
    const float moonIntensity = 0.28f * settings.SunIntensityMultiplier * weatherAtten;
    out.SunIntensity = (daySunIntensity * dayWeight) + (moonIntensity * nightWeight);

    const float horizonCrossFade = SmoothStep(0.0f, 0.14f, std::abs(sunSin + 0.02f));
    out.ShadowStrength = settings.Shadows.Enabled
        ? std::clamp(horizonCrossFade * (dayWeight * 0.95f + nightWeight * 0.38f) * weatherAtten, 0.15f, 1.0f)
        : 0.0f;

    out.AmbientIntensity = std::clamp((0.24f + 0.52f * dayWeight + 0.14f * noonFactor) * settings.AmbientIntensity, 0.08f, 2.5f);
    out.StarVisibility = 0.0f; // Permanently disabled: clean atmospheric night sky

    if (hour >= 5.0f && hour < 7.5f) out.PhaseName = "Sunrise";
    else if (hour >= 7.5f && hour < 16.5f) out.PhaseName = "Daytime";
    else if (hour >= 16.5f && hour < 19.5f) out.PhaseName = "Sunset";
    else out.PhaseName = "Nighttime";

    out.CascadeSplits = ComputeCascadeSplits(settings.Shadows);
    return out;
}

} // namespace Orvex
