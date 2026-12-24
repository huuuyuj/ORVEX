#pragma once

#include "Editor/Panels/AssetBrowserPanel.h"
#include "Editor/Panels/ConsolePanel.h"
#include "Editor/Panels/InspectorPanel.h"
#include "Editor/Panels/ProjectHubPanel.h"
#include "Editor/Panels/SceneHierarchyPanel.h"
#include "Editor/Panels/ToolbarPanel.h"
#include "Editor/Panels/ViewportPanel.h"
#include "Engine/Animation/AnimationSystem.h"
#include "Engine/Core/Application.h"
#include "Engine/Core/JobSystem.h"
#include "Engine/Core/Profiler.h"
#include "Engine/Core/ReplayBuffer.h"
#include "Engine/Core/UUID.h"
#include "Engine/Physics/PhysicsWorld.h"
#include "Engine/Project/Project.h"
#include "Engine/Renderer/Camera.h"
#include "Engine/Scene/Scene.h"
#include "Engine/Scripting/CSharpRuntime.h"

#include <cstdint>
#include <filesystem>
#include <memory>
#include <string>

namespace Orvex {

class EditorLayer final : public IAppLayer {
public:
    explicit EditorLayer(std::filesystem::path projectDirectory);

    void OnAttach(Application& app) override;
    void OnDetach() override;
    void OnFixedUpdate(float fixedDeltaTime) override;
    void OnUpdate(float deltaTime) override;
    void OnRender() override;
    void OnImGuiRender() override;

private:
    bool OpenProjectAt(const std::filesystem::path& projectDirOrFile);
    void CreateProjectAt(const std::filesystem::path& rootDirectory, const std::string& name, ProjectTemplate tmpl);
    void ReturnToProjectHub();
    void ExportStandaloneBuild();
    void NewScene();
    void SaveCurrentScene();
    void LoadScene(const std::filesystem::path& filepath);
    void EnterPlayMode();
    void PausePlayMode();
    void ResumePlayMode();
    void StepSingleFrame();
    void ExitPlayMode();
    void LoadProjectCSharpScripts();
    void ApplyTheme(const UIThemeConfig& theme);
    [[nodiscard]] Scene& ActiveScene();
    [[nodiscard]] const Scene& ActiveScene() const;

    Application* m_App = nullptr;
    std::filesystem::path m_ProjectDirectory;
    std::filesystem::path m_WorkspaceRoot;
    std::unique_ptr<Project> m_Project;
    std::unique_ptr<Scene> m_EditorScene;
    std::unique_ptr<Scene> m_RuntimeScene;
    std::filesystem::path m_ActiveScenePath;
    bool m_ShowProjectHub = true;

    EditorCamera m_EditorCamera;
    PhysicsWorld m_PhysicsWorld;
    CSharpRuntime m_CSharpRuntime;
    AnimationSystem m_AnimationSystem;
    JobSystem m_JobSystem;
    ReplayBuffer m_ReplayBuffer{600};
    EngineProfiler m_Profiler;
    uint64_t m_FrameCounter = 0;

    ScenePlayState m_PlayState = ScenePlayState::Edit;
    GizmoOperation m_GizmoOp = GizmoOperation::Translate;
    bool m_UseWorldSpace = true;
    bool m_ShowGrid = true;
    WorkspacePreset m_WorkspacePreset = WorkspacePreset::Default;
    UIThemeConfig m_UITheme{};
    ViewportOverlayOptions m_OverlayOptions{};
    UUID m_SelectedEntityId{0};
    double m_PlayElapsedTime = 0.0;
    double m_EditorElapsedTime = 0.0;

    ProjectHubPanel m_ProjectHubPanel;
    ToolbarPanel m_ToolbarPanel;
    SceneHierarchyPanel m_HierarchyPanel;
    ViewportPanel m_ViewportPanel;
    InspectorPanel m_InspectorPanel;
    AssetBrowserPanel m_AssetBrowserPanel;
    ConsolePanel m_ConsolePanel;
};

} // namespace Orvex
