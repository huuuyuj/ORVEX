#pragma once

#include "Engine/Core/UUID.h"
#include "Engine/Scene/Environment.h"
#include "Engine/Scene/Scene.h"

#include <glm/glm.hpp>
#include <array>
#include <memory>
#include <vector>

namespace Orvex {

class AssetManager;
class Framebuffer;
class GridRenderer;
class Logger;
class Shader;

struct RenderView {
    glm::mat4 View{1.0f};
    glm::mat4 Projection{1.0f};
    glm::vec3 CameraPosition{0.0f, 3.0f, 8.0f};
    glm::vec3 FocusPoint{0.0f, 0.0f, 0.0f};
    glm::vec4 ClearColor{0.08f, 0.09f, 0.12f, 1.0f};
    float NearClip = 0.1f;
    float FarClip = 500.0f;
    float ElapsedSeconds = 0.0f;
    bool UseEnvironmentSky = true;
    bool ShowGrid = true;
    UUID SelectedEntityId{0};
};

struct RenderStats {
    int TotalLights = 0;
    int ActivePointLights = 0;
    int ActiveSpotLights = 0;
    int CulledLights = 0;
    int CulledMeshes = 0;
    int ActiveLightProbes = 0;
    int ActiveDecals = 0;
    bool ShadowCacheHit = false;
    int DrawCalls = 0;
    int ShadowDrawCalls = 0;
};

class Renderer3D {
public:
    static constexpr uint32_t kShadowMapSize = 2048;
    static constexpr int kShadowCascadeCount = 4;
    static constexpr int kMaxGPULights = 256;
    static constexpr int kMaxGPUProbes = 32;

    Renderer3D(AssetManager& assetManager, Logger& logger);
    ~Renderer3D();

    Renderer3D(const Renderer3D&) = delete;
    Renderer3D& operator=(const Renderer3D&) = delete;

    void RenderScene(const Scene& scene, const RenderView& view, Framebuffer* targetFramebuffer);
    [[nodiscard]] UUID ResolveEntityAtIndex(int index) const;
    [[nodiscard]] const EnvironmentState& GetLastEnvironmentState() const noexcept { return m_LastEnvState; }
    [[nodiscard]] const RenderStats& GetLastStats() const noexcept { return m_LastStats; }
    [[nodiscard]] glm::vec3 BakeLightProbeIrradiance(const Scene& scene, const glm::vec3& samplePos) const;

private:
    void InitShadowResources();
    void ReleaseShadowResources();
    void InitLightSSBOs();
    void ReleaseLightSSBOs();
    void InitHDRPostResources(uint32_t width, uint32_t height);
    void ReleaseHDRPostResources();
    [[nodiscard]] glm::mat4 ComputeTexelSnappedLightSpace(const glm::vec3& lightTravelDir,
                                                          const glm::vec3& focusPoint,
                                                          float orthoHalfExtent,
                                                          uint32_t shadowRes) const;

    AssetManager& m_AssetManager;
    Logger& m_Logger;
    std::shared_ptr<Shader> m_LitShader;
    std::unique_ptr<Shader> m_ShadowShader;
    std::unique_ptr<Shader> m_SkyShader;
    std::unique_ptr<Shader> m_WaterShader;
    std::unique_ptr<Shader> m_PostProcessShader;
    std::unique_ptr<GridRenderer> m_GridRenderer;

    unsigned int m_ShadowFBO = 0;
    unsigned int m_ShadowCascadeArrayTex = 0;
    unsigned int m_SkyVAO = 0;

    unsigned int m_PointLightSSBO = 0;
    unsigned int m_SpotLightSSBO = 0;
    unsigned int m_LightProbeSSBO = 0;

    unsigned int m_HdrFBO = 0;
    unsigned int m_HdrColorTex = 0;
    unsigned int m_HdrDepthTex = 0;
    uint32_t m_HdrWidth = 0;
    uint32_t m_HdrHeight = 0;

    uint64_t m_LastShadowSceneHash = 0;
    int m_FramesSinceShadowRender = 0;

    std::vector<UUID> m_LastRenderedEntityOrder;
    EnvironmentState m_LastEnvState;
    RenderStats m_LastStats;
};

} // namespace Orvex
