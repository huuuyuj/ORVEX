#pragma once

#include "Engine/Core/UUID.h"
#include "Engine/Scene/Environment.h"
#include "Engine/Scene/Scene.h"

#include <glm/glm.hpp>
#include <array>
#include <cstdint>
#include <memory>
#include <string>
#include <unordered_map>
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
    int OcclusionCulledMeshes = 0;
    int ActiveLightProbes = 0;
    int ActiveDecals = 0;
    bool ShadowCacheHit = false;
    int DrawCalls = 0;
    int ShadowDrawCalls = 0;
    uint64_t Triangles = 0;
    float GpuFrameMs = 0.0f;
    float RenderScale = 1.0f;
    uint32_t TaaFrameIndex = 0;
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
    void InitIBLResources();
    void ReleaseIBLResources();
    void RebuildSkyIBLCubemaps(const EnvironmentState& env, float skyboxRotRad);
    bool LoadEquirectangularHDRIBL(const std::string& hdriPath);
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
    std::unique_ptr<Shader> m_EquirectToCubemapShader;
    std::unique_ptr<Shader> m_IrradianceShader;
    std::unique_ptr<Shader> m_PrefilterShader;
    std::unique_ptr<Shader> m_BrdfLutShader;
    std::unique_ptr<Shader> m_PostProcessShader;
    std::unique_ptr<GridRenderer> m_GridRenderer;

    unsigned int m_ShadowFBO = 0;
    unsigned int m_ShadowCascadeArrayTex = 0;
    unsigned int m_SkyVAO = 0;
    unsigned int m_UnitCubeVAO = 0;
    unsigned int m_UnitCubeVBO = 0;

    unsigned int m_IblCaptureFBO = 0;
    unsigned int m_IblCaptureRBO = 0;
    unsigned int m_EnvCubemap = 0;
    unsigned int m_IrradianceCubemap = 0;
    unsigned int m_PrefilterCubemap = 0;
    unsigned int m_BrdfLutTex = 0;
    uint64_t m_LastIblSkyHash = 0;
    std::string m_LoadedIblHdriPath;

    unsigned int m_PointLightSSBO = 0;
    unsigned int m_SpotLightSSBO = 0;
    unsigned int m_LightProbeSSBO = 0;

    unsigned int m_HdrFBO = 0;
    unsigned int m_HdrColorTex = 0;
    unsigned int m_HdrDepthTex = 0;
    unsigned int m_TaaHistoryFBO = 0;
    unsigned int m_TaaHistoryTex = 0;
    bool m_TaaHistoryValid = false;
    uint32_t m_HdrWidth = 0;
    uint32_t m_HdrHeight = 0;

    std::array<unsigned int, 2> m_GpuTimerQueries{{0, 0}};
    int m_GpuTimerWriteIdx = 0;
    bool m_GpuTimerPrimed = false;
    float m_GpuFrameEmaMs = 8.0f;
    float m_CurrentRenderScale = 1.0f;
    uint32_t m_FrameCounter = 0;

    std::unordered_map<uint64_t, unsigned int> m_OcclusionQueries;
    std::unordered_map<uint64_t, bool> m_OcclusionVisibleCache;

    uint64_t m_LastShadowSceneHash = 0;
    int m_FramesSinceShadowRender = 0;

    std::vector<UUID> m_LastRenderedEntityOrder;
    EnvironmentState m_LastEnvState;
    RenderStats m_LastStats;
};

} // namespace Orvex
