#pragma once

#include "Engine/Core/UUID.h"
#include "Engine/Scene/Components.h"

#include <optional>
#include <string>
#include <vector>

namespace Orvex {

struct EntityData {
    UUID Id;
    std::string Name = "Entity";
    std::string Tag = "Default";
    bool Active = true;

    UUID ParentId{0};
    std::vector<UUID> Children;

    TransformComponent Transform;
    std::optional<MeshRendererComponent> MeshRenderer;
    std::optional<CameraComponent> Camera;
    std::optional<DirectionalLightComponent> DirectionalLight;
    std::optional<PointLightComponent> PointLight;
    std::optional<SpotLightComponent> SpotLight;
    std::optional<LightProbeComponent> LightProbe;
    std::optional<RigidbodyComponent> Rigidbody;
    std::optional<ColliderComponent> Collider;
    std::optional<JointComponent> Joint;
    std::optional<ClothComponent> Cloth;
    std::optional<ParticleEmitterComponent> ParticleEmitter;
    std::optional<AnimatorComponent> Animator;
    std::optional<CharacterControllerComponent> CharacterController;
    std::optional<AudioSourceComponent> AudioSource;
    std::optional<VideoPlayerComponent> VideoPlayer;
    std::optional<ScriptComponent> Script;
    std::optional<PrefabRefComponent> PrefabRef;
    std::optional<UICanvasComponent> UICanvas;
    std::optional<UIElementComponent> UIElement;
    std::optional<NavMeshAgentComponent> NavMeshAgent;
    std::optional<NavObstacleComponent> NavObstacle;
    std::optional<SoftBodyComponent> SoftBody;
    std::optional<VehicleComponent> Vehicle;
    std::optional<DecalComponent> Decal;
    std::optional<LODGroupComponent> LODGroup;
    std::optional<NetReplicationComponent> NetReplication;
    std::optional<VolumetricFogComponent> VolumetricFog;
    std::optional<FluidEmitterComponent> FluidEmitter;
};

class Scene;

class Entity {
public:
    Entity() = default;
    Entity(UUID id, Scene* scene);

    [[nodiscard]] bool IsValid() const;
    [[nodiscard]] UUID GetId() const noexcept { return m_Id; }
    [[nodiscard]] EntityData* Data();
    [[nodiscard]] const EntityData* Data() const;

    [[nodiscard]] const std::string& GetName() const;
    void SetName(const std::string& name);

    [[nodiscard]] TransformComponent& Transform();
    [[nodiscard]] const TransformComponent& Transform() const;

    bool operator==(const Entity& other) const noexcept {
        return m_Id == other.m_Id && m_Scene == other.m_Scene;
    }

private:
    UUID m_Id{0};
    Scene* m_Scene = nullptr;
};

} // namespace Orvex
