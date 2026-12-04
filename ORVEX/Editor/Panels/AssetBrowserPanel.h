#pragma once

#include <filesystem>
#include <functional>

namespace Orvex {

class Project;

class AssetBrowserPanel {
public:
    void Render(const Project* project, const std::function<void(const std::filesystem::path&)>& onOpenScene);

private:
    std::filesystem::path m_CurrentDirectory;
};

} // namespace Orvex
