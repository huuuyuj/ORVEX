#pragma once

#include "Engine/Animation/AnimationSystem.h"
#include "Engine/Core/Application.h"
#include "Engine/Physics/PhysicsWorld.h"
#include "Engine/Project/Project.h"
#include "Engine/Network/LiveSyncBridge.h"
#include "Engine/Scene/Scene.h"
#include "Engine/Scripting/CSharpRuntime.h"

#include <filesystem>
#include <memory>
#include <string>

namespace Orvex {

class RuntimeLayer final : public IAppLayer {
public:
    explicit RuntimeLayer(std::filesystem::path projectDirectory);

    void OnAttach(Application& app) override;
    void OnDetach() override;
    void OnFixedUpdate(float fixedDeltaTime) override;
    void OnUpdate(float deltaTime) override;
    void OnRender() override;
    void OnImGuiRender() override;

    bool HandleLiveSyncMessage(const std::string& jsonText);
    [[nodiscard]] std::string BuildLiveSyncTelemetry(float fps, float frameTimeMs) const;

private:
    Application* m_App = nullptr;
    std::filesystem::path m_ProjectDirectory;
    std::unique_ptr<Project> m_Project;
    std::unique_ptr<Scene> m_Scene;
    PhysicsWorld m_PhysicsWorld;
    CSharpRuntime m_CSharpRuntime;
    AnimationSystem m_AnimationSystem;
    double m_ElapsedTime = 0.0;
    std::string m_LiveClientId = "native-runtime";
    bool m_Paused = false;
};

} // namespace Orvex
