#pragma once

#include "Engine/Scene/Scene.h"

#include <cstdint>
#include <string>

namespace Orvex {

enum class SyncMessageType {
    Hello = 0,
    SceneFull,
    SceneDelta,
    PlayState,
    CppPing,
    Unknown
};

struct LiveSyncEnvelope {
    SyncMessageType Type = SyncMessageType::Unknown;
    std::string ClientId;
    std::string ProjectName;
    std::string SceneName;
    std::string PlayState = "edit";
    std::string SceneJson;
    int64_t TimestampMs = 0;
    bool HasScene = false;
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

    [[nodiscard]] static bool ParseEnvelope(const std::string& jsonText,
                                            LiveSyncEnvelope& outEnvelope,
                                            const std::string& localClientId = "");
};

} // namespace Orvex
