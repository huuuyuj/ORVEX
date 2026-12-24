#include "Editor/Panels/ToolbarPanel.h"

#include <imgui.h>
#include <cmath>
#include <cstdio>

namespace Orvex {

void ToolbarPanel::Render(ScenePlayState playState,
                          GizmoOperation& gizmoOp,
                          bool& useWorldSpace,
                          bool& showGrid,
                          WorkspacePreset& workspacePreset,
                          UIThemeConfig& themeConfig,
                          const EnvironmentSettings& envSettings,
                          const EnvironmentState& envState,
                          const ToolbarActions& actions) const {
    ImGui::Begin("Toolbar", nullptr, ImGuiWindowFlags_NoScrollbar | ImGuiWindowFlags_NoScrollWithMouse);

    const bool isEditing = (playState == ScenePlayState::Edit);
    if (!isEditing) ImGui::BeginDisabled();

    if (ImGui::Button("New Scene")) {
        if (actions.OnNewScene) actions.OnNewScene();
    }
    ImGui::SameLine();
    if (ImGui::Button("Save Scene")) {
        if (actions.OnSaveScene) actions.OnSaveScene();
    }
    ImGui::SameLine();
    if (ImGui::Button("Load Scene")) {
        if (actions.OnLoadScene) actions.OnLoadScene();
    }

    ImGui::SameLine(0.0f, 18.0f);

    auto drawGizmoButton = [&](const char* label, GizmoOperation op) {
        const bool active = (gizmoOp == op);
        if (active) ImGui::PushStyleColor(ImGuiCol_Button, ImVec4(0.85f, 0.42f, 0.16f, 1.0f));
        if (ImGui::Button(label)) gizmoOp = op;
        if (active) ImGui::PopStyleColor();
        ImGui::SameLine();
    };

    drawGizmoButton("Select (Q)", GizmoOperation::Select);
    drawGizmoButton("Move (W)", GizmoOperation::Translate);
    drawGizmoButton("Rotate (E)", GizmoOperation::Rotate);
    drawGizmoButton("Scale (R)", GizmoOperation::Scale);

    if (ImGui::Button(useWorldSpace ? "Space: World" : "Space: Local")) {
        useWorldSpace = !useWorldSpace;
    }
    ImGui::SameLine();
    ImGui::Checkbox("Grid", &showGrid);

    if (!isEditing) ImGui::EndDisabled();

    ImGui::SameLine(0.0f, 14.0f);
    if (ImGui::Button("Workspace")) {
        ImGui::OpenPopup("WorkspaceConfigPopup");
    }
    if (ImGui::BeginPopup("WorkspaceConfigPopup")) {
        ImGui::TextDisabled("Layout Preset");
        const char* presetNames[] = {"Default Studio", "Lighting & LookDev", "Scene Editing"};
        int presetIdx = static_cast<int>(workspacePreset);
        if (ImGui::Combo("Layout", &presetIdx, presetNames, 3)) {
            workspacePreset = static_cast<WorkspacePreset>(presetIdx);
            if (actions.OnApplyWorkspacePreset) actions.OnApplyWorkspacePreset(workspacePreset);
        }

        ImGui::Separator();
        ImGui::TextDisabled("Appearance");
        const char* accents[] = {"Ember Orange", "Sky Cyan", "Emerald", "Amethyst Violet"};
        bool themeDirty = false;
        if (ImGui::Combo("Accent", &themeConfig.AccentIndex, accents, 4)) {
            themeDirty = true;
        }
        if (ImGui::SliderFloat("UI Scale", &themeConfig.FontScale, 0.85f, 1.25f, "%.2fx")) {
            themeDirty = true;
        }
        if (themeDirty && actions.OnThemeChanged) {
            actions.OnThemeChanged(themeConfig);
        }
        ImGui::EndPopup();
    }

    ImGui::SameLine(0.0f, 18.0f);
    if (playState == ScenePlayState::Edit) {
        ImGui::PushStyleColor(ImGuiCol_Button, ImVec4(0.18f, 0.56f, 0.34f, 1.0f));
        if (ImGui::Button("Play")) {
            if (actions.OnPlayStopToggle) actions.OnPlayStopToggle();
        }
        ImGui::PopStyleColor();
    } else {
        ImGui::PushStyleColor(ImGuiCol_Button, ImVec4(0.75f, 0.22f, 0.22f, 1.0f));
        if (ImGui::Button("Stop")) {
            if (actions.OnPlayStopToggle) actions.OnPlayStopToggle();
        }
        ImGui::PopStyleColor();

        ImGui::SameLine();
        const bool isPaused = (playState == ScenePlayState::Paused);
        if (isPaused) ImGui::PushStyleColor(ImGuiCol_Button, ImVec4(0.78f, 0.54f, 0.14f, 1.0f));
        if (ImGui::Button(isPaused ? "Resume" : "Pause")) {
            if (actions.OnPauseToggle) actions.OnPauseToggle();
        }
        if (isPaused) ImGui::PopStyleColor();

        if (isPaused) {
            ImGui::SameLine();
            if (ImGui::Button("Rewind")) {
                if (actions.OnRewindFrame) actions.OnRewindFrame();
            }
            ImGui::SameLine();
            if (ImGui::Button("Step")) {
                if (actions.OnStepFrame) actions.OnStepFrame();
            }
        }
    }

    float wrappedHours = std::fmod(envSettings.TimeOfDayHours, 24.0f);
    if (wrappedHours < 0.0f) wrappedHours += 24.0f;
    const int hours = static_cast<int>(std::floor(wrappedHours));
    const int minutes = static_cast<int>(std::floor((wrappedHours - static_cast<float>(hours)) * 60.0f));
    char envBuf[64]{};
    std::snprintf(envBuf, sizeof(envBuf), "%02d:%02d | %s", hours, minutes, envState.PhaseName.c_str());

    ImGui::SameLine(0.0f, 20.0f);
    ImGui::TextDisabled("%s", envBuf);

    ImGui::End();
}

} // namespace Orvex
