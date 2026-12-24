#pragma once

#include "Engine/Core/UUID.h"
#include "Engine/Scene/Scene.h"

#include <glm/glm.hpp>

#include <cstddef>
#include <cstdint>
#include <functional>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <vector>

namespace Orvex {

enum DeltaFieldBit : uint8_t {
    DeltaField_None = 0,
    DeltaField_PosX = 1 << 0,
    DeltaField_PosY = 1 << 1,
    DeltaField_PosZ = 1 << 2,
    DeltaField_RotX = 1 << 3,
    DeltaField_RotY = 1 << 4,
    DeltaField_RotZ = 1 << 5,
    DeltaField_Vel = 1 << 6,
    DeltaField_SyncVars = 1 << 7,
};

struct ReplicatedFrame {
    uint32_t NetId = 0;
    glm::vec3 Position{0.0f, 0.0f, 0.0f};
    glm::vec3 Rotation{0.0f, 0.0f, 0.0f};
    glm::vec3 Velocity{0.0f, 0.0f, 0.0f};
    uint32_t LastAckedInputSeq = 0;
    std::unordered_map<std::string, std::string> SyncVars;
};

struct EncodedDeltaSnapshot {
    uint32_t Tick = 0;
    uint32_t BaseTick = 0;
    double ServerTimeMs = 0.0;
    std::vector<uint8_t> Bytes;
    size_t DirtyEntityCount = 0;
};

struct DecodedDeltaSnapshot {
    uint32_t Tick = 0;
    uint32_t BaseTick = 0;
    double ServerTimeMs = 0.0;
    std::vector<ReplicatedFrame> Frames;
    bool Valid = false;
};

class BitWriter {
public:
    void WriteBits(uint32_t value, int bitCount);
    void WriteBool(bool flag);
    void WriteUint8(uint8_t value);
    void WriteUint16(uint16_t value);
    void WriteUint32(uint32_t value);
    void WriteSignedBits(int32_t value, int bitCount);
    void WriteString(const std::string& text);
    [[nodiscard]] std::vector<uint8_t> Finish() const;

private:
    std::vector<uint8_t> m_Bytes;
    uint8_t m_CurrentByte = 0;
    int m_BitPos = 0;
};

class BitReader {
public:
    explicit BitReader(const std::vector<uint8_t>& data);

    [[nodiscard]] uint32_t ReadBits(int bitCount);
    [[nodiscard]] bool ReadBool();
    [[nodiscard]] uint8_t ReadUint8();
    [[nodiscard]] uint16_t ReadUint16();
    [[nodiscard]] uint32_t ReadUint32();
    [[nodiscard]] int32_t ReadSignedBits(int bitCount);
    [[nodiscard]] std::string ReadString();

private:
    const std::vector<uint8_t>& m_Data;
    size_t m_ByteIndex = 0;
    int m_BitPos = 0;
};

struct NetPlayerInput {
    uint32_t Seq = 0;
    float Dt = 0.016f;
    float MoveX = 0.0f;
    float MoveZ = 0.0f;
    bool Jump = false;
};

struct NetMotionState {
    glm::vec3 Position{0.0f, 0.0f, 0.0f};
    glm::vec3 Velocity{0.0f, 0.0f, 0.0f};
    bool Grounded = true;
};

struct NetReconciliationReport {
    bool Reconciled = false;
    float CorrectionError = 0.0f;
    size_t ReplayedInputs = 0;
    NetMotionState State;
};

class ClientPredictionHistory {
public:
    explicit ClientPredictionHistory(const glm::vec3& initialPos = {0.0f, 0.0f, 0.0f});

    static NetMotionState IntegrateMotion(const NetMotionState& state,
                                          const NetPlayerInput& input,
                                          float moveSpeed = 6.0f,
                                          float gravity = -18.0f);

    NetPlayerInput PushAndPredict(float dt, float moveX, float moveZ, bool jump = false, float moveSpeed = 6.0f);
    NetReconciliationReport Reconcile(uint32_t ackedSeq,
                                      const NetMotionState& authoritative,
                                      float moveSpeed = 6.0f,
                                      float threshold = 0.02f);

    [[nodiscard]] const NetMotionState& GetState() const noexcept { return m_State; }
    [[nodiscard]] size_t GetPendingCount() const noexcept { return m_Pending.size(); }

private:
    struct PendingFrame {
        NetPlayerInput Input;
        NetMotionState StateAfter;
    };

