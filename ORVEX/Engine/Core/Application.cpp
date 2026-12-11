#include "Engine/Core/Application.h"

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#include <GLES3/gl3.h>
#else
#include <glad/gl.h>
#include <GLFW/glfw3.h>
#include <imgui.h>
#include <imgui_impl_glfw.h>
#include <imgui_impl_opengl3.h>
#include <ImGuizmo.h>
#endif

namespace Orvex {

Application::Application(const ApplicationSpecification& spec)
    : m_Spec(spec) {
    m_Window = std::make_unique<Window>(m_Spec.WindowSpec, m_Input, m_Logger);
    m_AssetManager = std::make_unique<AssetManager>(m_Logger);
    m_Renderer = std::make_unique<Renderer3D>(*m_AssetManager, m_Logger);
    m_AudioSystem = std::make_unique<AudioSystem>(m_Logger);

#ifndef __EMSCRIPTEN__
    if (m_Spec.EnableImGui) {
        InitImGui();
    }
#endif

    m_Logger.Info("Application", "ORVEX initialized cleanly (Initialize -> FixedUpdate -> Update -> Render)");
}

Application::~Application() {
    if (m_Layer) {
        m_Layer->OnDetach();
        m_Layer.reset();
    }
    if (m_AudioSystem) {
        m_AudioSystem->StopAll();
        m_AudioSystem.reset();
    }
    if (m_ImGuiInitialized) {
        ShutdownImGui();
    }
    m_Renderer.reset();
    m_AssetManager.reset();
    m_Window.reset();
}

void Application::SetLayer(std::unique_ptr<IAppLayer> layer) {
    if (m_Layer) {
        m_Layer->OnDetach();
    }
    m_Layer = std::move(layer);
    if (m_Layer) {
        m_Layer->OnAttach(*this);
    }
}

void Application::Run() {
    m_Time.Reset();

#ifdef __EMSCRIPTEN__
    auto stepEmscripten = [](void* arg) {
        auto* app = static_cast<Application*>(arg);
        if (!app || !app->m_Running || app->m_Window->ShouldClose()) {
            emscripten_cancel_main_loop();
            return;
        }
        app->m_Time.Tick();
        app->m_Input.BeginFrame();
        app->m_Window->PollEvents();
        if (app->m_Layer) {
            while (app->m_Time.ConsumeFixedStep()) {
                app->m_Layer->OnFixedUpdate(app->m_Time.FixedDeltaTime());
            }
            app->m_Layer->OnUpdate(app->m_Time.UnscaledDeltaTime());
            if (app->m_Window->Width() > 0 && app->m_Window->Height() > 0) {
                app->m_Layer->OnRender();
            }
        }
        app->m_Window->SwapBuffers();
    };
    emscripten_set_main_loop_arg(stepEmscripten, this, 0, 1);
#else
    while (m_Running && !m_Window->ShouldClose()) {
        m_Time.Tick();
        m_Input.BeginFrame();
        m_Window->PollEvents();

        if (m_Layer) {
            while (m_Time.ConsumeFixedStep()) {
                m_Layer->OnFixedUpdate(m_Time.FixedDeltaTime());
            }

            m_Layer->OnUpdate(m_Time.UnscaledDeltaTime());

            int fbW = 0;
            int fbH = 0;
            glfwGetFramebufferSize(m_Window->NativeHandle(), &fbW, &fbH);
            if (fbW > 0 && fbH > 0) {
                m_Layer->OnRender();
            }
        }

        if (m_ImGuiInitialized) {
            int fbW = 0;
            int fbH = 0;
            glfwGetFramebufferSize(m_Window->NativeHandle(), &fbW, &fbH);
            if (fbW > 0 && fbH > 0) {
                BeginImGuiFrame();
                if (m_Layer) {
                    m_Layer->OnImGuiRender();
                }
                EndImGuiFrame();
            }
        }

        m_Window->SwapBuffers();
    }
#endif
}

void Application::Close() {
    m_Running = false;
    m_Window->SetShouldClose(true);
}

#ifdef __EMSCRIPTEN__
void Application::InitImGui() {}
void Application::BeginImGuiFrame() {}
void Application::EndImGuiFrame() {}
void Application::ShutdownImGui() {}
#else
void Application::InitImGui() {
    IMGUI_CHECKVERSION();
    ImGui::CreateContext();
    ImGuiIO& io = ImGui::GetIO();
    io.ConfigFlags |= ImGuiConfigFlags_NavEnableKeyboard;
    io.ConfigFlags |= ImGuiConfigFlags_DockingEnable;

    ImGui::StyleColorsDark();
    ImGuiStyle& style = ImGui::GetStyle();
    style.WindowRounding = 3.0f;
    style.FrameRounding = 3.0f;
    style.Colors[ImGuiCol_WindowBg] = ImVec4(0.11f, 0.12f, 0.14f, 1.0f);
    style.Colors[ImGuiCol_Header] = ImVec4(0.20f, 0.23f, 0.28f, 1.0f);
    style.Colors[ImGuiCol_Button] = ImVec4(0.22f, 0.25f, 0.30f, 1.0f);
    style.Colors[ImGuiCol_ButtonHovered] = ImVec4(0.29f, 0.34f, 0.42f, 1.0f);

    ImGui_ImplGlfw_InitForOpenGL(m_Window->NativeHandle(), true);
    ImGui_ImplOpenGL3_Init("#version 450");
    m_ImGuiInitialized = true;
}

void Application::BeginImGuiFrame() {
    ImGui_ImplOpenGL3_NewFrame();
    ImGui_ImplGlfw_NewFrame();
    ImGui::NewFrame();
    ImGuizmo::BeginFrame();
}

void Application::EndImGuiFrame() {
    ImGui::Render();
    int displayW = 0;
    int displayH = 0;
    glfwGetFramebufferSize(m_Window->NativeHandle(), &displayW, &displayH);
    glBindFramebuffer(GL_FRAMEBUFFER, 0);
    glViewport(0, 0, displayW, displayH);
    glDisable(GL_SCISSOR_TEST);
    glClearColor(0.08f, 0.09f, 0.11f, 1.0f);
    glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
    ImGui_ImplOpenGL3_RenderDrawData(ImGui::GetDrawData());
}

void Application::ShutdownImGui() {
    ImGui_ImplOpenGL3_Shutdown();
    ImGui_ImplGlfw_Shutdown();
    ImGui::DestroyContext();
    m_ImGuiInitialized = false;
}
#endif

} // namespace Orvex
