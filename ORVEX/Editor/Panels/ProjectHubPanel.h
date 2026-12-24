#pragma once

#include "Engine/Project/Project.h"

#include <filesystem>
#include <functional>
#include <memory>
#include <string>
#include <vector>

namespace Orvex {

class ProjectHubPanel {
public:
    using OpenProjectCallback = std::function<void(const std::filesystem::path& projectFileOrRoot)>;
    using CreateProjectCallback = std::function<void(const std::filesystem::path& rootDirectory, const std::string& name, ProjectTemplate tmpl)>;

    void Initialize(const std::filesystem::path& registryFilePath,
                    const std::filesystem::path& defaultProjectsDir,
                    const std::filesystem::path& seedSandboxPath);

    void RefreshEntries();
    void Render(const OpenProjectCallback& onOpenProject, const CreateProjectCallback& onCreateProject);

    [[nodiscard]] const std::filesystem::path& GetDefaultProjectsDir() const noexcept { return m_DefaultProjectsDir; }

private:
    std::unique_ptr<ProjectHubRegistry> m_Registry;
    std::vector<ProjectHubEntry> m_Entries;
    std::filesystem::path m_DefaultProjectsDir;
    char m_SearchBuf[128]{};
    char m_NewNameBuf[128] = "MyOrvexGame";
    char m_NewPathBuf[260]{};
    char m_DefaultDirBuf[260]{};
    int m_FilterTab = 0; // 0 = All, 1 = Pinned, 2 = Recent
    int m_SelectedTemplate = 0; // 0 = Empty3D, 1 = RealisticLighting, 2 = CSharpStarter
    bool m_ShowNewWizard = false;
    std::string m_PendingDeleteId;
    std::string m_ErrorMessage;
};

} // namespace Orvex
