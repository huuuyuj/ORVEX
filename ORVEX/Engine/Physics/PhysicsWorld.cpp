#include "Engine/AI/NavMesh.h"
#include "Engine/Physics/PhysicsWorld.h"
#include "Engine/Scene/Environment.h"
#include "Engine/Scripting/CSharpRuntime.h"

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <limits>
#include <vector>

#ifdef ORVEX_HAS_JOLT_PHYSICS
#include <Jolt/Jolt.h>
#endif

namespace Orvex {

namespace {

struct AABB {
    glm::vec3 Min{0.0f};
    glm::vec3 Max{0.0f};
    glm::vec3 Center{0.0f};
    glm::vec3 HalfExtents{0.5f};
};

AABB ComputeWorldAABB(const EntityData& entity) {
    const glm::vec3 absScale = glm::max(glm::abs(entity.Transform.Scale), glm::vec3(0.01f));
    glm::vec3 centerOffset{0.0f};
    glm::vec3 halfExtents = 0.5f * absScale;

    if (entity.Collider && entity.Collider->Enabled) {
        centerOffset = entity.Collider->Center * absScale;
        if (entity.Collider->Shape == ColliderShape::Sphere) {
            const float r = std::max(0.01f, entity.Collider->Radius) * std::max({absScale.x, absScale.y, absScale.z});
            halfExtents = glm::vec3(r);
        } else if (entity.Collider->Shape == ColliderShape::Capsule) {
            const float r = std::max(0.01f, entity.Collider->Radius) * std::max(absScale.x, absScale.z);
            const float h = std::max(0.01f, 0.5f * entity.Collider->Height) * absScale.y + r;
            halfExtents = glm::vec3(r, h, r);
        } else {
            halfExtents = 0.5f * glm::max(entity.Collider->Size, glm::vec3(0.01f)) * absScale;
        }
    }

    const glm::vec3 center = entity.Transform.Position + centerOffset;
    return {center - halfExtents, center + halfExtents, center, halfExtents};
}

bool RayIntersectsAABB(const glm::vec3& origin,
                       const glm::vec3& invDir,
                       const glm::vec3& boxMin,
                       const glm::vec3& boxMax,
                       float maxDist,
                       float& outT,
                       glm::vec3& outNormal) {
    float tmin = 0.0f;
    float tmax = maxDist;
    int hitAxis = -1;
    float hitSign = 1.0f;

    for (int axis = 0; axis < 3; ++axis) {
        const float t1 = (boxMin[axis] - origin[axis]) * invDir[axis];
        const float t2 = (boxMax[axis] - origin[axis]) * invDir[axis];
        const float nearT = std::min(t1, t2);
        const float farT = std::max(t1, t2);
        if (nearT > tmin) {
            tmin = nearT;
            hitAxis = axis;
            hitSign = (t1 < t2) ? -1.0f : 1.0f;
        }
        tmax = std::min(tmax, farT);
        if (tmin > tmax) return false;
    }

    if (hitAxis < 0) {
        // Ray origin starts inside the AABB: report hit at t = 0 with closest surface normal
        outT = 0.0f;
        outNormal = glm::vec3(0.0f, 1.0f, 0.0f);
        float bestDist = std::numeric_limits<float>::max();
        for (int axis = 0; axis < 3; ++axis) {
            const float dMin = std::abs(origin[axis] - boxMin[axis]);
            const float dMax = std::abs(boxMax[axis] - origin[axis]);
            if (dMin < bestDist) {
                bestDist = dMin;
                outNormal = glm::vec3(0.0f);
                outNormal[axis] = -1.0f;
            }
            if (dMax < bestDist) {
                bestDist = dMax;
                outNormal = glm::vec3(0.0f);
                outNormal[axis] = 1.0f;
            }
        }
        return true;
    }
    outT = tmin;
    outNormal = glm::vec3(0.0f);
    outNormal[hitAxis] = hitSign;
    return true;
}

} // namespace

PhysicsWorld::PhysicsWorld(float gravity)
    : m_Gravity(gravity) {
}

void PhysicsWorld::ResetSimulationCaches() {
    m_LastCollisions.clear();
    m_ClothMeshes.clear();
    m_SoftBodyMeshes.clear();
    m_VehicleStates.clear();
    m_ParticlePools.clear();
    m_ParticleAccumulators.clear();
    m_DebugRayLog.clear();
}

const ClothSimMesh* PhysicsWorld::GetClothMesh(UUID entityId) const {
    const auto it = m_ClothMeshes.find(entityId.Value());
    return it == m_ClothMeshes.end() ? nullptr : &it->second;
}

const SoftBodySimMesh* PhysicsWorld::GetSoftBodyMesh(UUID entityId) const {
    const auto it = m_SoftBodyMeshes.find(entityId.Value());
    return it == m_SoftBodyMeshes.end() ? nullptr : &it->second;
}

const std::vector<PhysicsParticle>* PhysicsWorld::GetParticles(UUID entityId) const {
    const auto it = m_ParticlePools.find(entityId.Value());
    return it == m_ParticlePools.end() ? nullptr : &it->second;
}

RaycastHit PhysicsWorld::Raycast(const Scene& scene,
                                 const glm::vec3& origin,
                                 const glm::vec3& direction,
                                 float maxDistance,
                                 UUID ignoreId) const {
    return BoxCast(scene, origin, glm::vec3(0.0f), direction, maxDistance, ignoreId);
}

RaycastHit PhysicsWorld::SphereCast(const Scene& scene,
                                    const glm::vec3& origin,
                                    float radius,
                                    const glm::vec3& direction,
                                    float maxDistance,
                                    UUID ignoreId) const {
    return BoxCast(scene, origin, glm::vec3(std::max(0.0f, radius)), direction, maxDistance, ignoreId);
}

RaycastHit PhysicsWorld::BoxCast(const Scene& scene,
                                 const glm::vec3& origin,
                                 const glm::vec3& halfExtents,
                                 const glm::vec3& direction,
                                 float maxDistance,
                                 UUID ignoreId) const {
    RaycastHit best;
    const float len = glm::length(direction);
    if (len < 1e-6f) return best;
    const glm::vec3 dir = direction / len;
    const glm::vec3 invDir{
        std::abs(dir.x) > 1e-6f ? 1.0f / dir.x : 1e8f,
        std::abs(dir.y) > 1e-6f ? 1.0f / dir.y : 1e8f,
        std::abs(dir.z) > 1e-6f ? 1.0f / dir.z : 1e8f
    };

    float closestT = maxDistance;
    for (const auto& [id, entity] : scene.GetAllEntities()) {
        if (!entity.Active || id == ignoreId) continue;
        if (!entity.Collider || !entity.Collider->Enabled) continue;

        const AABB box = ComputeWorldAABB(entity);
        float t = 0.0f;
        glm::vec3 n{0.0f};
        if (RayIntersectsAABB(origin, invDir, box.Min - halfExtents, box.Max + halfExtents, closestT, t, n)) {
            closestT = t;
            best.Hit = true;
            best.EntityId = id;
            best.EntityName = entity.Name;
            best.Distance = t;
            best.Point = origin + dir * t;
            best.Normal = n;
        }
    }
    const glm::vec3 endPt = best.Hit ? best.Point : (origin + dir * maxDistance);
    if (m_DebugRayLog.size() < 256) {
        m_DebugRayLog.push_back({origin, endPt, best.Hit, best.EntityId});
    }
    return best;
}

void PhysicsWorld::StepScripts(Scene& scene,
                               const Input& input,
                               float deltaTime,
                               double elapsedTime,
                               CSharpRuntime* csRuntime) const {
    if (deltaTime <= 0.0f) return;

    auto& entities = scene.GetAllEntitiesMutable();
    std::vector<UUID> activeIds;
    activeIds.reserve(entities.size());
    for (const auto& [id, entity] : entities) {
        if (entity.Active && entity.Script && entity.Script->Enabled) {
            activeIds.push_back(id);
        }
    }

    for (UUID id : activeIds) {
        EntityData* entity = scene.FindEntityData(id);
        if (!entity || !entity->Active || !entity->Script || !entity->Script->Enabled) continue;

        const auto& script = *entity->Script;
        if (csRuntime && csRuntime->HasCompiledClass(script.ClassName)) {
            csRuntime->InvokeLifecycle(scene, id, script.ClassName, "OnUpdate", &input, deltaTime, elapsedTime);
            continue;
        }

        if (script.ClassName == "SpinCube") {
            entity->Transform.RotationEulerDeg.y += script.Speed * deltaTime;
            entity->Transform.RotationEulerDeg.x += (script.Speed * 0.35f) * deltaTime;
        } else if (script.ClassName == "OrbitLight") {
            const float angle = static_cast<float>(elapsedTime) * (script.Speed * 0.03f) + script.PhaseOffset;
            const float radius = std::max(0.5f, script.Amplitude * 6.0f);
            entity->Transform.Position.x = std::cos(angle) * radius;
            entity->Transform.Position.z = std::sin(angle) * radius;
        } else if (script.ClassName == "BouncePhysics") {
            const float wave = std::abs(std::sin(static_cast<float>(elapsedTime) * (script.Speed * 0.05f) + script.PhaseOffset));
            entity->Transform.Position.y = 0.5f + wave * script.Amplitude * 2.0f;
        } else if (script.ClassName == "PlayerMover") {
            const float moveSpeed = std::max(1.0f, script.Speed * 0.1f);
            if (input.IsKeyDown(KeyCode::W)) entity->Transform.Position.z -= moveSpeed * deltaTime;
            if (input.IsKeyDown(KeyCode::S)) entity->Transform.Position.z += moveSpeed * deltaTime;
            if (input.IsKeyDown(KeyCode::A)) entity->Transform.Position.x -= moveSpeed * deltaTime;
            if (input.IsKeyDown(KeyCode::D)) entity->Transform.Position.x += moveSpeed * deltaTime;
        }
    }
}

void PhysicsWorld::StepPhysics(Scene& scene, float fixedDeltaTime, double elapsedTime) {
    if (fixedDeltaTime <= 0.0f) return;
    const auto stepStart = std::chrono::steady_clock::now();
    m_LastCollisions.clear();

    const auto& env = scene.GetEnvironment();
    const auto envState = EnvironmentSystem::Evaluate(env);
    auto& entities = scene.GetAllEntitiesMutable();

    std::vector<UUID> rigidIds;
    rigidIds.reserve(entities.size());
    for (const auto& [id, entity] : entities) {
        if (entity.Active && ((entity.Rigidbody && entity.Rigidbody->Enabled) || (entity.Collider && entity.Collider->Enabled))) {
            rigidIds.push_back(id);
        }
    }

    // 1. Integrate Forces (Gravity, Wind, Water Buoyancy, Joints) + Swept CCD
    for (UUID id : rigidIds) {
        EntityData* entity = scene.FindEntityData(id);
        if (!entity || !entity->Active || !entity->Rigidbody || !entity->Rigidbody->Enabled) continue;
        auto& rb = *entity->Rigidbody;

        rb.PreviousPosition = entity->Transform.Position;
        rb.PreviousRotationEulerDeg = entity->Transform.RotationEulerDeg;

        if (rb.Type != BodyType::Dynamic) continue;

        if (rb.UseGravity) {
            rb.Velocity.y += m_Gravity * fixedDeltaTime;
        }

        // Wind aerodynamic drag push
        const float windForceScale = 0.08f / std::max(0.1f, rb.Mass);
        rb.Velocity += envState.WindVector * windForceScale * fixedDeltaTime;

        // Water Buoyancy against Gerstner wave height
        if (rb.UseBuoyancy && env.Water.Enabled) {
            const float waterY = EnvironmentSystem::EvaluateWaterHeight(
                env.Water, entity->Transform.Position.x, entity->Transform.Position.z, static_cast<float>(elapsedTime));
            const AABB box = ComputeWorldAABB(*entity);
            const float bottomY = box.Min.y;
            if (bottomY < waterY) {
                const float height = std::max(0.1f, box.Max.y - box.Min.y);
                const float submerged = std::clamp((waterY - bottomY) / height, 0.0f, 1.0f);
                const float upAccel = (-m_Gravity / std::max(0.1f, rb.BuoyancyDensity)) * submerged;
                rb.Velocity.y += upAccel * fixedDeltaTime;
                rb.Velocity *= std::exp(-2.8f * submerged * fixedDeltaTime);
            }
        }

        // Joint Spring / Distance / Fixed / Hinge / BallSocket constraint
        if (entity->Joint && entity->Joint->Enabled && entity->Joint->ConnectedEntityId.IsValid()) {
            auto& joint = *entity->Joint;
            const EntityData* target = scene.FindEntityData(joint.ConnectedEntityId);
            if (target && target->Active) {
                const glm::vec3 anchorWorld = target->Transform.Position + joint.Anchor;
                const glm::vec3 delta = anchorWorld - entity->Transform.Position;
                const float dist = glm::length(delta);

                if (joint.Type == JointType::Fixed) {
                    const glm::vec3 desired = anchorWorld - glm::vec3(0.0f, joint.RestLength, 0.0f);
                    const glm::vec3 correction = desired - entity->Transform.Position;
                    const float forceEstimate = glm::length(correction) * std::max(10.0f, joint.Stiffness);
                    if (joint.BreakForce > 0.0f && forceEstimate > joint.BreakForce) {
                        joint.Enabled = false;
                    } else {
                        entity->Transform.Position += correction * 0.85f;
                        rb.Velocity *= std::exp(-std::max(1.0f, joint.Damping) * fixedDeltaTime);
                    }
                } else if (joint.Type == JointType::BallSocket || joint.Type == JointType::Hinge) {
                    const float targetLen = std::max(0.05f, joint.RestLength);
                    if (dist > 1e-4f) {
                        const glm::vec3 dir = delta / dist;
                        const float stretch = dist - targetLen;
                        const float forceMag = std::abs(stretch) * joint.Stiffness;
                        if (joint.BreakForce > 0.0f && forceMag > joint.BreakForce) {
                            joint.Enabled = false;
                        } else {
                            entity->Transform.Position += dir * (stretch * 0.6f);
                            rb.Velocity += dir * ((stretch * joint.Stiffness) / std::max(0.05f, rb.Mass)) * fixedDeltaTime;
                            if (joint.Type == JointType::Hinge) {
                                const float axisLen = glm::length(joint.Axis);
                                const glm::vec3 axis = axisLen > 1e-5f ? joint.Axis / axisLen : glm::vec3(0.0f, 1.0f, 0.0f);
                                rb.AngularVelocity = axis * glm::dot(rb.AngularVelocity, axis);
                            }
                            rb.Velocity *= std::exp(-std::max(0.0f, joint.Damping) * 0.05f * fixedDeltaTime);
                        }
                    }
                } else if (dist > 1e-4f) {
                    const glm::vec3 dir = delta / dist;
                    const float stretch = dist - joint.RestLength;
                    const float forceMag = stretch * joint.Stiffness;
                    if (joint.BreakForce > 0.0f && std::abs(forceMag) > joint.BreakForce) {
                        joint.Enabled = false;
                    } else {
                        rb.Velocity += dir * (forceMag / std::max(0.05f, rb.Mass)) * fixedDeltaTime;
                        rb.Velocity *= std::exp(-std::max(0.0f, joint.Damping) * 0.05f * fixedDeltaTime);
                    }
                }
            }
        }

        const float linearDamp = std::exp(-std::max(0.0f, rb.Drag) * fixedDeltaTime);
        const float angularDamp = std::exp(-std::max(0.0f, rb.AngularDrag) * fixedDeltaTime);
        rb.Velocity *= linearDamp;
        rb.AngularVelocity *= angularDamp;

        glm::vec3 displacement = rb.Velocity * fixedDeltaTime;
        const float moveLen = glm::length(displacement);
        if (rb.CcdEnabled && moveLen > 1e-4f && entity->Collider && entity->Collider->Enabled && !entity->Collider->IsTrigger) {
            const AABB selfBox = ComputeWorldAABB(*entity);
            const RaycastHit swept = BoxCast(scene, selfBox.Center, selfBox.HalfExtents, displacement / moveLen, moveLen, id);
            if (swept.Hit) {
                const float safeDist = std::max(0.0f, swept.Distance - 0.005f);
                displacement = (displacement / moveLen) * safeDist;
                const float vn = glm::dot(rb.Velocity, swept.Normal);
                if (vn < 0.0f) {
                    const float restitution = entity->Collider->Material.Restitution;
                    rb.Velocity -= (1.0f + restitution) * vn * swept.Normal;
                }
            }
        }

        entity->Transform.Position += displacement;
        glm::vec3 rotStep = rb.AngularVelocity * fixedDeltaTime;
        if (rb.FreezeRotation.x) rotStep.x = 0.0f;
        if (rb.FreezeRotation.y) rotStep.y = 0.0f;
        if (rb.FreezeRotation.z) rotStep.z = 0.0f;
        entity->Transform.RotationEulerDeg += rotStep;
    }

    // 2. Narrowphase Multi-Body Collision Detection + Impulse Solver (Friction & Restitution)
    for (std::size_t i = 0; i < rigidIds.size(); ++i) {
        EntityData* a = scene.FindEntityData(rigidIds[i]);
        if (!a || !a->Active || !a->Collider || !a->Collider->Enabled) continue;
        const AABB boxA = ComputeWorldAABB(*a);

        for (std::size_t j = i + 1; j < rigidIds.size(); ++j) {
            EntityData* b = scene.FindEntityData(rigidIds[j]);
            if (!b || !b->Active || !b->Collider || !b->Collider->Enabled) continue;

            const bool aDynamic = a->Rigidbody && a->Rigidbody->Enabled && a->Rigidbody->Type == BodyType::Dynamic;
            const bool bDynamic = b->Rigidbody && b->Rigidbody->Enabled && b->Rigidbody->Type == BodyType::Dynamic;
            if (!aDynamic && !bDynamic) continue;

            const AABB boxB = ComputeWorldAABB(*b);
            const glm::vec3 overlap{
                std::min(boxA.Max.x, boxB.Max.x) - std::max(boxA.Min.x, boxB.Min.x),
                std::min(boxA.Max.y, boxB.Max.y) - std::max(boxA.Min.y, boxB.Min.y),
                std::min(boxA.Max.z, boxB.Max.z) - std::max(boxA.Min.z, boxB.Min.z)
            };
            if (overlap.x <= 0.0f || overlap.y <= 0.0f || overlap.z <= 0.0f) continue;

            int minAxis = 0;
            if (overlap.y < overlap.x && overlap.y <= overlap.z) minAxis = 1;
            else if (overlap.z < overlap.x && overlap.z < overlap.y) minAxis = 2;

            glm::vec3 normal{0.0f};
            normal[minAxis] = (boxB.Center[minAxis] >= boxA.Center[minAxis]) ? 1.0f : -1.0f;
            const float pen = overlap[minAxis];
            const bool isTrigger = a->Collider->IsTrigger || b->Collider->IsTrigger;

            m_LastCollisions.push_back({
                a->Id, b->Id, normal,
                (boxA.Center + boxB.Center) * 0.5f,
                isTrigger
            });

            if (isTrigger) continue;

            const float invMassA = aDynamic ? 1.0f / std::max(0.05f, a->Rigidbody->Mass) : 0.0f;
            const float invMassB = bDynamic ? 1.0f / std::max(0.05f, b->Rigidbody->Mass) : 0.0f;
            const float invMassSum = invMassA + invMassB;
            if (invMassSum <= 1e-6f) continue;

            // Positional correction with Baumgarte slop to eliminate resting jitter
            const float corrPen = std::max(0.0f, pen - 0.004f) * 0.82f;
            a->Transform.Position -= normal * (corrPen * (invMassA / invMassSum));
            b->Transform.Position += normal * (corrPen * (invMassB / invMassSum));

            const glm::vec3 velA = aDynamic ? a->Rigidbody->Velocity : glm::vec3(0.0f);
            const glm::vec3 velB = bDynamic ? b->Rigidbody->Velocity : glm::vec3(0.0f);
            const glm::vec3 relVel = velB - velA;
            const float velAlongNormal = glm::dot(relVel, normal);
            if (velAlongNormal > 0.0f) continue;

            const float e = std::min(a->Collider->Material.Restitution, b->Collider->Material.Restitution);
            const float jImpulse = -(1.0f + e) * velAlongNormal / invMassSum;
            const glm::vec3 impulseVec = jImpulse * normal;

            if (aDynamic) a->Rigidbody->Velocity -= impulseVec * invMassA;
            if (bDynamic) b->Rigidbody->Velocity += impulseVec * invMassB;

            // Coulomb Friction
            const glm::vec3 newRelVel = (bDynamic ? b->Rigidbody->Velocity : glm::vec3(0.0f)) -
                                        (aDynamic ? a->Rigidbody->Velocity : glm::vec3(0.0f));
            glm::vec3 tangent = newRelVel - glm::dot(newRelVel, normal) * normal;
            const float tanLen = glm::length(tangent);
            if (tanLen > 1e-4f) {
                tangent /= tanLen;
                const float jt = -glm::dot(newRelVel, tangent) / invMassSum;
                const float mu = std::sqrt(a->Collider->Material.DynamicFriction * b->Collider->Material.DynamicFriction);
                const float maxFriction = std::abs(jImpulse) * mu;
                const float clampedJt = std::clamp(jt, -maxFriction, maxFriction);
                const glm::vec3 fricImpulse = clampedJt * tangent;
                if (aDynamic) a->Rigidbody->Velocity -= fricImpulse * invMassA;
                if (bDynamic) b->Rigidbody->Velocity += fricImpulse * invMassB;
            }
        }
    }

    // 3. Fallback World Ground Plane Constraint (y >= 0) for Dynamic Bodies
    for (UUID id : rigidIds) {
        EntityData* entity = scene.FindEntityData(id);
        if (!entity || !entity->Active || !entity->Rigidbody || !entity->Rigidbody->Enabled) continue;
        if (entity->Rigidbody->Type != BodyType::Dynamic) continue;
        if (entity->Collider && entity->Collider->Enabled && entity->Collider->IsTrigger) continue;

        const AABB box = ComputeWorldAABB(*entity);
        if (box.Min.y < 0.0f) {
            entity->Transform.Position.y += -box.Min.y;
            if (entity->Rigidbody->Velocity.y < 0.0f) {
                const float e = entity->Collider ? entity->Collider->Material.Restitution : 0.35f;
                const float f = entity->Collider ? entity->Collider->Material.DynamicFriction : 0.45f;
                entity->Rigidbody->Velocity.y = -entity->Rigidbody->Velocity.y * e;
                if (std::abs(entity->Rigidbody->Velocity.y) < 0.2f) {
                    entity->Rigidbody->Velocity.y = 0.0f;
                }
                entity->Rigidbody->Velocity.x *= std::max(0.0f, 1.0f - f * fixedDeltaTime * 8.0f);
                entity->Rigidbody->Velocity.z *= std::max(0.0f, 1.0f - f * fixedDeltaTime * 8.0f);
            }
        }
    }

    // 4. Verlet Cloth Simulation + Wind Response
    for (const auto& [id, entity] : entities) {
        if (!entity.Active || !entity.Cloth || !entity.Cloth->Enabled) continue;
        const auto& cloth = *entity.Cloth;
        auto& sim = m_ClothMeshes[id.Value()];
        if (sim.Nodes.empty() || sim.Width != cloth.GridWidth || sim.Height != cloth.GridHeight) {
            sim.Width = std::max(2, cloth.GridWidth);
            sim.Height = std::max(2, cloth.GridHeight);
            sim.Spacing = std::max(0.05f, cloth.Spacing);
            sim.Nodes.clear();
            for (int y = 0; y < sim.Height; ++y) {
                for (int x = 0; x < sim.Width; ++x) {
                    const glm::vec3 p = entity.Transform.Position +
                        glm::vec3(static_cast<float>(x) * sim.Spacing, -static_cast<float>(y) * sim.Spacing, 0.0f);
                    sim.Nodes.push_back({p, p, y == 0});
                }
            }
        }

        const glm::vec3 accel = glm::vec3(0.0f, m_Gravity, 0.0f) + envState.WindVector * (cloth.WindScale * 1.4f);
        const float damp = 1.0f - std::clamp(cloth.Damping, 0.0f, 0.5f);
        for (auto& node : sim.Nodes) {
            if (node.Pinned) continue;
            const glm::vec3 vel = (node.Pos - node.PrevPos) * damp;
            node.PrevPos = node.Pos;
            node.Pos += vel + accel * (fixedDeltaTime * fixedDeltaTime);
        }

        for (int iter = 0; iter < 3; ++iter) {
            for (int y = 0; y < sim.Height; ++y) {
                for (int x = 0; x < sim.Width; ++x) {
                    auto& n0 = sim.Nodes[static_cast<std::size_t>(y * sim.Width + x)];
                    auto constrain = [&](int nx, int ny) {
                        auto& n1 = sim.Nodes[static_cast<std::size_t>(ny * sim.Width + nx)];
                        const glm::vec3 delta = n1.Pos - n0.Pos;
                        const float dist = std::max(1e-5f, glm::length(delta));
                        const float corr = ((dist - sim.Spacing) / dist) * 0.5f * cloth.Stiffness;
                        if (!n0.Pinned && !n1.Pinned) {
                            n0.Pos += delta * corr;
                            n1.Pos -= delta * corr;
                        } else if (!n0.Pinned) {
                            n0.Pos += delta * (corr * 2.0f);
                        } else if (!n1.Pinned) {
                            n1.Pos -= delta * (corr * 2.0f);
                        }
                    };
                    if (x + 1 < sim.Width) constrain(x + 1, y);
                    if (y + 1 < sim.Height) constrain(x, y + 1);
                }
            }
        }
    }

    // 5. Physics Particle Emitters
    for (const auto& [id, entity] : entities) {
        if (!entity.Active || !entity.ParticleEmitter || !entity.ParticleEmitter->Enabled) continue;
        const auto& em = *entity.ParticleEmitter;
        auto& pool = m_ParticlePools[id.Value()];
        auto& accum = m_ParticleAccumulators[id.Value()];
        accum += em.EmissionRate * fixedDeltaTime;
        while (accum >= 1.0f && static_cast<int>(pool.size()) < em.MaxParticles) {
            accum -= 1.0f;
            const float angle = static_cast<float>(pool.size()) * 1.618f;
            pool.push_back({
                entity.Transform.Position,
                glm::vec3(std::cos(angle) * 0.8f, em.StartSpeed, std::sin(angle) * 0.8f),
                0.0f,
                std::max(0.1f, em.Lifetime)
            });
        }
        for (auto& pt : pool) {
            pt.Age += fixedDeltaTime;
            pt.Velocity.y += m_Gravity * em.GravityScale * fixedDeltaTime;
            pt.Position += pt.Velocity * fixedDeltaTime;
            const float groundY = std::max(0.0f, NavMeshSystem::SampleTerrainHeight(scene, pt.Position.x, pt.Position.z));
            if (pt.Position.y < groundY) {
                pt.Position.y = groundY;
                pt.Velocity.y = std::abs(pt.Velocity.y) * 0.45f;
                pt.Velocity.x *= 0.92f;
                pt.Velocity.z *= 0.92f;
            }
        }
        pool.erase(std::remove_if(pool.begin(), pool.end(), [](const PhysicsParticle& p) {
            return p.Age >= p.Lifetime;
        }), pool.end());
    }

    // 6. Soft Body Spring-Mass Volume Simulation
    for (const auto& [id, entity] : entities) {
        if (!entity.Active || !entity.SoftBody || !entity.SoftBody->Enabled) continue;
        const auto& sb = *entity.SoftBody;
        auto& sim = m_SoftBodyMeshes[id.Value()];
        if (sim.Nodes.empty()) {
            const float half = 0.5f;
            static constexpr glm::vec3 kCorners[8] = {
                {-1,-1,-1},{1,-1,-1},{1,1,-1},{-1,1,-1},
                {-1,-1, 1},{1,-1, 1},{1,1, 1},{-1,1, 1}
            };
            for (const auto& c : kCorners) {
                const glm::vec3 offset = c * half * entity.Transform.Scale;
                sim.Nodes.push_back({entity.Transform.Position + offset, glm::vec3(0.0f), offset});
            }
        }
        const float k = std::clamp(sb.Stiffness, 0.05f, 1.0f) * 85.0f;
        const float damp = std::exp(-std::max(0.0f, sb.Damping) * 10.0f * fixedDeltaTime);
        for (auto& node : sim.Nodes) {
            const glm::vec3 target = entity.Transform.Position + node.RestOffset * sb.Pressure;
            const glm::vec3 springF = (target - node.Position) * k;
            node.Velocity += (springF / std::max(0.1f, sb.Mass) + glm::vec3(0.0f, m_Gravity * 0.15f, 0.0f)) * fixedDeltaTime;
            node.Velocity *= damp;
            node.Position += node.Velocity * fixedDeltaTime;
            if (sb.CollideTerrain) {
                const float ty = NavMeshSystem::SampleTerrainHeight(scene, node.Position.x, node.Position.z);
                if (node.Position.y < ty) {
                    node.Position.y = ty;
                    node.Velocity.y = std::abs(node.Velocity.y) * 0.3f;
                }
            }
        }
    }

    // 7. 4-Wheel Raycast Suspension & Ackermann Steering Vehicle Step
    static constexpr std::array<glm::vec3, 4> kWheelOffsets{{
        {-0.85f, 0.0f,  1.25f}, // FL
        { 0.85f, 0.0f,  1.25f}, // FR
        {-0.85f, 0.0f, -1.25f}, // RL
        { 0.85f, 0.0f, -1.25f}  // RR
    }};

    for (auto& [id, entity] : entities) {
        if (!entity.Active || !entity.Vehicle || !entity.Vehicle->Enabled) continue;
        auto& veh = *entity.Vehicle;
        auto& st = m_VehicleStates[id.Value()];
        const float yawRad = glm::radians(entity.Transform.RotationEulerDeg.y);
        const glm::vec3 forward(std::sin(yawRad), 0.0f, std::cos(yawRad));
        const glm::vec3 right(std::cos(yawRad), 0.0f, -std::sin(yawRad));

        const float rayLen = veh.SuspensionRestDist + veh.WheelRadius;
        float avgDisp = 0.0f;
        int groundedWheels = 0;
        for (std::size_t w = 0; w < 4; ++w) {
            const glm::vec3 wheelWorld = entity.Transform.Position + right * kWheelOffsets[w].x + forward * kWheelOffsets[w].z;
            const float terrainY = NavMeshSystem::SampleTerrainHeight(scene, wheelWorld.x, wheelWorld.z);
            const RaycastHit wheelRay = Raycast(scene, wheelWorld + glm::vec3(0.0f, 0.2f, 0.0f), glm::vec3(0.0f, -1.0f, 0.0f), rayLen + 0.25f, id);
            const float groundY = wheelRay.Hit ? std::max(terrainY, wheelRay.Point.y) : terrainY;
            const float distToGround = wheelWorld.y - groundY;
            if (distToGround <= rayLen) {
                const float comp = std::clamp(1.0f - distToGround / std::max(0.05f, rayLen), 0.0f, 1.0f);
                st.WheelCompressions[w] = comp;
                veh.WheelCompressions[w] = comp;
                avgDisp += (groundY + veh.WheelRadius + veh.SuspensionRestDist) - entity.Transform.Position.y;
                ++groundedWheels;
            } else {
                st.WheelCompressions[w] = 0.0f;
                veh.WheelCompressions[w] = 0.0f;
            }
        }

        st.GroundedWheelCount = groundedWheels;
        veh.GroundedWheelCount = groundedWheels;
        st.Grounded = groundedWheels > 0;
        st.Compression = 0.25f * (st.WheelCompressions[0] + st.WheelCompressions[1] + st.WheelCompressions[2] + st.WheelCompressions[3]);

        const float driveFactor = st.Grounded ? (static_cast<float>(groundedWheels) * 0.25f) : 0.1f;
        const float accel = ((veh.Throttle * veh.EngineTorque * 0.006f) - (veh.Brake * 18.0f)) * driveFactor;
        st.Speed = std::clamp(st.Speed + accel * fixedDeltaTime - st.Speed * 0.45f * fixedDeltaTime, -veh.MaxSpeed * 0.4f, veh.MaxSpeed);
        if (st.Grounded && std::abs(st.Speed) > 0.05f && std::abs(veh.SteerAngleDeg) > 0.01f) {
            entity.Transform.RotationEulerDeg.y += veh.SteerAngleDeg * (st.Speed / std::max(1.0f, veh.MaxSpeed)) * 1.4f * fixedDeltaTime;
        }
        entity.Transform.Position += forward * (st.Speed * fixedDeltaTime);
        if (groundedWheels > 0) {
            const float meanTargetOffset = avgDisp / static_cast<float>(groundedWheels);
            entity.Transform.Position.y += meanTargetOffset * std::min(1.0f, veh.SuspensionStiffness * 0.35f * fixedDeltaTime);
        }
    }

    const auto stepEnd = std::chrono::steady_clock::now();
    m_LastStepMs = std::chrono::duration<float, std::milli>(stepEnd - stepStart).count();
}

bool PhysicsWorld::StepKinematicCharacterController(Scene& scene, UUID entityId, const Input& input, float fixedDeltaTime) const {
    EntityData* entity = scene.FindEntityData(entityId);
    if (!entity || !entity->Active || !entity->CharacterController || !entity->CharacterController->Enabled || fixedDeltaTime <= 0.0f) {
        return false;
    }
    auto& cc = *entity->CharacterController;
    const float yawRad = glm::radians(entity->Transform.RotationEulerDeg.y);
    const glm::vec3 forward(std::sin(yawRad), 0.0f, std::cos(yawRad));
    const glm::vec3 right(std::cos(yawRad), 0.0f, -std::sin(yawRad));

    glm::vec3 moveInput{0.0f};
    if (input.IsKeyDown(KeyCode::W)) moveInput += forward;
    if (input.IsKeyDown(KeyCode::S)) moveInput -= forward;
    if (input.IsKeyDown(KeyCode::D)) moveInput += right;
    if (input.IsKeyDown(KeyCode::A)) moveInput -= right;
    if (glm::length(moveInput) > 1e-4f) {
        moveInput = glm::normalize(moveInput);
    }

    const float speed = cc.MoveSpeed * (input.IsKeyDown(KeyCode::LeftShift) ? cc.SprintMultiplier : 1.0f);
    glm::vec3 desiredHorizontal = moveInput * speed * fixedDeltaTime;

    const float maxSlopeCos = std::cos(glm::radians(std::clamp(cc.SlopeLimitDeg, 5.0f, 80.0f)));
    const float hLen = glm::length(desiredHorizontal);
    if (hLen > 1e-5f) {
        const glm::vec3 dir = desiredHorizontal / hLen;
        const RaycastHit frontHit = BoxCast(scene,
            entity->Transform.Position + glm::vec3(0.0f, cc.Height * 0.45f, 0.0f),
            glm::vec3(cc.Radius, cc.Height * 0.35f, cc.Radius),
            dir,
            hLen + 0.05f,
            entityId);
        if (frontHit.Hit && frontHit.Normal.y < maxSlopeCos) {
            EntityData* hitEnt = scene.FindEntityData(frontHit.EntityId);
            if (hitEnt && hitEnt->Rigidbody && hitEnt->Rigidbody->Type == BodyType::Dynamic) {
                hitEnt->Rigidbody->Velocity += dir * (speed * 0.55f / std::max(0.2f, hitEnt->Rigidbody->Mass));
            } else {
                // Attempt auto-step climb up to cc.StepOffset
                const RaycastHit stepProbe = Raycast(scene,
                    entity->Transform.Position + dir * (cc.Radius + hLen + 0.08f) + glm::vec3(0.0f, cc.StepOffset + 0.1f, 0.0f),
                    glm::vec3(0.0f, -1.0f, 0.0f),
                    cc.StepOffset + 0.2f,
                    entityId);
                if (stepProbe.Hit && stepProbe.Point.y - entity->Transform.Position.y <= cc.StepOffset && stepProbe.Normal.y >= maxSlopeCos) {
                    entity->Transform.Position.y = stepProbe.Point.y;
                } else {
                    desiredHorizontal -= frontHit.Normal * glm::dot(desiredHorizontal, frontHit.Normal);
                }
            }
        }
    }

    if (cc.Grounded && input.IsKeyDown(KeyCode::Space)) {
        cc.MoveVelocity.y = cc.JumpForce;
        cc.Grounded = false;
    } else {
        cc.MoveVelocity.y += m_Gravity * fixedDeltaTime;
    }

    entity->Transform.Position.x += desiredHorizontal.x;
    entity->Transform.Position.z += desiredHorizontal.z;
    entity->Transform.Position.y += cc.MoveVelocity.y * fixedDeltaTime;

    const float terrainY = NavMeshSystem::SampleTerrainHeight(scene, entity->Transform.Position.x, entity->Transform.Position.z);
    const RaycastHit downHit = Raycast(scene,
        entity->Transform.Position + glm::vec3(0.0f, 0.35f, 0.0f),
        glm::vec3(0.0f, -1.0f, 0.0f),
        0.55f,
        entityId);
    const float supportY = (downHit.Hit && downHit.Normal.y >= maxSlopeCos) ? std::max(terrainY, downHit.Point.y) : terrainY;
    if (entity->Transform.Position.y <= supportY + 0.02f && cc.MoveVelocity.y <= 0.0f) {
        entity->Transform.Position.y = supportY;
        cc.MoveVelocity.y = 0.0f;
        cc.Grounded = true;
    } else {
        cc.Grounded = false;
    }
    cc.MoveVelocity.x = desiredHorizontal.x / fixedDeltaTime;
    cc.MoveVelocity.z = desiredHorizontal.z / fixedDeltaTime;
    return true;
}

void PhysicsWorld::StepSPHFluid(std::vector<SPHFluidParticle>& particles,
                                float fixedDeltaTime,
                                const glm::vec3& boundsMin,
                                const glm::vec3& boundsMax) const {
    if (fixedDeltaTime <= 0.0f || particles.empty()) return;
    constexpr float h = 0.65f;
    constexpr float restDensity = 1.2f;
    constexpr float pressureK = 4.5f;
    const std::size_t n = particles.size();
    std::vector<glm::vec3> forces(n, glm::vec3(0.0f, m_Gravity, 0.0f));

    for (std::size_t i = 0; i < n; ++i) {
        float density = 0.5f;
        for (std::size_t j = 0; j < n; ++j) {
            if (i == j) continue;
            const glm::vec3 diff = particles[i].Position - particles[j].Position;
            const float d2 = glm::dot(diff, diff);
            if (d2 < h * h) {
                const float q = 1.0f - std::sqrt(d2) / h;
                density += q * q;
            }
        }
        particles[i].Density = density;
    }

    for (std::size_t i = 0; i < n; ++i) {
        const float pi = std::max(0.0f, particles[i].Density - restDensity) * pressureK;
        for (std::size_t j = i + 1; j < n; ++j) {
            const glm::vec3 diff = particles[i].Position - particles[j].Position;
            const float d = glm::length(diff);
            if (d > 1e-4f && d < h) {
                const float pj = std::max(0.0f, particles[j].Density - restDensity) * pressureK;
                const glm::vec3 dir = diff / d;
                const float fMag = ((pi + pj) * 0.5f) * (1.0f - d / h);
                forces[i] += dir * fMag;
                forces[j] -= dir * fMag;
            }
        }
    }

    for (std::size_t i = 0; i < n; ++i) {
        auto& p = particles[i];
        p.Velocity += forces[i] * fixedDeltaTime;
        p.Velocity *= 0.992f;
        p.Position += p.Velocity * fixedDeltaTime;
        for (int a = 0; a < 3; ++a) {
            if (p.Position[a] < boundsMin[a]) {
                p.Position[a] = boundsMin[a];
                p.Velocity[a] = std::abs(p.Velocity[a]) * 0.35f;
            } else if (p.Position[a] > boundsMax[a]) {
                p.Position[a] = boundsMax[a];
                p.Velocity[a] = -std::abs(p.Velocity[a]) * 0.35f;
            }
        }
    }
}

void PhysicsWorld::Step(Scene& scene,
                        const Input& input,
                        float deltaTime,
                        double elapsedTime,
                        CSharpRuntime* csRuntime) {
    StepScripts(scene, input, deltaTime, elapsedTime, csRuntime);
    StepPhysics(scene, deltaTime, elapsedTime);
    if (csRuntime) {
        for (const auto& col : m_LastCollisions) {
            const auto* a = scene.FindEntityData(col.EntityA);
            const auto* b = scene.FindEntityData(col.EntityB);
            if (!a || !b) continue;
            const char* method = col.IsTrigger ? "OnTriggerEnter" : "OnCollisionEnter";
            if (a->Script && a->Script->Enabled && csRuntime->HasCompiledClass(a->Script->ClassName)) {
                CSharpCollisionInfo info{b->Id, b->Name, col.Normal, col.ContactPoint, col.IsTrigger};
                csRuntime->InvokeLifecycle(scene, a->Id, a->Script->ClassName, method, &input, deltaTime, elapsedTime, &info);
            }
            if (b->Script && b->Script->Enabled && csRuntime->HasCompiledClass(b->Script->ClassName)) {
                CSharpCollisionInfo info{a->Id, a->Name, -col.Normal, col.ContactPoint, col.IsTrigger};
                csRuntime->InvokeLifecycle(scene, b->Id, b->Script->ClassName, method, &input, deltaTime, elapsedTime, &info);
            }
        }
    }
}

PhysicsDebugSnapshot PhysicsWorld::GetDebugSnapshot(const Scene& scene) const {
    PhysicsDebugSnapshot snap;
    snap.LastStepMs = m_LastStepMs;
    for (const auto& [id, ent] : scene.GetAllEntities()) {
        if (!ent.Active) continue;
        if (ent.Collider && ent.Collider->Enabled) {
            const AABB box = ComputeWorldAABB(ent);
            const bool isDyn = ent.Rigidbody && ent.Rigidbody->Enabled && ent.Rigidbody->Type == BodyType::Dynamic;
            const bool isTrig = ent.Collider->IsTrigger;
            if (isTrig) ++snap.TriggerCount;
            else if (isDyn) ++snap.ActiveDynamicBodies;
            else ++snap.StaticBodies;

            PhysicsDebugCollider col;
            col.EntityId = id;
            col.Shape = ent.Collider->Shape;
            col.Center = box.Center;
            col.HalfExtents = box.HalfExtents;
            col.Velocity = ent.Rigidbody ? ent.Rigidbody->Velocity : glm::vec3(0.0f);
            col.IsDynamic = isDyn;
            col.IsTrigger = isTrig;
            snap.Colliders.push_back(std::move(col));
        }
    }
    snap.Contacts.reserve(m_LastCollisions.size());
    for (const auto& c : m_LastCollisions) {
        snap.Contacts.push_back({c.ContactPoint, c.Normal, c.IsTrigger});
    }
    return snap;
}

} // namespace Orvex
