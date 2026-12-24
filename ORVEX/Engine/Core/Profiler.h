#pragma once

#include <cstddef>
#include <cstdint>
#include <deque>
#include <string>
#include <unordered_map>
#include <vector>

namespace Orvex {

enum class BottleneckSeverity {
    Info = 0,
    Warning,
    Critical
};

struct ProfilerFrameSample {
    uint64_t FrameIndex = 0;
    float CpuFrameMs = 0.0f;
    float GpuFrameMs = 0.0f;
    float PhysicsStepMs = 0.0f;
    float AnimationMs = 0.0f;
    float RenderMs = 0.0f;
    int DrawCalls = 0;
    int ShadowDrawCalls = 0;
    uint64_t Triangles = 0;
    int CulledMeshes = 0;
    int OcclusionCulledMeshes = 0;
    uint64_t TotalAllocatedBytes = 0;
};

struct MemoryAllocationStats {
    uint64_t TotalAllocatedBytes = 0;
    uint64_t PeakAllocatedBytes = 0;
    uint64_t ActiveAllocationCount = 0;
    float LeakSlopeBytesPerSec = 0.0f;
    std::unordered_map<std::string, uint64_t> BytesBySubsystem;
};

struct BottleneckAlert {
    std::string Category;
    BottleneckSeverity Severity = BottleneckSeverity::Info;
    std::string Title;
    std::string Detail;
    std::string SuggestedAction;
};

class EngineProfiler {
public:
    static constexpr std::size_t kMaxHistorySamples = 240;

    void Reset();
    void PushFrameSample(const ProfilerFrameSample& sample);

    void RecordAllocation(const std::string& subsystem, uint64_t bytes);
    void RecordDeallocation(const std::string& subsystem, uint64_t bytes);

    [[nodiscard]] const std::deque<ProfilerFrameSample>& GetHistory() const noexcept { return m_History; }
    [[nodiscard]] const ProfilerFrameSample& GetLatestSample() const noexcept;
    [[nodiscard]] MemoryAllocationStats GetMemoryStats() const;
    [[nodiscard]] std::vector<BottleneckAlert> DetectBottlenecks() const;

private:
    std::deque<ProfilerFrameSample> m_History;
    uint64_t m_TotalAllocatedBytes = 0;
    uint64_t m_PeakAllocatedBytes = 0;
    uint64_t m_ActiveAllocations = 0;
    std::unordered_map<std::string, uint64_t> m_BytesBySubsystem;
};

} // namespace Orvex
