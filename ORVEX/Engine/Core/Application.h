#pragma once

#include "Engine/Assets/AssetManager.h"
#include "Engine/Audio/AudioSystem.h"
#include "Engine/Core/Input.h"
#include "Engine/Core/Logger.h"
#include "Engine/Core/Time.h"
#include "Engine/Core/Window.h"
#include "Engine/Renderer/Renderer3D.h"

#include <memory>

namespace Orvex {

class Application;

class IAppLayer {
public:
    virtual ~IAppLayer() = default;
    virtual void OnAttach(Application& app) = 0;
    virtual void OnDetach() = 0;
    virtual void OnFixedUpdate(float fixedDeltaTime) { (void)fixedDeltaTime; }
    virtual void OnUpdate(float deltaTime) = 0;
    virtual void OnRender() = 0;
    virtual void OnImGuiRender() = 0;
};

struct ApplicationSpecification {
    WindowSpecification WindowSpec;
    bool EnableImGui = true;
};

class Application {
public:
    explicit Application(const ApplicationSpecification& spec);
    ~Application();

    Application(const Application&) = delete;
    Application& operator=(const Application&) = delete;

    void SetLayer(std::unique_ptr<IAppLayer> layer);
    void Run();
    void Close();

    [[nodiscard]] Logger& GetLogger() noexcept { return m_Logger; }
    [[nodiscard]] Input& GetInput() noexcept { return m_Input; }
    [[nodiscard]] Time& GetTime() noexcept { return m_Time; }
    [[nodiscard]] Window& GetWindow() noexcept { return *m_Window; }
    [[nodiscard]] AssetManager& GetAssetManager() noexcept { return *m_AssetManager; }
    [[nodiscard]] Renderer3D& GetRenderer() noexcept { return *m_Renderer; }
    [[nodiscard]] AudioSystem& GetAudioSystem() noexcept { return *m_AudioSystem; }

private:
    void InitImGui();
    void BeginImGuiFrame();
    void EndImGuiFrame();
    void ShutdownImGui();

    ApplicationSpecification m_Spec;
    Logger m_Logger;
    Input m_Input;
    Time m_Time;
    std::unique_ptr<Window> m_Window;
    std::unique_ptr<AssetManager> m_AssetManager;
    std::unique_ptr<Renderer3D> m_Renderer;
    std::unique_ptr<AudioSystem> m_AudioSystem;
    std::unique_ptr<IAppLayer> m_Layer;
    bool m_Running = true;
    bool m_ImGuiInitialized = false;
};

} // namespace Orvex
