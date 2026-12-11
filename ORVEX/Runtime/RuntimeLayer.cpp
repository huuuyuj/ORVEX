#include "Runtime/RuntimeLayer.h"
#include "Engine/Scene/SceneSerializer.h"

#include <glm/gtc/matrix_transform.hpp>
#include <algorithm>
#include <fstream>
#include <sstream>

namespace Orvex {

RuntimeLayer::RuntimeLayer(std::filesystem::path projectDirectory)
    : m_ProjectDirectory(std::move(projectDirectory)) {
}

void RuntimeLayer::OnAttach(Application& app) {
    m_App = &app;

    const auto projFile = m_ProjectDirectory / "Sandbox.orvexproj";
    m_Project = Project::Open(projFile);
    m_Scene = std::make_unique<Scene>();

    m_CSharpRuntime.SetLogHandler([this](const std::string& level, const std::string& cat, const std::string& msg) {
        if (level == "ERROR") m_App->GetLogger().Error(cat, msg);
        else if (level == "WARN") m_App->GetLogger().Warn(cat, msg);
        else m_App->GetLogger().Info(cat, msg);
    });
    m_CSharpRuntime.SetRaycastHandler([this](const glm::vec3& origin, const glm::vec3& dir, float maxDist, UUID ignoreId, float& outDist, UUID& outHitId) {
        if (!m_Scene) return false;
        const auto hit = m_PhysicsWorld.Raycast(*m_Scene, origin, dir, maxDist, ignoreId);
        outDist = hit.Distance;
        outHitId = hit.EntityId;
        return hit.Hit;
    });

    const auto scriptsDir = m_ProjectDirectory / "Assets" / "Scripts";
    if (std::filesystem::exists(scriptsDir)) {
        for (const auto& entry : std::filesystem::directory_iterator(scriptsDir)) {
            if (!entry.is_regular_file() || entry.path().extension() != ".cs") continue;
            std::ifstream in(entry.path());
            if (!in.is_open()) continue;
            std::ostringstream ss;
            ss << in.rdbuf();
            m_CSharpRuntime.CompileScriptSource(ss.str());
        }
    }

    if (!m_Project || !SceneSerializer::LoadFromFile(*m_Scene, m_Project->GetStartScenePath())) {
        m_Scene = Scene::CreateDefaultScene();
        m_App->GetLogger().Warn("Runtime", "Start scene not found, booted default runtime scene");
    } else {
        m_App->GetLogger().Info("Runtime", "Loaded start scene: " + m_Project->GetStartScenePath().string());
    }

    m_App->GetAudioSystem().OnRuntimeStart(*m_Scene);
}

void RuntimeLayer::OnDetach() {
    if (m_App) {
        m_App->GetAudioSystem().StopAll(m_Scene.get());
    }
    m_Scene.reset();
    m_Project.reset();
    m_App = nullptr;
}

void RuntimeLayer::OnFixedUpdate(float fixedDeltaTime) {
    if (!m_Scene) return;
    m_PhysicsWorld.StepPhysics(*m_Scene, fixedDeltaTime, m_ElapsedTime);
}

void RuntimeLayer::OnUpdate(float deltaTime) {
    if (!m_Scene) return;
    const float timeScale = std::max(0.0f, m_Scene->GetEnvironment().TimeScale);
    m_App->GetTime().SetTimeScale(timeScale);

    const float scaledDt = deltaTime * timeScale;
    m_ElapsedTime += static_cast<double>(scaledDt);
    m_Scene->StepEnvironment(scaledDt);
    m_PhysicsWorld.StepScripts(*m_Scene, m_App->GetInput(), scaledDt, m_ElapsedTime, &m_CSharpRuntime);
    m_AnimationSystem.StepCharacterControllers(*m_Scene, m_App->GetInput(), scaledDt, m_PhysicsWorld.GetGravity());
    m_AnimationSystem.StepAnimators(*m_Scene, scaledDt);
    m_AnimationSystem.StepCameraFollow(*m_Scene, scaledDt);

    glm::vec3 listenerPos{0.0f, 3.0f, 8.0f};
    if (const auto camId = m_Scene->FindPrimaryCamera()) {
        listenerPos = glm::vec3(m_Scene->GetWorldTransformMatrix(*camId)[3]);
    }
    m_App->GetAudioSystem().Update(*m_Scene, listenerPos, scaledDt);
}

void RuntimeLayer::OnRender() {
    if (!m_Scene) return;

    RenderView view;
    view.ShowGrid = false;
    view.UseEnvironmentSky = true;
    view.ElapsedSeconds = static_cast<float>(m_ElapsedTime);

    const float width = static_cast<float>(m_App->GetWindow().Width());
    const float height = static_cast<float>(m_App->GetWindow().Height());
    const float aspect = (height > 1.0f) ? (width / height) : 1.777f;

    if (const auto camId = m_Scene->FindPrimaryCamera()) {
        if (const EntityData* cam = m_Scene->FindEntityData(*camId); cam && cam->Camera) {
            const glm::mat4 world = m_Scene->GetWorldTransformMatrix(*camId);
            const float nearClip = std::max(0.01f, cam->Camera->NearClip);
            const float farClip = std::max(nearClip + 0.5f, cam->Camera->FarClip);
            view.NearClip = nearClip;
            view.FarClip = farClip;
            view.View = glm::inverse(world);
            view.Projection = glm::perspective(glm::radians(cam->Camera->FieldOfView), aspect, nearClip, farClip);
            view.CameraPosition = glm::vec3(world[3]);
            const glm::vec3 forward = glm::normalize(glm::vec3(-world[2]));
            view.FocusPoint = view.CameraPosition + forward * 8.0f;
            view.ClearColor = cam->Camera->ClearColor;
        }
    } else {
        view.View = glm::lookAt(glm::vec3(0.0f, 3.0f, 8.0f), glm::vec3(0.0f, 0.5f, 0.0f), glm::vec3(0.0f, 1.0f, 0.0f));
        view.Projection = glm::perspective(glm::radians(60.0f), aspect, 0.1f, 500.0f);
        view.FocusPoint = {0.0f, 0.5f, 0.0f};
    }

    m_App->GetRenderer().RenderScene(*m_Scene, view, nullptr);
}

void RuntimeLayer::OnImGuiRender() {
}

bool RuntimeLayer::HandleLiveSyncMessage(const std::string& jsonText) {
    LiveSyncEnvelope env;
    if (!LiveSyncBridge::ParseEnvelope(jsonText, env, m_LiveClientId)) {
        return false;
    }

    switch (env.Type) {
        case SyncMessageType::SceneFull:
        case SyncMessageType::SceneDelta: {
            if (!env.HasScene) return false;
            auto nextScene = std::make_unique<Scene>();
            if (!SceneSerializer::DeserializeFromString(env.SceneJson, *nextScene)) {
                return false;
            }
            m_Scene = std::move(nextScene);
            if (m_App) {
                m_App->GetAudioSystem().OnRuntimeStart(*m_Scene);
                m_App->GetLogger().Info("LiveLink", "Hot-reloaded scene from Web Editor: " + env.SceneName);
            }
            return true;
        }
        case SyncMessageType::SceneEntityPatch: {
            if (!m_Scene || !env.HasPatch || env.EntityId.empty()) return false;
            return LiveSyncBridge::ApplyEntityPatch(*m_Scene, env.EntityId, env.PatchJson);
        }
        case SyncMessageType::ScriptHotReload: {
            if (env.ScriptSource.empty()) return false;
            m_CSharpRuntime.CompileScriptSource(env.ScriptSource);
            if (m_App) {
                m_App->GetLogger().Info("LiveLink", "Hot-reloaded C# script: " + env.ScriptFilename);
            }
            return true;
        }
        case SyncMessageType::PlayState: {
            m_Paused = (env.PlayState == "paused");
            return true;
        }
        default:
            return false;
    }
}

std::string RuntimeLayer::BuildLiveSyncTelemetry(float fps, float frameTimeMs) const {
    const std::string sceneName = m_Scene ? m_Scene->GetName() : "None";
    const std::size_t entityCount = m_Scene ? m_Scene->GetEntities().size() : 0;
    return LiveSyncBridge::CreateNativeTelemetryEnvelope(
        m_LiveClientId, fps, frameTimeMs, entityCount, sceneName, static_cast<int64_t>(m_ElapsedTime * 1000.0));
}

} // namespace Orvex
