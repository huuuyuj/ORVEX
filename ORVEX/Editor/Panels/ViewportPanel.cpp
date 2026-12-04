#include "Editor/Panels/ViewportPanel.h"
#include "Engine/Renderer/Camera.h"
#include "Engine/Renderer/Renderer3D.h"

#include <glm/gtc/matrix_transform.hpp>
#include <glm/gtc/type_ptr.hpp>
#include <imgui.h>
#include <ImGuizmo.h>
#include <algorithm>
#include <cmath>
#include <cstdio>

namespace Orvex {

ViewportPanel::ViewportPanel()
    : m_Framebuffer(FramebufferSpecification{1280, 720}) {
}

void ViewportPanel::ResizeIfNeeded(uint32_t width, uint32_t height) {
    if (width == 0 || height == 0) return;
    m_Framebuffer.Resize(width, height);
}

void ViewportPanel::Render(Scene& scene,
                           UUID& selectedEntityId,
                           const EditorCamera& editorCamera,
                           Renderer3D& renderer,
                           ScenePlayState playState,
                           GizmoOperation gizmoOp,
                           bool useWorldSpace,
                           bool showGrid,
                           ViewportOverlayOptions& overlayOptions) {
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(0.0f, 0.0f));
    ImGui::Begin("3D Viewport");

    m_Hovered = ImGui::IsWindowHovered(ImGuiHoveredFlags_AllowWhenBlockedByActiveItem);
    m_Focused = ImGui::IsWindowFocused();
    m_UsingGizmo = false;
    m_OverGizmo = false;
    m_OverOverlayUI = false;

    const ImVec2 avail = ImGui::GetContentRegionAvail();
    if (avail.x > 1.0f && avail.y > 1.0f) {
        m_ViewportSize = {avail.x, avail.y};
        ResizeIfNeeded(static_cast<uint32_t>(avail.x), static_cast<uint32_t>(avail.y));
    }

    const ImVec2 viewportMin = ImGui::GetCursorScreenPos();
    const ImTextureID texId = static_cast<ImTextureID>(static_cast<uintptr_t>(m_Framebuffer.GetColorAttachmentID()));
    if (avail.x > 1.0f && avail.y > 1.0f) {
        ImGui::Image(texId, avail, ImVec2(0.0f, 1.0f), ImVec2(1.0f, 0.0f));
    }

    const bool isRuntimeView = (playState != ScenePlayState::Edit);

    glm::mat4 viewMatrix = editorCamera.GetViewMatrix();
    glm::mat4 projMatrix = editorCamera.GetProjectionMatrix();
    if (isRuntimeView) {
        if (const auto camId = scene.FindPrimaryCamera()) {
            if (const EntityData* camEntity = scene.FindEntityData(*camId); camEntity && camEntity->Camera) {
                const glm::mat4 world = scene.GetWorldTransformMatrix(*camId);
                viewMatrix = glm::inverse(world);
                const float aspect = (m_ViewportSize.y > 1.0f) ? (m_ViewportSize.x / m_ViewportSize.y) : 1.777f;
                const float nearClip = std::max(0.01f, camEntity->Camera->NearClip);
                const float farClip = std::max(nearClip + 0.5f, camEntity->Camera->FarClip);
                projMatrix = glm::perspective(glm::radians(camEntity->Camera->FieldOfView), aspect, nearClip, farClip);
            }
        }
    }

    // ImGuizmo Move / Rotate / Scale manipulation in Edit Mode
    if (!isRuntimeView && selectedEntityId.IsValid() && gizmoOp != GizmoOperation::Select &&
        m_ViewportSize.x > 1.0f && m_ViewportSize.y > 1.0f) {
        if (EntityData* selected = scene.FindEntityData(selectedEntityId)) {
            ImGuizmo::SetOrthographic(false);
            ImGuizmo::SetDrawlist();
            ImGuizmo::SetRect(viewportMin.x, viewportMin.y, m_ViewportSize.x, m_ViewportSize.y);

            ImGuizmo::OPERATION op = ImGuizmo::TRANSLATE;
            if (gizmoOp == GizmoOperation::Rotate) op = ImGuizmo::ROTATE;
            else if (gizmoOp == GizmoOperation::Scale) op = ImGuizmo::SCALE;

            const ImGuizmo::MODE mode = useWorldSpace ? ImGuizmo::WORLD : ImGuizmo::LOCAL;
            glm::mat4 worldTransform = scene.GetWorldTransformMatrix(selectedEntityId);

            ImGuizmo::Manipulate(
                glm::value_ptr(viewMatrix),
                glm::value_ptr(projMatrix),
                op,
                mode,
                glm::value_ptr(worldTransform)
            );

            m_OverGizmo = ImGuizmo::IsOver();
            m_UsingGizmo = ImGuizmo::IsUsing();

            if (m_UsingGizmo) {
                glm::mat4 localTransform = worldTransform;
                if (selected->ParentId.IsValid()) {
                    const glm::mat4 parentWorld = scene.GetWorldTransformMatrix(selected->ParentId);
                    if (std::abs(glm::determinant(parentWorld)) > 1e-6f) {
                        localTransform = glm::inverse(parentWorld) * worldTransform;
                    }
                }
                float translation[3]{}, rotation[3]{}, scale[3]{};
                ImGuizmo::DecomposeMatrixToComponents(glm::value_ptr(localTransform), translation, rotation, scale);
                if (std::isfinite(translation[0]) && std::isfinite(translation[1]) && std::isfinite(translation[2])) {
                    selected->Transform.Position = {translation[0], translation[1], translation[2]};
                }
                if (std::isfinite(rotation[0]) && std::isfinite(rotation[1]) && std::isfinite(rotation[2])) {
                    selected->Transform.RotationEulerDeg = {rotation[0], rotation[1], rotation[2]};
                }
                selected->Transform.Scale = {
                    std::isfinite(scale[0]) ? std::max(0.01f, scale[0]) : 1.0f,
                    std::isfinite(scale[1]) ? std::max(0.01f, scale[1]) : 1.0f,
                    std::isfinite(scale[2]) ? std::max(0.01f, scale[2]) : 1.0f
                };
            }
        }
    }

