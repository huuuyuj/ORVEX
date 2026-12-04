#include "Editor/Panels/ConsolePanel.h"
#include "Engine/Core/Logger.h"

#include <imgui.h>

namespace Orvex {

void ConsolePanel::Render(Logger& logger) const {
    ImGui::Begin("Console");

    if (ImGui::Button("Clear")) {
        logger.Clear();
    }
    ImGui::Separator();

    ImGui::BeginChild("ConsoleScrollRegion", ImVec2(0, 0), false, ImGuiWindowFlags_HorizontalScrollbar);
    const auto entries = logger.GetEntries();
    for (const auto& entry : entries) {
        ImVec4 color{0.82f, 0.85f, 0.90f, 1.0f};
        const char* tag = "INFO";
        if (entry.Level == LogLevel::Warn) {
            color = {0.95f, 0.74f, 0.25f, 1.0f};
            tag = "WARN";
        } else if (entry.Level == LogLevel::Error) {
            color = {0.95f, 0.32f, 0.32f, 1.0f};
            tag = "ERR ";
        }
        ImGui::TextColored(color, "[%s] [%s] [%s] %s",
                           entry.Timestamp.c_str(), tag, entry.Category.c_str(), entry.Message.c_str());
    }
    if (ImGui::GetScrollY() >= ImGui::GetScrollMaxY()) {
        ImGui::SetScrollHereY(1.0f);
    }
    ImGui::EndChild();
    ImGui::End();
}

} // namespace Orvex
