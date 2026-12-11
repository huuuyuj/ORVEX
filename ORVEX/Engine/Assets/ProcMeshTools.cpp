#include "Engine/Assets/ProcMeshTools.h"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <random>
#include <unordered_map>

namespace Orvex {

SimpleMeshData ProcMeshTools::SimplifyAutoLOD(const SimpleMeshData& source, float cellSize) {
    SimpleMeshData out;
    if (source.Vertices.empty() || source.Indices.empty()) return out;
    const float invCell = 1.0f / std::max(0.01f, cellSize);

    struct CellKeyHash {
        std::size_t operator()(const glm::ivec3& k) const noexcept {
            const uint64_t h1 = static_cast<uint64_t>(k.x) * 73856093ULL;
            const uint64_t h2 = static_cast<uint64_t>(k.y) * 19349663ULL;
            const uint64_t h3 = static_cast<uint64_t>(k.z) * 83492791ULL;
            return static_cast<std::size_t>(h1 ^ h2 ^ h3);
        }
    };

    std::unordered_map<glm::ivec3, uint32_t, CellKeyHash> clusterMap;
    std::vector<uint32_t> remap(source.Vertices.size(), 0);
    std::vector<glm::vec3> sumPos;
    std::vector<uint32_t> counts;

    for (std::size_t i = 0; i < source.Vertices.size(); ++i) {
        const glm::vec3& v = source.Vertices[i];
        const glm::ivec3 cell(
            static_cast<int>(std::floor(v.x * invCell)),
            static_cast<int>(std::floor(v.y * invCell)),
            static_cast<int>(std::floor(v.z * invCell))
        );
        auto it = clusterMap.find(cell);
        if (it == clusterMap.end()) {
            const uint32_t newIdx = static_cast<uint32_t>(sumPos.size());
            clusterMap.emplace(cell, newIdx);
            sumPos.push_back(v);
            counts.push_back(1);
            remap[i] = newIdx;
        } else {
            const uint32_t idx = it->second;
            sumPos[idx] += v;
            counts[idx]++;
            remap[i] = idx;
        }
    }

    out.Vertices.resize(sumPos.size());
    for (std::size_t i = 0; i < sumPos.size(); ++i) {
        out.Vertices[i] = sumPos[i] / static_cast<float>(counts[i]);
    }

    for (std::size_t i = 0; i + 2 < source.Indices.size(); i += 3) {
        const uint32_t a = remap[source.Indices[i]];
        const uint32_t b = remap[source.Indices[i + 1]];
        const uint32_t c = remap[source.Indices[i + 2]];
        if (a != b && b != c && a != c) {
            out.Indices.push_back(a);
            out.Indices.push_back(b);
            out.Indices.push_back(c);
        }
    }
    return out;
}

std::vector<VoronoiShard> ProcMeshTools::GenerateVoronoiFracture(const glm::vec3& center,
                                                                 const glm::vec3& halfExtents,
                                                                 int shardCount,
                                                                 uint32_t seed) {
    std::vector<VoronoiShard> shards;
    const int count = std::clamp(shardCount, 2, 64);
    std::mt19937 rng(seed);
    std::uniform_real_distribution<float> dist(-0.85f, 0.85f);

    const float scaleFactor = 1.0f / std::cbrt(static_cast<float>(count));
    for (int i = 0; i < count; ++i) {
        const glm::vec3 offset(dist(rng) * halfExtents.x, dist(rng) * halfExtents.y, dist(rng) * halfExtents.z);
        glm::vec3 dir = offset + glm::vec3(0.0f, 0.25f, 0.0f);
        const float len = glm::length(dir);
        dir = len > 1e-4f ? (dir / len) : glm::vec3(0.0f, 1.0f, 0.0f);
        shards.push_back({center + offset, glm::max(halfExtents * scaleFactor, glm::vec3(0.08f)), dir});
    }
    return shards;
}

void ProcMeshTools::ApplyHydraulicErosion(std::vector<float>& heightmap,
                                          int width,
                                          int depth,
                                          int iterations,
                                          float rainRate) {
    if (width < 3 || depth < 3 || static_cast<int>(heightmap.size()) < width * depth) return;
    std::mt19937 rng(9001u);
    std::uniform_int_distribution<int> rx(1, width - 2);
    std::uniform_int_distribution<int> rz(1, depth - 2);
    const float sedimentCap = std::clamp(rainRate, 0.01f, 0.4f);

    for (int iter = 0; iter < iterations; ++iter) {
        int x = rx(rng);
        int z = rz(rng);
        float carried = 0.0f;
        for (int step = 0; step < 18; ++step) {
            const int idx = z * width + x;
            const float curH = heightmap[static_cast<std::size_t>(idx)];
            int bestX = x;
            int bestZ = z;
            float lowestH = curH;
            static constexpr int kDx[4] = {1, -1, 0, 0};
            static constexpr int kDz[4] = {0, 0, 1, -1};
            for (int d = 0; d < 4; ++d) {
                const int nx = std::clamp(x + kDx[d], 0, width - 1);
                const int nz = std::clamp(z + kDz[d], 0, depth - 1);
                const float nh = heightmap[static_cast<std::size_t>(nz * width + nx)];
                if (nh < lowestH) {
                    lowestH = nh;
                    bestX = nx;
                    bestZ = nz;
                }
            }
            if (bestX == x && bestZ == z) {
                heightmap[static_cast<std::size_t>(idx)] += carried * 0.5f;
                break;
            }
            const float slope = curH - lowestH;
            const float erode = std::min(slope * 0.35f, sedimentCap);
            heightmap[static_cast<std::size_t>(idx)] -= erode;
            carried += erode * 0.85f;
            x = bestX;
            z = bestZ;
        }
    }
}

SimpleMeshData ProcMeshTools::ExtractVoxelSurface(const std::vector<float>& densityField,
                                                  int dimX, int dimY, int dimZ,
                                                  float isoLevel,
                                                  float voxelSize) {
    SimpleMeshData out;
    if (dimX < 2 || dimY < 2 || dimZ < 2 ||
        static_cast<int>(densityField.size()) < dimX * dimY * dimZ) {
        return out;
    }
    auto at = [&](int x, int y, int z) -> float {
        return densityField[static_cast<std::size_t>((z * dimY + y) * dimX + x)];
    };

    for (int z = 0; z < dimZ - 1; ++z) {
        for (int y = 0; y < dimY - 1; ++y) {
            for (int x = 0; x < dimX - 1; ++x) {
                const float c0 = at(x, y, z);
                const float cx = at(x + 1, y, z);
                const float cy = at(x, y + 1, z);
                const float cz = at(x, y, z + 1);
                const bool inside = c0 > isoLevel;
                if (inside != (cx > isoLevel) || inside != (cy > isoLevel) || inside != (cz > isoLevel)) {
                    const uint32_t base = static_cast<uint32_t>(out.Vertices.size());
                    const glm::vec3 p(static_cast<float>(x) * voxelSize,
                                      static_cast<float>(y) * voxelSize,
                                      static_cast<float>(z) * voxelSize);
                    out.Vertices.push_back(p);
                    out.Vertices.push_back(p + glm::vec3(voxelSize, 0.0f, 0.0f));
                    out.Vertices.push_back(p + glm::vec3(0.0f, voxelSize, 0.0f));
                    out.Indices.push_back(base);
                    out.Indices.push_back(base + 1);
                    out.Indices.push_back(base + 2);
                }
            }
        }
    }
    return out;
}

} // namespace Orvex
