#pragma once

#include "Engine/Core/Input.h"
#include "Engine/Core/UUID.h"
#include "Engine/Scene/Scene.h"

#include <glm/glm.hpp>
#include <optional>
#include <string>
#include <unordered_map>
#include <vector>

namespace Orvex {

class CSharpRuntime;

struct RaycastHit {
    bool Hit = false;
    UUID EntityId{0};
    std::string EntityName;
    float Distance = 0.0f;
    glm::vec3 Point{0.0f};
    glm::vec3 Normal{0.0f, 1.0f, 0.0f};
};

struct CollisionEvent {
    UUID EntityA{0};
    UUID EntityB{0};
    glm::vec3 Normal{0.0f, 1.0f, 0.0f};
    glm::vec3 ContactPoint{0.0f};
    bool IsTrigger = false;
};

struct ClothParticleState {
    glm::vec3 Pos{0.0f};
    glm::vec3 PrevPos{0.0f};
    bool Pinned = false;
};

struct ClothSimMesh {
    int Width = 8;
    int Height = 6;
    float Spacing = 0.25f;
    std::vector<ClothParticleState> Nodes;
};

struct PhysicsParticle {
    glm::vec3 Position{0.0f};
    glm::vec3 Velocity{0.0f};
    float Age = 0.0f;
    float Lifetime = 1.5f;
};

struct SoftBodyNode {
    glm::vec3 Position{0.0f};
    glm::vec3 Velocity{0.0f};
    glm::vec3 RestOffset{0.0f};
};

struct SoftBodySimMesh {
    std::vector<SoftBodyNode> Nodes;
};

struct VehicleSuspensionState {
    float Speed = 0.0f;
    float Compression = 0.0f;
    bool Grounded = true;
};

struct SPHFluidParticle {
    glm::vec3 Position{0.0f};
    glm::vec3 Velocity{0.0f};
    float Density = 1.0f;
};

struct DebugRayRecord {
    glm::vec3 Origin{0.0f};
    glm::vec3 EndPoint{0.0f};
    bool Hit = false;
    UUID HitEntityId{0};
};

class PhysicsWorld {
public:
    explicit PhysicsWorld(float gravity = -9.81f);

    void StepScripts(Scene& scene, const Input& input, float deltaTime, double elapsedTime, CSharpRuntime* csRuntime = nullptr) const;
    void StepPhysics(Scene& scene, float fixedDeltaTime, double elapsedTime = 0.0);
    void Step(Scene& scene, const Input& input, float deltaTime, double elapsedTime, CSharpRuntime* csRuntime = nullptr);

    [[nodiscard]] RaycastHit Raycast(const Scene& scene, const glm::vec3& origin, const glm::vec3& direction, float maxDistance = 100.0f, UUID ignoreId = UUID{0}) const;
    [[nodiscard]] RaycastHit SphereCast(const Scene& scene, const glm::vec3& origin, float radius, const glm::vec3& direction, float maxDistance = 100.0f, UUID ignoreId = UUID{0}) const;
    [[nodiscard]] RaycastHit BoxCast(const Scene& scene, const glm::vec3& origin, const glm::vec3& halfExtents, const glm::vec3& direction, float maxDistance = 100.0f, UUID ignoreId = UUID{0}) const;

    void StepSPHFluid(std::vector<SPHFluidParticle>& particles, float fixedDeltaTime, const glm::vec3& boundsMin = {-4.0f, 0.0f, -4.0f}, const glm::vec3& boundsMax = {4.0f, 6.0f, 4.0f}) const;

    [[nodiscard]] const std::vector<CollisionEvent>& GetLastCollisionEvents() const noexcept { return m_LastCollisions; }
    [[nodiscard]] const ClothSimMesh* GetClothMesh(UUID entityId) const;
    [[nodiscard]] const SoftBodySimMesh* GetSoftBodyMesh(UUID entityId) const;
    [[nodiscard]] const std::vector<PhysicsParticle>* GetParticles(UUID entityId) const;
    [[nodiscard]] const std::vector<DebugRayRecord>& GetDebugRayLog() const noexcept { return m_DebugRayLog; }
    void ClearDebugRayLog() noexcept { m_DebugRayLog.clear(); }

    [[nodiscard]] float GetGravity() const noexcept { return m_Gravity; }
    void SetGravity(float g) noexcept { m_Gravity = g; }
    void ResetSimulationCaches();

private:
    float m_Gravity = -9.81f;
    std::vector<CollisionEvent> m_LastCollisions;
    std::unordered_map<uint64_t, ClothSimMesh> m_ClothMeshes;
    std::unordered_map<uint64_t, SoftBodySimMesh> m_SoftBodyMeshes;
    std::unordered_map<uint64_t, VehicleSuspensionState> m_VehicleStates;
    std::unordered_map<uint64_t, std::vector<PhysicsParticle>> m_ParticlePools;
    std::unordered_map<uint64_t, float> m_ParticleAccumulators;
    mutable std::vector<DebugRayRecord> m_DebugRayLog;
};

} // namespace Orvex
