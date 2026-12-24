#pragma once

#include "Engine/Scene/Scene.h"

#include <cstddef>
#include <cstdint>
#include <string>

namespace Orvex {

enum class SyncMessageType {
    Hello = 0,
    SceneFull,
    SceneDelta,
    SceneEntityPatch,
    PlayState,
    ScriptHotReload,
    NativeTelemetry,
    CppPing,
    AssetChanged,
    AssetRemoved,
    AssetHotReload,
    LagCompHitCheck,
    LagCompHitResult,
    Unknown
};

struct LiveSyncEnvelope {
    SyncMessageType Type = SyncMessageType::Unknown;
    std::string ClientId;
    std::string ProjectName;
    std::string SceneName;
    std::string PlayState = "edit";
    std::string SceneJson;
    std::string EntityId;
    std::string PatchJson;
    std::string ScriptFilename;
    std::string ScriptClassName;
    std::string ScriptSource;
    std::string AssetPath;
    std::string AssetAction;
    std::string AssetHash;
    int64_t TimestampMs = 0;
    bool HasScene = false;
    bool HasPatch = false;
};

class LiveSyncBridge {
public:
    [[nodiscard]] static std::string CreateHelloEnvelope(const std::string& clientId,
                                                           const std::string& projectName = "",
                                                           int64_t timestampMs = 0);

    [[nodiscard]] static std::string CreateSceneEnvelope(const std::string& clientId,
                                                           const Scene& scene,
                                                           const std::string& projectName = "",
                                                           int64_t timestampMs = 0,
                                                           bool fullSync = false);

    [[nodiscard]] static std::string CreatePlayStateEnvelope(const std::string& clientId,
                                                               const std::string& playState,
                                                               int64_t timestampMs = 0);

    [[nodiscard]] static std::string CreateAssetChangedEnvelope(const std::string& clientId,
                                                                  const std::string& assetPath,
                                                                  const std::string& action = "modified",
                                                                  const std::string& hash = "",
                                                                  int64_t timestampMs = 0);

    [[nodiscard]] static std::string CreateNativeTelemetryEnvelope(const std::string& clientId,
                                                                     float fps,
                                                                     float frameTimeMs,
                                                                     std::size_t entityCount,
                                                                     const std::string& activeScene,
                                                                     int64_t timestampMs = 0);

    [[nodiscard]] static bool ApplyEntityPatch(Scene& scene,
                                               const std::string& entityId,
                                               const std::string& patchJson);

    [[nodiscard]] static bool ParseEnvelope(const std::string& jsonText,
                                            LiveSyncEnvelope& outEnvelope,
                                            const std::string& localClientId = "");
};

} // namespace Orvex
