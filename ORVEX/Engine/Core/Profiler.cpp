#include "Engine/Core/Profiler.h"

#include <algorithm>
#include <numeric>

namespace Orvex {

namespace {
const ProfilerFrameSample kEmptySample{};
}

void EngineProfiler::Reset() {
    m_History.clear();
    m_TotalAllocatedBytes = 0;
    m_PeakAllocatedBytes = 0;
    m_ActiveAllocations = 0;
    m_BytesBySubsystem.clear();
}

void EngineProfiler::PushFrameSample(const ProfilerFrameSample& sample) {
    ProfilerFrameSample copy = sample;
    if (copy.TotalAllocatedBytes == 0) {
        copy.TotalAllocatedBytes = m_TotalAllocatedBytes;
    }
    if (m_History.size() >= kMaxHistorySamples) {
        m_History.pop_front();
    }
    m_History.push_back(copy);
}

void EngineProfiler::RecordAllocation(const std::string& subsystem, uint64_t bytes) {
    m_TotalAllocatedBytes += bytes;
    m_PeakAllocatedBytes = std::max(m_PeakAllocatedBytes, m_TotalAllocatedBytes);
    ++m_ActiveAllocations;
    m_BytesBySubsystem[subsystem] += bytes;
}

void EngineProfiler::RecordDeallocation(const std::string& subsystem, uint64_t bytes) {
    m_TotalAllocatedBytes = (m_TotalAllocatedBytes > bytes) ? (m_TotalAllocatedBytes - bytes) : 0ULL;
    if (m_ActiveAllocations > 0) --m_ActiveAllocations;
    auto it = m_BytesBySubsystem.find(subsystem);
    if (it != m_BytesBySubsystem.end()) {
        it->second = (it->second > bytes) ? (it->second - bytes) : 0ULL;
    }
}

const ProfilerFrameSample& EngineProfiler::GetLatestSample() const noexcept {
    if (m_History.empty()) return kEmptySample;
    return m_History.back();
}

MemoryAllocationStats EngineProfiler::GetMemoryStats() const {
    MemoryAllocationStats stats;
    stats.TotalAllocatedBytes = m_TotalAllocatedBytes;
    stats.PeakAllocatedBytes = m_PeakAllocatedBytes;
    stats.ActiveAllocationCount = m_ActiveAllocations;
    stats.BytesBySubsystem = m_BytesBySubsystem;

    if (m_History.size() >= 12) {
        const std::size_t n = std::min<std::size_t>(m_History.size(), 60);
        const std::size_t startIdx = m_History.size() - n;
        const double firstBytes = static_cast<double>(m_History[startIdx].TotalAllocatedBytes);
        const double lastBytes = static_cast<double>(m_History.back().TotalAllocatedBytes);
        double elapsedSec = 0.0;
        for (std::size_t i = startIdx + 1; i < m_History.size(); ++i) {
            elapsedSec += std::max(1.0, static_cast<double>(m_History[i].CpuFrameMs)) * 0.001;
        }
        if (elapsedSec > 0.05) {
            stats.LeakSlopeBytesPerSec = static_cast<float>((lastBytes - firstBytes) / elapsedSec);
        }
    }
    return stats;
}

std::vector<BottleneckAlert> EngineProfiler::DetectBottlenecks() const {
    std::vector<BottleneckAlert> alerts;
    if (m_History.empty()) return alerts;

    const std::size_t window = std::min<std::size_t>(m_History.size(), 30);
    const std::size_t start = m_History.size() - window;

    float avgCpu = 0.0f;
    float avgGpu = 0.0f;
    float avgPhys = 0.0f;
    float avgDraws = 0.0f;
    uint64_t avgTris = 0;

    for (std::size_t i = start; i < m_History.size(); ++i) {
        const auto& s = m_History[i];
        avgCpu += s.CpuFrameMs;
        avgGpu += s.GpuFrameMs;
        avgPhys += s.PhysicsStepMs;
        avgDraws += static_cast<float>(s.DrawCalls);
        avgTris += s.Triangles;
    }
    const float invW = 1.0f / static_cast<float>(window);
    avgCpu *= invW;
    avgGpu *= invW;
    avgPhys *= invW;
    avgDraws *= invW;
    avgTris /= static_cast<uint64_t>(window);

    if (avgDraws > 450.0f) {
        alerts.push_back({
            "DrawCalls",
            avgDraws > 900.0f ? BottleneckSeverity::Critical : BottleneckSeverity::Warning,
            "High Draw Call Count",
            "Average draw calls (" + std::to_string(static_cast<int>(avgDraws)) + "/frame) exceed batching target.",
            "Enable GPU instancing and hardware occlusion culling."
        });
    }
    if (avgGpu > 14.5f) {
        alerts.push_back({
            "GPU",
            avgGpu > 22.0f ? BottleneckSeverity::Critical : BottleneckSeverity::Warning,
            "GPU Bound Frame Time",
            "GPU pass averages " + std::to_string(avgGpu) + " ms.",
            "Enable Dynamic Resolution scaling or lower Volumetric Fog steps."
        });
    }
    if (avgCpu > 16.6f && avgCpu > avgGpu * 1.15f) {
        alerts.push_back({
            "CPU",
            avgCpu > 25.0f ? BottleneckSeverity::Critical : BottleneckSeverity::Warning,
            "CPU Simulation Bottleneck",
            "CPU frame averages " + std::to_string(avgCpu) + " ms.",
            "Move heavy jobs to JobSystem worker pool and check C# scripts."
        });
    }
    if (avgPhys > 4.5f) {
        alerts.push_back({
            "Physics",
            avgPhys > 8.0f ? BottleneckSeverity::Critical : BottleneckSeverity::Warning,
            "Physics Solver Spike",
            "Fixed physics step averages " + std::to_string(avgPhys) + " ms.",
            "Switch dense convex colliders to primitives and verify fixed timestep."
        });
    }
    if (avgTris > 1500000ULL) {
        alerts.push_back({
            "Geometry",
            BottleneckSeverity::Warning,
            "High Triangle Throughput",
            "Scene renders ~" + std::to_string(avgTris / 1000ULL) + "K triangles/frame.",
            "Generate LOD levels in Asset Pipeline and enable LODGroup culling."
        });
    }

    const auto mem = GetMemoryStats();
    if (mem.LeakSlopeBytesPerSec > 65536.0f) {
        alerts.push_back({
            "Memory",
            BottleneckSeverity::Warning,
            "Sustained Memory Growth",
            "Heap growth slope detected at +" + std::to_string(static_cast<int>(mem.LeakSlopeBytesPerSec / 1024.0f)) + " KB/s.",
            "Inspect per-frame allocations and release unused asset handles."
        });
    }
    return alerts;
}

} // namespace Orvex
