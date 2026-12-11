#pragma once

#include "Engine/Scene/Environment.h"

#include <functional>

namespace Orvex {

enum class ScenePlayState {
    Edit = 0,
    Play,
    Paused
};

enum class GizmoOperation {
    Select = 0,
    Translate,
    Rotate,
    Scale
};

enum class WorkspacePreset {
    Default = 0,
    LightingAndLookDev,
    SceneEditing
};

struct UIThemeConfig {
    int AccentIndex = 0; // 0=Ember Orange, 1=Cyan, 2=Emerald, 3=Violet
    float FontScale = 1.0f;
};

struct ViewportOverlayOptions {
    bool ShowLightRanges = false;
    bool ShowShadowFrustum = false;
    bool ShowProbeGrid = false;
    bool ShowProfilerOverlay = true;
    bool ShowPhysicsDebug = false;
};

struct ToolbarActions {
    std::function<void()> OnNewScene;
    std::function<void()> OnSaveScene;
    std::function<void()> OnLoadScene;
    std::function<void()> OnPlayStopToggle;
    std::function<void()> OnPauseToggle;
    std::function<void()> OnStepFrame;
    std::function<void()> OnRewindFrame;
    std::function<void(WorkspacePreset)> OnApplyWorkspacePreset;
    std::function<void(const UIThemeConfig&)> OnThemeChanged;
};

class ToolbarPanel {
public:
    void Render(ScenePlayState playState,
                GizmoOperation& gizmoOp,
                bool& useWorldSpace,
                bool& showGrid,
                WorkspacePreset& workspacePreset,
                UIThemeConfig& themeConfig,
                const EnvironmentSettings& envSettings,
                const EnvironmentState& envState,
                const ToolbarActions& actions) const;
};

} // namespace Orvex
