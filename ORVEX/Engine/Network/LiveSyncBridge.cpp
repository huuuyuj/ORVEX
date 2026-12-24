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
    if (s == "scene:entityPatch") return SyncMessageType::SceneEntityPatch;
    if (s == "play:state") return SyncMessageType::PlayState;
    if (s == "script:hotReload") return SyncMessageType::ScriptHotReload;
    if (s == "native:telemetry") return SyncMessageType::NativeTelemetry;
    if (s == "cpp:ping") return SyncMessageType::CppPing;
    if (s == "asset:changed") return SyncMessageType::AssetChanged;
    if (s == "asset:removed") return SyncMessageType::AssetRemoved;
    if (s == "AssetHotReload") return SyncMessageType::AssetHotReload;
    if (s == "net:lagCompHit") return SyncMessageType::LagCompHitCheck;
    if (s == "net:lagCompHitResult") return SyncMessageType::LagCompHitResult;
    return SyncMessageType::Unknown;
}

} // namespace

std::string LiveSyncBridge::CreateHelloEnvelope(const std::string& clientId,
                                                const std::string& projectName,
                                                int64_t timestampMs) {
    json msg{
        {"type", "sync:hello"},
        {"clientId", clientId},
        {"clientKind", "native-cpp"},
        {"displayName", "OrvexRuntime C++20"},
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

std::string LiveSyncBridge::CreateAssetChangedEnvelope(const std::string& clientId,
                                                       const std::string& assetPath,
                                                       const std::string& action,
                                                       const std::string& hash,
                                                       int64_t timestampMs) {
    json msg{
        {"type", action == "removed" ? "asset:removed" : "asset:changed"},
        {"clientId", clientId},
        {"relativePath", assetPath},
        {"action", action},
        {"hash", hash},
        {"timestamp", timestampMs}
    };
    return msg.dump();
}

std::string LiveSyncBridge::CreateNativeTelemetryEnvelope(const std::string& clientId,
                                                          float fps,
                                                          float frameTimeMs,
                                                          std::size_t entityCount,
                                                          const std::string& activeScene,
                                                          int64_t timestampMs) {
    json msg{
        {"type", "native:telemetry"},
        {"clientId", clientId},
        {"clientKind", "native-cpp"},
        {"sceneName", activeScene},
        {"telemetry", {
            {"fps", fps},
            {"frameTimeMs", frameTimeMs},
            {"entityCount", entityCount}
        }},
        {"timestamp", timestampMs}
    };
    return msg.dump();
}

bool LiveSyncBridge::ApplyEntityPatch(Scene& scene,
                                      const std::string& entityId,
                                      const std::string& patchJson) {
    const UUID targetId = UUID::FromString(entityId);
    if (!targetId.IsValid()) return false;
    EntityData* data = scene.FindEntityData(targetId);
    if (!data) return false;

    json patch;
    try {
        patch = json::parse(patchJson);
    } catch (...) {
        return false;
    }
    if (!patch.is_object()) return false;

    if (patch.contains("name") && patch["name"].is_string()) {
        data->Name = patch["name"].get<std::string>();
    }
    if (patch.contains("tag") && patch["tag"].is_string()) {
        data->Tag = patch["tag"].get<std::string>();
    }
    if (patch.contains("active") && patch["active"].is_boolean()) {
        data->Active = patch["active"].get<bool>();
    }
    if (patch.contains("transform") && patch["transform"].is_object()) {
        const auto& tr = patch["transform"];
        if (tr.contains("position") && tr["position"].is_array() && tr["position"].size() >= 3) {
            data->Transform.Position = {
                tr["position"][0].get<float>(),
                tr["position"][1].get<float>(),
                tr["position"][2].get<float>()
            };
        }
        if (tr.contains("rotation") && tr["rotation"].is_array() && tr["rotation"].size() >= 3) {
            data->Transform.RotationEulerDeg = {
                tr["rotation"][0].get<float>(),
                tr["rotation"][1].get<float>(),
                tr["rotation"][2].get<float>()
            };
        }
        if (tr.contains("scale") && tr["scale"].is_array() && tr["scale"].size() >= 3) {
            data->Transform.Scale = {
                tr["scale"][0].get<float>(),
                tr["scale"][1].get<float>(),
                tr["scale"][2].get<float>()
            };
        }
    }
    if (patch.contains("meshRenderer") && patch["meshRenderer"].is_object() && data->MeshRenderer) {
        const auto& mr = patch["meshRenderer"];
        if (mr.contains("roughness") && mr["roughness"].is_number()) data->MeshRenderer->Roughness = mr["roughness"].get<float>();
        if (mr.contains("metallic") && mr["metallic"].is_number()) data->MeshRenderer->Metallic = mr["metallic"].get<float>();
        if (mr.contains("enabled") && mr["enabled"].is_boolean()) data->MeshRenderer->Enabled = mr["enabled"].get<bool>();
    }
    if (patch.contains("volumetricFog") && patch["volumetricFog"].is_object()) {
        if (!data->VolumetricFog) data->VolumetricFog = VolumetricFogComponent{};
        const auto& vf = patch["volumetricFog"];
        if (vf.contains("enabled") && vf["enabled"].is_boolean()) data->VolumetricFog->Enabled = vf["enabled"].get<bool>();
        if (vf.contains("density") && vf["density"].is_number()) data->VolumetricFog->Density = vf["density"].get<float>();
    }
    return true;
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
    outEnvelope.EntityId = root.value("entityId", "");
    outEnvelope.ScriptFilename = root.value("filename", "");
    outEnvelope.ScriptClassName = root.value("className", "");
    outEnvelope.ScriptSource = root.value("content", "");
    outEnvelope.AssetPath = root.value("relativePath", root.value("path", ""));
    outEnvelope.AssetAction = root.value("action", "modified");
    outEnvelope.AssetHash = root.value("hash", "");
    outEnvelope.TimestampMs = root.value("timestamp", int64_t{0});

    if (root.contains("scene") && root["scene"].is_object()) {
        outEnvelope.HasScene = true;
        outEnvelope.SceneJson = root["scene"].dump();
    }
    if (root.contains("patch") && root["patch"].is_object()) {
        outEnvelope.HasPatch = true;
        outEnvelope.PatchJson = root["patch"].dump();
    }
    return outEnvelope.Type != SyncMessageType::Unknown;
}

} // namespace Orvex
