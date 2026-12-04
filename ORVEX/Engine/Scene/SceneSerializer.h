#pragma once

#include "Engine/Scene/Scene.h"

#include <filesystem>
#include <optional>
#include <string>
#include <vector>

namespace Orvex {

struct PrefabDocument {
    int Version = 1;
    std::string Name;
    UUID RootEntityId{0};
    std::vector<EntityData> Entities;
    std::string CreatedAt;
};

class SceneSerializer {
public:
    static std::string SerializeToString(const Scene& scene);
    static bool DeserializeFromString(const std::string& jsonText, Scene& outScene);

    static std::string SerializePrefabToString(const Scene& scene, UUID rootEntityId, const std::string& prefabName = "");
    static bool DeserializePrefabFromString(const std::string& jsonText, PrefabDocument& outPrefab);
    static UUID InstantiatePrefabIntoScene(Scene& scene,
                                           const PrefabDocument& prefab,
                                           const std::string& prefabAssetPath,
                                           const std::optional<glm::vec3>& worldPos = std::nullopt,
                                           UUID parentId = UUID{0});

    static bool SaveToFile(const Scene& scene, const std::filesystem::path& filepath);
    static bool LoadFromFile(Scene& outScene, const std::filesystem::path& filepath);
};

} // namespace Orvex
