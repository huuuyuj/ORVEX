#pragma once

#include <glm/glm.hpp>
#include <array>
#include <string>

namespace Orvex {

enum class SkyMode {
    DynamicDayNight = 0,
    StudioOvercast,
    NightClear
};

enum class WeatherType {
    Clear = 0,
    Rain,
    Snow,
    Storm
};

enum class QualityPreset {
    Low = 0,
    Medium,
    High,
    Ultra,
    Custom
};

enum class ShadowQualityPreset {
    Off = 0,
    Low,
    Medium,
    High,
    Ultra,
    Custom
};

enum class ToneMappingMode {
    ACES = 0,
    AgX,
    Neutral
};

struct ShadowSettings {
    bool Enabled = true;
    ShadowQualityPreset Preset = ShadowQualityPreset::High;
    int CascadeCount = 4;                    // 1..4 Cascaded Shadow Maps
    int Resolution = 2048;                     // Per-cascade texture resolution (512..4096)
    float MaxDistance = 90.0f;                 // Max directional shadow distance
    float FadeDistance = 78.0f;                // Distance shadow fade start
    float CascadeSplitLambda = 0.72f;          // Practical log-linear CSM split factor
    float SoftnessPCSS = 0.28f;                // 0 = hard, 1 = broad PCSS penumbra
    bool CrispMode = true;                     // Tightened cascade frusta & stabilized texel snapping
    float Bias = 0.00028f;
    float NormalBias = 0.012f;
    bool ContactShadows = true;
    float ContactShadowLength = 0.35f;
    bool FrustumCulling = true;                // Cull shadows/lights outside view frustum
    bool StaticCacheEnabled = true;            // Cache static shadows when scene transforms unchanged
    int StaticCacheIntervalFrames = 8;
    bool DynamicResolutionScale = false;
};

struct PostProcessSettings {
    bool HDREnabled = true;
    ToneMappingMode ToneMapper = ToneMappingMode::AgX;
    bool BloomEnabled = true;
    float BloomIntensity = 0.24f;              // Gentle natural bloom, zero white glare
    float BloomThreshold = 1.18f;
    float BloomRadius = 0.45f;
    float BloomScatter = 0.52f;
    bool SSAOEnabled = true;
    float SSAOIntensity = 0.42f;
    float SSAORadius = 0.65f;
    bool SSAOHalfRes = true;
    bool SSREnabled = true;
    float SSRIntensity = 0.30f;
    float GIStrength = 0.46f;
    bool VolumetricHalfRes = true;
    float LightShaftsIntensity = 0.18f;
    float ColorSaturation = 1.04f;
    float ColorContrast = 1.02f;
    float ColorGamma = 2.2f;
    float ColorTemperature = 0.0f;             // -1 cool .. +1 warm
    bool DoFEnabled = false;
    float DoFFocusDistance = 12.0f;
    float DoFAperture = 0.35f;
    float VignetteIntensity = 0.14f;
    float ChromaticAberration = 0.06f;
    float FilmGrain = 0.04f;
    bool SSGIEnabled = false;
    float SSGIIntensity = 0.45f;
    bool VoxelGIEnabled = false;
    bool TaaEnabled = true;
    float TaaBlendFactor = 0.88f;
    float TaaJitterScale = 0.75f;
    bool VolumetricFogEnabled = true;
    int VolumetricFogSteps = 16;
    bool GpuOcclusionCulling = true;
    bool DynamicResolutionEnabled = false;
    float DynamicResolutionMin = 0.55f;
    float TargetFrameMs = 16.6f;
};

struct WaterSettings {
    bool Enabled = true;
    float WaterLevel = -0.35f;
    float WaveAmplitude = 0.14f;
    float WaveFrequency = 0.85f;
    float WaveSpeed = 1.15f;
    float WaterClarity = 0.72f;
    float FoamStrength = 0.48f;
    glm::vec3 ShallowColor{0.08f, 0.42f, 0.48f};
    glm::vec3 DeepColor{0.02f, 0.10f, 0.20f};
};

struct EnvironmentSettings {
    QualityPreset Quality = QualityPreset::High;
    SkyMode Mode = SkyMode::DynamicDayNight;
    bool AutoAdvanceTime = true;
    float TimeOfDayHours = 10.5f;              // [0.0, 24.0)
    float DayLengthSeconds = 120.0f;           // Real seconds per 24h cycle
    float TimeScale = 1.0f;
    float SunAzimuthDeg = 38.0f;
    float SkyboxRotationDeg = 0.0f;
    float SkyboxIntensity = 1.0f;
    std::string EnvironmentHdriPath;

