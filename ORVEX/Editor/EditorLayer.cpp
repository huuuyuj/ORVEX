#include "Editor/EditorLayer.h"
#include "Engine/Assets/AssetManager.h"
#include "Engine/Scene/Environment.h"
#include "Engine/Scene/SceneSerializer.h"

#include <glm/gtc/matrix_transform.hpp>
#include <imgui.h>
#include <nlohmann/json.hpp>
#include <algorithm>
#include <fstream>
#include <sstream>

namespace Orvex {

EditorLayer::EditorLayer(std::filesystem::path projectDirectory)
    : m_ProjectDirectory(std::move(projectDirectory)) {
}

void EditorLayer::LoadProjectCSharpScripts() {
    const auto scriptsDir = m_ProjectDirectory / "Assets" / "Scripts";
    if (!std::filesystem::exists(scriptsDir)) return;

    for (const auto& entry : std::filesystem::directory_iterator(scriptsDir)) {
        if (!entry.is_regular_file() || entry.path().extension() != ".cs") continue;
        std::ifstream in(entry.path());
        if (!in.is_open()) continue;
        std::ostringstream ss;
        ss << in.rdbuf();
        const std::string fname = entry.path().filename().string();
        const auto res = m_CSharpRuntime.CompileScriptSource(fname, ss.str());
        if (res.Success) {
            m_App->GetLogger().Info("C#", "Compiled .NET 10 script " + res.ClassName + " (" + fname + ")");
        } else {
            for (const auto& diag : res.Diagnostics) {
                m_App->GetLogger().Error("C#", fname + ":" + std::to_string(diag.Line) + " " + diag.Message);
            }
        }
    }
}

bool EditorLayer::OpenProjectAt(const std::filesystem::path& projectDirOrFile) {
    if (m_PlayState != ScenePlayState::Edit) ExitPlayMode();

    std::filesystem::path projFile = projectDirOrFile;
    if (std::filesystem::is_directory(projectDirOrFile)) {
        for (const auto& e : std::filesystem::directory_iterator(projectDirOrFile)) {
            if (e.is_regular_file() && e.path().extension() == ".orvexproj") {
                projFile = e.path();
                break;
            }
        }
    }

    auto opened = Project::Open(projFile);
    if (!opened) {
        m_App->GetLogger().Error("ProjectHub", "Failed to open project: " + projectDirOrFile.string());
        return false;
    }

    m_Project = std::move(opened);
    m_ProjectDirectory = m_Project->GetRootDirectory();
    m_PhysicsWorld.ResetSimulationCaches();
    m_CSharpRuntime.ResetInstances();
    LoadProjectCSharpScripts();

    // Index assets & create missing .meta UUID sidecars
    if (std::filesystem::exists(m_Project->GetAssetDirectory())) {
        for (const auto& file : m_Project->ListAssetFiles()) {
            AssetManager::EnsureAssetMeta(file, m_ProjectDirectory);
        }
    }

    m_ActiveScenePath = m_Project->GetStartScenePath();
    m_EditorScene = std::make_unique<Scene>("MainScene");
    if (!SceneSerializer::LoadFromFile(*m_EditorScene, m_ActiveScenePath)) {
        m_EditorScene = Scene::CreateDefaultScene();
        SceneSerializer::SaveToFile(*m_EditorScene, m_ActiveScenePath);
    }

    m_SelectedEntityId = UUID{0};
    m_ShowProjectHub = false;

    ProjectHubRegistry reg(m_WorkspaceRoot / "recent_projects.json");
    reg.RegisterOrUpdate(*m_Project);
    m_ProjectHubPanel.RefreshEntries();
    m_App->GetLogger().Info("Editor", "Opened project: " + m_Project->GetConfig().Name);
    return true;
}

void EditorLayer::CreateProjectAt(const std::filesystem::path& rootDirectory,
                                  const std::string& name,
                                  ProjectTemplate tmpl) {
    auto created = Project::CreateNew(rootDirectory, name, tmpl);
    if (!created) {
        m_App->GetLogger().Error("ProjectHub", "Failed to create project at: " + rootDirectory.string());
        return;
    }
    ProjectHubRegistry reg(m_WorkspaceRoot / "recent_projects.json");
    reg.RegisterOrUpdate(*created);
    OpenProjectAt(created->GetProjectFilePath());
}

void EditorLayer::ReturnToProjectHub() {
    if (m_PlayState != ScenePlayState::Edit) ExitPlayMode();
    if (m_App) {
        m_App->GetAudioSystem().StopAll(nullptr);
    }
    m_SelectedEntityId = UUID{0};
    m_RuntimeScene.reset();
    m_EditorScene.reset();
    m_Project.reset();
    m_PhysicsWorld.ResetSimulationCaches();
    m_CSharpRuntime.ResetInstances();
    m_ShowProjectHub = true;
    m_ProjectHubPanel.RefreshEntries();
    if (m_App) {
        m_App->GetLogger().Info("ProjectHub", "Returned to Project Hub (editor resources released)");
    }
}

void EditorLayer::ExportStandaloneBuild() {
    if (!m_Project || !m_EditorScene) return;
    SaveCurrentScene();

    const std::filesystem::path buildDir = m_ProjectDirectory / "Builds" / m_Project->GetConfig().Name;
    std::filesystem::create_directories(buildDir / "Scenes");
    std::filesystem::create_directories(buildDir / "Assets");

    std::error_code ec;
    if (std::filesystem::exists(m_Project->GetScenesDirectory())) {
        std::filesystem::copy(m_Project->GetScenesDirectory(), buildDir / "Scenes",
                              std::filesystem::copy_options::recursive | std::filesystem::copy_options::overwrite_existing, ec);
    }
    if (std::filesystem::exists(m_Project->GetAssetDirectory())) {
        std::filesystem::copy(m_Project->GetAssetDirectory(), buildDir / "Assets",
                              std::filesystem::copy_options::recursive | std::filesystem::copy_options::overwrite_existing, ec);
    }

    nlohmann::json manifest{
        {"name", m_Project->GetConfig().Name},
        {"engineVersion", m_Project->GetConfig().EngineVersion},
        {"targetFramework", m_Project->GetConfig().TargetFramework},
        {"startScene", m_Project->GetConfig().StartScene}
    };
    std::ofstream out(buildDir / "OrvexBuildManifest.json");
    if (out.is_open()) {
        out << manifest.dump(2);
    }
    m_App->GetLogger().Info("Export", "Standalone build exported to: " + buildDir.string());
}

void EditorLayer::OnAttach(Application& app) {
    m_App = &app;
    m_WorkspaceRoot = m_ProjectDirectory.has_parent_path() ? m_ProjectDirectory.parent_path() : std::filesystem::current_path();

    m_ProjectHubPanel.Initialize(m_WorkspaceRoot / "recent_projects.json",
                                 m_WorkspaceRoot / "Projects",
                                 m_ProjectDirectory);

    m_CSharpRuntime.SetLogHandler([this](const std::string& level, const std::string& cat, const std::string& msg) {
        if (level == "ERROR") m_App->GetLogger().Error(cat, msg);
        else if (level == "WARN") m_App->GetLogger().Warn(cat, msg);
        else m_App->GetLogger().Info(cat, msg);
    });
    m_CSharpRuntime.SetRaycastHandler([this](const glm::vec3& origin, const glm::vec3& dir, float maxDist, UUID ignoreId, float& outDist, UUID& outHitId) {
        const auto hit = m_PhysicsWorld.Raycast(ActiveScene(), origin, dir, maxDist, ignoreId);
        outDist = hit.Distance;
        outHitId = hit.EntityId;
        return hit.Hit;
    });

    m_EditorScene = Scene::CreateDefaultScene();
    m_ShowProjectHub = true;
    m_App->GetLogger().Info("ProjectHub", "ORVEX initialized on Project Hub");
    ApplyTheme(m_UITheme);
}

void EditorLayer::ApplyTheme(const UIThemeConfig& theme) {
    ImGuiIO& io = ImGui::GetIO();
    io.FontGlobalScale = std::clamp(theme.FontScale, 0.85f, 1.25f);

    static constexpr ImVec4 kAccents[4] = {
        {0.94f, 0.42f, 0.21f, 1.0f}, // Ember Orange
        {0.18f, 0.72f, 0.92f, 1.0f}, // Sky Cyan
        {0.16f, 0.78f, 0.48f, 1.0f}, // Emerald
        {0.62f, 0.42f, 0.96f, 1.0f}  // Amethyst Violet
    };
    const ImVec4 accent = kAccents[std::clamp(theme.AccentIndex, 0, 3)];
    ImGuiStyle& style = ImGui::GetStyle();
    style.Colors[ImGuiCol_SliderGrab] = accent;
    style.Colors[ImGuiCol_CheckMark] = accent;
    style.Colors[ImGuiCol_TabSelectedOverline] = accent;
    style.Colors[ImGuiCol_HeaderActive] = ImVec4(accent.x, accent.y, accent.z, 0.45f);
}

void EditorLayer::OnDetach() {
    if (m_App && m_PlayState != ScenePlayState::Edit) {
        m_App->GetAudioSystem().StopAll(m_RuntimeScene.get());
    }
    m_RuntimeScene.reset();
    m_EditorScene.reset();
    m_Project.reset();
    m_App = nullptr;
}

Scene& EditorLayer::ActiveScene() {
    return (m_PlayState != ScenePlayState::Edit && m_RuntimeScene) ? *m_RuntimeScene : *m_EditorScene;
}

const Scene& EditorLayer::ActiveScene() const {
    return (m_PlayState != ScenePlayState::Edit && m_RuntimeScene) ? *m_RuntimeScene : *m_EditorScene;
}

void EditorLayer::NewScene() {
    if (m_PlayState != ScenePlayState::Edit) ExitPlayMode();
    m_EditorScene = Scene::CreateDefaultScene();
    m_SelectedEntityId = UUID{0};
    m_App->GetLogger().Info("Editor", "Created new default scene");
}

void EditorLayer::SaveCurrentScene() {
    if (!m_EditorScene || m_ActiveScenePath.empty()) return;
    if (SceneSerializer::SaveToFile(*m_EditorScene, m_ActiveScenePath)) {
        m_Project->Save();
        m_App->GetLogger().Info("Editor", "Saved scene to " + m_ActiveScenePath.string());
    } else {
        m_App->GetLogger().Error("Editor", "Failed to save scene to " + m_ActiveScenePath.string());
    }
}

void EditorLayer::LoadScene(const std::filesystem::path& filepath) {
    if (m_PlayState != ScenePlayState::Edit) ExitPlayMode();
    auto loaded = std::make_unique<Scene>();
    if (SceneSerializer::LoadFromFile(*loaded, filepath)) {
        m_EditorScene = std::move(loaded);
        m_ActiveScenePath = filepath;
        m_SelectedEntityId = UUID{0};
        m_App->GetLogger().Info("Editor", "Loaded scene: " + filepath.string());
    } else {
        m_App->GetLogger().Error("Editor", "Failed to load scene: " + filepath.string());
    }
}

void EditorLayer::EnterPlayMode() {
    if (m_PlayState != ScenePlayState::Edit || !m_EditorScene) return;
    m_RuntimeScene = m_EditorScene->Clone();
    m_PlayState = ScenePlayState::Play;
    m_PlayElapsedTime = 0.0;
    m_PhysicsWorld.ResetSimulationCaches();
    m_CSharpRuntime.ResetInstances();
    m_ReplayBuffer.Clear();
    LoadProjectCSharpScripts();
    m_App->GetTime().ResetAccumulator();
    m_App->GetTime().SetPaused(false);
    m_App->GetTime().SetTimeScale(std::max(0.0f, m_RuntimeScene->GetEnvironment().TimeScale));
    m_App->GetAudioSystem().OnRuntimeStart(*m_RuntimeScene);
    m_App->GetLogger().Info("Runtime", "Entered Play Mode (isolated scene snapshot + C# Runtime)");
}

void EditorLayer::PausePlayMode() {
    if (m_PlayState != ScenePlayState::Play) return;
    m_PlayState = ScenePlayState::Paused;
    m_App->GetTime().SetPaused(true);
    m_App->GetAudioSystem().SetPaused(true);
    m_App->GetLogger().Info("Runtime", "Paused Play Mode");
}

void EditorLayer::ResumePlayMode() {
    if (m_PlayState != ScenePlayState::Paused) return;
    m_PlayState = ScenePlayState::Play;
    m_App->GetTime().SetPaused(false);
    m_App->GetAudioSystem().SetPaused(false);
    m_App->GetLogger().Info("Runtime", "Resumed Play Mode");
}

void EditorLayer::StepSingleFrame() {
    if (m_PlayState != ScenePlayState::Paused || !m_RuntimeScene) return;
    const float fixedDt = m_App->GetTime().FixedDeltaTime();
    const float scaledDt = fixedDt * std::max(0.0f, m_RuntimeScene->GetEnvironment().TimeScale);
    m_PlayElapsedTime += static_cast<double>(scaledDt);
    m_PhysicsWorld.StepPhysics(*m_RuntimeScene, scaledDt, m_PlayElapsedTime);
    m_PhysicsWorld.StepScripts(*m_RuntimeScene, m_App->GetInput(), scaledDt, m_PlayElapsedTime, &m_CSharpRuntime);
    m_AnimationSystem.StepCharacterControllers(*m_RuntimeScene, m_App->GetInput(), scaledDt, m_PhysicsWorld.GetGravity());
    m_AnimationSystem.StepAnimators(*m_RuntimeScene, scaledDt);
    m_AnimationSystem.StepCameraFollow(*m_RuntimeScene, scaledDt);
    m_RuntimeScene->StepEnvironment(scaledDt);
    m_App->GetAudioSystem().Update(*m_RuntimeScene, m_EditorCamera.GetPosition(), scaledDt);
}

void EditorLayer::ExitPlayMode() {
    if (m_PlayState == ScenePlayState::Edit) return;
    m_App->GetAudioSystem().StopAll(m_RuntimeScene.get());
    m_PlayState = ScenePlayState::Edit;
    m_App->GetTime().SetPaused(false);
    m_App->GetTime().SetTimeScale(1.0f);
    m_App->GetTime().ResetAccumulator();
    m_PhysicsWorld.ResetSimulationCaches();
    m_CSharpRuntime.ResetInstances();
    m_ReplayBuffer.Clear();
    m_RuntimeScene.reset();
    m_App->GetLogger().Info("Runtime", "Stopped Play Mode (restored Editor scene state)");
}

void EditorLayer::OnFixedUpdate(float fixedDeltaTime) {
    if (m_PlayState == ScenePlayState::Play && m_RuntimeScene) {
        m_PhysicsWorld.StepPhysics(*m_RuntimeScene, fixedDeltaTime, m_PlayElapsedTime);
    }
}

void EditorLayer::OnUpdate(float deltaTime) {
    if (m_ShowProjectHub || !m_EditorScene) return;

    m_EditorElapsedTime += static_cast<double>(deltaTime);
    const auto vpSize = m_ViewportPanel.GetSize();
    m_EditorCamera.SetViewportSize(vpSize.x, vpSize.y);

    // Safe UUID lookup validation to prevent stale references
    if (m_SelectedEntityId.IsValid() && !ActiveScene().FindEntityData(m_SelectedEntityId)) {
        m_SelectedEntityId = UUID{0};
    }

    const auto& input = m_App->GetInput();
    const ImGuiIO& io = ImGui::GetIO();
    const bool anyPopupOpen = ImGui::IsPopupOpen(nullptr, ImGuiPopupFlags_AnyPopupId);
    const bool blockHotkeys = io.WantTextInput || anyPopupOpen;
    const bool ctrlHeld = input.IsKeyDown(KeyCode::LeftControl) || input.IsKeyDown(KeyCode::RightControl);

    if (!blockHotkeys && ctrlHeld) {
        if (input.WasKeyPressed(KeyCode::S)) SaveCurrentScene();
        if (input.WasKeyPressed(KeyCode::N) && m_PlayState == ScenePlayState::Edit) NewScene();
        if (input.WasKeyPressed(KeyCode::D) && m_PlayState == ScenePlayState::Edit && m_SelectedEntityId.IsValid()) {
            Entity dup = m_EditorScene->DuplicateEntity(m_SelectedEntityId);
            if (dup.IsValid()) m_SelectedEntityId = dup.GetId();
        }
        if (input.WasKeyPressed(KeyCode::P)) {
            if (m_PlayState == ScenePlayState::Edit) EnterPlayMode();
            else ExitPlayMode();
        }
    }

    if (m_PlayState == ScenePlayState::Edit) {
        m_App->GetTime().SetPaused(false);
        m_App->GetTime().SetTimeScale(1.0f);

        const bool allowCameraMouse = (m_ViewportPanel.IsHovered() || m_EditorCamera.IsDragging()) &&
                                      !m_ViewportPanel.IsOverOverlayUI() &&
                                      !anyPopupOpen &&
                                      !m_ViewportPanel.IsUsingGizmo() &&
                                      !m_ViewportPanel.IsOverGizmo();
        const bool allowCameraKeyboard = !blockHotkeys &&
                                         m_ViewportPanel.IsActive() &&
                                         !m_ViewportPanel.IsUsingGizmo() &&
                                         !ctrlHeld;

        m_EditorCamera.Update(input, deltaTime, allowCameraMouse, allowCameraKeyboard);

        if (!blockHotkeys && !ctrlHeld && !m_ViewportPanel.IsUsingGizmo()) {
            const bool flyingRmb = input.IsMouseButtonDown(MouseButton::Right);
            if (!flyingRmb && m_ViewportPanel.IsActive()) {
                if (input.WasKeyPressed(KeyCode::Q)) m_GizmoOp = GizmoOperation::Select;
                if (input.WasKeyPressed(KeyCode::W)) m_GizmoOp = GizmoOperation::Translate;
                if (input.WasKeyPressed(KeyCode::E)) m_GizmoOp = GizmoOperation::Rotate;
                if (input.WasKeyPressed(KeyCode::R)) m_GizmoOp = GizmoOperation::Scale;
                if (input.WasKeyPressed(KeyCode::F) && m_SelectedEntityId.IsValid()) {
                    const glm::mat4 world = m_EditorScene->GetWorldTransformMatrix(m_SelectedEntityId);
                    m_EditorCamera.Focus(glm::vec3(world[3]));
                }
                if (input.WasKeyPressed(KeyCode::Delete) && m_SelectedEntityId.IsValid()) {
                    m_EditorScene->DestroyEntity(m_SelectedEntityId);
                    m_SelectedEntityId = UUID{0};
                }
            }
        }
    } else if (m_RuntimeScene) {
        const float timeScale = std::max(0.0f, m_RuntimeScene->GetEnvironment().TimeScale);
        m_App->GetTime().SetTimeScale(timeScale);

        if (m_PlayState == ScenePlayState::Play) {
            const float scaledDt = deltaTime * timeScale;
            m_PlayElapsedTime += static_cast<double>(scaledDt);
            m_PhysicsWorld.StepScripts(*m_RuntimeScene, input, scaledDt, m_PlayElapsedTime, &m_CSharpRuntime);
            m_AnimationSystem.StepCharacterControllers(*m_RuntimeScene, input, scaledDt, m_PhysicsWorld.GetGravity());
            m_AnimationSystem.StepAnimators(*m_RuntimeScene, scaledDt);
            m_AnimationSystem.StepCameraFollow(*m_RuntimeScene, scaledDt);
            m_RuntimeScene->StepEnvironment(scaledDt);
            m_ReplayBuffer.RecordFrame(*m_RuntimeScene, m_PlayElapsedTime);

            glm::vec3 listenerPos = m_EditorCamera.GetPosition();
            if (const auto camId = m_RuntimeScene->FindPrimaryCamera()) {
                listenerPos = glm::vec3(m_RuntimeScene->GetWorldTransformMatrix(*camId)[3]);
            }
            m_App->GetAudioSystem().Update(*m_RuntimeScene, listenerPos, scaledDt);
        }
    }

    const auto& rStats = m_App->GetRenderer().GetLastStats();
    ProfilerFrameSample profSample;
    profSample.FrameIndex = ++m_FrameCounter;
    profSample.CpuFrameMs = deltaTime * 1000.0f;
    profSample.GpuFrameMs = rStats.GpuFrameMs;
    profSample.PhysicsStepMs = m_PhysicsWorld.GetLastStepMs();
    profSample.DrawCalls = rStats.DrawCalls;
    profSample.ShadowDrawCalls = rStats.ShadowDrawCalls;
    profSample.Triangles = rStats.Triangles;
    profSample.CulledMeshes = rStats.CulledMeshes;
    profSample.OcclusionCulledMeshes = rStats.OcclusionCulledMeshes;
    m_Profiler.PushFrameSample(profSample);
}

void EditorLayer::OnRender() {
    if (m_ShowProjectHub || !m_EditorScene) return;

    Scene& scene = ActiveScene();
    RenderView view;
    view.View = m_EditorCamera.GetViewMatrix();
    view.Projection = m_EditorCamera.GetProjectionMatrix();
    view.CameraPosition = m_EditorCamera.GetPosition();
    view.FocusPoint = m_EditorCamera.GetFocalPoint();
    view.ElapsedSeconds = static_cast<float>(m_PlayState == ScenePlayState::Edit ? m_EditorElapsedTime : m_PlayElapsedTime);
    view.UseEnvironmentSky = true;
    view.ShowGrid = (m_PlayState == ScenePlayState::Edit) && m_ShowGrid;
    view.SelectedEntityId = (m_PlayState == ScenePlayState::Edit) ? m_SelectedEntityId : UUID{0};

    if (m_PlayState != ScenePlayState::Edit) {
        if (const auto camId = scene.FindPrimaryCamera()) {
            if (const EntityData* cam = scene.FindEntityData(*camId); cam && cam->Camera) {
                const glm::mat4 world = scene.GetWorldTransformMatrix(*camId);
                const glm::vec2 vpSize = m_ViewportPanel.GetSize();
                const float aspect = (vpSize.y > 1.0f) ? (vpSize.x / vpSize.y) : 1.777f;
                const float nearClip = std::max(0.01f, cam->Camera->NearClip);
                const float farClip = std::max(nearClip + 0.5f, cam->Camera->FarClip);
                view.NearClip = nearClip;
                view.FarClip = farClip;
                view.View = (std::abs(glm::determinant(world)) > 1e-6f) ? glm::inverse(world) : glm::mat4(1.0f);
                view.Projection = glm::perspective(glm::radians(cam->Camera->FieldOfView), aspect, nearClip, farClip);
                view.CameraPosition = glm::vec3(world[3]);
                const glm::vec3 rawFwd = glm::vec3(-world[2]);
                const glm::vec3 forward = (glm::length(rawFwd) > 1e-4f) ? glm::normalize(rawFwd) : glm::vec3(0.0f, 0.0f, -1.0f);
                view.FocusPoint = view.CameraPosition + forward * 8.0f;
                view.ClearColor = cam->Camera->ClearColor;
            }
        }
    }

    m_App->GetRenderer().RenderScene(scene, view, &m_ViewportPanel.GetFramebuffer());
}

void EditorLayer::OnImGuiRender() {
    if (m_ShowProjectHub || !m_EditorScene) {
        m_ProjectHubPanel.Render(
            [this](const std::filesystem::path& p) { OpenProjectAt(p); },
            [this](const std::filesystem::path& root, const std::string& name, ProjectTemplate tmpl) {
                CreateProjectAt(root, name, tmpl);
            });
        return;
    }

    const ImGuiViewport* viewport = ImGui::GetMainViewport();
    ImGui::SetNextWindowPos(viewport->WorkPos);
    ImGui::SetNextWindowSize(viewport->WorkSize);
    ImGui::SetNextWindowViewport(viewport->ID);

    ImGuiWindowFlags hostFlags = ImGuiWindowFlags_MenuBar | ImGuiWindowFlags_NoDocking |
                                 ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoCollapse |
                                 ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoMove |
                                 ImGuiWindowFlags_NoBringToFrontOnFocus | ImGuiWindowFlags_NoNavFocus;

    ImGui::PushStyleVar(ImGuiStyleVar_WindowRounding, 0.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowBorderSize, 0.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(0.0f, 0.0f));
    ImGui::Begin("OrvexEditorDockspaceHost", nullptr, hostFlags);
    ImGui::PopStyleVar(3);

    const ImGuiID dockspaceId = ImGui::GetID("OrvexDockspace");
    ImGui::DockSpace(dockspaceId, ImVec2(0.0f, 0.0f));

    if (ImGui::BeginMenuBar()) {
        if (ImGui::BeginMenu("File")) {
            if (ImGui::MenuItem("New Scene", "Ctrl+N")) NewScene();
            if (ImGui::MenuItem("Save Scene", "Ctrl+S")) SaveCurrentScene();
            if (ImGui::MenuItem("Reload Scene")) LoadScene(m_ActiveScenePath);
            ImGui::Separator();
            if (ImGui::MenuItem("Export Standalone Build")) ExportStandaloneBuild();
            if (ImGui::MenuItem("Switch Project / Return to Project Hub")) {
                ReturnToProjectHub();
                ImGui::EndMenu();
                ImGui::EndMenuBar();
                ImGui::End();
                return;
            }
            ImGui::Separator();
            if (ImGui::MenuItem("Exit")) m_App->Close();
            ImGui::EndMenu();
        }
        ImGui::EndMenuBar();
    }
    ImGui::End();

    ToolbarActions actions{
        .OnNewScene = [this]() { NewScene(); },
        .OnSaveScene = [this]() { SaveCurrentScene(); },
        .OnLoadScene = [this]() { LoadScene(m_ActiveScenePath); },
        .OnPlayStopToggle = [this]() {
            if (m_PlayState == ScenePlayState::Edit) EnterPlayMode();
            else ExitPlayMode();
        },
        .OnPauseToggle = [this]() {
            if (m_PlayState == ScenePlayState::Play) PausePlayMode();
            else if (m_PlayState == ScenePlayState::Paused) ResumePlayMode();
        },
        .OnStepFrame = [this]() { StepSingleFrame(); },
        .OnRewindFrame = [this]() {
            if (m_PlayState == ScenePlayState::Paused && m_RuntimeScene) {
                double ts = m_PlayElapsedTime;
                if (m_ReplayBuffer.RewindStep(*m_RuntimeScene, &ts)) {
                    m_PlayElapsedTime = ts;
                }
            }
        },
        .OnApplyWorkspacePreset = [this](WorkspacePreset preset) {
            m_OverlayOptions.ShowLightRanges = (preset == WorkspacePreset::LightingAndLookDev);
            m_OverlayOptions.ShowProbeGrid = (preset == WorkspacePreset::LightingAndLookDev);
            m_ShowGrid = (preset != WorkspacePreset::LightingAndLookDev);
        },
        .OnThemeChanged = [this](const UIThemeConfig& theme) {
            ApplyTheme(theme);
        }
    };

    const bool readOnly = (m_PlayState != ScenePlayState::Edit);
    Scene& scene = ActiveScene();
    const EnvironmentState& envState = m_App->GetRenderer().GetLastEnvironmentState();

    const PhysicsDebugSnapshot physDebug = m_OverlayOptions.ShowPhysicsDebug
        ? m_PhysicsWorld.GetDebugSnapshot(scene)
        : PhysicsDebugSnapshot{};

    m_ToolbarPanel.Render(m_PlayState, m_GizmoOp, m_UseWorldSpace, m_ShowGrid, m_WorkspacePreset, m_UITheme, scene.GetEnvironment(), envState, actions);
    m_HierarchyPanel.Render(scene, m_SelectedEntityId, readOnly);
    m_ViewportPanel.Render(
        scene,
        m_SelectedEntityId,
        m_EditorCamera,
        m_App->GetRenderer(),
        m_PlayState,
        m_GizmoOp,
        m_UseWorldSpace,
        m_ShowGrid,
        m_OverlayOptions,
        &m_Profiler,
        m_OverlayOptions.ShowPhysicsDebug ? &physDebug : nullptr);
    m_InspectorPanel.Render(scene, m_SelectedEntityId, readOnly);
    m_AssetBrowserPanel.Render(m_Project.get(), [this](const std::filesystem::path& scenePath) {
        LoadScene(scenePath);
    });
    m_ConsolePanel.Render(m_App->GetLogger());
}

} // namespace Orvex
