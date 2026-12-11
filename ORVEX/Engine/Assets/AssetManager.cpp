#include "Engine/Assets/AssetManager.h"
#include "Engine/Core/Logger.h"
#include "Engine/Core/UUID.h"
#include "Engine/Renderer/Mesh.h"
#include "Engine/Renderer/Texture.h"

#include <nlohmann/json.hpp>
#include <algorithm>
#include <cctype>
#include <cstdlib>
#include <fstream>
#include <sstream>

namespace Orvex {

using json = nlohmann::json;

namespace {

std::string ToLowerExt(std::string s) {
    std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    return s;
}

const char* FormatTypeToImporter(AssetFormatType t, const std::string& ext) {
    switch (t) {
        case AssetFormatType::Model3D:
            if (ext == ".blend") return "BlenderCliGltfBridge";
            return "AssimpThreeUniversalMeshImporter";
        case AssetFormatType::Texture: return "TextureImporter";
        case AssetFormatType::Audio: return "AudioClipImporter";
        case AssetFormatType::Video: return "VideoClipImporter";
        case AssetFormatType::Script: return "DotNet10CSharpScriptImporter";
        case AssetFormatType::Scene: return "OrvexSceneImporter";
        case AssetFormatType::Material: return "PbrMaterialImporter";
        case AssetFormatType::Unknown: return "DefaultAssetImporter";
    }
    return "DefaultAssetImporter";
}

} // namespace

AssetManager::AssetManager(Logger& logger)
    : m_Logger(logger) {
    m_CubeMesh = Mesh::CreateCube();
    m_SphereMesh = Mesh::CreateSphere();
    m_PlaneMesh = Mesh::CreatePlane();
    m_CylinderMesh = Mesh::CreateCylinder();
    m_WhiteTexture = Texture::CreateWhite1x1();
    m_Logger.Info("AssetManager", "Built primitive mesh library (Cube, Sphere, Plane, Cylinder)");
}

std::shared_ptr<Mesh> AssetManager::GetPrimitiveMesh(PrimitiveMeshType type) {
    switch (type) {
        case PrimitiveMeshType::Cube: return m_CubeMesh;
        case PrimitiveMeshType::Sphere: return m_SphereMesh;
        case PrimitiveMeshType::Plane: return m_PlaneMesh;
        case PrimitiveMeshType::Cylinder: return m_CylinderMesh;
        default: return m_CubeMesh;
    }
}

std::shared_ptr<Texture> AssetManager::GetWhiteTexture() {
    return m_WhiteTexture;
}

std::shared_ptr<Texture> AssetManager::LoadTexture(const std::string& path) {
    if (path.empty()) return m_WhiteTexture;
    if (auto it = m_TextureCache.find(path); it != m_TextureCache.end()) {
        return it->second;
    }

    auto tex = Texture::LoadFromFile(path);
    if (!tex) {
        m_Logger.Warn("AssetManager", "Failed to load texture '" + path + "', falling back to 1x1 white");
        return m_WhiteTexture;
    }
    m_TextureCache.emplace(path, tex);
    m_Logger.Info("AssetManager", "Loaded texture: " + path);
    return tex;
}

void AssetManager::InvalidateAsset(const std::string& path) {
    if (path.empty()) return;
    if (m_TextureCache.erase(path) > 0) {
        m_Logger.Info("AssetManager", "Hot-reload evicted cached texture: " + path);
    }
}

AssetFormatType AssetManager::ClassifyExtension(const std::filesystem::path& filepath) {
    const std::string ext = ToLowerExt(filepath.extension().string());
    if (ext == ".fbx" || ext == ".gltf" || ext == ".glb" || ext == ".obj" || ext == ".mtl" ||
        ext == ".dae" || ext == ".stl" || ext == ".ply" || ext == ".blend") {
        return AssetFormatType::Model3D;
    }
    if (ext == ".png" || ext == ".jpg" || ext == ".jpeg" || ext == ".tga" || ext == ".bmp" ||
        ext == ".hdr" || ext == ".exr" || ext == ".dds" || ext == ".ktx2") {
        return AssetFormatType::Texture;
    }
    if (ext == ".wav" || ext == ".mp3" || ext == ".ogg" || ext == ".flac") {
        return AssetFormatType::Audio;
    }
    if (ext == ".mp4") {
        return AssetFormatType::Video;
    }
    if (ext == ".cs") {
        return AssetFormatType::Script;
    }
    if (ext == ".orvexscene") {
        return AssetFormatType::Scene;
    }
    if (ext == ".mat" || ext == ".orvexmat") {
        return AssetFormatType::Material;
    }
    return AssetFormatType::Unknown;
}

AssetMetaRecord AssetManager::EnsureAssetMeta(const std::filesystem::path& assetFilePath,
                                              const std::filesystem::path& projectRoot) {
    AssetMetaRecord rec;
    rec.Extension = ToLowerExt(assetFilePath.extension().string());
    rec.FormatType = ClassifyExtension(assetFilePath);
    rec.RelativePath = std::filesystem::relative(assetFilePath, projectRoot).lexically_normal().generic_string();
    rec.Importer = FormatTypeToImporter(rec.FormatType, rec.Extension);
    rec.CompressionPreset = (rec.FormatType == AssetFormatType::Texture)
        ? TextureCompressionPreset::KTX2_Basis
        : TextureCompressionPreset::None;
    rec.AddressableKey = rec.RelativePath;
    rec.BundleGroup = (rec.FormatType == AssetFormatType::Scene) ? "scenes" : "default";
    rec.LodCount = (rec.FormatType == AssetFormatType::Model3D) ? 3 : 1;

    const std::filesystem::path metaPath(assetFilePath.string() + ".meta");
    if (std::filesystem::exists(metaPath)) {
        std::ifstream in(metaPath);
        if (in.is_open()) {
            try {
                json j;
                in >> j;
                rec.Uuid = j.value("uuid", UUID{}.ToString());
                rec.ScaleFactor = j.value("scaleFactor", 1.0f);
                rec.GenerateNormals = j.value("generateNormals", true);
                rec.CompressionPreset = StringToTextureCompression(j.value("compressionPreset", std::string(TextureCompressionToString(rec.CompressionPreset))));
                rec.AddressableKey = j.value("addressableKey", rec.AddressableKey);
                rec.BundleGroup = j.value("bundleGroup", rec.BundleGroup);
                rec.LodCount = j.value("lodCount", rec.LodCount);
                return rec;
            } catch (...) {
            }
        }
    }

    rec.Uuid = UUID{}.ToString();
    json j{
        {"uuid", rec.Uuid},
        {"relativePath", rec.RelativePath},
        {"extension", rec.Extension},
        {"importer", rec.Importer},
        {"scaleFactor", rec.ScaleFactor},
        {"generateNormals", rec.GenerateNormals},
        {"compressionPreset", TextureCompressionToString(rec.CompressionPreset)},
        {"addressableKey", rec.AddressableKey},
        {"bundleGroup", rec.BundleGroup},
        {"lodCount", rec.LodCount}
    };
    std::ofstream out(metaPath);
    if (out.is_open()) {
        out << j.dump(2);
    }
    return rec;
}

bool AssetManager::ParseObjGeometry(const std::filesystem::path& objPath, ObjMeshData& outData) {
    std::ifstream in(objPath);
    if (!in.is_open()) return false;

    outData = ObjMeshData{};
    std::string line;
    uint32_t nextIdx = 0;
    while (std::getline(in, line)) {
        std::istringstream ls(line);
        std::string head;
        ls >> head;
        if (head == "v") {
            float x = 0.0f, y = 0.0f, z = 0.0f;
            ls >> x >> y >> z;
            outData.Positions.push_back(x);
            outData.Positions.push_back(y);
            outData.Positions.push_back(z);
        } else if (head == "vn") {
            float nx = 0.0f, ny = 1.0f, nz = 0.0f;
            ls >> nx >> ny >> nz;
            outData.Normals.push_back(nx);
            outData.Normals.push_back(ny);
            outData.Normals.push_back(nz);
        } else if (head == "vt") {
            float u = 0.0f, v = 0.0f;
            ls >> u >> v;
            outData.TexCoords.push_back(u);
            outData.TexCoords.push_back(v);
        } else if (head == "f") {
            std::string tok;
            std::vector<uint32_t> faceVerts;
            while (ls >> tok) {
                const auto slash = tok.find('/');
                const int vIdx = std::stoi(slash == std::string::npos ? tok : tok.substr(0, slash));
                const uint32_t resolved = vIdx > 0 ? static_cast<uint32_t>(vIdx - 1) : nextIdx++;
                faceVerts.push_back(resolved);
            }
            for (std::size_t i = 1; i + 1 < faceVerts.size(); ++i) {
                outData.Indices.push_back(faceVerts[0]);
                outData.Indices.push_back(faceVerts[i]);
                outData.Indices.push_back(faceVerts[i + 1]);
            }
        }
    }
    return !outData.Positions.empty();
}

bool AssetManager::ConvertBlendViaBlenderCLI(const std::filesystem::path& blendPath,
                                             const std::filesystem::path& outputGlbPath,
                                             std::string& outDiagnostic) {
    if (!std::filesystem::exists(blendPath)) {
        outDiagnostic = "Source .blend file does not exist: " + blendPath.string();
        return false;
    }
#ifdef _WIN32
    const int checkCmd = std::system("where blender >nul 2>nul");
#else
    const int checkCmd = std::system("command -v blender >/dev/null 2>&1");
#endif
    if (checkCmd != 0) {
        outDiagnostic = "Blender CLI executable not found on system PATH; install Blender 3.6+ or export GLB directly.";
        return false;
    }

    const std::string expr =
        "import bpy; bpy.ops.export_scene.gltf(filepath=r'" + outputGlbPath.string() + "', export_format='GLB')";
    const std::string cmd = "blender -b \"" + blendPath.string() + "\" --python-expr \"" + expr + "\"";
    const int rc = std::system(cmd.c_str());
    if (rc != 0 || !std::filesystem::exists(outputGlbPath)) {
        outDiagnostic = "Blender CLI conversion failed with exit code " + std::to_string(rc);
        return false;
    }
    outDiagnostic = "Converted .blend to GLB via Blender CLI: " + outputGlbPath.string();
    return true;
}

void AssetManager::ClearUnused() {
    for (auto it = m_TextureCache.begin(); it != m_TextureCache.end();) {
        if (it->second.use_count() <= 1) {
            it = m_TextureCache.erase(it);
        } else {
            ++it;
        }
    }
}

} // namespace Orvex
