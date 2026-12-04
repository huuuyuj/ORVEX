#include "Engine/AI/BehaviorTree.h"
#include "Engine/AI/NavMesh.h"
#include "Engine/Animation/AnimationSystem.h"
#include "Engine/Assets/ProcMeshTools.h"
#include "Engine/Core/Input.h"
#include "Engine/Core/JobSystem.h"
#include "Engine/Core/Logger.h"
#include "Engine/Core/ReplayBuffer.h"
#include "Engine/Core/Time.h"
#include "Engine/Core/UUID.h"
#include "Engine/Network/LiveSyncBridge.h"
#include "Engine/Physics/PhysicsWorld.h"
#include "Engine/Project/Project.h"
#include "Engine/Scene/Environment.h"
#include "Engine/Scene/Scene.h"
#include "Engine/Scene/SceneSerializer.h"
#include "Engine/Scripting/CSharpRuntime.h"

#include <cassert>
#include <cmath>
#include <filesystem>
#include <iostream>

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

    std::cout << "All OrvexCore C++20 tests passed.\n";
    return 0;
}
