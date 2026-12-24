#include "Engine/Animation/AnimationSystem.h"
#include "Engine/Core/Logger.h"
#include "Engine/Core/Profiler.h"
#include "Engine/Core/ReplayBuffer.h"
#include "Engine/Network/ReplicationManager.h"
#include "Engine/Physics/PhysicsWorld.h"
#include "Engine/Scene/Scene.h"
#include "Engine/Scene/SceneSerializer.h"

#include <algorithm>
#include <chrono>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <filesystem>
#include <iostream>
#include <memory>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>

namespace {
struct ServerCliOptions {
    std::filesystem::path ScenePath;
    std::filesystem::path RecordReplayPath;
    int MaxTicks = 120;
    int TickRateHz = 60;
    bool RealTimePacing = false;
};

ServerCliOptions ParseArgs(int argc, char** argv) {
    ServerCliOptions opts;
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        if (arg == "--scene" && i + 1 < argc) {
            opts.ScenePath = argv[++i];
        } else if (arg == "--ticks" && i + 1 < argc) {
            opts.MaxTicks = std::max(1, std::atoi(argv[++i]));
        } else if (arg == "--tickrate" && i + 1 < argc) {
            opts.TickRateHz = std::clamp(std::atoi(argv[++i]), 10, 128);
        } else if (arg == "--record-replay" && i + 1 < argc) {
            opts.RecordReplayPath = argv[++i];
        } else if (arg == "--realtime") {
            opts.RealTimePacing = true;
        }
    }
    return opts;
}
} // namespace

int main(int argc, char** argv) {
    const ServerCliOptions opts = ParseArgs(argc, argv);

    Orvex::Logger logger;
    logger.Info("OrvexServer", "Booting ORVEX headless authoritative server (OrvexCore)");

    auto scene = std::make_unique<Orvex::Scene>("DedicatedServerScene");
    if (!opts.ScenePath.empty()) {
        if (Orvex::SceneSerializer::LoadFromFile(*scene, opts.ScenePath)) {
            logger.Info("OrvexServer", "Loaded authoritative scene: " + opts.ScenePath.string());
        } else {
            logger.Warn("OrvexServer", "Could not open scene; falling back to default authoritative scene");
            scene = Orvex::Scene::CreateDefaultScene();
        }
    } else {
        scene = Orvex::Scene::CreateDefaultScene();
    }

    Orvex::PhysicsWorld physics(-9.81f);
    Orvex::AnimationSystem animation;
    Orvex::EngineProfiler profiler;
    Orvex::LagCompHistoryRing lagComp(1500.0);
    Orvex::ReplayBuffer replayBuffer(static_cast<std::size_t>(std::max(120, opts.MaxTicks)));

    std::unordered_map<uint32_t, Orvex::ReplicatedFrame> baseline;
    const float fixedDt = 1.0f / static_cast<float>(opts.TickRateHz);
    double elapsedSec = 0.0;
    uint32_t baseTick = 0;

    for (int tick = 1; tick <= opts.MaxTicks; ++tick) {
        const auto tickStart = std::chrono::steady_clock::now();
        elapsedSec += static_cast<double>(fixedDt);
        const double serverTimeMs = elapsedSec * 1000.0;

        physics.StepPhysics(*scene, fixedDt, elapsedSec);
        animation.StepAnimators(*scene, fixedDt);

        std::vector<Orvex::ReplicatedFrame> frames;
        std::vector<Orvex::LagCompPoseSample> lagSamples;
        uint32_t autoNetId = 1000;

        for (const auto& [uuid, ent] : scene->GetAllEntities()) {
            const uint32_t netId = (ent.NetReplication && ent.NetReplication->NetId != 0)
                                       ? ent.NetReplication->NetId
                                       : ++autoNetId;
            Orvex::ReplicatedFrame rf;
            rf.NetId = netId;
            rf.Position = ent.Transform.Position;
            rf.Rotation = ent.Transform.RotationEulerDeg;
            if (ent.Rigidbody) {
                rf.Velocity = ent.Rigidbody->Velocity;
            }
            frames.push_back(rf);
            lagSamples.push_back(Orvex::LagCompPoseSample{
                .TimestampMs = serverTimeMs,
                .NetId = netId,
                .Position = ent.Transform.Position,
                .HitRadius = 0.75f
            });
        }

        const auto delta = Orvex::ReplicationManager::EncodeDeltaSnapshot(
            frames,
            baseline,
            static_cast<uint32_t>(tick),
            baseTick,
            serverTimeMs);

        for (const auto& rf : frames) {
            baseline[rf.NetId] = rf;
        }
        baseTick = static_cast<uint32_t>(tick);

        lagComp.RecordSnapshot(serverTimeMs, lagSamples);
        replayBuffer.RecordFrame(*scene, elapsedSec);

        const auto tickEnd = std::chrono::steady_clock::now();
        const float tickMs = std::chrono::duration<float, std::milli>(tickEnd - tickStart).count();

        Orvex::ProfilerFrameSample sample;
        sample.FrameIndex = static_cast<uint64_t>(tick);
        sample.CpuFrameMs = tickMs;
        sample.PhysicsStepMs = physics.GetLastStepMs();
        profiler.PushFrameSample(sample);

        if (tick == 1 || tick == opts.MaxTicks) {
            logger.Info(
                "OrvexServer",
                "Tick " + std::to_string(tick) + "/" + std::to_string(opts.MaxTicks) +
                    " | dirtyEntities=" + std::to_string(delta.DirtyEntityCount) +
                    " | packetBytes=" + std::to_string(delta.Bytes.size()) +
                    " | physMs=" + std::to_string(physics.GetLastStepMs()));
        }

        if (opts.RealTimePacing) {
            const auto targetDur = std::chrono::duration<double>(fixedDt);
            const auto spent = tickEnd - tickStart;
            if (spent < targetDur) {
                std::this_thread::sleep_for(targetDur - spent);
            }
        }
    }

    if (!opts.RecordReplayPath.empty()) {
        if (replayBuffer.SaveOrvexReplayFile(opts.RecordReplayPath, "DedicatedServerMatch")) {
            logger.Info("OrvexServer", "Saved .orvexreplay recording to: " + opts.RecordReplayPath.string());
        } else {
            logger.Error("OrvexServer", "Failed to save .orvexreplay recording");
            return 1;
        }
    }

    const auto alerts = profiler.DetectBottlenecks();
    if (!alerts.empty()) {
        logger.Warn("OrvexServer", "Detected " + std::to_string(alerts.size()) + " server bottleneck alert(s)");
    }

    logger.Info("OrvexServer", "Dedicated server simulation completed cleanly.");
    return 0;
}
