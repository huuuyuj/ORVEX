#pragma once

#include <filesystem>
#include <memory>
#include <string>
#include <vector>

namespace Orvex {

enum class ProjectTemplate {
    Empty3D = 0,
    RealisticLighting,
    CSharpStarter
};

struct ProjectConfig {
    std::string Name = "SandboxProject";
    std::string EngineVersion = "0.2.0";
    std::string TargetFramework = "net10.0";
    std::string TemplateName = "Empty3D";
    std::string AssetDirectory = "Assets";
    std::string ScenesDirectory = "Scenes";
    std::string StartScene = "Scenes/MainScene.orvexscene";
};

struct ProjectHubEntry {
    std::string Id;
    std::string Name;
    std::string Path;
    std::string EngineVersion = "0.2.0";
    std::string TargetFramework = "net10.0";
    std::string TemplateName = "Empty3D";
    std::string LastOpenedIso;
    bool Pinned = false;
    bool MissingOnDisk = false;
};

class Project {
public:
    Project() = default;
    Project(ProjectConfig config, std::filesystem::path rootDirectory);

    [[nodiscard]] const ProjectConfig& GetConfig() const noexcept { return m_Config; }
    [[nodiscard]] ProjectConfig& GetConfigMutable() noexcept { return m_Config; }

    [[nodiscard]] const std::filesystem::path& GetRootDirectory() const noexcept { return m_RootDirectory; }
    [[nodiscard]] std::filesystem::path GetAssetDirectory() const;
    [[nodiscard]] std::filesystem::path GetScenesDirectory() const;
    [[nodiscard]] std::filesystem::path GetStartScenePath() const;
    [[nodiscard]] std::filesystem::path GetProjectFilePath() const;

    [[nodiscard]] std::vector<std::filesystem::path> ListSceneFiles() const;
    [[nodiscard]] std::vector<std::filesystem::path> ListAssetFiles() const;

    static std::unique_ptr<Project> CreateNew(const std::filesystem::path& rootDirectory,
                                              const std::string& projectName,
                                              ProjectTemplate tmpl = ProjectTemplate::Empty3D);
    static std::unique_ptr<Project> Open(const std::filesystem::path& projectFilePath);
    bool Save() const;
    bool WriteDotNet10ProjectFiles() const;

private:
    ProjectConfig m_Config;
    std::filesystem::path m_RootDirectory;
};

class ProjectHubRegistry {
public:
    explicit ProjectHubRegistry(std::filesystem::path registryPath);

    [[nodiscard]] std::vector<ProjectHubEntry> LoadEntries() const;
    bool SaveEntries(const std::vector<ProjectHubEntry>& entries) const;
    bool RegisterOrUpdate(const Project& project, bool pin = false);
    bool SetPinned(const std::string& idOrPath, bool pinned);
    bool RemoveEntry(const std::string& idOrPath);
    bool RelocateEntry(const std::string& idOrPath, const std::filesystem::path& newRootPath);

private:
    std::filesystem::path m_RegistryPath;
};

} // namespace Orvex
