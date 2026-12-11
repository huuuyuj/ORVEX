#include "Engine/Network/ReplicationManager.h"

#include <algorithm>
#include <cmath>
#include <cstring>

namespace Orvex {

namespace {
constexpr uint16_t kBinaryMagic = 0x4F56;
constexpr uint8_t kPacketSnapshotDelta = 1;
constexpr float kPosScale = 1000.0f;
constexpr float kRotScale = 182.044f;

int32_t QuantizePos(float v) {
    return static_cast<int32_t>(std::lround(v * kPosScale));
}

float DequantizePos(int32_t q) {
    return static_cast<float>(q) / kPosScale;
}

float Wrap180(float deg) {
    float d = std::fmod(deg + 180.0f, 360.0f);
    if (d < 0.0f) d += 360.0f;
    d -= 180.0f;
    if (d >= 180.0f) d -= 360.0f;
    return d;
}

int16_t QuantizeAngle16(float deg) {
    const float w = Wrap180(deg);
    const long q = std::lround(w * kRotScale);
    return static_cast<int16_t>(std::clamp<long>(q, -32767L, 32767L));
}

float DequantizeAngle16(int16_t q) {
    return static_cast<float>(q) / kRotScale;
}

float LerpAngleDeg(float a, float b, float t) {
    float diff = std::fmod(b - a + 540.0f, 360.0f) - 180.0f;
    return a + diff * t;
}
} // namespace

void BitWriter::WriteBits(uint32_t value, int bitCount) {
    for (int i = 0; i < bitCount; ++i) {
        const uint8_t bit = static_cast<uint8_t>((value >> i) & 1U);
        m_CurrentByte = static_cast<uint8_t>(m_CurrentByte | (bit << m_BitPos));
        ++m_BitPos;
        if (m_BitPos == 8) {
            m_Bytes.push_back(m_CurrentByte);
            m_CurrentByte = 0;
            m_BitPos = 0;
        }
    }
}

void BitWriter::WriteBool(bool flag) {
    WriteBits(flag ? 1U : 0U, 1);
}

void BitWriter::WriteUint8(uint8_t value) {
    WriteBits(value, 8);
}

void BitWriter::WriteUint16(uint16_t value) {
    WriteBits(value, 16);
}

void BitWriter::WriteUint32(uint32_t value) {
    WriteBits(value & 0xFFFFU, 16);
    WriteBits((value >> 16) & 0xFFFFU, 16);
}

void BitWriter::WriteSignedBits(int32_t value, int bitCount) {
    const uint32_t mask = (bitCount >= 32) ? 0xFFFFFFFFU : ((1U << bitCount) - 1U);
    WriteBits(static_cast<uint32_t>(value) & mask, bitCount);
}

void BitWriter::WriteString(const std::string& text) {
    const uint16_t len = static_cast<uint16_t>(std::min<size_t>(text.size(), 65535U));
    WriteUint16(len);
    for (uint16_t i = 0; i < len; ++i) {
        WriteUint8(static_cast<uint8_t>(text[i]));
    }
}

std::vector<uint8_t> BitWriter::Finish() const {
    std::vector<uint8_t> out = m_Bytes;
    if (m_BitPos > 0) out.push_back(m_CurrentByte);
    return out;
}

BitReader::BitReader(const std::vector<uint8_t>& data)
    : m_Data(data) {}

uint32_t BitReader::ReadBits(int bitCount) {
    uint32_t result = 0;
    for (int i = 0; i < bitCount; ++i) {
        if (m_ByteIndex >= m_Data.size()) return result;
        const uint32_t bit = (m_Data[m_ByteIndex] >> m_BitPos) & 1U;
        result |= (bit << i);
        ++m_BitPos;
        if (m_BitPos == 8) {
            m_BitPos = 0;
            ++m_ByteIndex;
        }
    }
    return result;
}

bool BitReader::ReadBool() {
    return ReadBits(1) == 1U;
}

uint8_t BitReader::ReadUint8() {
    return static_cast<uint8_t>(ReadBits(8));
}

uint16_t BitReader::ReadUint16() {
    return static_cast<uint16_t>(ReadBits(16));
}

uint32_t BitReader::ReadUint32() {
    const uint32_t lo = ReadBits(16);
    const uint32_t hi = ReadBits(16);
    return (hi << 16) | lo;
}

int32_t BitReader::ReadSignedBits(int bitCount) {
    const uint32_t raw = ReadBits(bitCount);
    if (bitCount >= 32) return static_cast<int32_t>(raw);
    const uint32_t signBit = 1U << (bitCount - 1);
    if ((raw & signBit) != 0U) {
        return static_cast<int32_t>(raw) - static_cast<int32_t>(1U << bitCount);
    }
    return static_cast<int32_t>(raw);
}

std::string BitReader::ReadString() {
    const uint16_t len = ReadUint16();
    std::string out;
    out.reserve(len);
    for (uint16_t i = 0; i < len; ++i) {
        out.push_back(static_cast<char>(ReadUint8()));
    }
    return out;
}

// -----------------------------------------------------------------------------
// ClientPredictionHistory
// -----------------------------------------------------------------------------

ClientPredictionHistory::ClientPredictionHistory(const glm::vec3& initialPos)
    : m_State{initialPos, glm::vec3(0.0f), initialPos.y <= 0.001f} {}

NetMotionState ClientPredictionHistory::IntegrateMotion(const NetMotionState& state,
                                                        const NetPlayerInput& input,
                                                        float moveSpeed,
                                                        float gravity) {
    const float dt = std::clamp(input.Dt, 0.001f, 0.1f);
    const float len = std::hypot(input.MoveX, input.MoveZ);
    const float nx = len > 1.0f ? input.MoveX / len : input.MoveX;
    const float nz = len > 1.0f ? input.MoveZ / len : input.MoveZ;

    const float vx = nx * moveSpeed;
    const float vz = nz * moveSpeed;
    float vy = state.Velocity.y;
    bool grounded = state.Grounded;

    if (input.Jump && grounded) {
        vy = 6.5f;
        grounded = false;
    }
    vy += gravity * dt;

    float py = state.Position.y + vy * dt;
    if (py <= 0.0f) {
        py = 0.0f;
        vy = 0.0f;
        grounded = true;
    }

    return NetMotionState{
        glm::vec3(state.Position.x + vx * dt, py, state.Position.z + vz * dt),
        glm::vec3(vx, vy, vz),
        grounded
    };
}

NetPlayerInput ClientPredictionHistory::PushAndPredict(float dt, float moveX, float moveZ, bool jump, float moveSpeed) {
    NetPlayerInput cmd;
    cmd.Seq = m_NextSeq++;
    cmd.Dt = dt;
    cmd.MoveX = moveX;
    cmd.MoveZ = moveZ;
    cmd.Jump = jump;
    m_State = IntegrateMotion(m_State, cmd, moveSpeed);
    m_Pending.push_back({cmd, m_State});
    if (m_Pending.size() > 256) {
        m_Pending.erase(m_Pending.begin());
    }
    return cmd;
}

NetReconciliationReport ClientPredictionHistory::Reconcile(uint32_t ackedSeq,
                                                           const NetMotionState& authoritative,
                                                           float moveSpeed,
                                                           float threshold) {
    NetReconciliationReport report{};
    float err = 0.0f;
    auto it = std::find_if(m_Pending.begin(), m_Pending.end(), [ackedSeq](const PendingFrame& f) {
        return f.Input.Seq == ackedSeq;
    });

    if (it != m_Pending.end()) {
        err = glm::length(it->StateAfter.Position - authoritative.Position);
        m_Pending.erase(m_Pending.begin(), it + 1);
    } else {
        err = glm::length(m_State.Position - authoritative.Position);
        m_Pending.erase(std::remove_if(m_Pending.begin(), m_Pending.end(), [ackedSeq](const PendingFrame& f) {
            return f.Input.Seq <= ackedSeq;
        }), m_Pending.end());
    }

    report.CorrectionError = err;
    if (err > threshold) {
        report.Reconciled = true;
        NetMotionState replay = authoritative;
        for (auto& frame : m_Pending) {
            replay = IntegrateMotion(replay, frame.Input, moveSpeed);
            frame.StateAfter = replay;
            ++report.ReplayedInputs;
        }
        m_State = replay;
    }
    report.State = m_State;
    return report;
}

// -----------------------------------------------------------------------------
// SnapshotInterpolationBuffer
// -----------------------------------------------------------------------------

SnapshotInterpolationBuffer::SnapshotInterpolationBuffer(double interpolationDelayMs)
    : m_InterpolationDelayMs(std::max(0.0, interpolationDelayMs)) {}

void SnapshotInterpolationBuffer::PushSnapshot(uint32_t tick,
                                               double serverTimeMs,
                                               const std::vector<ReplicatedFrame>& frames) {
    TimedSnapshot snap;
    snap.Tick = tick;
    snap.ServerTimeMs = serverTimeMs;
    for (const auto& f : frames) {
        snap.Frames[f.NetId] = f;
    }
    m_Snapshots.push_back(std::move(snap));
    std::sort(m_Snapshots.begin(), m_Snapshots.end(), [](const TimedSnapshot& a, const TimedSnapshot& b) {
        return a.ServerTimeMs < b.ServerTimeMs;
    });
    if (m_Snapshots.size() > 32) {
        m_Snapshots.erase(m_Snapshots.begin(), m_Snapshots.begin() + static_cast<std::ptrdiff_t>(m_Snapshots.size() - 32));
    }
}

bool SnapshotInterpolationBuffer::SampleInterpolated(uint32_t netId,
                                                     double currentServerTimeMs,
                                                     ReplicatedFrame& outFrame) const {
    if (m_Snapshots.empty()) return false;
    const double renderTimeMs = currentServerTimeMs - m_InterpolationDelayMs;

    const TimedSnapshot* prev = nullptr;
    const TimedSnapshot* next = nullptr;
    for (const auto& s : m_Snapshots) {
        if (s.Frames.find(netId) == s.Frames.end()) continue;
        if (s.ServerTimeMs <= renderTimeMs) {
            prev = &s;
        } else {
            next = &s;
            break;
        }
    }

    if (prev && next) {
        const auto& a = prev->Frames.at(netId);
        const auto& b = next->Frames.at(netId);
        const double span = std::max(0.001, next->ServerTimeMs - prev->ServerTimeMs);
        const float alpha = static_cast<float>(std::clamp((renderTimeMs - prev->ServerTimeMs) / span, 0.0, 1.0));
        outFrame = a;
        outFrame.Position = glm::mix(a.Position, b.Position, alpha);
        outFrame.Rotation = {
            LerpAngleDeg(a.Rotation.x, b.Rotation.x, alpha),
            LerpAngleDeg(a.Rotation.y, b.Rotation.y, alpha),
            LerpAngleDeg(a.Rotation.z, b.Rotation.z, alpha)
        };
        outFrame.Velocity = glm::mix(a.Velocity, b.Velocity, alpha);
        return true;
    }

    if (prev) {
        outFrame = prev->Frames.at(netId);
        return true;
    }
    if (next) {
        outFrame = next->Frames.at(netId);
        return true;
    }
    return false;
}

// -----------------------------------------------------------------------------
// SyncVarTable
// -----------------------------------------------------------------------------

bool SyncVarTable::Set(const std::string& key, const std::string& value, bool markDirty) {
    auto it = m_Values.find(key);
    const std::string prev = (it != m_Values.end()) ? it->second : "";
    if (it != m_Values.end() && prev == value) return false;
    m_Values[key] = value;
    if (markDirty) m_DirtyKeys.insert(key);
    auto hookIt = m_Hooks.find(key);
    if (hookIt != m_Hooks.end()) {
        for (const auto& cb : hookIt->second) cb(key, prev, value);
    }
    return true;
}

std::string SyncVarTable::Get(const std::string& key, const std::string& fallback) const {
    auto it = m_Values.find(key);
    return (it != m_Values.end()) ? it->second : fallback;
}

void SyncVarTable::RegisterHook(const std::string& key, ChangeCallback cb) {
    m_Hooks[key].push_back(std::move(cb));
}

std::unordered_map<std::string, std::string> SyncVarTable::FlushDirty() {
    std::unordered_map<std::string, std::string> out;
    for (const auto& key : m_DirtyKeys) {
        auto it = m_Values.find(key);
        if (it != m_Values.end()) out[key] = it->second;
    }
    m_DirtyKeys.clear();
    return out;
}

void SyncVarTable::ApplyRemoteDelta(const std::unordered_map<std::string, std::string>& delta) {
    for (const auto& [k, v] : delta) {
        Set(k, v, false);
    }
}

// -----------------------------------------------------------------------------
// ReplicationManager
// -----------------------------------------------------------------------------

EncodedDeltaSnapshot ReplicationManager::EncodeDeltaSnapshot(
    const std::vector<ReplicatedFrame>& frames,
    const std::unordered_map<uint32_t, ReplicatedFrame>& baselineByNetId,
    uint32_t tick,
    uint32_t baseTick,
    double serverTimeMs) {
    BitWriter writer;
    writer.WriteUint16(kBinaryMagic);
    writer.WriteUint8(kPacketSnapshotDelta);
    writer.WriteUint32(tick);
    writer.WriteUint32(baseTick);
    const uint32_t timeQuantMs = static_cast<uint32_t>(std::max(0.0, serverTimeMs));
    writer.WriteUint32(timeQuantMs);

    struct DirtyItem {
        const ReplicatedFrame* Frame = nullptr;
        uint8_t Mask = 0;
        std::vector<std::string> DirtySyncVars;
    };
    std::vector<DirtyItem> dirty;

    for (const auto& f : frames) {
        auto baseIt = baselineByNetId.find(f.NetId);
        const ReplicatedFrame* base = (baseIt != baselineByNetId.end()) ? &baseIt->second : nullptr;
        uint8_t mask = 0;

        if (!base || QuantizePos(base->Position.x) != QuantizePos(f.Position.x)) mask |= DeltaField_PosX;
        if (!base || QuantizePos(base->Position.y) != QuantizePos(f.Position.y)) mask |= DeltaField_PosY;
        if (!base || QuantizePos(base->Position.z) != QuantizePos(f.Position.z)) mask |= DeltaField_PosZ;
        if (!base || QuantizeAngle16(base->Rotation.x) != QuantizeAngle16(f.Rotation.x)) mask |= DeltaField_RotX;
        if (!base || QuantizeAngle16(base->Rotation.y) != QuantizeAngle16(f.Rotation.y)) mask |= DeltaField_RotY;
        if (!base || QuantizeAngle16(base->Rotation.z) != QuantizeAngle16(f.Rotation.z)) mask |= DeltaField_RotZ;
        if (!base ||
            QuantizePos(base->Velocity.x) != QuantizePos(f.Velocity.x) ||
            QuantizePos(base->Velocity.y) != QuantizePos(f.Velocity.y) ||
            QuantizePos(base->Velocity.z) != QuantizePos(f.Velocity.z)) {
            mask |= DeltaField_Vel;
        }

        std::vector<std::string> dirtyVars;
        for (const auto& [k, v] : f.SyncVars) {
            if (!base || base->SyncVars.find(k) == base->SyncVars.end() || base->SyncVars.at(k) != v) {
                dirtyVars.push_back(k);
            }
        }
        if (!dirtyVars.empty()) mask |= DeltaField_SyncVars;

        if (mask != 0 || !base || base->LastAckedInputSeq != f.LastAckedInputSeq) {
            dirty.push_back({&f, mask, std::move(dirtyVars)});
        }
    }

    writer.WriteUint16(static_cast<uint16_t>(dirty.size()));
    for (const auto& item : dirty) {
        const auto& f = *item.Frame;
        auto baseIt = baselineByNetId.find(f.NetId);
        const ReplicatedFrame* base = (baseIt != baselineByNetId.end()) ? &baseIt->second : nullptr;

        writer.WriteUint32(f.NetId);
        writer.WriteUint8(item.Mask);
        writer.WriteUint32(f.LastAckedInputSeq);

        auto writeAxis = [&](float val, float baseVal, bool hasBase) {
            const int32_t q = QuantizePos(val);
            const int32_t bq = hasBase ? QuantizePos(baseVal) : 0;
            const int32_t diff = q - bq;
            const bool fitsSmall = hasBase && diff >= -8192 && diff <= 8191;
            writer.WriteBool(fitsSmall);
            if (fitsSmall) writer.WriteSignedBits(diff, 14);
            else writer.WriteSignedBits(q, 24);
        };

        if (item.Mask & DeltaField_PosX) writeAxis(f.Position.x, base ? base->Position.x : 0.0f, base != nullptr);
        if (item.Mask & DeltaField_PosY) writeAxis(f.Position.y, base ? base->Position.y : 0.0f, base != nullptr);
        if (item.Mask & DeltaField_PosZ) writeAxis(f.Position.z, base ? base->Position.z : 0.0f, base != nullptr);

        if (item.Mask & DeltaField_RotX) writer.WriteSignedBits(QuantizeAngle16(f.Rotation.x), 16);
        if (item.Mask & DeltaField_RotY) writer.WriteSignedBits(QuantizeAngle16(f.Rotation.y), 16);
        if (item.Mask & DeltaField_RotZ) writer.WriteSignedBits(QuantizeAngle16(f.Rotation.z), 16);

        if (item.Mask & DeltaField_Vel) {
            writer.WriteSignedBits(std::clamp<int32_t>(std::lround(f.Velocity.x * 100.0f), -32767, 32767), 16);
            writer.WriteSignedBits(std::clamp<int32_t>(std::lround(f.Velocity.y * 100.0f), -32767, 32767), 16);
            writer.WriteSignedBits(std::clamp<int32_t>(std::lround(f.Velocity.z * 100.0f), -32767, 32767), 16);
        }

        if (item.Mask & DeltaField_SyncVars) {
            const uint8_t count = static_cast<uint8_t>(std::min<size_t>(255, item.DirtySyncVars.size()));
            writer.WriteUint8(count);
            for (uint8_t i = 0; i < count; ++i) {
                const auto& k = item.DirtySyncVars[i];
                writer.WriteString(k);
                writer.WriteString(f.SyncVars.at(k));
            }
        }
    }

    return EncodedDeltaSnapshot{
        tick,
        baseTick,
        serverTimeMs,
        writer.Finish(),
        dirty.size()
    };
}

DecodedDeltaSnapshot ReplicationManager::DecodeDeltaSnapshot(
    const std::vector<uint8_t>& bytes,
    const std::unordered_map<uint32_t, ReplicatedFrame>& baselineByNetId) {
    DecodedDeltaSnapshot out{};
    if (bytes.size() < 11) return out;

    BitReader reader(bytes);
    if (reader.ReadUint16() != kBinaryMagic) return out;
    if (reader.ReadUint8() != kPacketSnapshotDelta) return out;
    out.Tick = reader.ReadUint32();
    out.BaseTick = reader.ReadUint32();
    out.ServerTimeMs = static_cast<double>(reader.ReadUint32());
    const uint16_t dirtyCount = reader.ReadUint16();

    std::unordered_map<uint32_t, ReplicatedFrame> map = baselineByNetId;
    for (uint16_t i = 0; i < dirtyCount; ++i) {
        const uint32_t netId = reader.ReadUint32();
        const uint8_t mask = reader.ReadUint8();
        const uint32_t ackSeq = reader.ReadUint32();

        ReplicatedFrame& frame = map[netId];
        frame.NetId = netId;
        frame.LastAckedInputSeq = ackSeq;

        auto readAxis = [&](float prevVal) -> float {
            if (reader.ReadBool()) {
                const int32_t diff = reader.ReadSignedBits(14);
                return DequantizePos(QuantizePos(prevVal) + diff);
            }
            return DequantizePos(reader.ReadSignedBits(24));
        };

        if (mask & DeltaField_PosX) frame.Position.x = readAxis(frame.Position.x);
        if (mask & DeltaField_PosY) frame.Position.y = readAxis(frame.Position.y);
        if (mask & DeltaField_PosZ) frame.Position.z = readAxis(frame.Position.z);

        if (mask & DeltaField_RotX) frame.Rotation.x = DequantizeAngle16(static_cast<int16_t>(reader.ReadSignedBits(16)));
        if (mask & DeltaField_RotY) frame.Rotation.y = DequantizeAngle16(static_cast<int16_t>(reader.ReadSignedBits(16)));
        if (mask & DeltaField_RotZ) frame.Rotation.z = DequantizeAngle16(static_cast<int16_t>(reader.ReadSignedBits(16)));

        if (mask & DeltaField_Vel) {
            frame.Velocity.x = static_cast<float>(reader.ReadSignedBits(16)) / 100.0f;
            frame.Velocity.y = static_cast<float>(reader.ReadSignedBits(16)) / 100.0f;
            frame.Velocity.z = static_cast<float>(reader.ReadSignedBits(16)) / 100.0f;
        }

        if (mask & DeltaField_SyncVars) {
            const uint8_t count = reader.ReadUint8();
            for (uint8_t s = 0; s < count; ++s) {
                const std::string k = reader.ReadString();
                const std::string v = reader.ReadString();
                frame.SyncVars[k] = v;
            }
        }
    }

    out.Frames.reserve(map.size());
    for (auto& [id, f] : map) {
        (void)id;
        out.Frames.push_back(std::move(f));
    }
    out.Valid = true;
    return out;
}

std::vector<UUID> ReplicationManager::ComputeRelevantEntities(
    const Scene& scene,
    const glm::vec3& observerPos,
    size_t maxEntities) {
    struct Candidate {
        UUID Id;
        float Score = 0.0f;
    };
    std::vector<Candidate> list;
    for (const UUID id : scene.GetRootEntities()) {
        const EntityData* ent = scene.FindEntityData(id);
        if (!ent || !ent->Active || !ent->NetReplication || !ent->NetReplication->Enabled) continue;
        const float dist = glm::length(ent->Transform.Position - observerPos);
        if (dist <= ent->NetReplication->RelevancyRadius) {
            const float factor = std::max(0.2f, 1.0f - dist / (ent->NetReplication->RelevancyRadius * 1.25f));
            list.push_back({id, ent->NetReplication->Priority * (0.5f + factor * 1.5f)});
        }
    }
    std::sort(list.begin(), list.end(), [](const Candidate& a, const Candidate& b) {
        return a.Score > b.Score;
    });
    std::vector<UUID> out;
    const size_t limit = std::min(maxEntities, list.size());
    out.reserve(limit);
    for (size_t i = 0; i < limit; ++i) out.push_back(list[i].Id);
    return out;
}

bool ReplicationManager::ValidateRpcOwnership(
    const std::string& kind,
    const std::string& senderPeerId,
    const NetReplicationComponent& rep,
    const std::string& methodName,
    size_t payloadBytes) {
    if (methodName.empty() || methodName.size() > 64 || payloadBytes > 16384) return false;
    if (kind == "ServerRpc") {
        return senderPeerId == "server" || rep.OwnerPeerId.empty() || rep.OwnerPeerId == senderPeerId;
    }
    if (kind == "ClientRpc") {
        return senderPeerId == "server";
    }
    return false;
}

// -----------------------------------------------------------------------------
// LagCompHistoryRing
// -----------------------------------------------------------------------------

LagCompHistoryRing::LagCompHistoryRing(double windowMs)
    : m_WindowMs(std::max(100.0, windowMs)) {}

void LagCompHistoryRing::Clear() {
    m_History.clear();
}

void LagCompHistoryRing::RecordSnapshot(double timestampMs, const std::vector<LagCompPoseSample>& poses) {
    if (!m_History.empty() && timestampMs < m_History.back().TimestampMs) {
        m_History.clear();
    }
    m_History.push_back(FrameBucket{timestampMs, poses});
    const double cutoff = timestampMs - m_WindowMs;
    while (m_History.size() > 2 && m_History.front().TimestampMs < cutoff) {
        m_History.erase(m_History.begin());
    }
}

std::vector<LagCompPoseSample> LagCompHistoryRing::SamplePosesAt(double queryTimeMs) const {
    if (m_History.empty()) return {};
    if (queryTimeMs <= m_History.front().TimestampMs) return m_History.front().Poses;
    if (queryTimeMs >= m_History.back().TimestampMs) return m_History.back().Poses;

    const FrameBucket* prev = &m_History.front();
    const FrameBucket* next = &m_History.back();
    for (std::size_t i = 1; i < m_History.size(); ++i) {
        if (m_History[i].TimestampMs >= queryTimeMs) {
            prev = &m_History[i - 1];
            next = &m_History[i];
            break;
        }
    }

    const double span = std::max(0.001, next->TimestampMs - prev->TimestampMs);
    const float t = static_cast<float>(std::clamp((queryTimeMs - prev->TimestampMs) / span, 0.0, 1.0));

    std::unordered_map<uint32_t, LagCompPoseSample> nextMap;
    for (const auto& p : next->Poses) {
        nextMap[p.NetId] = p;
    }

    std::vector<LagCompPoseSample> out;
    out.reserve(prev->Poses.size());
    for (const auto& a : prev->Poses) {
        LagCompPoseSample interp = a;
        interp.TimestampMs = queryTimeMs;
        if (auto it = nextMap.find(a.NetId); it != nextMap.end()) {
            interp.Position = glm::mix(a.Position, it->second.Position, t);
            interp.HitRadius = a.HitRadius + (it->second.HitRadius - a.HitRadius) * t;
        }
        out.push_back(interp);
    }
    return out;
}

LagCompHitResult LagCompHistoryRing::RewindAndRaycastHit(
    const glm::vec3& origin,
    const glm::vec3& direction,
    double queryTimeMs,
    float maxDistance,
    uint32_t shooterNetId) const {
    LagCompHitResult best{};
    const float dirLen = glm::length(direction);
    if (dirLen <= 1e-6f || m_History.empty()) return best;
    const glm::vec3 dir = direction / dirLen;

    const double clampedTime = std::clamp(
        queryTimeMs,
        m_History.front().TimestampMs,
        m_History.back().TimestampMs);
    const auto rewoundPoses = SamplePosesAt(clampedTime);

    float closestDist = maxDistance;
    for (const auto& pose : rewoundPoses) {
        if (shooterNetId != 0 && pose.NetId == shooterNetId) continue;
        const float r = std::max(0.05f, pose.HitRadius);
        const glm::vec3 oc = origin - pose.Position;
        const float b = glm::dot(oc, dir);
        const float c = glm::dot(oc, oc) - r * r;
        const float disc = b * b - c;
        if (disc < 0.0f) continue;
        float tHit = -b - std::sqrt(disc);
        if (tHit < 0.0f) tHit = -b + std::sqrt(disc);
        if (tHit < 0.0f || tHit > closestDist) continue;

        closestDist = tHit;
        best.Hit = true;
        best.HitNetId = pose.NetId;
        best.RewoundToMs = clampedTime;
        best.Distance = tHit;
        best.HitPoint = origin + dir * tHit;
        const glm::vec3 n = best.HitPoint - pose.Position;
        best.Normal = (glm::length(n) > 1e-5f) ? glm::normalize(n) : glm::vec3(0.0f, 1.0f, 0.0f);
    }

    return best;
}

} // namespace Orvex
