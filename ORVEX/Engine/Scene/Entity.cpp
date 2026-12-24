#include "Engine/Scene/Entity.h"
#include "Engine/Scene/Scene.h"

#include <stdexcept>

namespace Orvex {

Entity::Entity(UUID id, Scene* scene)
    : m_Id(id), m_Scene(scene) {
}

bool Entity::IsValid() const {
    return m_Scene != nullptr && m_Id.IsValid() && m_Scene->FindEntityData(m_Id) != nullptr;
}

EntityData* Entity::Data() {
    return m_Scene ? m_Scene->FindEntityData(m_Id) : nullptr;
}

const EntityData* Entity::Data() const {
    return m_Scene ? m_Scene->FindEntityData(m_Id) : nullptr;
}

const std::string& Entity::GetName() const {
    const EntityData* data = Data();
    if (!data) {
        throw std::runtime_error("Dereferencing invalid Orvex::Entity");
    }
    return data->Name;
}

void Entity::SetName(const std::string& name) {
    if (EntityData* data = Data()) {
        data->Name = name;
    }
}

TransformComponent& Entity::Transform() {
    EntityData* data = Data();
    if (!data) {
        throw std::runtime_error("Dereferencing invalid Orvex::Entity transform");
    }
    return data->Transform;
}

const TransformComponent& Entity::Transform() const {
    const EntityData* data = Data();
    if (!data) {
        throw std::runtime_error("Dereferencing invalid Orvex::Entity transform");
    }
    return data->Transform;
}

} // namespace Orvex
