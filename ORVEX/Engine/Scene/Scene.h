#pragma once

#include "Engine/Core/UUID.h"
#include "Engine/Scene/Entity.h"
#include "Engine/Scene/Environment.h"

#include <glm/glm.hpp>
#include <memory>
#include <optional>
#include <string>
#include <unordered_map>
#include <vector>

namespace Orvex {

class Scene {
public:
    explicit Scene(std::string name = "UntitledScene");
    ~Scene() = default;

    Scene(const Scene&) = delete;
    Scene& operator=(const Scene&) = delete;
    Scene(Scene&&) = default;
    Scene& operator=(Scene&&) = default;

    [[nodiscard]] const std::string& GetName() const noexcept { return m_Name; }
    void SetName(const std::string& name) { m_Name = name; }

    [[nodiscard]] const EnvironmentSettings& GetEnvironment() const noexcept { return m_Environment; }
    [[nodiscard]] EnvironmentSettings& GetEnvironmentMutable() noexcept { return m_Environment; }
    void SetEnvironment(const EnvironmentSettings& env) { m_Environment = env; }
    void StepEnvironment(float deltaSeconds);

    Entity CreateEntity(const std::string& name = "Entity", UUID parentId = UUID{0});
    Entity CreateEntityWithUUID(UUID uuid, const std::string& name = "Entity", UUID parentId = UUID{0});
    void DestroyEntity(UUID id);
    Entity DuplicateEntity(UUID id);

    bool SetParent(UUID childId, UUID newParentId);
    [[nodiscard]] bool IsDescendantOf(UUID candidateDescendant, UUID ancestor) const;

    [[nodiscard]] Entity FindEntity(UUID id);
    [[nodiscard]] EntityData* FindEntityData(UUID id);
    [[nodiscard]] const EntityData* FindEntityData(UUID id) const;
    [[nodiscard]] EntityData* FindEntityByName(const std::string& name);
    [[nodiscard]] const EntityData* FindEntityByName(const std::string& name) const;

    [[nodiscard]] const std::optional<NavMeshBakeData>& GetNavMesh() const noexcept { return m_NavMesh; }
    void SetNavMesh(const NavMeshBakeData& nav) { m_NavMesh = nav; }
    void ClearNavMesh() noexcept { m_NavMesh.reset(); }

    [[nodiscard]] const std::vector<UUID>& GetRootEntities() const noexcept { return m_RootOrder; }
    [[nodiscard]] const std::unordered_map<UUID, EntityData>& GetAllEntities() const noexcept { return m_Entities; }
    [[nodiscard]] std::unordered_map<UUID, EntityData>& GetAllEntitiesMutable() noexcept { return m_Entities; }

    [[nodiscard]] glm::mat4 GetWorldTransformMatrix(UUID id) const;
    [[nodiscard]] std::optional<UUID> FindPrimaryCamera() const;

    [[nodiscard]] std::unique_ptr<Scene> Clone() const;
    void Clear();

    static std::unique_ptr<Scene> CreateDefaultScene();

private:
    void DetachFromParent(UUID childId);
    void DestroyEntityRecursive(UUID id);
    Entity DuplicateEntityRecursive(UUID sourceId, UUID targetParentId);

    std::string m_Name;
    EnvironmentSettings m_Environment;
    std::optional<NavMeshBakeData> m_NavMesh;
    std::unordered_map<UUID, EntityData> m_Entities;
    std::vector<UUID> m_RootOrder;
};

} // namespace Orvex
