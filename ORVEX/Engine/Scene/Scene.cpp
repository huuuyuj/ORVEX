#include "Engine/Scene/Scene.h"

#include <algorithm>

namespace Orvex {

Scene::Scene(std::string name)
    : m_Name(std::move(name)) {
}

Entity Scene::CreateEntity(const std::string& name, UUID parentId) {
    return CreateEntityWithUUID(UUID{}, name, parentId);
}

Entity Scene::CreateEntityWithUUID(UUID uuid, const std::string& name, UUID parentId) {
    EntityData data;
    data.Id = uuid.IsValid() ? uuid : UUID{};
    data.Name = name.empty() ? "Entity" : name;

    if (parentId.IsValid() && m_Entities.contains(parentId)) {
        data.ParentId = parentId;
        m_Entities[parentId].Children.push_back(data.Id);
    } else {
        m_RootOrder.push_back(data.Id);
    }

    const UUID createdId = data.Id;
    m_Entities.emplace(createdId, std::move(data));
    return Entity(createdId, this);
}

void Scene::DetachFromParent(UUID childId) {
    EntityData* child = FindEntityData(childId);
    if (!child) return;

    if (child->ParentId.IsValid()) {
        if (EntityData* oldParent = FindEntityData(child->ParentId)) {
            auto& children = oldParent->Children;
            children.erase(std::remove(children.begin(), children.end(), childId), children.end());
        }
        child->ParentId = UUID{0};
    } else {
        m_RootOrder.erase(std::remove(m_RootOrder.begin(), m_RootOrder.end(), childId), m_RootOrder.end());
    }
}

void Scene::DestroyEntity(UUID id) {
    if (!m_Entities.contains(id)) return;
    DetachFromParent(id);
    DestroyEntityRecursive(id);
}

void Scene::DestroyEntityRecursive(UUID id) {
    auto it = m_Entities.find(id);
    if (it == m_Entities.end()) return;

    const std::vector<UUID> childrenCopy = it->second.Children;
    for (UUID childId : childrenCopy) {
        DestroyEntityRecursive(childId);
    }
    m_Entities.erase(id);
}

Entity Scene::DuplicateEntity(UUID id) {
    const EntityData* src = FindEntityData(id);
    if (!src) return Entity{};
    return DuplicateEntityRecursive(id, src->ParentId);
}

Entity Scene::DuplicateEntityRecursive(UUID sourceId, UUID targetParentId) {
    const EntityData* src = FindEntityData(sourceId);
    if (!src) return Entity{};

    EntityData copy = *src;
    copy.Id = UUID{};
    copy.Name = src->Name + " (Copy)";
    copy.ParentId = UUID{0};
    copy.Children.clear();

    const UUID newId = copy.Id;
    m_Entities.emplace(newId, std::move(copy));

    if (targetParentId.IsValid() && m_Entities.contains(targetParentId)) {
        m_Entities[newId].ParentId = targetParentId;
        m_Entities[targetParentId].Children.push_back(newId);
    } else {
        m_RootOrder.push_back(newId);
    }

    const std::vector<UUID> sourceChildren = src->Children;
    for (UUID childId : sourceChildren) {
        DuplicateEntityRecursive(childId, newId);
    }

    return Entity(newId, this);
}

bool Scene::IsDescendantOf(UUID candidateDescendant, UUID ancestor) const {
    if (!candidateDescendant.IsValid() || !ancestor.IsValid()) return false;
    UUID cursor = candidateDescendant;
    while (cursor.IsValid()) {
        if (cursor == ancestor) return true;
        const EntityData* data = FindEntityData(cursor);
        if (!data) break;
        cursor = data->ParentId;
    }
    return false;
}

bool Scene::SetParent(UUID childId, UUID newParentId) {
    if (childId == newParentId) return false;
    EntityData* child = FindEntityData(childId);
    if (!child) return false;

    if (newParentId.IsValid()) {
        if (!m_Entities.contains(newParentId)) return false;
        if (IsDescendantOf(newParentId, childId)) return false;
    }

    DetachFromParent(childId);

    if (newParentId.IsValid()) {
        child->ParentId = newParentId;
        m_Entities[newParentId].Children.push_back(childId);
    } else {
        child->ParentId = UUID{0};
        m_RootOrder.push_back(childId);
    }
    return true;
}

Entity Scene::FindEntity(UUID id) {
    return m_Entities.contains(id) ? Entity(id, this) : Entity{};
}

EntityData* Scene::FindEntityData(UUID id) {
    auto it = m_Entities.find(id);
    return it != m_Entities.end() ? &it->second : nullptr;
}

const EntityData* Scene::FindEntityData(UUID id) const {
    auto it = m_Entities.find(id);
    return it != m_Entities.end() ? &it->second : nullptr;
}

EntityData* Scene::FindEntityByName(const std::string& name) {
    for (auto& [id, ent] : m_Entities) {
        if (ent.Name == name) return &ent;
    }
    return nullptr;
}

const EntityData* Scene::FindEntityByName(const std::string& name) const {
    for (const auto& [id, ent] : m_Entities) {
        if (ent.Name == name) return &ent;
    }
    return nullptr;
}

void Scene::StepEnvironment(float deltaSeconds) {
    EnvironmentSystem::Advance(m_Environment, deltaSeconds);
}

glm::mat4 Scene::GetWorldTransformMatrix(UUID id) const {
    glm::mat4 world(1.0f);
    UUID cursor = id;
    int depth = 0;
    constexpr int kMaxHierarchyDepth = 128;

    while (cursor.IsValid() && depth < kMaxHierarchyDepth) {
        const EntityData* data = FindEntityData(cursor);
        if (!data) break;
        world = data->Transform.LocalMatrix() * world;
        cursor = data->ParentId;
        ++depth;
    }
    return world;
}

std::optional<UUID> Scene::FindPrimaryCamera() const {
    for (const auto& [id, entity] : m_Entities) {
        if (entity.Active && entity.Camera.has_value() && entity.Camera->Enabled && entity.Camera->Primary) {
            return id;
        }
    }
    for (const auto& [id, entity] : m_Entities) {
        if (entity.Active && entity.Camera.has_value() && entity.Camera->Enabled) {
            return id;
        }
    }
    return std::nullopt;
}

std::unique_ptr<Scene> Scene::Clone() const {
    auto cloned = std::make_unique<Scene>(m_Name);
    cloned->m_Environment = m_Environment;
    cloned->m_NavMesh = m_NavMesh;
    cloned->m_Entities = m_Entities;
    cloned->m_RootOrder = m_RootOrder;
    return cloned;
}

void Scene::Clear() {
    m_Entities.clear();
    m_RootOrder.clear();
    m_Environment = EnvironmentSettings{};
    m_NavMesh.reset();
}

std::unique_ptr<Scene> Scene::CreateDefaultScene() {
    auto scene = std::make_unique<Scene>("MainScene");

    Entity camera = scene->CreateEntity("Main Camera");
    camera.Transform().Position = {0.0f, 3.2f, 8.5f};
    camera.Transform().RotationEulerDeg = {-16.0f, 0.0f, 0.0f};
    camera.Data()->Camera = CameraComponent{
        .Enabled = true,
        .Primary = true,
        .FieldOfView = 55.0f,
        .NearClip = 0.1f,
        .FarClip = 500.0f,
        .ClearColor = {0.08f, 0.09f, 0.12f, 1.0f}
    };

    Entity sun = scene->CreateEntity("Directional Light");
    sun.Transform().Position = {4.0f, 8.0f, 4.0f};
    sun.Transform().RotationEulerDeg = {-48.0f, 35.0f, 0.0f};
    sun.Data()->DirectionalLight = DirectionalLightComponent{
        .Enabled = true,
        .Color = {1.0f, 0.95f, 0.88f},
        .Intensity = 1.9f,
        .CastShadows = true
    };

    return scene;
}

} // namespace Orvex
