#pragma once

#include "Engine/Scene/Scene.h"

#include <filesystem>
#include <optional>
#include <string>
#include <vector>

namespace Orvex {

inline constexpr int CURRENT_SCENE_SCHEMA_VERSION = 5;
inline constexpr int CURRENT_PREFAB_SCHEMA_VERSION = 2;

struct PrefabNestedRef {
    std::string LocalEntityId;
    std::string PrefabGuid;
    std::string PrefabAssetPath;
};

struct PrefabDocument {
    int Version = CURRENT_PREFAB_SCHEMA_VERSION;
    std::string Guid;
    std::string Name;
    UUID RootEntityId{0};
    std::string BasePrefabGuid;
    std::string BasePrefabPath;
    std::vector<PrefabNestedRef> NestedPrefabs;
    std::vector<PrefabOverrideEntry> VariantOverrides;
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
