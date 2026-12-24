#include "Editor/EditorLayer.h"
#include "Engine/Core/Application.h"

#include <filesystem>
#include <memory>

int main(int argc, char** argv) {
    std::filesystem::path projectDir = std::filesystem::current_path() / "SandboxProject";
    if (argc > 1 && argv[1] != nullptr) {
        projectDir = argv[1];
    }

    Orvex::ApplicationSpecification spec;
    spec.WindowSpec.Title = "ORVEX Editor — 3D Studio";
    spec.WindowSpec.Width = 1600;
    spec.WindowSpec.Height = 900;
    spec.EnableImGui = true;

    Orvex::Application app(spec);
    app.SetLayer(std::make_unique<Orvex::EditorLayer>(projectDir));
    app.Run();
    return 0;
}
