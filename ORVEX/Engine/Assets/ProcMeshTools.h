#pragma once

#include <glm/glm.hpp>
#include <cstdint>
#include <vector>

namespace Orvex {

struct SimpleMeshData {
    std::vector<glm::vec3> Vertices;
    std::vector<uint32_t> Indices;
};

struct VoronoiShard {
    glm::vec3 Center{0.0f};
    glm::vec3 HalfExtents{0.25f};
    glm::vec3 ImpulseDir{0.0f, 1.0f, 0.0f};
};

class ProcMeshTools {
public:
    // Auto-LOD vertex clustering mesh simplification
    [[nodiscard]] static SimpleMeshData SimplifyAutoLOD(const SimpleMeshData& source, float cellSize);

    // Procedural Voronoi fracture shards from a bounding volume
    [[nodiscard]] static std::vector<VoronoiShard> GenerateVoronoiFracture(const glm::vec3& center,
                                                                           const glm::vec3& halfExtents,
                                                                           int shardCount = 8,
                                                                           uint32_t seed = 42u);

    // Hydraulic terrain droplet erosion on heightmap
    static void ApplyHydraulicErosion(std::vector<float>& heightmap, int width, int depth, int iterations = 250, float rainRate = 0.08f);

    // Voxel scalar field Marching Cubes surface count estimation & triangle generation
    [[nodiscard]] static SimpleMeshData ExtractVoxelSurface(const std::vector<float>& densityField,
                                                            int dimX, int dimY, int dimZ,
                                                            float isoLevel = 0.0f,
                                                            float voxelSize = 0.5f);
};

} // namespace Orvex
