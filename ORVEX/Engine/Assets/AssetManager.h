#pragma once

#include "Engine/Assets/AssetPipeline.h"
#include "Engine/Scene/Components.h"

#include <cstdint>
#include <filesystem>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>

namespace Orvex {

class Logger;
class Mesh;
class Texture;

enum class AssetFormatType {
    Unknown = 0,
    Model3D,
    Texture,
    Audio,
    Video,
    Script,
    Scene,
    Material
};

struct AssetMetaRecord {
    std::string Uuid;
    std::string RelativePath;
    AssetFormatType FormatType = AssetFormatType::Unknown;
    std::string Extension;
    std::string Importer;
    float ScaleFactor = 1.0f;
    bool GenerateNormals = true;
    TextureCompressionPreset CompressionPreset = TextureCompressionPreset::None;
    std::string AddressableKey;
    std::string BundleGroup = "default";
    int LodCount = 1;
};

struct ObjMeshData {
    std::vector<float> Positions;
    std::vector<float> Normals;
    std::vector<float> TexCoords;
    std::vector<uint32_t> Indices;
};

class AssetManager {
public:
    explicit AssetManager(Logger& logger);
    ~AssetManager() = default;

    AssetManager(const AssetManager&) = delete;
    AssetManager& operator=(const AssetManager&) = delete;

    [[nodiscard]] std::shared_ptr<Mesh> GetPrimitiveMesh(PrimitiveMeshType type);
    [[nodiscard]] std::shared_ptr<Texture> GetWhiteTexture();
    [[nodiscard]] std::shared_ptr<Texture> LoadTexture(const std::string& path);
    void InvalidateAsset(const std::string& path);

    [[nodiscard]] static AssetFormatType ClassifyExtension(const std::filesystem::path& filepath);
    [[nodiscard]] static AssetMetaRecord EnsureAssetMeta(const std::filesystem::path& assetFilePath,
                                                         const std::filesystem::path& projectRoot);
    [[nodiscard]] static bool ParseObjGeometry(const std::filesystem::path& objPath, ObjMeshData& outData);
    [[nodiscard]] static bool ConvertBlendViaBlenderCLI(const std::filesystem::path& blendPath,
                                                        const std::filesystem::path& outputGlbPath,
                                                        std::string& outDiagnostic);

    void ClearUnused();

private:
    Logger& m_Logger;
    std::shared_ptr<Mesh> m_CubeMesh;
    std::shared_ptr<Mesh> m_SphereMesh;
    std::shared_ptr<Mesh> m_PlaneMesh;
    std::shared_ptr<Mesh> m_CylinderMesh;
    std::shared_ptr<Texture> m_WhiteTexture;
    std::unordered_map<std::string, std::shared_ptr<Texture>> m_TextureCache;
};

} // namespace Orvex
