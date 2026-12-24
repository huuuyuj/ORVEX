#pragma once

#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <string>
#include <unordered_map>
#include <vector>

namespace Orvex {

enum class TextureCompressionPreset {
    None = 0,
    DXT1,
    DXT5,
    BC7,
    ASTC_4x4,
    KTX2_Basis
};

[[nodiscard]] const char* TextureCompressionToString(TextureCompressionPreset preset);
[[nodiscard]] TextureCompressionPreset StringToTextureCompression(const std::string& str);

struct WavMetadataInfo {
    bool Valid = false;
    uint16_t AudioFormat = 0;
    uint16_t Channels = 0;
    uint32_t SampleRate = 0;
    uint32_t ByteRate = 0;
    uint16_t BitsPerSample = 0;
    uint32_t DataBytes = 0;
    double DurationSeconds = 0.0;
};

struct AssetDependencyNode {
    std::string Path;
    std::string Type;
    std::vector<std::string> Dependencies;
    std::vector<std::string> Dependents;
};

struct BundleInputAsset {
    std::string Address;
    std::string RelativePath;
    TextureCompressionPreset Compression = TextureCompressionPreset::None;
    std::vector<uint8_t> Payload;
};

struct BundleEntryMeta {
    std::string Address;
    std::string RelativePath;
    TextureCompressionPreset Compression = TextureCompressionPreset::None;
    uint64_t Offset = 0;
    uint32_t PayloadSize = 0;
    uint32_t Crc32 = 0;
    std::vector<uint8_t> Payload;
};

struct BundleBuildSummary {
    bool Success = false;
    std::string BundleName;
    uint32_t EntryCount = 0;
    uint64_t TotalBytes = 0;
    std::vector<BundleEntryMeta> Entries;
};

class AssetDependencyGraph {
public:
    void Clear();
    void EnsureNode(const std::string& path, const std::string& type = "asset");
    void AddDependency(const std::string& fromPath, const std::string& toPath);
    [[nodiscard]] std::vector<std::string> GetDependencies(const std::string& path) const;
    [[nodiscard]] std::vector<std::string> GetDependents(const std::string& path) const;
    [[nodiscard]] std::vector<std::vector<std::string>> DetectCycles() const;
    [[nodiscard]] bool BuildFromSceneJson(const std::string& scenePath, const std::string& sceneJson);
    [[nodiscard]] std::size_t NodeCount() const noexcept { return m_Nodes.size(); }

private:
    std::unordered_map<std::string, AssetDependencyNode> m_Nodes;
};

class AssetPipelineTools {
public:
    [[nodiscard]] static WavMetadataInfo ParseWavMetadataFromBytes(const std::vector<uint8_t>& bytes);
    [[nodiscard]] static WavMetadataInfo ParseWavMetadata(const std::filesystem::path& wavPath);
    [[nodiscard]] static uint32_t ComputeCrc32(const std::vector<uint8_t>& data);

    [[nodiscard]] static BundleBuildSummary WriteBundle(const std::filesystem::path& bundlePath,
                                                          const std::string& bundleName,
                                                          const std::vector<BundleInputAsset>& inputs);

    [[nodiscard]] static bool ReadBundle(const std::filesystem::path& bundlePath,
                                         std::vector<BundleEntryMeta>& outEntries);
};

} // namespace Orvex
