#pragma once

#include "Editor/Panels/ToolbarPanel.h"
#include "Engine/Core/UUID.h"
#include "Engine/Renderer/Framebuffer.h"
#include "Engine/Scene/Scene.h"

#include <glm/glm.hpp>
#include <cstdint>

namespace Orvex {

class EditorCamera;
class EngineProfiler;
class Renderer3D;
struct PhysicsDebugSnapshot;

class ViewportPanel {
public:
    ViewportPanel();

    void ResizeIfNeeded(uint32_t width, uint32_t height);
    void Render(Scene& scene,
                UUID& selectedEntityId,
                const EditorCamera& editorCamera,
                Renderer3D& renderer,
                ScenePlayState playState,
                GizmoOperation gizmoOp,
                bool useWorldSpace,
                bool showGrid,
                ViewportOverlayOptions& overlayOptions,
                const EngineProfiler* profiler = nullptr,
                const PhysicsDebugSnapshot* physicsDebug = nullptr);

    [[nodiscard]] bool IsHovered() const noexcept { return m_Hovered; }
    [[nodiscard]] bool IsFocused() const noexcept { return m_Focused; }
    [[nodiscard]] bool IsActive() const noexcept { return m_Hovered || m_Focused; }
    [[nodiscard]] bool IsUsingGizmo() const noexcept { return m_UsingGizmo; }
    [[nodiscard]] bool IsOverGizmo() const noexcept { return m_OverGizmo; }
    [[nodiscard]] bool IsOverOverlayUI() const noexcept { return m_OverOverlayUI; }
    [[nodiscard]] glm::vec2 GetSize() const noexcept { return m_ViewportSize; }
    [[nodiscard]] Framebuffer& GetFramebuffer() noexcept { return m_Framebuffer; }

private:
    Framebuffer m_Framebuffer;
    glm::vec2 m_ViewportSize{1280.0f, 720.0f};
    bool m_Hovered = false;
    bool m_Focused = false;
    bool m_UsingGizmo = false;
    bool m_OverGizmo = false;
    bool m_OverOverlayUI = false;
};

} // namespace Orvex
