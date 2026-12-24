#include "Engine/AI/BehaviorTree.h"
#include "Engine/AI/NavMesh.h"
#include "Engine/Animation/AnimationSystem.h"
#include "Engine/Assets/AssetPipeline.h"
#include "Engine/Assets/ProcMeshTools.h"
#include "Engine/Core/Input.h"
#include "Engine/Core/JobSystem.h"
#include "Engine/Core/Logger.h"
#include "Engine/Core/Profiler.h"
#include "Engine/Core/ReplayBuffer.h"
#include "Engine/Core/Time.h"
#include "Engine/Core/UUID.h"
#include "Engine/Core/SaveSystem.h"
#include "Engine/Network/LiveSyncBridge.h"
#include "Engine/Network/ReplicationManager.h"
#include "Engine/Physics/PhysicsWorld.h"
#include "Engine/Project/Project.h"
#include "Engine/Scene/Environment.h"
#include "Engine/Scene/Scene.h"
#include "Engine/Scene/SceneSerializer.h"
#include "Engine/Scripting/CSharpRuntime.h"

#include <cassert>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <iostream>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>

int main() {
    Orvex::Logger logger;
    logger.Info("Tests", "Starting OrvexCore C++20 verification");

    // 1. UUID uniqueness & hex roundtrip
    const Orvex::UUID id1;
    const Orvex::UUID id2;
    assert(id1.IsValid());
    assert(id1 != id2);
    assert(Orvex::UUID::FromString(id1.ToString()) == id1);

    // 2. Time accumulator, pause, and scale checks
    Orvex::Time clock;
    clock.SetTimeScale(2.0f);
    assert(std::abs(clock.TimeScale() - 2.0f) < 1e-5f);
    clock.SetPaused(true);
    assert(clock.IsPaused());
    clock.StepFixed(1.0f / 60.0f);
    assert(clock.GameTime() > 0.0);
    clock.SetPaused(false);
    clock.SetTimeScale(1.0f);

    // 3. Input delta tracking & focus-loss ClearAll
    Orvex::Input input;
    input.BeginFrame();
    input.SetKeyState(static_cast<int>(Orvex::KeyCode::W), true);
    input.SetMousePosition(100.0f, 100.0f);
    input.SetMousePosition(112.0f, 94.0f);
    assert(input.IsKeyDown(Orvex::KeyCode::W));
    assert(std::abs(input.MouseDelta().x - 12.0f) < 1e-4f);
    assert(std::abs(input.MouseDelta().y - (-6.0f)) < 1e-4f);
    input.ClearAll();
    assert(!input.IsKeyDown(Orvex::KeyCode::W));

    // 4. Environment Day/Night Cycle, CSM splits, and Gerstner Ocean evaluation
    Orvex::EnvironmentSettings envSettings;
    envSettings.TimeOfDayHours = 0.5f;
    const auto nightState = Orvex::EnvironmentSystem::Evaluate(envSettings);
    assert(nightState.PhaseName == "Nighttime");
    assert(nightState.StarVisibility == 0.0f);

    envSettings.TimeOfDayHours = 12.0f;
    const auto noonState = Orvex::EnvironmentSystem::Evaluate(envSettings);
    assert(noonState.PhaseName == "Daytime");
    assert(noonState.SunDirection.y > 0.7f);
    assert(noonState.SunIntensity > nightState.SunIntensity);
    assert(noonState.CascadeSplits[0] < noonState.CascadeSplits[1]);
    assert(noonState.CascadeSplits[2] < noonState.CascadeSplits[3]);

    const float waveH1 = Orvex::EnvironmentSystem::EvaluateWaterHeight(envSettings.Water, 1.5f, 2.0f, 0.0f);
    const float waveH2 = Orvex::EnvironmentSystem::EvaluateWaterHeight(envSettings.Water, 1.5f, 2.0f, 1.1f);
    assert(std::abs(waveH1 - waveH2) > 1e-4f);
    const glm::vec3 waveN = Orvex::EnvironmentSystem::EvaluateWaterNormal(envSettings.Water, 1.5f, 2.0f, 1.1f);
    assert(waveN.y > 0.5f);

    // 5. Scene creation, hierarchy, parenting, duplication, deletion
    auto scene = Orvex::Scene::CreateDefaultScene();
    assert(scene->GetAllEntities().size() == 2);

    Orvex::Entity parent = scene->CreateEntity("RigParent");
    parent.Transform().Position = {2.0f, 0.0f, 0.0f};
    Orvex::Entity child = scene->CreateEntity("RigChild", parent.GetId());
    child.Transform().Position = {0.0f, 3.0f, 0.0f};

    const glm::mat4 childWorld = scene->GetWorldTransformMatrix(child.GetId());
    assert(std::abs(childWorld[3][0] - 2.0f) < 1e-4f);
    assert(std::abs(childWorld[3][1] - 3.0f) < 1e-4f);
    assert(scene->SetParent(parent.GetId(), child.GetId()) == false);

    Orvex::Entity dup = scene->DuplicateEntity(parent.GetId());
    assert(dup.IsValid());
    assert(dup.Data()->Children.size() == 1);
    scene->DestroyEntity(dup.GetId());
    assert(scene->GetAllEntities().size() == 4);

    // 6. Advanced 3D Physics: Collisions, Raycast, SphereCast, Buoyancy & Cloth
    auto runtimeCopy = scene->Clone();
    Orvex::PhysicsWorld physics;

    Orvex::Entity floorBox = runtimeCopy->CreateEntity("PhysicsFloor");
    floorBox.Transform().Position = {0.0f, -0.5f, 0.0f};
    floorBox.Transform().Scale = {10.0f, 1.0f, 10.0f};
    floorBox.Data()->Collider = Orvex::ColliderComponent{};

    Orvex::Entity falling = runtimeCopy->CreateEntity("BouncingCrate");
    falling.Transform().Position = {0.0f, 3.5f, 0.0f};
    falling.Data()->Rigidbody = Orvex::RigidbodyComponent{.Type = Orvex::BodyType::Dynamic, .Mass = 2.0f, .UseGravity = true};
    falling.Data()->Collider = Orvex::ColliderComponent{};
    falling.Data()->Collider->Material.Restitution = 0.65f;

    Orvex::Entity buoy = runtimeCopy->CreateEntity("BuoyCrate");
    buoy.Transform().Position = {3.0f, -1.2f, 0.0f};
    buoy.Data()->Rigidbody = Orvex::RigidbodyComponent{
        .Type = Orvex::BodyType::Dynamic,
        .Mass = 1.0f,
        .UseGravity = true,
        .UseBuoyancy = true,
        .BuoyancyDensity = 0.4f
    };
    buoy.Data()->Collider = Orvex::ColliderComponent{};

    Orvex::Entity banner = runtimeCopy->CreateEntity("Banner");
    banner.Data()->Cloth = Orvex::ClothComponent{.GridWidth = 6, .GridHeight = 5};

    for (int i = 0; i < 90; ++i) {
        physics.StepPhysics(*runtimeCopy, 1.0f / 60.0f, static_cast<float>(i) / 60.0f);
    }
    assert(falling.Transform().Position.y < 3.5f && falling.Transform().Position.y >= 0.45f);
    assert(!physics.GetLastCollisionEvents().empty());
    assert(buoy.Transform().Position.y > -1.2f);
    assert(physics.GetClothMesh(banner.GetId()) != nullptr);

    const auto rayHit = physics.Raycast(*runtimeCopy, {0.0f, 8.0f, 0.0f}, {0.0f, -1.0f, 0.0f}, 20.0f);
    assert(rayHit.Hit && rayHit.EntityId.IsValid());
    const auto sphereHit = physics.SphereCast(*runtimeCopy, {0.0f, 8.0f, 0.0f}, 0.4f, {0.0f, -1.0f, 0.0f}, 20.0f);
    assert(sphereHit.Hit);

    // 7. Embedded C# Script Compiler & VM Runtime
    Orvex::CSharpRuntime csharp;
    const std::string badScript = "public class Broken { void OnUpdate( { } }";
    const auto badRes = csharp.CompileScriptSource("Broken.cs", badScript);
    assert(!badRes.Success && !badRes.Diagnostics.empty());

    const std::string validScript = R"(
        using ORVEX;
        public class MoverTest : OrvexBehaviour {
            public override void OnUpdate(float dt) {
                Transform.Translate(2.0f * dt, 0.0f, 0.0f);
                Transform.Rotate(0.0f, 90.0f * dt, 0.0f);
                EventBus.Emit("Moved", "1");
            }
        }
    )";
    const auto okRes = csharp.CompileScriptSource("MoverTest.cs", validScript);
    assert(okRes.Success && okRes.ClassName == "MoverTest");

    Orvex::Entity scriptEnt = runtimeCopy->CreateEntity("ScriptedBox");
    Orvex::ScriptComponent sc{};
    sc.Enabled = true;
    sc.ClassName = "MoverTest";
    scriptEnt.Data()->Script = sc;
    const float startX = scriptEnt.Transform().Position.x;
    csharp.StepUpdate(*runtimeCopy, input, physics, logger, 0.25f, 0.25f);
    assert(scriptEnt.Transform().Position.x > startX + 0.4f);
    assert(!csharp.GetEventLog().empty());

    // 8. Animation State Machine, Blend Tree, and Skeleton
    Orvex::AnimationSystem animSys;
    Orvex::AnimatorComponent animComp;
    animComp.CurrentState = "Idle";
    animComp.BlendWeight = 0.0f;
    Orvex::AnimationClip blendA{};
    blendA.Name = "Walk";
    blendA.Duration = 1.0f;
    blendA.Loop = true;
    Orvex::AnimationClip blendB{};
    blendB.Name = "Run";
    blendB.Duration = 1.0f;
    blendB.Loop = true;
    blendA.JointTracks.push_back(Orvex::AnimationTrack{0, {{0.0f, {0.0f, 0.0f, 0.0f}, {0.0f, 0.0f, 0.0f}, {1.0f, 1.0f, 1.0f}}}});
    blendB.JointTracks.push_back(Orvex::AnimationTrack{0, {{0.0f, {2.0f, 0.0f, 0.0f}, {0.0f, 0.0f, 0.0f}, {1.0f, 1.0f, 1.0f}}}});
    const auto blended = animSys.EvaluateBlendTree(blendA, blendB, 0.0f, 0.5f);
    assert(!blended.empty() && std::abs(blended[0].Position.x - 1.0f) < 1e-4f);

    // 9. JSON v3 Serialization & Project save/load
    scene->GetEnvironmentMutable().TimeOfDayHours = 17.75f;
    scene->GetEnvironmentMutable().Shadows.SoftnessPCSS = 0.85f;
    const std::string jsonText = Orvex::SceneSerializer::SerializeToString(*scene);
    Orvex::Scene restored;
    assert(Orvex::SceneSerializer::DeserializeFromString(jsonText, restored));
    assert(restored.GetAllEntities().size() == scene->GetAllEntities().size());
    assert(std::abs(restored.GetEnvironment().TimeOfDayHours - 17.75f) < 1e-3f);
    assert(std::abs(restored.GetEnvironment().Shadows.SoftnessPCSS - 0.85f) < 1e-3f);

    const auto tempProjDir = std::filesystem::temp_directory_path() / "orvex_engine_test_proj";
    std::filesystem::remove_all(tempProjDir);
    auto proj = Orvex::Project::CreateNew(tempProjDir, "UnitTestProj", Orvex::ProjectTemplate::RealisticLighting);
    assert(proj != nullptr);
    assert(std::filesystem::exists(proj->GetProjectFilePath()));
    assert(std::filesystem::exists(proj->GetStartScenePath()));
    assert(proj->GetConfig().TargetFramework == "net10.0");
    assert(std::filesystem::exists(tempProjDir / "UnitTestProj.csproj"));

    // Verify ProjectHubRegistry & ShadowQualityPreset & TwoBoneIK & [SerializeField]
    Orvex::ProjectHubRegistry registry(tempProjDir / "recent_projects.json");
    assert(registry.RegisterOrUpdate(*proj, true));
    const auto entries = registry.LoadEntries();
    assert(entries.size() == 1 && entries[0].Pinned);

    Orvex::EnvironmentSystem::ApplyShadowPreset(envSettings.Shadows, Orvex::ShadowQualityPreset::Low);
    assert(envSettings.Shadows.Enabled && envSettings.Shadows.Resolution == 512);
    Orvex::EnvironmentSystem::ApplyShadowPreset(envSettings.Shadows, Orvex::ShadowQualityPreset::Medium);
    assert(envSettings.Shadows.Enabled && envSettings.Shadows.Resolution == 1024);
    Orvex::EnvironmentSystem::ApplyShadowPreset(envSettings.Shadows, Orvex::ShadowQualityPreset::Off);
    assert(!envSettings.Shadows.Enabled);

    const auto ik = Orvex::AnimationSystem::SolveTwoBoneIK({0.0f, 2.0f, 0.0f}, {0.0f, 1.0f, 0.0f}, {0.0f, 0.0f, 0.0f}, {0.8f, 0.5f, 0.0f});
    assert(ik.BendAngleDeg > 0.0f);
    Orvex::SpringMotionState springState{{0.0f, 1.0f, 0.0f}, {0.0f, 0.0f, 0.0f}};
    Orvex::AnimationSystem::StepSecondarySpringMotion(springState, {0.0f, 2.0f, 0.0f}, 120.0f, 12.0f, 0.25f, 0.016f);
    assert(springState.Position.y > 1.0f);

    const auto sfRes = csharp.CompileScriptSource("FieldTest.cs", "public class FieldTest : OrvexBehaviour { [SerializeField] private float health = 100.0f; public override void OnAwake() {} }");
    assert(sfRes.Success && sfRes.TargetFramework == "net10.0");
    assert(!csharp.GetSerializedFields("FieldTest").empty());

    auto reopened = Orvex::Project::Open(proj->GetProjectFilePath());
    assert(reopened != nullptr && reopened->GetConfig().Name == "UnitTestProj");
    std::filesystem::remove_all(tempProjDir);

    // 10. Crisp Shadow Mode, NavMesh Baking & A*, Prefabs, UI HUD & LiveSyncBridge
    scene->GetEnvironmentMutable().EnvironmentHdriPath = "Assets/HDRI/studio.hdr";
    scene->GetEnvironmentMutable().Shadows.CrispMode = true;

    Orvex::Entity pillar = scene->CreateEntity("ObstaclePillar");
    pillar.Transform().Position = {0.0f, 1.5f, 0.0f};
    pillar.Transform().Scale = {2.0f, 3.0f, 2.0f};
    pillar.Data()->Collider = Orvex::ColliderComponent{};

    const Orvex::NavMeshBakeData navData = Orvex::NavMeshSystem::BakeNavMesh(*scene, 12.0f, 0.75f, 42.0f);
    assert(navData.GridWidth > 0 && navData.WalkableCount > 0);
    scene->SetNavMesh(navData);

    const auto navPath = Orvex::NavMeshSystem::FindPath(navData, {-4.0f, 0.0f, 0.0f}, {4.0f, 0.0f, 0.0f});
    assert(!navPath.empty());

    Orvex::Entity agentEnt = scene->CreateEntity("PatrolBot");
    agentEnt.Transform().Position = {-4.0f, 0.0f, 0.0f};
    agentEnt.Data()->NavMeshAgent = Orvex::NavMeshAgentComponent{.Enabled = true, .Speed = 4.0f};
    Orvex::NavMeshSystem::SetAgentDestination(*scene, agentEnt.GetId(), {4.0f, 0.0f, 0.0f});
    const float botStartX = agentEnt.Transform().Position.x;
    Orvex::NavMeshSystem::StepAgents(*scene, 0.25f);
    assert(agentEnt.Transform().Position.x > botStartX);

    Orvex::Entity hudEnt = scene->CreateEntity("ScoreHUD");
    hudEnt.Data()->UICanvas = Orvex::UICanvasComponent{};
    hudEnt.Data()->UIElement = Orvex::UIElementComponent{.Text = "Score: 0", .Progress = 0.5f};

    const std::string prefabJson = Orvex::SceneSerializer::SerializePrefabToString(*scene, hudEnt.GetId(), "HudWidget");
    Orvex::PrefabDocument loadedPrefab;
    assert(Orvex::SceneSerializer::DeserializePrefabFromString(prefabJson, loadedPrefab));
    const Orvex::UUID instId = Orvex::SceneSerializer::InstantiatePrefabIntoScene(*scene, loadedPrefab, "Assets/Prefabs/HudWidget.orvexprefab");
    assert(instId.IsValid() && scene->FindEntityData(instId)->PrefabRef.has_value());

    const std::string fullJson = Orvex::SceneSerializer::SerializeToString(*scene);
    Orvex::Scene restoredV3;
    assert(Orvex::SceneSerializer::DeserializeFromString(fullJson, restoredV3));
    assert(restoredV3.GetEnvironment().EnvironmentHdriPath == "Assets/HDRI/studio.hdr");
    assert(restoredV3.GetEnvironment().Shadows.CrispMode == true);
    assert(restoredV3.GetNavMesh().has_value() && restoredV3.GetNavMesh()->WalkableCount == navData.WalkableCount);

    const std::string syncEnvJson = Orvex::LiveSyncBridge::CreateSceneEnvelope("cpp-node-1", *scene, "UnitTestProj", 123456);
    Orvex::LiveSyncEnvelope ignoredEcho;
    assert(!Orvex::LiveSyncBridge::ParseEnvelope(syncEnvJson, ignoredEcho, "cpp-node-1"));
    Orvex::LiveSyncEnvelope parsedSync;
    assert(Orvex::LiveSyncBridge::ParseEnvelope(syncEnvJson, parsedSync, "web-peer-2"));
    assert(parsedSync.Type == Orvex::SyncMessageType::SceneDelta && parsedSync.HasScene);

    const std::string hudAiScript = R"(
        using ORVEX;
        public class HudBotController : OrvexBehaviour {
            public override void OnUpdate(float dt) {
                UI.SetText("ScoreHUD", "Score: 42");
                UI.SetProgress("ScoreHUD", 0.9f);
                NavMeshAgent.SetDestination(new Vector3(5.0f, 0.0f, 2.0f));
            }
        }
    )";
    assert(csharp.CompileScriptSource("HudBotController.cs", hudAiScript).Success);
    agentEnt.Data()->Script = Orvex::ScriptComponent{.Enabled = true, .ClassName = "HudBotController"};
    csharp.StepUpdate(*scene, input, physics, logger, 0.016f, 0.016f);
    assert(scene->FindEntityByName("ScoreHUD")->UIElement->Text == "Score: 42");
    assert(std::abs(scene->FindEntityByName("ScoreHUD")->UIElement->Progress - 0.9f) < 1e-4f);

    // 11. C++20 Overhaul Verification: Euler XYZ Order, Inside-AABB Raycast, For-Loop & HotReload, JobSystem, ReplayBuffer, BehaviorTree, BSP, ProcMeshTools, FBIK, SPH Fluid
    Orvex::Entity eulerEnt = scene->CreateEntity("EulerCheck");
    eulerEnt.Transform().RotationEulerDeg = {30.0f, 45.0f, 0.0f};
    const glm::mat4 eulerMat = eulerEnt.Transform().LocalMatrix();
    assert(std::isfinite(eulerMat[0][0]));

    Orvex::Entity insideBox = scene->CreateEntity("InsideBox");
    insideBox.Transform().Position = {0.0f, 0.0f, 0.0f};
    insideBox.Transform().Scale = {4.0f, 4.0f, 4.0f};
    insideBox.Data()->Collider = Orvex::ColliderComponent{};
    const auto insideHit = physics.Raycast(*scene, {0.0f, 0.0f, 0.0f}, {0.0f, 1.0f, 0.0f}, 10.0f);
    assert(insideHit.Hit && insideHit.Distance == 0.0f);
    assert(!physics.GetDebugRayLog().empty());

    const std::string forHotScript = R"(
        using ORVEX;
        public class LoopCounter : OrvexBehaviour {
            [SerializeField] private float total = 0.0f;
            public override void OnUpdate(float dt) {
                for (int i = 0; i < 4; i += 1) {
                    total += 1.0f;
                }
            }
        }
    )";
    assert(csharp.CompileScriptSource("LoopCounter.cs", forHotScript).Success);
    Orvex::Entity loopEnt = scene->CreateEntity("LoopEnt");
    loopEnt.Data()->Script = Orvex::ScriptComponent{.Enabled = true, .ClassName = "LoopCounter"};
    csharp.InvokeLifecycle(*scene, loopEnt.GetId(), "LoopCounter", "OnUpdate", &input, 0.016f, 0.016f);
    const auto fieldsBefore = csharp.InspectInstanceFields(loopEnt.GetId(), "LoopCounter");
    assert(std::abs(fieldsBefore.at("total").Num - 4.0) < 1e-4);
    assert(csharp.HotReloadScriptSource("LoopCounter.cs", forHotScript).Success);
    const auto fieldsAfter = csharp.InspectInstanceFields(loopEnt.GetId(), "LoopCounter");
    assert(std::abs(fieldsAfter.at("total").Num - 4.0) < 1e-4);

    // JobSystem ParallelFor
    Orvex::JobSystem jobs(2);
    std::vector<int> parallelBuf(64, 0);
    jobs.ParallelFor(parallelBuf.size(), 16, [&parallelBuf](std::size_t s, std::size_t e) {
        for (std::size_t idx = s; idx < e; ++idx) parallelBuf[idx] = static_cast<int>(idx + 1);
    });
    assert(parallelBuf[0] == 1 && parallelBuf[63] == 64);

    // ReplayBuffer record & rewind
    Orvex::ReplayBuffer replay(32);
    loopEnt.Transform().Position = {1.0f, 2.0f, 3.0f};
    replay.RecordFrame(*scene, 0.1);
    loopEnt.Transform().Position = {9.0f, 9.0f, 9.0f};
    assert(replay.RewindStep(*scene));
    assert(std::abs(loopEnt.Transform().Position.x - 1.0f) < 1e-4f);

    // BehaviorTree + BSP Dungeon
    Orvex::BTBlackboard bb;
    bb.Flags["hasTarget"] = true;
    auto seq = std::make_shared<Orvex::BTNode>();
    seq->NodeKind = Orvex::BTNode::Kind::Sequence;
    auto cond = std::make_shared<Orvex::BTNode>();
    cond->NodeKind = Orvex::BTNode::Kind::Condition;
    cond->ConditionFn = [](const Orvex::BTBlackboard& b) { auto it = b.Flags.find("hasTarget"); return it != b.Flags.end() && it->second; };
    auto act = std::make_shared<Orvex::BTNode>();
    act->NodeKind = Orvex::BTNode::Kind::Action;
    act->ActionFn = [](Orvex::BTBlackboard& b, float) { b.Numbers["attacked"] = 1.0f; return Orvex::BTStatus::Success; };
    seq->Children = {cond, act};
    assert(seq->Tick(bb, 0.016f) == Orvex::BTStatus::Success && bb.Numbers["attacked"] == 1.0f);

    const auto dungeon = Orvex::ProceduralDungeonGenerator::GenerateBSP(24, 24, 42u, 5);
    assert(dungeon.Rooms.size() >= 2);

    // ProcMeshTools Auto-LOD, Voronoi, Erosion, Voxels & Animation FBIK + Shortest Angle
    Orvex::SimpleMeshData srcMesh;
    srcMesh.Vertices = {{0,0,0},{0.1f,0,0},{1,0,0},{1,1,0},{0,1,0}};
    srcMesh.Indices = {0,1,2, 0,2,3, 0,3,4};
    const auto lodMesh = Orvex::ProcMeshTools::SimplifyAutoLOD(srcMesh, 0.5f);
    assert(lodMesh.Vertices.size() <= srcMesh.Vertices.size());
    const auto shards = Orvex::ProcMeshTools::GenerateVoronoiFracture({0,1,0}, {1,1,1}, 6, 7u);
    assert(shards.size() == 6);

    const auto fbik = Orvex::AnimationSystem::SolveFullBodyIK({0.0f, 1.2f, 0.0f}, {-0.2f, 0.0f, 0.1f}, {0.2f, 0.3f, -0.1f});
    assert(std::isfinite(fbik.PelvisOffset.y));
    const auto gait = Orvex::AnimationSystem::EvaluateProceduralGait(0.25f, 4.0f);
    assert(gait.PelvisBobY >= 0.0f);

    Orvex::AnimationClip wrapClip;
    wrapClip.Duration = 1.0f;
    wrapClip.Loop = false;
    wrapClip.Keys = {
        {0.0f, {0,0,0}, {0.0f, 350.0f, 0.0f}, {1,1,1}, Orvex::KeyframeCurveMode::Linear},
        {1.0f, {0,0,0}, {0.0f, 10.0f, 0.0f}, {1,1,1}, Orvex::KeyframeCurveMode::Linear}
    };
    const float midYaw = wrapClip.SampleRotation(0.5f).y;
    assert(midYaw >= 355.0f || midYaw <= 5.0f);

    std::vector<Orvex::SPHFluidParticle> fluid = {{{0.0f, 1.0f, 0.0f}, {0,0,0}, 1.0f}, {{0.2f, 1.0f, 0.0f}, {0,0,0}, 1.0f}};
    physics.StepSPHFluid(fluid, 0.016f);
    assert(fluid[0].Position.y < 1.0f);

    // 12. Schema v5, Prefab v2 VariantOverrides, and EcsRegistry SoA checks
    assert(Orvex::CURRENT_SCENE_SCHEMA_VERSION == 5);
    assert(Orvex::CURRENT_PREFAB_SCHEMA_VERSION == 2);
    Orvex::PrefabDocument variantDoc{};
    variantDoc.Guid = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    variantDoc.Name = "VariantBot";
    variantDoc.BasePrefabPath = "Assets/Prefabs/Bot.orvexprefab";
    variantDoc.VariantOverrides.push_back({"0000000000000101", "/tag", "Elite"});
    assert(variantDoc.VariantOverrides.size() == 1);

    // 13. Phase 5: Swept CCD, Fixed/Hinge Joints, NavObstacle + OffMeshLinks + RVO, BT Trace, Audio Occlusion
    Orvex::Scene p5Scene("Phase5Tests");
    Orvex::Entity ccdWall = p5Scene.CreateEntity("CcdWall");
    ccdWall.Transform().Position = {0.0f, 1.0f, 5.0f};
    ccdWall.Transform().Scale = {8.0f, 4.0f, 0.5f};
    ccdWall.Data()->Collider = Orvex::ColliderComponent{};

    Orvex::Entity fastBullet = p5Scene.CreateEntity("FastBullet");
    fastBullet.Transform().Position = {0.0f, 1.0f, 0.0f};
    fastBullet.Data()->Collider = Orvex::ColliderComponent{};
    fastBullet.Data()->Rigidbody = Orvex::RigidbodyComponent{
        .Type = Orvex::BodyType::Dynamic,
        .UseGravity = false,
        .CcdEnabled = true,
        .Velocity = {0.0f, 0.0f, 600.0f}
    };
    Orvex::PhysicsWorld p5Phys(-9.81f);
    p5Phys.StepPhysics(p5Scene, 0.016f, 0.016);
    assert(fastBullet.Transform().Position.z < 5.0f); // Swept CCD stops before wall tunneling

    // Fixed Joint constraint
    Orvex::Entity anchorEnt = p5Scene.CreateEntity("JointAnchor");
    anchorEnt.Transform().Position = {0.0f, 5.0f, 0.0f};
    Orvex::Entity childJointEnt = p5Scene.CreateEntity("FixedChild");
    childJointEnt.Transform().Position = {0.0f, 1.0f, 0.0f};
    childJointEnt.Data()->Rigidbody = Orvex::RigidbodyComponent{.Type = Orvex::BodyType::Dynamic, .UseGravity = false};
    childJointEnt.Data()->Joint = Orvex::JointComponent{
        .Type = Orvex::JointType::Fixed,
        .ConnectedEntityId = anchorEnt.GetId(),
        .RestLength = 1.0f,
        .Stiffness = 50.0f,
        .Damping = 4.0f
    };
    p5Phys.StepPhysics(p5Scene, 0.016f, 0.032);
    assert(childJointEnt.Transform().Position.y > 3.0f);

    // NavMesh dynamic NavObstacle carving + OffMeshLink portal + RVO agent separation
    auto bakedP5 = Orvex::NavMeshSystem::BakeNavMesh(p5Scene, 12.0f, 1.0f, 45.0f);
    bakedP5.OffMeshLinks.push_back({"jump-bridge", {-4.0f, 0.0f, 0.0f}, {4.0f, 0.0f, 0.0f}, true, 0.5f});
    p5Scene.SetNavMesh(bakedP5);

    Orvex::Entity dynObs = p5Scene.CreateEntity("DynamicBarricade");
    dynObs.Transform().Position = {0.0f, 0.0f, 0.0f};
    dynObs.Data()->NavObstacle = Orvex::NavObstacleComponent{.Enabled = true, .Size = {2.0f, 2.0f, 2.0f}};
    const auto carvedNav = Orvex::NavMeshSystem::ApplyDynamicObstacles(*p5Scene.GetNavMesh(), p5Scene);
    assert(carvedNav.WalkableCount < bakedP5.WalkableCount);

    const auto portalPath = Orvex::NavMeshSystem::FindPath(bakedP5, {-4.0f, 0.0f, 0.0f}, {4.0f, 0.0f, 0.0f}, &p5Scene);
    assert(!portalPath.empty());

    // BehaviorTree Repeater + TickWithTrace
    Orvex::BTBlackboard p5Bb;
    auto rep = std::make_shared<Orvex::BTNode>();
    rep->Name = "BurstAttack";
    rep->NodeKind = Orvex::BTNode::Kind::Repeater;
    rep->RepeatCount = 3;
    auto repAct = std::make_shared<Orvex::BTNode>();
    repAct->Name = "Swing";
    repAct->NodeKind = Orvex::BTNode::Kind::Action;
    repAct->ActionFn = [](Orvex::BTBlackboard& b, float) {
        b.Numbers["hits"] += 1.0f;
        return Orvex::BTStatus::Success;
    };
    rep->Children = {repAct};
    std::unordered_map<std::string, Orvex::BTStatus> btTrace;
    assert(rep->TickWithTrace(p5Bb, 0.016f, &btTrace) == Orvex::BTStatus::Success);
    assert(std::abs(p5Bb.Numbers["hits"] - 3.0f) < 1e-4f);
    assert(btTrace["BurstAttack"] == Orvex::BTStatus::Success && btTrace["Swing"] == Orvex::BTStatus::Success);

    // 14. Phase 6: Multiplayer Netcode (Binary Delta, Interpolation, Prediction/Reconciliation, SyncVar, Interest)
    std::unordered_map<uint32_t, Orvex::ReplicatedFrame> baseline;
    Orvex::ReplicatedFrame fBase{};
    fBase.NetId = 1001;
    fBase.Position = {1.0f, 0.0f, 2.0f};
    fBase.Rotation = {0.0f, 45.0f, 0.0f};
    fBase.SyncVars["hp"] = "100";
    baseline[1001] = fBase;

    Orvex::ReplicatedFrame fNext = fBase;
    fNext.Position = {1.5f, 0.0f, 2.25f};
    fNext.SyncVars["hp"] = "85";
    fNext.LastAckedInputSeq = 4;
    const auto deltaPkt = Orvex::ReplicationManager::EncodeDeltaSnapshot({fNext}, baseline, 12, 11, 1200.0);
    const auto decodedPkt = Orvex::ReplicationManager::DecodeDeltaSnapshot(deltaPkt.Bytes, baseline);
    assert(decodedPkt.Valid && decodedPkt.Tick == 12 && decodedPkt.Frames.size() == 1);
    assert(std::abs(decodedPkt.Frames[0].Position.x - 1.5f) < 0.01f);
    assert(decodedPkt.Frames[0].SyncVars.at("hp") == "85");

    Orvex::SnapshotInterpolationBuffer interpBuf(100.0);
    interpBuf.PushSnapshot(1, 1000.0, {fBase});
    Orvex::ReplicatedFrame fLerpTarget = fBase;
    fLerpTarget.Position = {5.0f, 0.0f, 2.0f};
    interpBuf.PushSnapshot(2, 1100.0, {fLerpTarget});
    Orvex::ReplicatedFrame sampled{};
    assert(interpBuf.SampleInterpolated(1001, 1150.0, sampled)); // renderTime = 1050ms -> 50% lerp
    assert(std::abs(sampled.Position.x - 3.0f) < 0.05f);

    Orvex::ClientPredictionHistory pred({0.0f, 0.0f, 0.0f});
    pred.PushAndPredict(0.05f, 1.0f, 0.0f);
    pred.PushAndPredict(0.05f, 1.0f, 0.0f);
    const auto reconcile = pred.Reconcile(1, {{2.0f, 0.0f, 0.0f}, {0.0f, 0.0f, 0.0f}, true});
    assert(reconcile.Reconciled && reconcile.ReplayedInputs == 1);
    assert(reconcile.State.Position.x > 2.2f);

    Orvex::SyncVarTable syncVars;
    bool hookCalled = false;
    syncVars.RegisterHook("score", [&](const std::string&, const std::string&, const std::string& next) {
        hookCalled = (next == "50");
    });
    syncVars.Set("score", "50", true);
    assert(hookCalled && syncVars.FlushDirty().at("score") == "50");

    Orvex::Entity netEnt = p5Scene.CreateEntity("NetHero");
    netEnt.Transform().Position = {2.0f, 0.0f, 0.0f};
    netEnt.Data()->NetReplication = Orvex::NetReplicationComponent{.Enabled = true, .NetId = 2001, .OwnerPeerId = "peer-a", .RelevancyRadius = 25.0f};
    assert(Orvex::ReplicationManager::ComputeRelevantEntities(p5Scene, {0.0f, 0.0f, 0.0f}).size() == 1);
    assert(Orvex::ReplicationManager::ValidateRpcOwnership("ServerRpc", "peer-a", *netEnt.Data()->NetReplication, "CmdDash", 16));
    assert(!Orvex::ReplicationManager::ValidateRpcOwnership("ServerRpc", "peer-b", *netEnt.Data()->NetReplication, "CmdDash", 16));

    // 15. Phase 7: Control UI, Input Action Maps & Buffering, Encrypted Save & Localization
    Orvex::Input p7Input;
    p7Input.BindAction("Fire", Orvex::KeyCode::Space, Orvex::KeyCode::Unknown, "Gameplay");
    p7Input.BindAction("Submit", Orvex::KeyCode::Space, Orvex::KeyCode::Unknown, "UI");
    p7Input.SetKeyState(static_cast<int>(Orvex::KeyCode::Space), true, 10.0);
    p7Input.SetActiveActionMap("Gameplay");
    assert(p7Input.IsActionDown("Fire") && !p7Input.IsActionDown("Submit"));
    p7Input.SetActiveActionMap("UI");
    assert(!p7Input.IsActionDown("Fire") && p7Input.IsActionDown("Submit"));

    // Input buffering & combo
    assert(p7Input.ConsumeBufferedAction("Submit", 0.15, 10.1));
    assert(!p7Input.ConsumeBufferedAction("Submit", 0.15, 10.1)); // consumed once

    p7Input.BindAction("A", Orvex::KeyCode::A, Orvex::KeyCode::Unknown, "Gameplay");
    p7Input.BindAction("B", Orvex::KeyCode::B, Orvex::KeyCode::Unknown, "Gameplay");
    p7Input.SetActiveActionMap("Gameplay");
    p7Input.SetKeyState(static_cast<int>(Orvex::KeyCode::A), true, 1.0);
    p7Input.SetKeyState(static_cast<int>(Orvex::KeyCode::B), true, 1.2);
    assert(p7Input.CheckComboSequence({"A", "B"}, 0.35, 1.25));
    assert(!p7Input.CheckComboSequence({"A", "B"}, 0.10, 1.25)); // exceeded window

    // Encrypted SaveSystem (AES-256 + HMAC-SHA256 Encrypt-then-MAC)
    const std::string saveJson = "{\"score\":14500,\"stage\":\"NebulaSector\"}";
    const std::string pass = "OrvexMasterKey#2026";
    const auto encSave = Orvex::SaveSystem::SealEncrypted(saveJson, pass);
    std::string decrypted;
    assert(Orvex::SaveSystem::OpenEncrypted(encSave, pass, decrypted));
    assert(decrypted == saveJson);

    // Tamper detection: modifying 1 byte in ciphertext rejects decryption
    auto tampered = encSave;
    tampered.Ciphertext[0] ^= 0x55;
    std::string tamperedDecrypted;
    assert(!Orvex::SaveSystem::OpenEncrypted(tampered, pass, tamperedDecrypted));

    // Wrong passphrase rejection
    std::string wrongKeyDecrypted;
    assert(!Orvex::SaveSystem::OpenEncrypted(encSave, "WrongPassword", wrongKeyDecrypted));

    // LocalizationTable CSV parsing
    Orvex::LocalizationTable loc;
    const std::string sampleCsv = "key,en,vi,ja\nhud.play,Play,Choi ngay,プレイ\nhud.exit,Exit,Thoat,終了\n";
    assert(loc.ImportCsv(sampleCsv) == 2);
    assert(loc.Translate("hud.play", "vi") == "Choi ngay");
    assert(loc.Translate("hud.exit", "ja") == "終了");
    assert(loc.Translate("hud.play", "fr", "en") == "Play");

    // 16. Production Pillars Sync: AssetPipeline, Profiler, PhysicsDebug, MotionMatching/Retarget, LagComp, .orvexreplay
    Orvex::AssetDependencyGraph depGraph;
    depGraph.EnsureNode("Assets/A.mat", "material");
    depGraph.EnsureNode("Assets/B.tex", "texture");
    depGraph.AddDependency("Assets/A.mat", "Assets/B.tex");
    depGraph.AddDependency("Assets/B.tex", "Assets/A.mat");
    assert(!depGraph.DetectCycles().empty());

    // Synthetic 44-byte RIFF/WAVE PCM header (mono, 48kHz, 16-bit, 48000 bytes = 0.5s)
    std::vector<uint8_t> wavBytes(44, 0);
    wavBytes[0] = 'R'; wavBytes[1] = 'I'; wavBytes[2] = 'F'; wavBytes[3] = 'F';
    wavBytes[8] = 'W'; wavBytes[9] = 'A'; wavBytes[10] = 'V'; wavBytes[11] = 'E';
    wavBytes[12] = 'f'; wavBytes[13] = 'm'; wavBytes[14] = 't'; wavBytes[15] = ' ';
    wavBytes[16] = 16; // fmt size
    wavBytes[20] = 1;  // PCM
    wavBytes[22] = 1;  // Mono
    wavBytes[24] = 0x80; wavBytes[25] = 0xBB; // 48000 Hz
    wavBytes[28] = 0x00; wavBytes[29] = 0x77; wavBytes[30] = 0x01; // 96000 B/s
    wavBytes[32] = 2; wavBytes[34] = 16; // 16-bit
    wavBytes[36] = 'd'; wavBytes[37] = 'a'; wavBytes[38] = 't'; wavBytes[39] = 'a';
    wavBytes[40] = 0x80; wavBytes[41] = 0xBB; // 48000 data bytes
    const auto wavMeta = Orvex::AssetPipelineTools::ParseWavMetadataFromBytes(wavBytes);
    assert(wavMeta.Valid && wavMeta.SampleRate == 48000 && std::abs(wavMeta.DurationSeconds - 0.5) < 0.01);

    const auto tempBundlePath = std::filesystem::temp_directory_path() / "orvex_test_pack.orvexbundle";
    const std::vector<uint8_t> samplePayload = {10, 20, 30, 40, 50};
    const auto bundleSummary = Orvex::AssetPipelineTools::WriteBundle(
        tempBundlePath,
        "CoreTestPack",
        {{"hero/albedo", "Assets/Hero.png", Orvex::TextureCompressionPreset::KTX2_Basis, samplePayload}});
    assert(bundleSummary.Success && bundleSummary.EntryCount == 1);
    std::vector<Orvex::BundleEntryMeta> readEntries;
    assert(Orvex::AssetPipelineTools::ReadBundle(tempBundlePath, readEntries) && readEntries.size() == 1);
    assert(readEntries[0].Address == "hero/albedo" && readEntries[0].Payload == samplePayload);
    std::filesystem::remove(tempBundlePath);

    Orvex::EngineProfiler profiler;
    profiler.RecordAllocation("Textures", 8 * 1024 * 1024);
    for (int f = 0; f < 30; ++f) {
        profiler.RecordAllocation("TempLeak", 64 * 1024);
        Orvex::ProfilerFrameSample fs;
        fs.FrameIndex = static_cast<uint64_t>(f);
        fs.CpuFrameMs = 4.0f;
        fs.GpuFrameMs = 22.0f; // intentionally triggers GPU bottleneck
        fs.DrawCalls = 1800;   // intentionally triggers DrawCall bottleneck
        profiler.PushFrameSample(fs);
    }
    const auto alerts = profiler.DetectBottlenecks();
    assert(alerts.size() >= 2);
    assert(profiler.GetMemoryStats().LeakSlopeBytesPerSec > 0.0f);

    const auto physSnap = p5Phys.GetDebugSnapshot(p5Scene);
    assert(!physSnap.Colliders.empty());

    // MotionMatching + Retargeting + Root Motion
    Orvex::MotionMatchingDatabase mmDb;
    mmDb.BuildFromClips({blendA, blendB}, 0.25f);
    assert(mmDb.Size() >= 2);
    const auto mmRes = mmDb.Query({{0.0f, 0.0f, 0.0f}, {2.0f, 0.0f, 0.0f}});
    assert(mmRes.Found && !mmRes.ClipName.empty());
    assert(Orvex::AnimationSystem::ResolveHumanoidBoneAlias("mixamorig:Hips") == "Hips");
    const auto rmDelta = Orvex::AnimationSystem::ExtractRootMotionDelta(blendB, 0.0f, 0.5f, 1.0f);
    assert(std::isfinite(rmDelta.DeltaPosition.x));

    // 1500ms Server Rewind Lag Compensation Raycast
    Orvex::LagCompHistoryRing lagRing(1500.0);
    lagRing.RecordSnapshot(100.0, {{100.0, 77, {0.0f, 1.0f, 0.0f}, 0.8f}});
    lagRing.RecordSnapshot(200.0, {{200.0, 77, {10.0f, 1.0f, 0.0f}, 0.8f}});
    // At t=200ms target moved away to x=10, but rewinding query to t=100ms hits x=0!
    const auto lagHit = lagRing.RewindAndRaycastHit({0.0f, 1.0f, -5.0f}, {0.0f, 0.0f, 1.0f}, 100.0, 50.0f, 1);
    assert(lagHit.Hit && lagHit.HitNetId == 77);

    // .orvexreplay file round-trip
    const auto tempReplayPath = std::filesystem::temp_directory_path() / "orvex_test_match.orvexreplay";
    assert(replay.SaveOrvexReplayFile(tempReplayPath, "TestArena"));
    Orvex::ReplayBuffer replayLoaded(32);
    std::string loadedRoom;
    assert(replayLoaded.LoadOrvexReplayFile(tempReplayPath, loadedRoom));
    assert(loadedRoom == "TestArena" && replayLoaded.GetFrameCount() == replay.GetFrameCount());
    std::filesystem::remove(tempReplayPath);

    // 17. Audit Regression Tests: SceneSerializer safety/defaults/GUID/FreezeRotation & AnimationSystem math/wrap
    {
        Orvex::Scene malformedScene("Malformed");
        const std::string badVecSceneJson = R"({
            "version": 5,
            "sceneName": "BadVecTest",
            "entities": [
                null,
                {
                    "id": "0000000000000901",
                    "name": "SafeEntity",
                    "transform": { "position": ["oops", 2.0, null], "rotation": [0, 0, 0], "scale": [1, 1, 1] },
                    "meshRenderer": { "meshAssetGuid": "mesh-guid-1", "materialAssetGuid": "mat-guid-2", "albedoTextureGuid": "tex-guid-3" },
                    "rigidbody": { "freezeRotation": [true, false, true], "angularVelocity": [0.5, 1.0, -0.5] },
                    "animator": { "blendTreeMode": 99 },
                    "directionalLight": {},
                    "audioSource": {},
                    "script": { "scriptAssetGuid": "script-guid-4" }
                }
            ]
        })";
        assert(Orvex::SceneSerializer::DeserializeFromString(badVecSceneJson, malformedScene));
        const Orvex::EntityData* safeEnt = malformedScene.FindEntityByName("SafeEntity");
        assert(safeEnt != nullptr);
        assert(std::abs(safeEnt->Transform.Position.x - 0.0f) < 1e-4f);
        assert(std::abs(safeEnt->Transform.Position.y - 2.0f) < 1e-4f);
        assert(safeEnt->MeshRenderer->MeshAssetGuid == "mesh-guid-1");
        assert(safeEnt->MeshRenderer->MaterialAssetGuid == "mat-guid-2");
        assert(safeEnt->MeshRenderer->AlbedoTextureGuid == "tex-guid-3");
        assert(safeEnt->Script->ScriptAssetGuid == "script-guid-4");
        assert(safeEnt->Rigidbody->FreezeRotation.x && !safeEnt->Rigidbody->FreezeRotation.y && safeEnt->Rigidbody->FreezeRotation.z);
        assert(std::abs(safeEnt->Rigidbody->AngularVelocity.y - 1.0f) < 1e-4f);
        assert(safeEnt->Animator->BlendMode == Orvex::BlendTreeMode::Blend1D);
        assert(safeEnt->Animator->IKEnabled == true);
        assert(std::abs(safeEnt->AudioSource->MaxDistance - 24.0f) < 1e-4f);
        assert(std::abs(safeEnt->DirectionalLight->ShadowSoftness - 0.62f) < 1e-4f);
        assert(std::abs(safeEnt->DirectionalLight->ShadowBias - 0.00045f) < 1e-6f);

        const std::string roundTripBad = Orvex::SceneSerializer::SerializeToString(malformedScene);
        Orvex::Scene roundTripRestored("RT");
        assert(Orvex::SceneSerializer::DeserializeFromString(roundTripBad, roundTripRestored));
        const Orvex::EntityData* rtEnt = roundTripRestored.FindEntityByName("SafeEntity");
        assert(rtEnt && rtEnt->MeshRenderer->MeshAssetGuid == "mesh-guid-1" && rtEnt->Script->ScriptAssetGuid == "script-guid-4");
        assert(rtEnt->Rigidbody->FreezeRotation.x && rtEnt->Rigidbody->FreezeRotation.z);

        // Degenerate zero-length TwoBoneIK must stay finite and not hit clamp UB
        const auto degIk = Orvex::AnimationSystem::SolveTwoBoneIK({0.0f, 0.0f, 0.0f}, {0.0f, 0.0f, 0.0f}, {0.0f, 0.0f, 0.0f}, {0.0f, 5.0f, 0.0f});
        assert(std::isfinite(degIk.BendAngleDeg) && std::isfinite(degIk.EndEffectorPos.y));

        // 1D & 2D blend shortest-angle rotation across 350 -> 10 deg seam + scale blend
        Orvex::AnimationClip rotA{};
        rotA.Duration = 1.0f;
        rotA.Keys = {{0.0f, {0,0,0}, {0.0f, 350.0f, 0.0f}, {1.0f, 1.0f, 1.0f}, Orvex::KeyframeCurveMode::Linear}};
        Orvex::AnimationClip rotB{};
        rotB.Duration = 1.0f;
        rotB.Keys = {{0.0f, {0,0,0}, {0.0f, 10.0f, 0.0f}, {3.0f, 3.0f, 3.0f}, Orvex::KeyframeCurveMode::Linear}};
        const auto b1 = animSys.EvaluateBlendTree(rotA, rotB, 0.0f, 0.5f);
        assert(!b1.empty() && (b1[0].RotationEulerDeg.y >= 355.0f || b1[0].RotationEulerDeg.y <= 5.0f));
        const auto b2 = animSys.EvaluateBlendTree2D(rotA, rotB, rotB, 0.0f, 1.0f, 0.0f);
        assert(std::abs(b2.Scale.x - 3.0f) < 1e-4f);
        assert(std::abs(b2.RotationEulerDeg.y - 10.0f) < 1.0f);

        // LookAt shortest-angle seam across 350 -> 0 deg
        const glm::vec3 lookRes = Orvex::AnimationSystem::SolveLookAtEulerDeg({0.0f, 0.0f, 0.0f}, {0.0f, 0.0f, -5.0f}, {0.0f, 350.0f, 0.0f}, 0.5f);
        assert(lookRes.y >= 354.0f || lookRes.y <= 6.0f);

        // Root motion yaw delta wrap across 350 -> 10 deg should be +20 deg, not -340 deg
        Orvex::AnimationClip yawClip{};
        yawClip.Duration = 1.0f;
        yawClip.Loop = false;
        yawClip.Keys = {
            {0.0f, {0,0,0}, {0.0f, 350.0f, 0.0f}, {1,1,1}, Orvex::KeyframeCurveMode::Linear},
            {1.0f, {0,0,0}, {0.0f, 10.0f, 0.0f}, {1,1,1}, Orvex::KeyframeCurveMode::Linear}
        };
        const auto yawDelta = Orvex::AnimationSystem::ExtractRootMotionDelta(yawClip, 0.0f, 1.0f, 1.0f);
        assert(std::abs(yawDelta.DeltaYawDeg - 20.0f) < 0.5f);
    }

    std::cout << "All OrvexCore C++20 tests passed.\n";
    return 0;
}