    // Overlay HUD: Gizmo Overlays + Live Performance & Culling Stats
    if (m_ViewportSize.x > 360.0f && m_ViewportSize.y > 160.0f) {
        const auto& stats = renderer.GetLastStats();
        const float fps = ImGui::GetIO().Framerate;
        const float frameMs = (fps > 0.01f) ? (1000.0f / fps) : 0.0f;

        ImGui::SetCursorScreenPos(ImVec2(viewportMin.x + 12.0f, viewportMin.y + 10.0f));
        ImGui::PushStyleColor(ImGuiCol_ChildBg, ImVec4(0.06f, 0.08f, 0.11f, 0.82f));
        ImGui::BeginChild("##ViewportOverlayBar", ImVec2(480.0f, 30.0f), true,
                          ImGuiWindowFlags_NoScrollbar | ImGuiWindowFlags_NoScrollWithMouse);
        char hudText[192]{};
        std::snprintf(hudText, sizeof(hudText), "%.0f FPS (%.1fms) | Lights %d/%d (Culled %d) | Shadows %s",
                      fps, frameMs,
                      stats.ActivePointLights + stats.ActiveSpotLights,
                      stats.TotalLights, stats.CulledLights,
                      stats.ShadowCacheHit ? "CACHED" : "LIVE");
        ImGui::TextUnformatted(hudText);
        ImGui::EndChild();
        if (ImGui::IsItemHovered(ImGuiHoveredFlags_AllowWhenBlockedByPopup)) {
            m_OverOverlayUI = true;
        }
        ImGui::PopStyleColor();

        if (!isRuntimeView) {
            ImGui::SetCursorScreenPos(ImVec2(viewportMin.x + m_ViewportSize.x - 255.0f, viewportMin.y + 10.0f));
            ImGui::PushStyleColor(ImGuiCol_ChildBg, ImVec4(0.06f, 0.08f, 0.11f, 0.84f));
            ImGui::BeginChild("##ViewportGizmoToggles", ImVec2(244.0f, 30.0f), true,
                              ImGuiWindowFlags_NoScrollbar | ImGuiWindowFlags_NoScrollWithMouse);
            ImGui::Checkbox("Ranges", &overlayOptions.ShowLightRanges);
            ImGui::SameLine();
            ImGui::Checkbox("Frustum", &overlayOptions.ShowShadowFrustum);
            ImGui::SameLine();
            ImGui::Checkbox("Probes", &overlayOptions.ShowProbeGrid);
            ImGui::EndChild();
            if (ImGui::IsItemHovered(ImGuiHoveredFlags_AllowWhenBlockedByPopup)) {
                m_OverOverlayUI = true;
            }
            ImGui::PopStyleColor();
        }
    }

    // Strict Zero-Click-Through Mouse Picking
    const bool modifierNav = ImGui::GetIO().KeyAlt || ImGui::GetIO().KeyShift;
    const bool anyPopupOpen = ImGui::IsPopupOpen(nullptr, ImGuiPopupFlags_AnyPopupId);
    const auto& fbSpec = m_Framebuffer.GetSpecification();
    if (!isRuntimeView && m_Hovered && !m_OverOverlayUI && !anyPopupOpen &&
        ImGui::IsMouseClicked(ImGuiMouseButton_Left) &&
        !m_OverGizmo && !m_UsingGizmo && !modifierNav &&
        m_ViewportSize.x > 1.0f && m_ViewportSize.y > 1.0f) {
        const ImVec2 mousePos = ImGui::GetMousePos();
        const int localX = static_cast<int>(mousePos.x - viewportMin.x);
        const int localY = static_cast<int>(m_ViewportSize.y - (mousePos.y - viewportMin.y));
        if (localX >= 0 && localY >= 0 &&
            localX < static_cast<int>(fbSpec.Width) &&
            localY < static_cast<int>(fbSpec.Height)) {
            const int hitIndex = m_Framebuffer.ReadEntityIndex(localX, localY);
            if (hitIndex >= 0) {
                selectedEntityId = renderer.ResolveEntityAtIndex(hitIndex);
            } else {
                selectedEntityId = UUID{0};
            }
        }
    }

    (void)showGrid;
    ImGui::End();
    ImGui::PopStyleVar();
}

} // namespace Orvex
