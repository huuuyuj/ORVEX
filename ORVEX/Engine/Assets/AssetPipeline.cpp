#include "Engine/Assets/AssetPipeline.h"

#include <nlohmann/json.hpp>
#include <algorithm>
#include <array>
#include <cstring>
#include <fstream>
#include <functional>
#include <unordered_set>

namespace Orvex {

using json = nlohmann::json;

namespace {

constexpr uint32_t kBundleVersion = 1;
constexpr std::array<char, 8> kBundleMagic = {'O', 'R', 'V', 'X', 'B', 'N', 'D', 'L'};

uint16_t ReadU16LE(const uint8_t* p) {
    return static_cast<uint16_t>(p[0]) | (static_cast<uint16_t>(p[1]) << 8U);
}

uint32_t ReadU32LE(const uint8_t* p) {
    return static_cast<uint32_t>(p[0]) |
           (static_cast<uint32_t>(p[1]) << 8U) |
           (static_cast<uint32_t>(p[2]) << 16U) |
           (static_cast<uint32_t>(p[3]) << 24U);
}

void WriteU16LE(std::ofstream& out, uint16_t v) {
    const uint8_t buf[2] = {
        static_cast<uint8_t>(v & 0xFFU),
        static_cast<uint8_t>((v >> 8U) & 0xFFU)
    };
    out.write(reinterpret_cast<const char*>(buf), 2);
}

void WriteU32LE(std::ofstream& out, uint32_t v) {
    const uint8_t buf[4] = {
        static_cast<uint8_t>(v & 0xFFU),
        static_cast<uint8_t>((v >> 8U) & 0xFFU),
        static_cast<uint8_t>((v >> 16U) & 0xFFU),
        static_cast<uint8_t>((v >> 24U) & 0xFFU)
    };
    out.write(reinterpret_cast<const char*>(buf), 4);
}

void WriteU64LE(std::ofstream& out, uint64_t v) {
    uint8_t buf[8]{};
    for (int i = 0; i < 8; ++i) {
        buf[i] = static_cast<uint8_t>((v >> (i * 8)) & 0xFFULL);
    }
    out.write(reinterpret_cast<const char*>(buf), 8);
}

bool ReadU16LE(std::ifstream& in, uint16_t& out) {
    uint8_t buf[2]{};
    if (!in.read(reinterpret_cast<char*>(buf), 2)) return false;
    out = ReadU16LE(buf);
    return true;
}

bool ReadU32LE(std::ifstream& in, uint32_t& out) {
    uint8_t buf[4]{};
    if (!in.read(reinterpret_cast<char*>(buf), 4)) return false;
    out = ReadU32LE(buf);
    return true;
}

bool ReadU64LE(std::ifstream& in, uint64_t& out) {
    uint8_t buf[8]{};
    if (!in.read(reinterpret_cast<char*>(buf), 8)) return false;
    out = 0;
    for (int i = 0; i < 8; ++i) {
        out |= static_cast<uint64_t>(buf[i]) << (i * 8);
    }
    return true;
}

void PushUnique(std::vector<std::string>& list, const std::string& value) {
    if (std::find(list.begin(), list.end(), value) == list.end()) {
        list.push_back(value);
    }
}

void CollectAssetStrings(const json& node, std::vector<std::string>& outRefs) {
    if (node.is_string()) {
        const auto s = node.get<std::string>();
        if (s.rfind("Assets/", 0) == 0 || s.rfind("Scenes/", 0) == 0 ||
            s.find(".glb") != std::string::npos || s.find(".fbx") != std::string::npos ||
            s.find(".obj") != std::string::npos || s.find(".png") != std::string::npos ||
            s.find(".hdr") != std::string::npos || s.find(".wav") != std::string::npos ||
            s.find(".orvex") != std::string::npos) {
            PushUnique(outRefs, s);
        }
        return;
    }
    if (node.is_array()) {
        for (const auto& item : node) CollectAssetStrings(item, outRefs);
        return;
    }
    if (node.is_object()) {
        for (auto it = node.begin(); it != node.end(); ++it) {
            CollectAssetStrings(it.value(), outRefs);
        }
    }
}

} // namespace

const char* TextureCompressionToString(TextureCompressionPreset preset) {
    switch (preset) {
        case TextureCompressionPreset::None: return "None";
        case TextureCompressionPreset::DXT1: return "DXT1";
        case TextureCompressionPreset::DXT5: return "DXT5";
        case TextureCompressionPreset::BC7: return "BC7";
        case TextureCompressionPreset::ASTC_4x4: return "ASTC_4x4";
        case TextureCompressionPreset::KTX2_Basis: return "KTX2_Basis";
    }
    return "None";
}

TextureCompressionPreset StringToTextureCompression(const std::string& str) {
    if (str == "DXT1") return TextureCompressionPreset::DXT1;
    if (str == "DXT5") return TextureCompressionPreset::DXT5;
    if (str == "BC7") return TextureCompressionPreset::BC7;
    if (str == "ASTC_4x4") return TextureCompressionPreset::ASTC_4x4;
    if (str == "KTX2_Basis") return TextureCompressionPreset::KTX2_Basis;
    return TextureCompressionPreset::None;
}

void AssetDependencyGraph::Clear() {
    m_Nodes.clear();
}

void AssetDependencyGraph::EnsureNode(const std::string& path, const std::string& type) {
    if (path.empty()) return;
    auto it = m_Nodes.find(path);
    if (it == m_Nodes.end()) {
        AssetDependencyNode node;
        node.Path = path;
        node.Type = type;
        m_Nodes.emplace(path, std::move(node));
    } else if (!type.empty() && it->second.Type == "asset") {
        it->second.Type = type;
    }
}

void AssetDependencyGraph::AddDependency(const std::string& fromPath, const std::string& toPath) {
    if (fromPath.empty() || toPath.empty()) return;
    EnsureNode(fromPath);
    EnsureNode(toPath);
    PushUnique(m_Nodes[fromPath].Dependencies, toPath);
    PushUnique(m_Nodes[toPath].Dependents, fromPath);
}

std::vector<std::string> AssetDependencyGraph::GetDependencies(const std::string& path) const {
    auto it = m_Nodes.find(path);
    return it == m_Nodes.end() ? std::vector<std::string>{} : it->second.Dependencies;
}

std::vector<std::string> AssetDependencyGraph::GetDependents(const std::string& path) const {
    auto it = m_Nodes.find(path);
    return it == m_Nodes.end() ? std::vector<std::string>{} : it->second.Dependents;
}

std::vector<std::vector<std::string>> AssetDependencyGraph::DetectCycles() const {
    std::vector<std::vector<std::string>> cycles;
    std::unordered_map<std::string, int> state; // 0 = unvisited, 1 = visiting, 2 = done
    std::vector<std::string> stack;

    std::function<void(const std::string&)> dfs = [&](const std::string& current) {
        state[current] = 1;
        stack.push_back(current);

        auto it = m_Nodes.find(current);
        if (it != m_Nodes.end()) {
            for (const auto& dep : it->second.Dependencies) {
                const int depState = state[dep];
                if (depState == 1) {
                    auto startIt = std::find(stack.begin(), stack.end(), dep);
                    if (startIt != stack.end()) {
                        std::vector<std::string> cycle(startIt, stack.end());
                        cycle.push_back(dep);
                        cycles.push_back(std::move(cycle));
                    }
                } else if (depState == 0) {
                    dfs(dep);
                }
            }
        }

        stack.pop_back();
        state[current] = 2;
    };

    for (const auto& [path, _] : m_Nodes) {
        if (state[path] == 0) {
            dfs(path);
        }
    }
    return cycles;
}

bool AssetDependencyGraph::BuildFromSceneJson(const std::string& scenePath, const std::string& sceneJson) {
    json parsed;
    try {
        parsed = json::parse(sceneJson);
    } catch (...) {
        return false;
    }
    EnsureNode(scenePath, "scene");
    std::vector<std::string> refs;
    CollectAssetStrings(parsed, refs);
    for (const auto& r : refs) {
        if (r != scenePath) {
            AddDependency(scenePath, r);
        }
    }
    return true;
}

WavMetadataInfo AssetPipelineTools::ParseWavMetadataFromBytes(const std::vector<uint8_t>& bytes) {
    WavMetadataInfo info;
    if (bytes.size() < 44) return info;
    if (std::memcmp(bytes.data(), "RIFF", 4) != 0 || std::memcmp(bytes.data() + 8, "WAVE", 4) != 0) {
        return info;
    }

    std::size_t offset = 12;
    bool hasFmt = false;
    bool hasData = false;
    while (offset + 8 <= bytes.size()) {
        const uint8_t* chunkHdr = bytes.data() + offset;
        const uint32_t chunkSize = ReadU32LE(chunkHdr + 4);
        const std::size_t payloadOffset = offset + 8;
        if (payloadOffset > bytes.size()) break;

        if (std::memcmp(chunkHdr, "fmt ", 4) == 0 && payloadOffset + 16 <= bytes.size()) {
            const uint8_t* fmt = bytes.data() + payloadOffset;
            info.AudioFormat = ReadU16LE(fmt);
            info.Channels = ReadU16LE(fmt + 2);
            info.SampleRate = ReadU32LE(fmt + 4);
            info.ByteRate = ReadU32LE(fmt + 8);
            info.BitsPerSample = ReadU16LE(fmt + 14);
            hasFmt = true;
        } else if (std::memcmp(chunkHdr, "data", 4) == 0) {
            info.DataBytes = chunkSize;
            hasData = true;
        }

        const std::size_t paddedSize = static_cast<std::size_t>(chunkSize) + (chunkSize & 1U);
        if (payloadOffset + paddedSize <= offset) break;
        offset = payloadOffset + paddedSize;
    }

    if (hasFmt && info.ByteRate > 0 && hasData) {
        info.DurationSeconds = static_cast<double>(info.DataBytes) / static_cast<double>(info.ByteRate);
        info.Valid = true;
    } else if (hasFmt && info.SampleRate > 0) {
        info.Valid = true;
    }
    return info;
}

WavMetadataInfo AssetPipelineTools::ParseWavMetadata(const std::filesystem::path& wavPath) {
    std::ifstream in(wavPath, std::ios::binary);
    if (!in.is_open()) return WavMetadataInfo{};
    std::vector<uint8_t> bytes((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    return ParseWavMetadataFromBytes(bytes);
}

uint32_t AssetPipelineTools::ComputeCrc32(const std::vector<uint8_t>& data) {
    uint32_t crc = 0xFFFFFFFFU;
    for (uint8_t byte : data) {
        crc ^= static_cast<uint32_t>(byte);
        for (int b = 0; b < 8; ++b) {
            const uint32_t mask = static_cast<uint32_t>(-static_cast<int32_t>(crc & 1U));
            crc = (crc >> 1U) ^ (0xEDB88320U & mask);
        }
    }
    return ~crc;
}

BundleBuildSummary AssetPipelineTools::WriteBundle(const std::filesystem::path& bundlePath,
                                                   const std::string& bundleName,
                                                   const std::vector<BundleInputAsset>& inputs) {
    BundleBuildSummary summary;
    summary.BundleName = bundleName;
    if (bundlePath.has_parent_path()) {
        std::filesystem::create_directories(bundlePath.parent_path());
    }

    std::ofstream out(bundlePath, std::ios::binary);
    if (!out.is_open()) return summary;

    out.write(kBundleMagic.data(), static_cast<std::streamsize>(kBundleMagic.size()));
    WriteU32LE(out, kBundleVersion);
    WriteU32LE(out, static_cast<uint32_t>(inputs.size()));

    uint64_t runningOffset = 0;
    for (const auto& item : inputs) {
        BundleEntryMeta meta;
        meta.Address = item.Address;
        meta.RelativePath = item.RelativePath;
        meta.Compression = item.Compression;
        meta.Offset = runningOffset;
        meta.PayloadSize = static_cast<uint32_t>(item.Payload.size());
        meta.Crc32 = ComputeCrc32(item.Payload);

        WriteU16LE(out, static_cast<uint16_t>(meta.Address.size()));
        out.write(meta.Address.data(), static_cast<std::streamsize>(meta.Address.size()));
        WriteU16LE(out, static_cast<uint16_t>(meta.RelativePath.size()));
        out.write(meta.RelativePath.data(), static_cast<std::streamsize>(meta.RelativePath.size()));
        WriteU32LE(out, static_cast<uint32_t>(meta.Compression));
        WriteU64LE(out, meta.Offset);
        WriteU32LE(out, meta.PayloadSize);
        WriteU32LE(out, meta.Crc32);
        if (!item.Payload.empty()) {
            out.write(reinterpret_cast<const char*>(item.Payload.data()),
                      static_cast<std::streamsize>(item.Payload.size()));
        }

        runningOffset += meta.PayloadSize;
        summary.Entries.push_back(std::move(meta));
    }

    summary.EntryCount = static_cast<uint32_t>(summary.Entries.size());
    summary.TotalBytes = runningOffset;
    summary.Success = out.good();
    return summary;
}

bool AssetPipelineTools::ReadBundle(const std::filesystem::path& bundlePath,
                                    std::vector<BundleEntryMeta>& outEntries) {
    outEntries.clear();
    std::ifstream in(bundlePath, std::ios::binary);
    if (!in.is_open()) return false;

    std::array<char, 8> magic{};
    if (!in.read(magic.data(), 8) || magic != kBundleMagic) {
        return false;
    }

    uint32_t version = 0;
    uint32_t count = 0;
    if (!ReadU32LE(in, version) || version != kBundleVersion) return false;
    if (!ReadU32LE(in, count)) return false;

    outEntries.reserve(count);
    for (uint32_t i = 0; i < count; ++i) {
        BundleEntryMeta meta;
        uint16_t addrLen = 0;
        uint16_t relLen = 0;
        uint32_t compVal = 0;
        if (!ReadU16LE(in, addrLen)) return false;
        meta.Address.resize(addrLen);
        if (addrLen > 0 && !in.read(meta.Address.data(), addrLen)) return false;

        if (!ReadU16LE(in, relLen)) return false;
        meta.RelativePath.resize(relLen);
        if (relLen > 0 && !in.read(meta.RelativePath.data(), relLen)) return false;

        if (!ReadU32LE(in, compVal)) return false;
        meta.Compression = static_cast<TextureCompressionPreset>(compVal);
        if (!ReadU64LE(in, meta.Offset)) return false;
        if (!ReadU32LE(in, meta.PayloadSize)) return false;
        if (!ReadU32LE(in, meta.Crc32)) return false;

        meta.Payload.resize(meta.PayloadSize);
        if (meta.PayloadSize > 0 &&
            !in.read(reinterpret_cast<char*>(meta.Payload.data()), meta.PayloadSize)) {
            return false;
        }
        if (ComputeCrc32(meta.Payload) != meta.Crc32) {
            return false;
        }
        outEntries.push_back(std::move(meta));
    }
    return true;
}

} // namespace Orvex
