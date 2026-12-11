#pragma once

#include "Engine/Core/UUID.h"
#include "Engine/Scene/Components.h"
#include "Engine/Scene/Scene.h"

#include <glm/glm.hpp>
#include <vector>

namespace Orvex {

class NavMeshSystem {
public:
    [[nodiscard]] static float SampleTerrainHeight(const Scene& scene, float worldX, float worldZ);
    [[nodiscard]] static NavMeshBakeData BakeNavMesh(const Scene& scene,
                                                     float halfExtent = 24.0f,
                                                     float cellSize = 0.75f,
                                                     float maxSlopeDeg = 42.0f);
    [[nodiscard]] static NavMeshBakeData ApplyDynamicObstacles(const NavMeshBakeData& nav, const Scene& scene);
    [[nodiscard]] static std::vector<glm::vec3> FindPath(const NavMeshBakeData& nav,
                                                         const glm::vec3& start,
                                                         const glm::vec3& goal,
                                                         const Scene* sceneForDynamicObstacles = nullptr);
    static void StepAgents(Scene& scene, float deltaTime);
    static void SetAgentDestination(Scene& scene, UUID entityId, const glm::vec3& destination);
};

} // namespace Orvex
