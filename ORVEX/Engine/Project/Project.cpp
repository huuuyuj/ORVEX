#include "Engine/Project/Project.h"
#include "Engine/Core/UUID.h"
#include "Engine/Scene/Scene.h"
#include "Engine/Scene/SceneSerializer.h"

#include <nlohmann/json.hpp>
#include <algorithm>
#include <chrono>
#include <cstddef>
#include <ctime>
#include <fstream>
#include <iomanip>
#include <sstream>

namespace Orvex {

using json = nlohmann::json;

namespace {

const char* TemplateToString(ProjectTemplate tmpl) {
    switch (tmpl) {
        case ProjectTemplate::Empty3D: return "Empty3D";
        case ProjectTemplate::RealisticLighting: return "RealisticLighting";
        case ProjectTemplate::CSharpStarter: return "CSharpStarter";
    }
    return "Empty3D";
}

std::string CurrentIsoTimestamp() {
    const auto now = std::chrono::system_clock::now();
    const std::time_t t = std::chrono::system_clock::to_time_t(now);
    std::tm tmUtc{};
#ifdef _WIN32
    gmtime_s(&tmUtc, &t);
#else
    gmtime_r(&t, &tmUtc);
#endif
    std::ostringstream os;
    os << std::put_time(&tmUtc, "%Y-%m-%dT%H:%M:%SZ");
    return os.str();
}

} // namespace

Project::Project(ProjectConfig config, std::filesystem::path rootDirectory)
    : m_Config(std::move(config)), m_RootDirectory(std::move(rootDirectory)) {
}

std::filesystem::path Project::GetAssetDirectory() const {
    return m_RootDirectory / m_Config.AssetDirectory;
}

std::filesystem::path Project::GetScenesDirectory() const {
    return m_RootDirectory / m_Config.ScenesDirectory;
}

std::filesystem::path Project::GetStartScenePath() const {
    return m_RootDirectory / m_Config.StartScene;
}

std::filesystem::path Project::GetProjectFilePath() const {
    return m_RootDirectory / (m_Config.Name + ".orvexproj");
}

std::vector<std::filesystem::path> Project::ListSceneFiles() const {
    std::vector<std::filesystem::path> results;
    const auto dir = GetScenesDirectory();
    std::error_code ec;
    if (!std::filesystem::exists(dir, ec) || ec) return results;

    for (const auto& entry : std::filesystem::recursive_directory_iterator(
             dir, std::filesystem::directory_options::skip_permission_denied, ec)) {
        if (!ec && entry.is_regular_file(ec) && !ec && entry.path().extension() == ".orvexscene") {
            results.push_back(entry.path());
        }
        ec.clear();
    }
    return results;
}

std::vector<std::filesystem::path> Project::ListAssetFiles() const {
    std::vector<std::filesystem::path> results;
    const auto dir = GetAssetDirectory();
    std::error_code ec;
    if (!std::filesystem::exists(dir, ec) || ec) return results;

    for (const auto& entry : std::filesystem::recursive_directory_iterator(
             dir, std::filesystem::directory_options::skip_permission_denied, ec)) {
        if (!ec && entry.is_regular_file(ec) && !ec && entry.path().extension() != ".meta") {
            results.push_back(entry.path());
        }
        ec.clear();
    }
    return results;
}

bool Project::WriteDotNet10ProjectFiles() const {
    std::filesystem::create_directories(m_RootDirectory);
    std::filesystem::create_directories(GetAssetDirectory() / "Scripts");

    const std::filesystem::path csprojPath = m_RootDirectory / (m_Config.Name + ".csproj");
    std::ofstream csproj(csprojPath);
    if (!csproj.is_open()) return false;

    csproj << "<Project Sdk=\"Microsoft.NET.Sdk\">\n"
           << "  <PropertyGroup>\n"
           << "    <TargetFramework>" << m_Config.TargetFramework << "</TargetFramework>\n"
           << "    <ImplicitUsings>enable</ImplicitUsings>\n"
           << "    <Nullable>enable</Nullable>\n"
           << "    <AllowUnsafeBlocks>true</AllowUnsafeBlocks>\n"
           << "    <LangVersion>14</LangVersion>\n"
           << "  </PropertyGroup>\n"
           << "  <ItemGroup>\n"
           << "    <Compile Include=\"Assets/Scripts/**/*.cs\" />\n"
           << "  </ItemGroup>\n"
           << "</Project>\n";

    const std::filesystem::path slnPath = m_RootDirectory / (m_Config.Name + ".sln");
    std::ofstream sln(slnPath);
    if (sln.is_open()) {
        sln << "Microsoft Visual Studio Solution File, Format Version 12.00\n"
            << "# Visual Studio Version 17\n"
            << "Project(\"{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}\") = \"" << m_Config.Name << "\", \""
            << m_Config.Name << ".csproj\", \"{8A4F2C10-5B3E-4F81-9E12-7D3B11220001}\"\n"
            << "EndProject\n";
    }
    return csproj.good();
}

std::unique_ptr<Project> Project::CreateNew(const std::filesystem::path& rootDirectory,
                                            const std::string& projectName,
                                            ProjectTemplate tmpl) {
    ProjectConfig cfg;
    cfg.Name = projectName.empty() ? "NewOrvexProject" : projectName;
    cfg.EngineVersion = "0.2.0";
    cfg.TargetFramework = "net10.0";
    cfg.TemplateName = TemplateToString(tmpl);

    auto project = std::make_unique<Project>(cfg, rootDirectory);
    const auto assetsDir = project->GetAssetDirectory();
    std::filesystem::create_directories(assetsDir / "Models");
    std::filesystem::create_directories(assetsDir / "Textures");
    std::filesystem::create_directories(assetsDir / "Audio");
    std::filesystem::create_directories(assetsDir / "Video");
    std::filesystem::create_directories(assetsDir / "Materials");
    std::filesystem::create_directories(assetsDir / "Scripts");
    std::filesystem::create_directories(project->GetScenesDirectory());
    std::filesystem::create_directories(rootDirectory / "ProjectSettings");

    // Always start with clean empty environment (camera + directional light only, no pre-made map)
    auto defaultScene = Scene::CreateDefaultScene();
    auto& env = defaultScene->GetEnvironmentMutable();
    env.PostProcess.ToneMapper = ToneMappingMode::AgX;
    env.PostProcess.BloomIntensity = 0.24f;
    env.PostProcess.BloomThreshold = 1.18f;
    env.Exposure = 1.0f;

    if (tmpl == ProjectTemplate::RealisticLighting) {
        env.Quality = QualityPreset::Ultra;
        EnvironmentSystem::ApplyQualityPreset(env, QualityPreset::Ultra);
        env.CloudCoverage = 0.42f;
        env.CloudDensity = 0.85f;
        env.Shadows.Preset = ShadowQualityPreset::Ultra;
        EnvironmentSystem::ApplyShadowPreset(env.Shadows, ShadowQualityPreset::Ultra);
    } else if (tmpl == ProjectTemplate::CSharpStarter) {
        const std::filesystem::path scriptPath = assetsDir / "Scripts" / "PlayerController.cs";
        std::ofstream scriptOut(scriptPath);
        if (scriptOut.is_open()) {
            scriptOut << "using ORVEX;\n\n"
                      << "public class PlayerController : OrvexBehaviour {\n"
                      << "    [SerializeField] public float moveSpeed = 5.0f;\n"
                      << "    [SerializeField] public float turnSpeed = 90.0f;\n\n"
                      << "    public override void OnAwake() {\n"
                      << "        Debug.Log(\"PlayerController (.NET 10.0) ready\");\n"
                      << "    }\n\n"
                      << "    public override void OnUpdate(float dt) {\n"
                      << "        if (Input.GetKey(\"W\")) Transform.Translate(0.0f, 0.0f, -moveSpeed * dt);\n"
                      << "        if (Input.GetKey(\"S\")) Transform.Translate(0.0f, 0.0f, moveSpeed * dt);\n"
                      << "    }\n"
                      << "}\n";
        }
    }

    SceneSerializer::SaveToFile(*defaultScene, project->GetStartScenePath());
    project->WriteDotNet10ProjectFiles();
    project->Save();
    return project;
}

std::unique_ptr<Project> Project::Open(const std::filesystem::path& projectFilePath) {
    std::ifstream in(projectFilePath);
    if (!in.is_open()) return nullptr;

    std::ostringstream ss;
    ss << in.rdbuf();

    json j;
    try {
        j = json::parse(ss.str());
    } catch (...) {
        return nullptr;
    }
    if (!j.is_object()) return nullptr;

    ProjectConfig cfg;
    cfg.Name = j.value("name", projectFilePath.stem().string());
    cfg.EngineVersion = j.value("engineVersion", "0.2.0");
    cfg.TargetFramework = j.value("targetFramework", "net10.0");
    cfg.TemplateName = j.value("template", "Empty3D");
    cfg.AssetDirectory = j.value("assetDirectory", "Assets");
    cfg.ScenesDirectory = j.value("scenesDirectory", "Scenes");
    cfg.StartScene = j.value("startScene", "Scenes/MainScene.orvexscene");

    return std::make_unique<Project>(cfg, projectFilePath.parent_path());
}

bool Project::Save() const {
    std::error_code ec;
    std::filesystem::create_directories(m_RootDirectory, ec);
    if (ec) return false;
    json j;
    j["name"] = m_Config.Name;
    j["engineVersion"] = m_Config.EngineVersion;
    j["targetFramework"] = m_Config.TargetFramework;
    j["template"] = m_Config.TemplateName;
    j["assetDirectory"] = m_Config.AssetDirectory;
    j["scenesDirectory"] = m_Config.ScenesDirectory;
    j["startScene"] = m_Config.StartScene;

    std::ofstream out(GetProjectFilePath());
    if (!out.is_open()) return false;
    out << j.dump(2);
    return out.good();
}

ProjectHubRegistry::ProjectHubRegistry(std::filesystem::path registryPath)
    : m_RegistryPath(std::move(registryPath)) {
}

std::vector<ProjectHubEntry> ProjectHubRegistry::LoadEntries() const {
    std::vector<ProjectHubEntry> out;
    std::ifstream in(m_RegistryPath);
    if (!in.is_open()) return out;

    json j;
    try {
        in >> j;
    } catch (...) {
        return out;
    }
    if (!j.is_array()) return out;

    for (const auto& item : j) {
        if (!item.is_object()) continue;
        ProjectHubEntry entry;
        entry.Id = item.value("id", UUID{}.ToString());
        entry.Name = item.value("name", "UntitledProject");
        entry.Path = item.value("path", "");
        entry.EngineVersion = item.value("engineVersion", "0.2.0");
        entry.TargetFramework = item.value("targetFramework", "net10.0");
        entry.TemplateName = item.value("template", "Empty3D");
        entry.LastOpenedIso = item.value("lastOpened", "");
        entry.Pinned = item.value("pinned", false);
        entry.MissingOnDisk = entry.Path.empty() || !std::filesystem::exists(entry.Path);
        out.push_back(std::move(entry));
    }
    return out;
}

bool ProjectHubRegistry::SaveEntries(const std::vector<ProjectHubEntry>& entries) const {
    if (m_RegistryPath.has_parent_path()) {
        std::error_code ec;
        std::filesystem::create_directories(m_RegistryPath.parent_path(), ec);
        if (ec) return false;
    }
    json arr = json::array();
    for (const auto& e : entries) {
        arr.push_back({
            {"id", e.Id},
            {"name", e.Name},
            {"path", e.Path},
            {"engineVersion", e.EngineVersion},
            {"targetFramework", e.TargetFramework},
            {"template", e.TemplateName},
            {"lastOpened", e.LastOpenedIso},
            {"pinned", e.Pinned}
        });
    }
    std::ofstream out(m_RegistryPath);
    if (!out.is_open()) return false;
    out << arr.dump(2);
    return out.good();
}

bool ProjectHubRegistry::RegisterOrUpdate(const Project& project, bool pin) {
    auto entries = LoadEntries();
    const std::string rootStr = project.GetRootDirectory().lexically_normal().string();
    const std::string now = CurrentIsoTimestamp();

    for (auto& e : entries) {
        if (e.Path == rootStr) {
            e.Name = project.GetConfig().Name;
            e.EngineVersion = project.GetConfig().EngineVersion;
            e.TargetFramework = project.GetConfig().TargetFramework;
            e.TemplateName = project.GetConfig().TemplateName;
            e.LastOpenedIso = now;
            if (pin) e.Pinned = true;
            e.MissingOnDisk = false;
            return SaveEntries(entries);
        }
    }

    ProjectHubEntry added;
    added.Id = UUID{}.ToString();
    added.Name = project.GetConfig().Name;
    added.Path = rootStr;
    added.EngineVersion = project.GetConfig().EngineVersion;
    added.TargetFramework = project.GetConfig().TargetFramework;
    added.TemplateName = project.GetConfig().TemplateName;
    added.LastOpenedIso = now;
    added.Pinned = pin;
    added.MissingOnDisk = false;
    entries.insert(entries.begin(), std::move(added));
    return SaveEntries(entries);
}

bool ProjectHubRegistry::SetPinned(const std::string& idOrPath, bool pinned) {
    auto entries = LoadEntries();
    bool changed = false;
    for (auto& e : entries) {
        if (e.Id == idOrPath || e.Path == idOrPath) {
            e.Pinned = pinned;
            changed = true;
        }
    }
    return changed ? SaveEntries(entries) : false;
}

bool ProjectHubRegistry::RemoveEntry(const std::string& idOrPath) {
    auto entries = LoadEntries();
    const std::size_t before = entries.size();
    entries.erase(
        std::remove_if(entries.begin(), entries.end(), [&](const ProjectHubEntry& e) {
            return e.Id == idOrPath || e.Path == idOrPath;
        }),
        entries.end()
    );
    return entries.size() != before ? SaveEntries(entries) : false;
}

bool ProjectHubRegistry::RelocateEntry(const std::string& idOrPath, const std::filesystem::path& newRootPath) {
    auto entries = LoadEntries();
    bool changed = false;
    for (auto& e : entries) {
        if (e.Id == idOrPath || e.Path == idOrPath) {
            e.Path = newRootPath.lexically_normal().string();
            e.MissingOnDisk = !std::filesystem::exists(newRootPath);
            changed = true;
        }
    }
    return changed ? SaveEntries(entries) : false;
}

} // namespace Orvex
