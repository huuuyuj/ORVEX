#pragma once

#include "Engine/Core/UUID.h"
#include "Engine/Scene/Entity.h"

#include <glm/glm.hpp>
#include <cstddef>
#include <cstdint>
#include <unordered_map>
#include <vector>

namespace Orvex {

enum EcsArchetypeFlags : std::uint32_t {
    EcsArchActive     = 1u << 0,
    EcsArchTransform  = 1u << 1,
    EcsArchRigidbody  = 1u << 2,
    EcsArchCollider   = 1u << 3,
    EcsArchAI         = 1u << 4,
    EcsArchParticles  = 1u << 5,
    EcsArchRender     = 1u << 6
};

/**
 * C++20 Hybrid ECS Sparse-Set + Structure-of-Arrays (SoA) Registry.
 * Mirrors the Web HybridEcsWorld TypedArray architecture for >10,000 entities
 * with contiguous memory layout and cache-friendly transform & kinematic loops.
 */
class EcsRegistry {
public:
    void Clear() {
        m_EntityToDense.clear();
        m_DenseToEntity.clear();
        m_ArchetypeMasks.clear();
        m_ParentDense.clear();
        m_LocalPositions.clear();
        m_LocalRotationsDeg.clear();
        m_LocalScales.clear();
        m_WorldMatrices.clear();
        m_Velocities.clear();
        m_InvMass.clear();
        m_Drag.clear();
        m_DirtyTransforms.clear();
    }

    void SyncFromEntities(const std::unordered_map<UUID, EntityData>& entities) {
        Clear();
        const std::size_t n = entities.size();
        m_DenseToEntity.reserve(n);
        m_ArchetypeMasks.reserve(n);
        m_ParentDense.reserve(n);
        m_LocalPositions.reserve(n);
        m_LocalRotationsDeg.reserve(n);
        m_LocalScales.reserve(n);
        m_WorldMatrices.reserve(n);
        m_Velocities.reserve(n);
        m_InvMass.reserve(n);
        m_Drag.reserve(n);
        m_DirtyTransforms.reserve(n);

        for (const auto& [id, ent] : entities) {
            const std::size_t idx = m_DenseToEntity.size();
            m_EntityToDense[id] = idx;
            m_DenseToEntity.push_back(id);

            std::uint32_t mask = EcsArchTransform;
            if (ent.Active) mask |= EcsArchActive;
            if (ent.Rigidbody && ent.Rigidbody->Enabled) mask |= EcsArchRigidbody;
            if (ent.Collider && ent.Collider->Enabled) mask |= EcsArchCollider;
            if (ent.NavMeshAgent && ent.NavMeshAgent->Enabled) mask |= EcsArchAI;
            if (ent.ParticleEmitter && ent.ParticleEmitter->Enabled) mask |= EcsArchParticles;
            if (ent.MeshRenderer && ent.MeshRenderer->Enabled) mask |= EcsArchRender;
            m_ArchetypeMasks.push_back(mask);

            m_ParentDense.push_back(-1);
            m_LocalPositions.push_back(ent.Transform.Position);
            m_LocalRotationsDeg.push_back(ent.Transform.RotationEulerDeg);
            m_LocalScales.push_back(ent.Transform.Scale);
            m_WorldMatrices.push_back(ent.Transform.LocalMatrix());

            if (ent.Rigidbody) {
                m_Velocities.push_back(ent.Rigidbody->Velocity);
                const float invM = (ent.Rigidbody->Type == BodyType::Dynamic && ent.Rigidbody->Mass > 0.0f)
                    ? (1.0f / ent.Rigidbody->Mass)
                    : 0.0f;
                m_InvMass.push_back(invM);
                m_Drag.push_back(ent.Rigidbody->Drag);
            } else {
                m_Velocities.emplace_back(0.0f);
                m_InvMass.push_back(0.0f);
                m_Drag.push_back(0.0f);
            }
            m_DirtyTransforms.push_back(1);
        }

        for (std::size_t i = 0; i < m_DenseToEntity.size(); ++i) {
            auto it = entities.find(m_DenseToEntity[i]);
            if (it != entities.end() && it->second.ParentId.IsValid()) {
                auto pIt = m_EntityToDense.find(it->second.ParentId);
                if (pIt != m_EntityToDense.end()) {
                    m_ParentDense[i] = static_cast<std::int32_t>(pIt->second);
                }
            }
        }
    }

    template <typename Fn>
    std::size_t ForEachArchetype(std::uint32_t requiredMask, Fn&& visitor) const {
        std::size_t visited = 0;
        for (std::size_t i = 0; i < m_ArchetypeMasks.size(); ++i) {
            if ((m_ArchetypeMasks[i] & requiredMask) == requiredMask) {
                visitor(i, m_DenseToEntity[i]);
                ++visited;
            }
        }
        return visited;
    }

    [[nodiscard]] std::size_t Count() const noexcept { return m_DenseToEntity.size(); }
    [[nodiscard]] const std::vector<glm::vec3>& Positions() const noexcept { return m_LocalPositions; }
    [[nodiscard]] const std::vector<glm::mat4>& WorldMatrices() const noexcept { return m_WorldMatrices; }

private:
    std::unordered_map<UUID, std::size_t> m_EntityToDense;
    std::vector<UUID> m_DenseToEntity;
    std::vector<std::uint32_t> m_ArchetypeMasks;
    std::vector<std::int32_t> m_ParentDense;
    std::vector<glm::vec3> m_LocalPositions;
    std::vector<glm::vec3> m_LocalRotationsDeg;
    std::vector<glm::vec3> m_LocalScales;
    std::vector<glm::mat4> m_WorldMatrices;
    std::vector<glm::vec3> m_Velocities;
    std::vector<float> m_InvMass;
    std::vector<float> m_Drag;
    std::vector<std::uint8_t> m_DirtyTransforms;
};

} // namespace Orvex