    uint32_t m_NextSeq = 1;
    NetMotionState m_State;
    std::vector<PendingFrame> m_Pending;
};

class SnapshotInterpolationBuffer {
public:
    explicit SnapshotInterpolationBuffer(double interpolationDelayMs = 100.0);

    void PushSnapshot(uint32_t tick, double serverTimeMs, const std::vector<ReplicatedFrame>& frames);
    [[nodiscard]] bool SampleInterpolated(uint32_t netId, double currentServerTimeMs, ReplicatedFrame& outFrame) const;
    [[nodiscard]] size_t GetSnapshotCount() const noexcept { return m_Snapshots.size(); }

private:
    struct TimedSnapshot {
        uint32_t Tick = 0;
        double ServerTimeMs = 0.0;
        std::unordered_map<uint32_t, ReplicatedFrame> Frames;
    };

    double m_InterpolationDelayMs = 100.0;
    std::vector<TimedSnapshot> m_Snapshots;
};

class SyncVarTable {
public:
    using ChangeCallback = std::function<void(const std::string&, const std::string&, const std::string&)>;

    bool Set(const std::string& key, const std::string& value, bool markDirty = true);
    [[nodiscard]] std::string Get(const std::string& key, const std::string& fallback = "") const;
    void RegisterHook(const std::string& key, ChangeCallback cb);
    [[nodiscard]] std::unordered_map<std::string, std::string> FlushDirty();
    void ApplyRemoteDelta(const std::unordered_map<std::string, std::string>& delta);

private:
    std::unordered_map<std::string, std::string> m_Values;
    std::unordered_set<std::string> m_DirtyKeys;
    std::unordered_map<std::string, std::vector<ChangeCallback>> m_Hooks;
};

class ReplicationManager {
public:
    [[nodiscard]] static EncodedDeltaSnapshot EncodeDeltaSnapshot(
        const std::vector<ReplicatedFrame>& frames,
        const std::unordered_map<uint32_t, ReplicatedFrame>& baselineByNetId,
        uint32_t tick,
        uint32_t baseTick,
        double serverTimeMs);

    [[nodiscard]] static DecodedDeltaSnapshot DecodeDeltaSnapshot(
        const std::vector<uint8_t>& bytes,
        const std::unordered_map<uint32_t, ReplicatedFrame>& baselineByNetId);

    [[nodiscard]] static std::vector<UUID> ComputeRelevantEntities(
        const Scene& scene,
        const glm::vec3& observerPos,
        size_t maxEntities = 128);

    [[nodiscard]] static bool ValidateRpcOwnership(
        const std::string& kind,
        const std::string& senderPeerId,
        const NetReplicationComponent& rep,
        const std::string& methodName,
        size_t payloadBytes);
};

struct LagCompPoseSample {
    double TimestampMs = 0.0;
    uint32_t NetId = 0;
    glm::vec3 Position{0.0f};
    float HitRadius = 0.75f;
};

struct LagCompHitResult {
    bool Hit = false;
    uint32_t HitNetId = 0;
    double RewoundToMs = 0.0;
    float Distance = 0.0f;
    glm::vec3 HitPoint{0.0f};
    glm::vec3 Normal{0.0f, 1.0f, 0.0f};
};

class LagCompHistoryRing {
public:
    explicit LagCompHistoryRing(double windowMs = 1500.0);

    void Clear();
    void RecordSnapshot(double timestampMs, const std::vector<LagCompPoseSample>& poses);
    [[nodiscard]] std::vector<LagCompPoseSample> SamplePosesAt(double queryTimeMs) const;
    [[nodiscard]] LagCompHitResult RewindAndRaycastHit(
        const glm::vec3& origin,
        const glm::vec3& direction,
        double queryTimeMs,
        float maxDistance = 100.0f,
        uint32_t shooterNetId = 0) const;

    [[nodiscard]] std::size_t GetSnapshotCount() const noexcept { return m_History.size(); }

private:
    struct FrameBucket {
        double TimestampMs = 0.0;
        std::vector<LagCompPoseSample> Poses;
    };

    double m_WindowMs = 1500.0;
    std::vector<FrameBucket> m_History;
};

} // namespace Orvex
