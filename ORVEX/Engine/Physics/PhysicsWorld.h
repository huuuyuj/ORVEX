#pragma once

#include "Engine/Core/Input.h"
#include "Engine/Core/UUID.h"
#include "Engine/Scene/Scene.h"

#include <glm/glm.hpp>
#include <array>
#include <cstdint>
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
    std::array<float, 4> WheelCompressions{{0.0f, 0.0f, 0.0f, 0.0f}};
    int GroundedWheelCount = 0;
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

struct PhysicsDebugCollider {
    UUID EntityId{0};
    ColliderShape Shape = ColliderShape::Box;
    glm::vec3 Center{0.0f};
    glm::vec3 HalfExtents{0.5f};
    glm::vec3 Velocity{0.0f};
    bool IsDynamic = false;
    bool IsTrigger = false;
};

struct PhysicsDebugContact {
    glm::vec3 Point{0.0f};
    glm::vec3 Normal{0.0f, 1.0f, 0.0f};
    bool IsTrigger = false;
};

struct PhysicsDebugSnapshot {
    std::vector<PhysicsDebugCollider> Colliders;
    std::vector<PhysicsDebugContact> Contacts;
    int ActiveDynamicBodies = 0;
    int StaticBodies = 0;
    int TriggerCount = 0;
    float LastStepMs = 0.0f;
};

class PhysicsWorld {
public:
    explicit PhysicsWorld(float gravity = -9.81f);

    void StepScripts(Scene& scene, const Input& input, float deltaTime, double elapsedTime, CSharpRuntime* csRuntime = nullptr) const;
    void StepPhysics(Scene& scene, float fixedDeltaTime, double elapsedTime = 0.0);
    bool StepKinematicCharacterController(Scene& scene, UUID entityId, const Input& input, float fixedDeltaTime) const;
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
    [[nodiscard]] PhysicsDebugSnapshot GetDebugSnapshot(const Scene& scene) const;
    [[nodiscard]] float GetLastStepMs() const noexcept { return m_LastStepMs; }
    void ClearDebugRayLog() noexcept { m_DebugRayLog.clear(); }

    [[nodiscard]] float GetGravity() const noexcept { return m_Gravity; }
    void SetGravity(float g) noexcept { m_Gravity = g; }
    void ResetSimulationCaches();

private:
    float m_Gravity = -9.81f;
    float m_LastStepMs = 0.0f;
    std::vector<CollisionEvent> m_LastCollisions;
    std::unordered_map<uint64_t, ClothSimMesh> m_ClothMeshes;
    std::unordered_map<uint64_t, SoftBodySimMesh> m_SoftBodyMeshes;
    std::unordered_map<uint64_t, VehicleSuspensionState> m_VehicleStates;
    std::unordered_map<uint64_t, std::vector<PhysicsParticle>> m_ParticlePools;
    std::unordered_map<uint64_t, float> m_ParticleAccumulators;
    mutable std::vector<DebugRayRecord> m_DebugRayLog;
};

} // namespace Orvex