    bool UseCustomAmbientColors = false;
    glm::vec3 AmbientSkyColor{0.22f, 0.42f, 0.78f};
    glm::vec3 AmbientEquatorColor{0.56f, 0.70f, 0.86f};
    glm::vec3 AmbientGroundColor{0.18f, 0.19f, 0.22f};

    bool FogEnabled = true;
    float FogDensity = 0.011f;
    float FogHeightFalloff = 0.08f;
    float VolumetricFogStrength = 0.30f;

    float AmbientIntensity = 0.95f;
    float SunIntensityMultiplier = 1.0f;
    float Exposure = 1.0f;                     // Calibrated neutral HDR exposure

    float CloudCoverage = 0.36f;
    float CloudDensity = 0.72f;
    float CloudSpeed = 1.0f;
    float CloudAltitude = 1.0f;
    glm::vec3 CloudTint{1.0f, 0.98f, 0.96f};

    WeatherType Weather = WeatherType::Clear;
    float WeatherIntensity = 0.0f;
    glm::vec3 WindDirection{1.0f, 0.0f, 0.35f};
    float WindSpeed = 2.8f;

    ShadowSettings Shadows;
    PostProcessSettings PostProcess;
    WaterSettings Water;
};

struct EnvironmentState {
    glm::vec3 SunDirection{0.4f, 0.8f, 0.4f};      // Normalized vector TOWARD the sun
    glm::vec3 LightTravelDir{-0.4f, -0.8f, -0.4f}; // Normalized vector FROM key light toward scene
    glm::vec3 SunColor{1.0f, 0.96f, 0.90f};
    float SunIntensity = 1.65f;
    float ShadowStrength = 1.0f;

    glm::vec3 SkyZenithColor{0.18f, 0.36f, 0.68f};
    glm::vec3 SkyHorizonColor{0.58f, 0.72f, 0.88f};
    glm::vec3 GroundBounceColor{0.16f, 0.17f, 0.20f};
    float AmbientIntensity = 0.55f;

    bool FogEnabled = true;
    glm::vec3 FogColor{0.58f, 0.72f, 0.88f};
    float FogDensity = 0.011f;
    float FogHeightFalloff = 0.08f;
    float VolumetricFogStrength = 0.30f;

    float StarVisibility = 0.0f;               // Permanently 0: starless clean night sky
    float CloudCoverage = 0.36f;
    float CloudDensity = 0.72f;
    float CloudSpeed = 1.0f;
    float CloudAltitude = 1.0f;
    glm::vec3 CloudTint{1.0f, 0.98f, 0.96f};
    float WeatherIntensity = 0.0f;
    WeatherType Weather = WeatherType::Clear;
    glm::vec3 WindVector{2.6f, 0.0f, 0.9f};

    float Exposure = 1.0f;
    std::string PhaseName = "Daytime";
    std::array<float, 4> CascadeSplits{10.0f, 26.0f, 52.0f, 90.0f};
};

class EnvironmentSystem {
public:
    static void Advance(EnvironmentSettings& settings, float deltaSeconds);
    static void ApplyQualityPreset(EnvironmentSettings& settings, QualityPreset preset);
    static void ApplyShadowPreset(ShadowSettings& shadows, ShadowQualityPreset preset);
    [[nodiscard]] static int GetMaxActiveLightsForPreset(QualityPreset preset);
    [[nodiscard]] static glm::vec3 KelvinToRGB(float kelvin);
    [[nodiscard]] static EnvironmentState Evaluate(const EnvironmentSettings& settings);
    [[nodiscard]] static std::array<float, 4> ComputeCascadeSplits(const ShadowSettings& shadows, float nearPlane = 0.1f);
    [[nodiscard]] static float EvaluateWaterHeight(const WaterSettings& water, float worldX, float worldZ, float timeSeconds);
    [[nodiscard]] static glm::vec3 EvaluateWaterNormal(const WaterSettings& water, float worldX, float worldZ, float timeSeconds);
};

} // namespace Orvex
