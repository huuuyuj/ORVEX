#include "Editor/Panels/ProjectHubPanel.h"

#include <imgui.h>
#include <algorithm>
#include <cctype>
#include <cstring>

namespace Orvex {

namespace {

bool ContainsCaseInsensitive(const std::string& haystack, const char* needle) {
    if (!needle || needle[0] == '\0') return true;
    std::string h = haystack;
    std::string n = needle;
    std::transform(h.begin(), h.end(), h.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    std::transform(n.begin(), n.end(), n.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    return h.find(n) != std::string::npos;
}

} // namespace

void ProjectHubPanel::Initialize(const std::filesystem::path& registryFilePath,
                                 const std::filesystem::path& defaultProjectsDir,
                                 const std::filesystem::path& seedSandboxPath) {
    m_DefaultProjectsDir = defaultProjectsDir;
    std::strncpy(m_DefaultDirBuf, m_DefaultProjectsDir.string().c_str(), sizeof(m_DefaultDirBuf) - 1);
    const auto initialTarget = m_DefaultProjectsDir / m_NewNameBuf;
    std::strncpy(m_NewPathBuf, initialTarget.string().c_str(), sizeof(m_NewPathBuf) - 1);

    m_Registry = std::make_unique<ProjectHubRegistry>(registryFilePath);
    RefreshEntries();

    if (m_Entries.empty() && std::filesystem::exists(seedSandboxPath)) {
        const auto projFile = seedSandboxPath / "Sandbox.orvexproj";
        if (auto sandbox = Project::Open(projFile)) {
            m_Registry->RegisterOrUpdate(*sandbox, true);
            RefreshEntries();
        }
    }
}

void ProjectHubPanel::RefreshEntries() {
    if (!m_Registry) return;
    m_Entries = m_Registry->LoadEntries();
}

void ProjectHubPanel::Render(const OpenProjectCallback& onOpenProject, const CreateProjectCallback& onCreateProject) {
    const ImGuiViewport* viewport = ImGui::GetMainViewport();
    ImGui::SetNextWindowPos(viewport->WorkPos);
    ImGui::SetNextWindowSize(viewport->WorkSize);
    ImGui::SetNextWindowViewport(viewport->ID);

    const ImGuiWindowFlags flags = ImGuiWindowFlags_NoDocking | ImGuiWindowFlags_NoTitleBar |
                                   ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoMove |
                                   ImGuiWindowFlags_NoCollapse;

    ImGui::Begin("ORVEX Project Hub", nullptr, flags);

    ImGui::Text("ORVEX Project Hub");
    ImGui::SameLine();
    ImGui::TextDisabled("| .NET 10.0 Ready");
    ImGui::Separator();

    if (ImGui::Button("+ New Project")) {
        m_ShowNewWizard = true;
        m_ErrorMessage.clear();
    }
    ImGui::SameLine();
    ImGui::SetNextItemWidth(240.0f);
    ImGui::InputTextWithHint("##HubSearch", "Search projects...", m_SearchBuf, sizeof(m_SearchBuf));
    ImGui::SameLine();
    if (ImGui::RadioButton("All", m_FilterTab == 0)) m_FilterTab = 0;
    ImGui::SameLine();
    if (ImGui::RadioButton("Pinned", m_FilterTab == 1)) m_FilterTab = 1;
    ImGui::SameLine();
    if (ImGui::RadioButton("Recent", m_FilterTab == 2)) m_FilterTab = 2;

    ImGui::SetNextItemWidth(360.0f);
    if (ImGui::InputText("Default Projects Folder", m_DefaultDirBuf, sizeof(m_DefaultDirBuf))) {
        m_DefaultProjectsDir = m_DefaultDirBuf;
    }

    ImGui::Separator();

    if (ImGui::BeginTable("HubProjectsTable", 5, ImGuiTableFlags_RowBg | ImGuiTableFlags_BordersInnerH | ImGuiTableFlags_ScrollY,
                          ImVec2(0.0f, -32.0f))) {
        ImGui::TableSetupColumn("Project Name");
        ImGui::TableSetupColumn("Location");
        ImGui::TableSetupColumn("Template");
        ImGui::TableSetupColumn("Engine / .NET");
        ImGui::TableSetupColumn("Actions");
        ImGui::TableHeadersRow();

        for (const auto& entry : m_Entries) {
            if (m_FilterTab == 1 && !entry.Pinned) continue;
            if (!ContainsCaseInsensitive(entry.Name, m_SearchBuf) &&
                !ContainsCaseInsensitive(entry.Path, m_SearchBuf)) {
                continue;
            }

            ImGui::TableNextRow();
            ImGui::PushID(entry.Id.c_str());

            ImGui::TableNextColumn();
            if (entry.MissingOnDisk) {
                ImGui::TextColored(ImVec4(0.95f, 0.45f, 0.35f, 1.0f), "%s [Missing]", entry.Name.c_str());
            } else {
                ImGui::Text("%s%s", entry.Pinned ? "* " : "", entry.Name.c_str());
            }

            ImGui::TableNextColumn();
            ImGui::TextDisabled("%s", entry.Path.c_str());

            ImGui::TableNextColumn();
            ImGui::Text("%s", entry.TemplateName.c_str());

            ImGui::TableNextColumn();
            ImGui::Text("%s / %s", entry.EngineVersion.c_str(), entry.TargetFramework.c_str());

            ImGui::TableNextColumn();
            if (entry.MissingOnDisk) ImGui::BeginDisabled();
            if (ImGui::SmallButton("Open")) {
                if (onOpenProject) onOpenProject(entry.Path);
            }
            if (entry.MissingOnDisk) ImGui::EndDisabled();
            ImGui::SameLine();
            if (ImGui::SmallButton(entry.Pinned ? "Unpin" : "Pin")) {
                if (m_Registry) {
                    m_Registry->SetPinned(entry.Id, !entry.Pinned);
                    RefreshEntries();
                }
            }
            ImGui::SameLine();
            if (ImGui::SmallButton("Remove")) {
                if (m_Registry) {
                    m_Registry->RemoveEntry(entry.Id);
                    RefreshEntries();
                }
            }
            ImGui::PopID();
        }
        ImGui::EndTable();
    }

    if (m_ShowNewWizard) {
        ImGui::OpenPopup("Create New ORVEX Project");
    }

    if (ImGui::BeginPopupModal("Create New ORVEX Project", &m_ShowNewWizard, ImGuiWindowFlags_AlwaysAutoResize)) {
        if (ImGui::InputText("Project Name", m_NewNameBuf, sizeof(m_NewNameBuf))) {
            const auto target = m_DefaultProjectsDir / m_NewNameBuf;
            std::strncpy(m_NewPathBuf, target.string().c_str(), sizeof(m_NewPathBuf) - 1);
        }
        ImGui::InputText("Location", m_NewPathBuf, sizeof(m_NewPathBuf));
        const char* templates[] = {
            "Empty 3D (Clean Environment)",
            "Realistic Lighting & Atmosphere",
            "C# (.NET 10.0) Gameplay Starter"
        };
        ImGui::Combo("Template", &m_SelectedTemplate, templates, 3);

        if (!m_ErrorMessage.empty()) {
            ImGui::TextColored(ImVec4(0.95f, 0.35f, 0.35f, 1.0f), "%s", m_ErrorMessage.c_str());
        }

        if (ImGui::Button("Create & Open", ImVec2(140.0f, 0.0f))) {
            const std::string projName = m_NewNameBuf;
            const std::filesystem::path targetPath = m_NewPathBuf;
            if (projName.empty()) {
                m_ErrorMessage = "Project name cannot be empty.";
            } else if (std::filesystem::exists(targetPath) && !std::filesystem::is_empty(targetPath)) {
                m_ErrorMessage = "Target directory already exists and is not empty.";
            } else {
                m_ShowNewWizard = false;
                ImGui::CloseCurrentPopup();
                if (onCreateProject) {
                    onCreateProject(targetPath, projName, static_cast<ProjectTemplate>(std::clamp(m_SelectedTemplate, 0, 2)));
                }
            }
        }
        ImGui::SameLine();
        if (ImGui::Button("Cancel", ImVec2(100.0f, 0.0f))) {
            m_ShowNewWizard = false;
            ImGui::CloseCurrentPopup();
        }
        ImGui::EndPopup();
    }

    ImGui::End();
}

} // namespace Orvex
