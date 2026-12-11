#pragma once

#include "Engine/Core/UUID.h"
#include "Engine/Scene/Scene.h"

#include <glm/glm.hpp>
#include <cstddef>
#include <deque>
#include <filesystem>
#include <string>
#include <unordered_map>

namespace Orvex {

struct ReplayEntityPose {
    glm::vec3 Position{0.0f};
    glm::vec3 RotationEulerDeg{0.0f};
    glm::vec3 Scale{1.0f};
    glm::vec3 Velocity{0.0f};
};

struct ReplayFrame {
    double Timestamp = 0.0;
    std::unordered_map<UUID, ReplayEntityPose> Entities;
};

class ReplayBuffer {
public:
    explicit ReplayBuffer(std::size_t maxFrames = 600);

    void Clear();
    void RecordFrame(const Scene& scene, double timestamp);
    bool RewindStep(Scene& scene, double* outTimestamp = nullptr);
    bool ApplyFrameAt(Scene& scene, std::size_t index) const;
    [[nodiscard]] bool SaveOrvexReplayFile(const std::filesystem::path& filepath,
                                           const std::string& roomName = "OrvexSession") const;
    [[nodiscard]] bool LoadOrvexReplayFile(const std::filesystem::path& filepath,
                                           std::string& outRoomName);

    [[nodiscard]] std::size_t GetFrameCount() const noexcept { return m_Frames.size(); }
    [[nodiscard]] std::size_t GetCapacity() const noexcept { return m_MaxFrames; }

private:
    std::size_t m_MaxFrames = 600;
    std::deque<ReplayFrame> m_Frames;
};

} // namespace Orvex
