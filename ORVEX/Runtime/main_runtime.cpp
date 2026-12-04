#include "Runtime/RuntimeLayer.h"
#include "Engine/Core/Application.h"

#include <filesystem>
#include <memory>

int main(int argc, char** argv) {
    std::filesystem::path projectDir = std::filesystem::current_path() / "SandboxProject";
    if (argc > 1 && argv[1] != nullptr) {
        projectDir = argv[1];
    }

    Orvex::ApplicationSpecification spec;
    spec.WindowSpec.Title = "ORVEX Runtime";
    spec.WindowSpec.Width = 1280;
    spec.WindowSpec.Height = 720;
    spec.EnableImGui = false;

    Orvex::Application app(spec);
    app.SetLayer(std::make_unique<Orvex::RuntimeLayer>(projectDir));
    app.Run();
    return 0;
}
