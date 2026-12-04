#include "Engine/Network/LiveSyncBridge.h"
#include "Engine/Scene/SceneSerializer.h"

#include <nlohmann/json.hpp>

namespace Orvex {

using json = nlohmann::json;

namespace {

SyncMessageType StringToSyncType(const std::string& s) {
    if (s == "sync:hello") return SyncMessageType::Hello;
    if (s == "scene:full") return SyncMessageType::SceneFull;
    if (s == "scene:delta") return SyncMessageType::SceneDelta;
    if (s == "play:state") return SyncMessageType::PlayState;
    if (s == "cpp:ping") return SyncMessageType::CppPing;
    return SyncMessageType::Unknown;
}

} // namespace

std::string LiveSyncBridge::CreateHelloEnvelope(const std::string& clientId,
                                                const std::string& projectName,
                                                int64_t timestampMs) {
    json msg{
        {"type", "sync:hello"},
        {"clientId", clientId},
        {"timestamp", timestampMs}
    };
    if (!projectName.empty()) msg["projectName"] = projectName;
    return msg.dump();
}

std::string LiveSyncBridge::CreateSceneEnvelope(const std::string& clientId,
                                                const Scene& scene,
                                                const std::string& projectName,
                                                int64_t timestampMs,
                                                bool fullSync) {
    json msg{
        {"type", fullSync ? "scene:full" : "scene:delta"},
        {"clientId", clientId},
        {"sceneName", scene.GetName()},
        {"timestamp", timestampMs}
    };
    if (!projectName.empty()) msg["projectName"] = projectName;
    try {
        msg["scene"] = json::parse(SceneSerializer::SerializeToString(scene));
    } catch (...) {
        msg["scene"] = json::object();
    }
    return msg.dump();
}

std::string LiveSyncBridge::CreatePlayStateEnvelope(const std::string& clientId,
                                                    const std::string& playState,
                                                    int64_t timestampMs) {
    json msg{
        {"type", "play:state"},
        {"clientId", clientId},
        {"playState", playState},
        {"timestamp", timestampMs}
    };
    return msg.dump();
}

bool LiveSyncBridge::ParseEnvelope(const std::string& jsonText,
                                   LiveSyncEnvelope& outEnvelope,
                                   const std::string& localClientId) {
    json root;
    try {
        root = json::parse(jsonText);
    } catch (...) {
        return false;
    }
    if (!root.is_object() || !root.contains("type") || !root["type"].is_string()) {
        return false;
    }

    const std::string clientId = root.value("clientId", "");
    if (!localClientId.empty() && clientId == localClientId) {
        return false; // Origin / echo guard
    }

    outEnvelope = LiveSyncEnvelope{};
    outEnvelope.Type = StringToSyncType(root.value("type", ""));
    outEnvelope.ClientId = clientId;
    outEnvelope.ProjectName = root.value("projectName", "");
    outEnvelope.SceneName = root.value("sceneName", "");
    outEnvelope.PlayState = root.value("playState", "edit");
    outEnvelope.TimestampMs = root.value("timestamp", int64_t{0});

    if (root.contains("scene") && root["scene"].is_object()) {
        outEnvelope.HasScene = true;
        outEnvelope.SceneJson = root["scene"].dump();
    }
    return outEnvelope.Type != SyncMessageType::Unknown;
}

} // namespace Orvex
