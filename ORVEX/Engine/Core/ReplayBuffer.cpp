#include "Engine/Core/ReplayBuffer.h"

#include <nlohmann/json.hpp>
#include <algorithm>
#include <fstream>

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

bool ReplayBuffer::SaveOrvexReplayFile(const std::filesystem::path& filepath,
                                       const std::string& roomName) const {
    if (filepath.has_parent_path()) {
        std::error_code ec;
        std::filesystem::create_directories(filepath.parent_path(), ec);
    }

    nlohmann::json root;
    root["format"] = "orvexreplay";
    root["version"] = 1;
    root["roomName"] = roomName;
    root["frameCount"] = m_Frames.size();

    nlohmann::json framesArr = nlohmann::json::array();
    for (const auto& frame : m_Frames) {
        nlohmann::json entArr = nlohmann::json::array();
        for (const auto& [id, pose] : frame.Entities) {
            entArr.push_back({
                {"id", id.ToString()},
                {"pos", {pose.Position.x, pose.Position.y, pose.Position.z}},
                {"rot", {pose.RotationEulerDeg.x, pose.RotationEulerDeg.y, pose.RotationEulerDeg.z}},
                {"scale", {pose.Scale.x, pose.Scale.y, pose.Scale.z}},
                {"vel", {pose.Velocity.x, pose.Velocity.y, pose.Velocity.z}}
            });
        }
        framesArr.push_back({
            {"t", frame.Timestamp},
            {"entities", std::move(entArr)}
        });
    }
    root["frames"] = std::move(framesArr);

    std::ofstream out(filepath);
    if (!out.is_open()) return false;
    out << root.dump(2);
    return out.good();
}

bool ReplayBuffer::LoadOrvexReplayFile(const std::filesystem::path& filepath,
                                       std::string& outRoomName) {
    std::ifstream in(filepath);
    if (!in.is_open()) return false;

    nlohmann::json root;
    try {
        in >> root;
    } catch (...) {
        return false;
    }

    if (!root.is_object() || !root.contains("frames") || !root["frames"].is_array()) {
        return false;
    }

    outRoomName = root.value("roomName", std::string("OrvexSession"));
    Clear();

    for (const auto& fJson : root["frames"]) {
        ReplayFrame frame;
        frame.Timestamp = fJson.value("t", 0.0);
        if (fJson.contains("entities") && fJson["entities"].is_array()) {
            for (const auto& eJson : fJson["entities"]) {
                const std::string idStr = eJson.value("id", std::string(""));
                if (idStr.empty()) continue;
                const UUID id = UUID::FromString(idStr);
                if (!id.IsValid()) continue;

                ReplayEntityPose pose;
                if (eJson.contains("pos") && eJson["pos"].is_array() && eJson["pos"].size() == 3) {
                    pose.Position = {eJson["pos"][0].get<float>(), eJson["pos"][1].get<float>(), eJson["pos"][2].get<float>()};
                }
                if (eJson.contains("rot") && eJson["rot"].is_array() && eJson["rot"].size() == 3) {
                    pose.RotationEulerDeg = {eJson["rot"][0].get<float>(), eJson["rot"][1].get<float>(), eJson["rot"][2].get<float>()};
                }
                if (eJson.contains("scale") && eJson["scale"].is_array() && eJson["scale"].size() == 3) {
                    pose.Scale = {eJson["scale"][0].get<float>(), eJson["scale"][1].get<float>(), eJson["scale"][2].get<float>()};
                }
                if (eJson.contains("vel") && eJson["vel"].is_array() && eJson["vel"].size() == 3) {
                    pose.Velocity = {eJson["vel"][0].get<float>(), eJson["vel"][1].get<float>(), eJson["vel"][2].get<float>()};
                }
                frame.Entities.emplace(id, pose);
            }
        }
        if (m_Frames.size() >= m_MaxFrames) {
            m_Frames.pop_front();
        }
        m_Frames.push_back(std::move(frame));
    }

    return true;
}

} // namespace Orvex
