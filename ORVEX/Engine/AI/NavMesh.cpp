#include "Engine/AI/NavMesh.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <limits>
#include <utility>

namespace Orvex {

namespace {

struct GridNode {
    int Gx = 0;
    int Gz = 0;
    float G = 0.0f;
    float F = 0.0f;
};

struct ObstacleBox {
    float MinX = 0.0f;
    float MaxX = 0.0f;
    float MinZ = 0.0f;
    float MaxZ = 0.0f;
    float MinY = 0.0f;
    float MaxY = 0.0f;
};

std::pair<int, int> WorldToGrid(const NavMeshBakeData& nav, float wx, float wz) {
    const int gx = std::clamp(static_cast<int>(std::floor((wx - nav.OriginX) / std::max(0.1f, nav.CellSize))), 0, std::max(0, nav.GridWidth - 1));
    const int gz = std::clamp(static_cast<int>(std::floor((wz - nav.OriginZ) / std::max(0.1f, nav.CellSize))), 0, std::max(0, nav.GridDepth - 1));
    return {gx, gz};
}

bool FindNearestWalkable(const NavMeshBakeData& nav, int startGx, int startGz, int& outGx, int& outGz) {
    if (nav.GridWidth <= 0 || nav.GridDepth <= 0 || nav.Walkable.empty()) return false;
    if (nav.Walkable[static_cast<std::size_t>(startGz * nav.GridWidth + startGx)] == 1) {
        outGx = startGx;
        outGz = startGz;
        return true;
    }
    for (int r = 1; r <= 6; ++r) {
        for (int dz = -r; dz <= r; ++dz) {
            for (int dx = -r; dx <= r; ++dx) {
                const int nx = startGx + dx;
                const int nz = startGz + dz;
                if (nx >= 0 && nx < nav.GridWidth && nz >= 0 && nz < nav.GridDepth) {
                    if (nav.Walkable[static_cast<std::size_t>(nz * nav.GridWidth + nx)] == 1) {
                        outGx = nx;
                        outGz = nz;
                        return true;
                    }
                }
            }
        }
    }
    return false;
}

float SampleBilinearHeight(const std::vector<float>& heights, int w, int d, float u, float v) {
    if (w < 2 || d < 2 || static_cast<int>(heights.size()) < w * d) return 0.0f;
    const float fx = std::clamp(u, 0.0f, 1.0f) * static_cast<float>(w - 1);
    const float fz = std::clamp(v, 0.0f, 1.0f) * static_cast<float>(d - 1);
    const int x0 = static_cast<int>(std::floor(fx));
    const int z0 = static_cast<int>(std::floor(fz));
    const int x1 = std::min(w - 1, x0 + 1);
    const int z1 = std::min(d - 1, z0 + 1);
    const float tx = fx - static_cast<float>(x0);
    const float tz = fz - static_cast<float>(z0);

    const float h00 = heights[static_cast<std::size_t>(z0 * w + x0)];
    const float h10 = heights[static_cast<std::size_t>(z0 * w + x1)];
    const float h01 = heights[static_cast<std::size_t>(z1 * w + x0)];
    const float h11 = heights[static_cast<std::size_t>(z1 * w + x1)];

    const float hx0 = h00 + (h10 - h00) * tx;
    const float hx1 = h01 + (h11 - h01) * tx;
    return hx0 + (hx1 - hx0) * tz;
}

} // namespace

float NavMeshSystem::SampleTerrainHeight(const Scene& scene, float worldX, float worldZ) {
    float maxY = 0.0f;
    bool foundTerrain = false;
    for (const auto& [id, ent] : scene.GetAllEntities()) {
        (void)id;
        if (!ent.Active || !ent.MeshRenderer || !ent.MeshRenderer->Enabled) continue;
        if (ent.MeshRenderer->MeshType != PrimitiveMeshType::Terrain) continue;
        foundTerrain = true;

        const float width = std::max(1.0f, std::abs(ent.Transform.Scale.x));
        const float depth = std::max(1.0f, std::abs(ent.Transform.Scale.z));
        const float localX = worldX - ent.Transform.Position.x;
        const float localZ = worldZ - ent.Transform.Position.z;
        const float u = (localX / width) + 0.5f;
        const float v = (localZ / depth) + 0.5f;

        float h = 0.0f;
        if (!ent.MeshRenderer->HeightmapData.empty() && ent.MeshRenderer->HeightmapWidth >= 2 && ent.MeshRenderer->HeightmapDepth >= 2) {
            h = SampleBilinearHeight(ent.MeshRenderer->HeightmapData, ent.MeshRenderer->HeightmapWidth, ent.MeshRenderer->HeightmapDepth, u, v);
        } else {
            h = 0.35f * std::sin(worldX * 0.25f) * std::cos(worldZ * 0.25f);
        }
        maxY = std::max(maxY, ent.Transform.Position.y + h * ent.Transform.Scale.y);
    }
    return foundTerrain ? maxY : 0.0f;
}

NavMeshBakeData NavMeshSystem::BakeNavMesh(const Scene& scene, float halfExtent, float cellSize, float maxSlopeDeg) {
    const float resolvedCell = std::max(0.4f, cellSize);
    const float resolvedHalf = std::max(8.0f, halfExtent);
    const float clampedSlope = std::clamp(maxSlopeDeg, 5.0f, 75.0f);
    const float maxSlopeTan = std::tan(glm::radians(clampedSlope));

    const int gridW = std::max(8, static_cast<int>(std::floor((resolvedHalf * 2.0f) / resolvedCell)));
    const int gridD = gridW;
    const float originX = -resolvedHalf;
    const float originZ = -resolvedHalf;

    NavMeshBakeData out;
    out.Version = 1;
    out.CellSize = resolvedCell;
    out.GridWidth = gridW;
    out.GridDepth = gridD;
    out.OriginX = originX;
    out.OriginZ = originZ;
    out.Walkable.assign(static_cast<std::size_t>(gridW * gridD), 1);
    out.Heights.assign(static_cast<std::size_t>(gridW * gridD), 0.0f);

    std::vector<ObstacleBox> obstacles;
    for (const auto& [id, ent] : scene.GetAllEntities()) {
        (void)id;
        if (!ent.Active) continue;
        if (ent.MeshRenderer &&
            (ent.MeshRenderer->MeshType == PrimitiveMeshType::Terrain ||
             ent.MeshRenderer->MeshType == PrimitiveMeshType::WaterPlane)) {
            continue;
        }
        if (!ent.Collider || !ent.Collider->Enabled || ent.Collider->IsTrigger) continue;
        if (ent.Rigidbody && ent.Rigidbody->Enabled && ent.Rigidbody->Type != BodyType::Static) continue;

        const glm::vec3& p = ent.Transform.Position;
        const glm::vec3& s = ent.Transform.Scale;
        const glm::vec3& c = ent.Collider->Center;
        const float cx = p.x + c.x * s.x;
        const float cy = p.y + c.y * s.y;
        const float cz = p.z + c.z * s.z;
        const float hx = (ent.Collider->Shape == ColliderShape::Box)
            ? (ent.Collider->Size.x * std::abs(s.x)) * 0.5f + 0.35f
            : ent.Collider->Radius * std::max(std::abs(s.x), std::abs(s.z)) + 0.35f;
        const float hz = (ent.Collider->Shape == ColliderShape::Box)
            ? (ent.Collider->Size.z * std::abs(s.z)) * 0.5f + 0.35f
            : ent.Collider->Radius * std::max(std::abs(s.x), std::abs(s.z)) + 0.35f;
        const float hy = (ent.Collider->Shape == ColliderShape::Box)
            ? (ent.Collider->Size.y * std::abs(s.y)) * 0.5f
            : ent.Collider->Height * 0.5f * std::abs(s.y);

        if (hy < 0.25f && hx > 4.0f && hz > 4.0f) continue;

        obstacles.push_back({cx - hx, cx + hx, cz - hz, cz + hz, cy - hy, cy + hy});
    }

    const auto& env = scene.GetEnvironment();
    const float waterLevel = env.Water.Enabled ? env.Water.WaterLevel : -999.0f;

    int walkableCount = 0;
    for (int gz = 0; gz < gridD; ++gz) {
        for (int gx = 0; gx < gridW; ++gx) {
            const std::size_t idx = static_cast<std::size_t>(gz * gridW + gx);
            const float wx = originX + (static_cast<float>(gx) + 0.5f) * resolvedCell;
            const float wz = originZ + (static_cast<float>(gz) + 0.5f) * resolvedCell;
            const float h = SampleTerrainHeight(scene, wx, wz);
            out.Heights[idx] = std::round(h * 1000.0f) / 1000.0f;

            if (h < waterLevel - 0.15f) {
                out.Walkable[idx] = 0;
                continue;
            }

            const float hx1 = SampleTerrainHeight(scene, wx + resolvedCell * 0.5f, wz);
            const float hx0 = SampleTerrainHeight(scene, wx - resolvedCell * 0.5f, wz);
            const float hz1 = SampleTerrainHeight(scene, wx, wz + resolvedCell * 0.5f);
            const float hz0 = SampleTerrainHeight(scene, wx, wz - resolvedCell * 0.5f);
            const float slopeX = std::abs(hx1 - hx0) / resolvedCell;
            const float slopeZ = std::abs(hz1 - hz0) / resolvedCell;
            if (std::hypot(slopeX, slopeZ) > maxSlopeTan) {
                out.Walkable[idx] = 0;
                continue;
            }

            bool blocked = false;
            for (const auto& ob : obstacles) {
                if (wx >= ob.MinX && wx <= ob.MaxX && wz >= ob.MinZ && wz <= ob.MaxZ && ob.MaxY > h + 0.1f) {
                    blocked = true;
                    break;
                }
            }
            out.Walkable[idx] = blocked ? 0 : 1;
            if (!blocked) walkableCount++;
        }
    }

    out.WalkableCount = walkableCount;
    out.BakedAt = "2026-11-25T00:00:00Z";
    return out;
}

NavMeshBakeData NavMeshSystem::ApplyDynamicObstacles(const NavMeshBakeData& nav, const Scene& scene) {
    NavMeshBakeData out = nav;
    if (out.GridWidth <= 0 || out.GridDepth <= 0 || out.Walkable.empty()) return out;

    int walkableCount = out.WalkableCount;
    for (const auto& [id, ent] : scene.GetAllEntities()) {
        (void)id;
        if (!ent.Active || !ent.NavObstacle || !ent.NavObstacle->Enabled) continue;
        const auto& ob = *ent.NavObstacle;
        const glm::vec3& p = ent.Transform.Position;
        const glm::vec3& s = ent.Transform.Scale;
        const float hx = (ob.Shape == ColliderShape::Box)
            ? std::max(0.25f, ob.Size.x * std::abs(s.x) * 0.5f)
            : std::max(0.25f, ob.Radius * std::max(std::abs(s.x), std::abs(s.z)));
        const float hz = (ob.Shape == ColliderShape::Box)
            ? std::max(0.25f, ob.Size.z * std::abs(s.z) * 0.5f)
            : std::max(0.25f, ob.Radius * std::max(std::abs(s.x), std::abs(s.z)));

        for (int gz = 0; gz < out.GridDepth; ++gz) {
            const float wz = out.OriginZ + (static_cast<float>(gz) + 0.5f) * out.CellSize;
            if (wz < p.z - hz || wz > p.z + hz) continue;
            for (int gx = 0; gx < out.GridWidth; ++gx) {
                const float wx = out.OriginX + (static_cast<float>(gx) + 0.5f) * out.CellSize;
                if (wx < p.x - hx || wx > p.x + hx) continue;
                const std::size_t idx = static_cast<std::size_t>(gz * out.GridWidth + gx);
                if (idx < out.Walkable.size() && out.Walkable[idx] == 1) {
                    out.Walkable[idx] = 0;
                    walkableCount = std::max(0, walkableCount - 1);
                }
            }
        }
    }
    out.WalkableCount = walkableCount;
    return out;
}

std::vector<glm::vec3> NavMeshSystem::FindPath(const NavMeshBakeData& rawNav,
                                               const glm::vec3& start,
                                               const glm::vec3& goal,
                                               const Scene* sceneForDynamicObstacles) {
    const NavMeshBakeData carved = sceneForDynamicObstacles ? ApplyDynamicObstacles(rawNav, *sceneForDynamicObstacles) : rawNav;
    const NavMeshBakeData& nav = carved;
    const int W = nav.GridWidth;
    const int D = nav.GridDepth;
    const int total = W * D;
    if (W <= 0 || D <= 0 || static_cast<int>(nav.Walkable.size()) < total) return {};

    const auto [sRawX, sRawZ] = WorldToGrid(nav, start.x, start.z);
    const auto [gRawX, gRawZ] = WorldToGrid(nav, goal.x, goal.z);

    int sx = 0, sz = 0, gx = 0, gz = 0;
    if (!FindNearestWalkable(nav, sRawX, sRawZ, sx, sz) || !FindNearestWalkable(nav, gRawX, gRawZ, gx, gz)) {
        return {};
    }

    const int startIdx = sz * W + sx;
    const int goalIdx = gz * W + gx;
    if (startIdx == goalIdx) {
        const float hy = static_cast<std::size_t>(goalIdx) < nav.Heights.size() ? nav.Heights[static_cast<std::size_t>(goalIdx)] : goal.y;
        return {{goal.x, hy, goal.z}};
    }

    // Map OffMeshLinks to grid portal edges
    std::vector<std::pair<int, std::pair<int, float>>> portalEdges;
    portalEdges.reserve(nav.OffMeshLinks.size() * 2);
    for (const auto& link : nav.OffMeshLinks) {
        const auto [asx, asz] = WorldToGrid(nav, link.Start.x, link.Start.z);
        const auto [aex, aez] = WorldToGrid(nav, link.End.x, link.End.z);
        int lsx = 0, lsz = 0, lex = 0, lez = 0;
        if (FindNearestWalkable(nav, asx, asz, lsx, lsz) && FindNearestWalkable(nav, aex, aez, lex, lez)) {
            const int sCell = lsz * W + lsx;
            const int eCell = lez * W + lex;
            const float cost = std::max(0.25f, link.CostOverride);
            portalEdges.push_back({sCell, {eCell, cost}});
            if (link.Bidirectional) {
                portalEdges.push_back({eCell, {sCell, cost}});
            }
        }
    }

    std::vector<uint8_t> closed(static_cast<std::size_t>(total), 0);
    std::vector<float> gScore(static_cast<std::size_t>(total), std::numeric_limits<float>::infinity());
    std::vector<int> parent(static_cast<std::size_t>(total), -1);
    gScore[static_cast<std::size_t>(startIdx)] = 0.0f;

    std::vector<GridNode> open;
    open.push_back({sx, sz, 0.0f, std::hypot(static_cast<float>(gx - sx), static_cast<float>(gz - sz))});

    static constexpr std::array<std::array<float, 3>, 8> kDirs{{
        {1.0f, 0.0f, 1.0f},
        {-1.0f, 0.0f, 1.0f},
        {0.0f, 1.0f, 1.0f},
        {0.0f, -1.0f, 1.0f},
        {1.0f, 1.0f, 1.4142135f},
        {-1.0f, 1.0f, 1.4142135f},
        {1.0f, -1.0f, 1.4142135f},
        {-1.0f, -1.0f, 1.4142135f}
    }};

    bool found = false;
    int iterations = 0;
    const int maxIter = total * 2;

    while (!open.empty() && iterations++ < maxIter) {
        std::size_t bestPos = 0;
        for (std::size_t i = 1; i < open.size(); ++i) {
            if (open[i].F < open[bestPos].F) bestPos = i;
        }
        const GridNode curr = open[bestPos];
        open.erase(open.begin() + static_cast<std::ptrdiff_t>(bestPos));

        const int currIdx = curr.Gz * W + curr.Gx;
        if (currIdx == goalIdx) {
            found = true;
            break;
        }
        if (closed[static_cast<std::size_t>(currIdx)]) continue;
        closed[static_cast<std::size_t>(currIdx)] = 1;

        for (const auto& d : kDirs) {
            const int dx = static_cast<int>(d[0]);
            const int dz = static_cast<int>(d[1]);
            const float stepCost = d[2];

            const int nx = curr.Gx + dx;
            const int nz = curr.Gz + dz;
            if (nx < 0 || nx >= W || nz < 0 || nz >= D) continue;
            const int nIdx = nz * W + nx;
            if (closed[static_cast<std::size_t>(nIdx)] || nav.Walkable[static_cast<std::size_t>(nIdx)] != 1) continue;

            if (dx != 0 && dz != 0) {
                if (nav.Walkable[static_cast<std::size_t>(curr.Gz * W + nx)] != 1 ||
                    nav.Walkable[static_cast<std::size_t>(nz * W + curr.Gx)] != 1) {
                    continue;
                }
            }

            const float tentativeG = curr.G + stepCost;
            if (tentativeG < gScore[static_cast<std::size_t>(nIdx)]) {
                gScore[static_cast<std::size_t>(nIdx)] = tentativeG;
                parent[static_cast<std::size_t>(nIdx)] = currIdx;
                const float h = std::hypot(static_cast<float>(gx - nx), static_cast<float>(gz - nz));
                open.push_back({nx, nz, tentativeG, tentativeG + h});
            }
        }

        for (const auto& edge : portalEdges) {
            if (edge.first != currIdx) continue;
            const int nIdx = edge.second.first;
            if (closed[static_cast<std::size_t>(nIdx)]) continue;
            const float tentativeG = curr.G + edge.second.second;
            if (tentativeG < gScore[static_cast<std::size_t>(nIdx)]) {
                gScore[static_cast<std::size_t>(nIdx)] = tentativeG;
                parent[static_cast<std::size_t>(nIdx)] = currIdx;
                const int nx = nIdx % W;
                const int nz = nIdx / W;
                const float h = std::hypot(static_cast<float>(gx - nx), static_cast<float>(gz - nz));
                open.push_back({nx, nz, tentativeG, tentativeG + h});
            }
        }
    }

    if (!found) return {};

    std::vector<glm::vec3> rawPath;
    int trace = goalIdx;
    while (trace != -1 && trace != startIdx) {
        const int tx = trace % W;
        const int tz = trace / W;
        const float wx = nav.OriginX + (static_cast<float>(tx) + 0.5f) * nav.CellSize;
        const float wz = nav.OriginZ + (static_cast<float>(tz) + 0.5f) * nav.CellSize;
        const float wy = static_cast<std::size_t>(trace) < nav.Heights.size() ? nav.Heights[static_cast<std::size_t>(trace)] : 0.0f;
        rawPath.emplace_back(wx, wy, wz);
        trace = parent[static_cast<std::size_t>(trace)];
    }
    std::reverse(rawPath.begin(), rawPath.end());
    if (!rawPath.empty()) {
        const float gy = static_cast<std::size_t>(goalIdx) < nav.Heights.size() ? nav.Heights[static_cast<std::size_t>(goalIdx)] : goal.y;
        rawPath.back() = {goal.x, gy, goal.z};
    }
    return rawPath;
}

void NavMeshSystem::StepAgents(Scene& scene, float deltaTime) {
    if (deltaTime <= 0.0f) return;
    const auto& nav = scene.GetNavMesh();

    // Collect neighbor agent positions for RVO separation steering
    std::vector<std::pair<UUID, std::pair<glm::vec3, float>>> neighborAgents;
    for (const auto& [id, ent] : scene.GetAllEntities()) {
        if (ent.Active && ent.NavMeshAgent && ent.NavMeshAgent->Enabled) {
            neighborAgents.push_back({id, {ent.Transform.Position, std::max(0.25f, ent.NavMeshAgent->AvoidanceRadius)}});
        }
    }

    for (auto& [id, entity] : scene.GetAllEntitiesMutable()) {
        if (!entity.Active || !entity.NavMeshAgent || !entity.NavMeshAgent->Enabled) continue;
        auto& agent = *entity.NavMeshAgent;
        if (!agent.HasDestination) {
            agent.RemainingDistance = 0.0f;
            continue;
        }

        if (agent.CurrentPath.empty()) {
            agent.CurrentPath = nav.has_value()
                ? FindPath(*nav, entity.Transform.Position, agent.Destination, &scene)
                : std::vector<glm::vec3>{agent.Destination};
            if (agent.CurrentPath.empty()) {
                agent.CurrentPath.push_back(agent.Destination);
            }
        }

        const glm::vec3 waypoint = agent.CurrentPath.front();
        const float dx = waypoint.x - entity.Transform.Position.x;
        const float dz = waypoint.z - entity.Transform.Position.z;
        const float dist = std::hypot(dx, dz);

        const float destDx = agent.Destination.x - entity.Transform.Position.x;
        const float destDz = agent.Destination.z - entity.Transform.Position.z;
        const float totalDist = std::hypot(destDx, destDz);
        agent.RemainingDistance = totalDist;

        if (totalDist <= std::max(0.1f, agent.StoppingDistance)) {
            agent.CurrentPath.clear();
            agent.RemainingDistance = 0.0f;
            continue;
        }

        if (dist < 0.35f && agent.CurrentPath.size() > 1) {
            agent.CurrentPath.erase(agent.CurrentPath.begin());
            continue;
        }

        if (dist > 0.001f) {
            float dirX = dx / dist;
            float dirZ = dz / dist;

            if (agent.AvoidanceEnabled) {
                float avoidX = 0.0f;
                float avoidZ = 0.0f;
                for (const auto& [otherId, info] : neighborAgents) {
                    if (otherId == id) continue;
                    const float rx = entity.Transform.Position.x - info.first.x;
                    const float rz = entity.Transform.Position.z - info.first.z;
                    const float sepDist = std::hypot(rx, rz);
                    const float minSep = agent.AvoidanceRadius + info.second;
                    if (sepDist > 1e-4f && sepDist < minSep) {
                        const float push = ((minSep - sepDist) / minSep) * std::max(0.5f, agent.MaxAvoidanceForce);
                        avoidX += (rx / sepDist) * push;
                        avoidZ += (rz / sepDist) * push;
                    }
                }
                const float vx = dirX * std::max(0.1f, agent.Speed) + avoidX;
                const float vz = dirZ * std::max(0.1f, agent.Speed) + avoidZ;
                const float vLen = std::hypot(vx, vz);
                if (vLen > 1e-4f) {
                    dirX = vx / vLen;
                    dirZ = vz / vLen;
                }
            }

            const float step = std::min(dist, std::max(0.1f, agent.Speed) * deltaTime);
            entity.Transform.Position.x += dirX * step;
            entity.Transform.Position.z += dirZ * step;
            const float groundY = SampleTerrainHeight(scene, entity.Transform.Position.x, entity.Transform.Position.z);
            const float halfH = entity.Collider ? entity.Collider->Height * 0.5f : 0.0f;
            entity.Transform.Position.y = groundY + halfH * 0.5f;

            const float targetYawDeg = glm::degrees(std::atan2(dirX, dirZ));
            float currYaw = entity.Transform.RotationEulerDeg.y;
            float diff = std::fmod(targetYawDeg - currYaw + 540.0f, 360.0f) - 180.0f;
            const float maxTurn = std::max(30.0f, agent.AngularSpeed) * deltaTime;
            if (std::abs(diff) > maxTurn) diff = (diff >= 0.0f ? 1.0f : -1.0f) * maxTurn;
            entity.Transform.RotationEulerDeg.y = currYaw + diff;
        }
    }
}

void NavMeshSystem::SetAgentDestination(Scene& scene, UUID entityId, const glm::vec3& destination) {
    EntityData* ent = scene.FindEntityData(entityId);
    if (!ent || !ent->NavMeshAgent) return;
    ent->NavMeshAgent->HasDestination = true;
    ent->NavMeshAgent->Destination = destination;
    if (scene.GetNavMesh().has_value()) {
        ent->NavMeshAgent->CurrentPath = FindPath(*scene.GetNavMesh(), ent->Transform.Position, destination, &scene);
    } else {
        ent->NavMeshAgent->CurrentPath = {destination};
    }
}

} // namespace Orvex
