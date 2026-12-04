#include "Engine/Core/ReplayBuffer.h"

#include <algorithm>

namespace Orvex {

ReplayBuffer::ReplayBuffer(std::size_t maxFrames)
    : m_MaxFrames(std::max<std::size_t>(16, maxFrames)) {
}

void ReplayBuffer::Clear() {
    m_Frames.clear();
}

void ReplayBuffer::RecordFrame(const Scene& scene, double timestamp) {
    ReplayFrame frame;
    frame.Timestamp = timestamp;
    for (const auto& [id, ent] : scene.GetAllEntities()) {
        ReplayEntityPose pose;
        pose.Position = ent.Transform.Position;
        pose.RotationEulerDeg = ent.Transform.RotationEulerDeg;
        pose.Scale = ent.Transform.Scale;
        if (ent.Rigidbody) {
            pose.Velocity = ent.Rigidbody->Velocity;
        }
        frame.Entities.emplace(id, pose);
    }
    if (m_Frames.size() >= m_MaxFrames) {
        m_Frames.pop_front();
    }
    m_Frames.push_back(std::move(frame));
}

bool ReplayBuffer::ApplyFrameAt(Scene& scene, std::size_t index) const {
    if (index >= m_Frames.size()) return false;
    const auto& frame = m_Frames[index];
    for (const auto& [id, pose] : frame.Entities) {
        if (EntityData* ent = scene.FindEntityData(id)) {
            ent->Transform.Position = pose.Position;
            ent->Transform.RotationEulerDeg = pose.RotationEulerDeg;
            ent->Transform.Scale = pose.Scale;
            if (ent->Rigidbody) {
                ent->Rigidbody->Velocity = pose.Velocity;
            }
        }
    }
    return true;
}

bool ReplayBuffer::RewindStep(Scene& scene, double* outTimestamp) {
    if (m_Frames.empty()) return false;
    const auto frame = std::move(m_Frames.back());
    m_Frames.pop_back();
    if (outTimestamp) *outTimestamp = frame.Timestamp;
    for (const auto& [id, pose] : frame.Entities) {
        if (EntityData* ent = scene.FindEntityData(id)) {
            ent->Transform.Position = pose.Position;
            ent->Transform.RotationEulerDeg = pose.RotationEulerDeg;
            ent->Transform.Scale = pose.Scale;
            if (ent->Rigidbody) {
                ent->Rigidbody->Velocity = pose.Velocity;
            }
        }
    }
    return true;
}

} // namespace Orvex
