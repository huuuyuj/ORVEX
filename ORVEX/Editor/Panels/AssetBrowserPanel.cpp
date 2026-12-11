#include "Editor/Panels/AssetBrowserPanel.h"
#include "Engine/Project/Project.h"

#include <imgui.h>
#include <algorithm>
#include <vector>

namespace Orvex {

void AssetBrowserPanel::Render(const Project* project, const std::function<void(const std::filesystem::path&)>& onOpenScene) {
    ImGui::Begin("Asset Browser");

    if (!project) {
        ImGui::TextDisabled("No project loaded.");
        ImGui::End();
        return;
    }

    const auto root = project->GetRootDirectory();
    if (m_CurrentDirectory.empty() || !std::filesystem::exists(m_CurrentDirectory)) {
        m_CurrentDirectory = root;
    }

    if (m_CurrentDirectory != root) {
        if (ImGui::Button(".. Up")) {
            m_CurrentDirectory = m_CurrentDirectory.parent_path();
        }
        ImGui::SameLine();
    }
    ImGui::TextUnformatted(m_CurrentDirectory.string().c_str());
    ImGui::Separator();

    struct EntryItem {
        std::filesystem::path Path;
        std::string Name;
        bool IsDir;
    };
    std::vector<EntryItem> entries;
    for (const auto& entry : std::filesystem::directory_iterator(m_CurrentDirectory)) {
        entries.push_back({entry.path(), entry.path().filename().string(), entry.is_directory()});
    }
    std::sort(entries.begin(), entries.end(), [](const EntryItem& a, const EntryItem& b) {
        if (a.IsDir != b.IsDir) return a.IsDir > b.IsDir;
        return a.Name < b.Name;
    });

    ImGuiListClipper clipper;
    clipper.Begin(static_cast<int>(entries.size()));
    while (clipper.Step()) {
        for (int i = clipper.DisplayStart; i < clipper.DisplayEnd; ++i) {
            const auto& item = entries[static_cast<std::size_t>(i)];
            if (item.IsDir) {
                if (ImGui::Button(("[DIR] " + item.Name).c_str())) {
                    m_CurrentDirectory = item.Path;
                }
            } else {
                ImGui::Selectable(item.Name.c_str(), false, ImGuiSelectableFlags_AllowDoubleClick);
                if (ImGui::IsItemHovered() && ImGui::IsMouseDoubleClicked(0) && item.Path.extension() == ".orvexscene") {
                    if (onOpenScene) onOpenScene(item.Path);
                }
            }
        }
    }

    ImGui::End();
}

} // namespace Orvex
