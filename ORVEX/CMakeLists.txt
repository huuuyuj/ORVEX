cmake_minimum_required(VERSION 3.20)
project(ORVEX VERSION 0.2.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

option(ORVEX_ENABLE_DOTNET_HOST "Enable external .NET 8 hostfxr P/Invoke runtime bridge" OFF)
option(ORVEX_USE_JOLT_PHYSICS "Enable JoltPhysics rigidbody/vehicle backend via FetchContent" ON)

include(FetchContent)

# -----------------------------------------------------------------------------
# Third-Party Dependencies (Minimal C++20 Stack)
# -----------------------------------------------------------------------------
FetchContent_Declare(
    glm
    GIT_REPOSITORY https://github.com/g-truc/glm.git
    GIT_TAG 1.0.1
)

FetchContent_Declare(
    nlohmann_json
    GIT_REPOSITORY https://github.com/nlohmann/json.git
    GIT_TAG v3.11.3
)

FetchContent_Declare(
    stb
    GIT_REPOSITORY https://github.com/nothings/stb.git
    GIT_TAG master
)

if(NOT EMSCRIPTEN)
    set(GLFW_BUILD_DOCS OFF CACHE BOOL "" FORCE)
    set(GLFW_BUILD_TESTS OFF CACHE BOOL "" FORCE)
    set(GLFW_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
    FetchContent_Declare(
        glfw
        GIT_REPOSITORY https://github.com/glfw/glfw.git
        GIT_TAG 3.4
    )

    FetchContent_Declare(
        glad
        GIT_REPOSITORY https://github.com/Dav1dde/glad.git
        GIT_TAG v2.0.6
        SOURCE_SUBDIR cmake
    )

    FetchContent_Declare(
        imgui
        GIT_REPOSITORY https://github.com/ocornut/imgui.git
        GIT_TAG docking
    )

    FetchContent_Declare(
        imguizmo
        GIT_REPOSITORY https://github.com/CedricGuillemet/ImGuizmo.git
        GIT_TAG master
    )
endif()

if(ORVEX_USE_JOLT_PHYSICS)
    set(USE_STATIC_MSVC_RUNTIME_LIBRARY OFF CACHE BOOL "" FORCE)
    set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
    set(ENABLE_ALL_WARNINGS OFF CACHE BOOL "" FORCE)
    set(TARGET_UNIT_TESTS OFF CACHE BOOL "" FORCE)
    set(TARGET_HELLO_WORLD OFF CACHE BOOL "" FORCE)
    set(TARGET_PERFORMANCE_TEST OFF CACHE BOOL "" FORCE)
    set(TARGET_SAMPLES OFF CACHE BOOL "" FORCE)
    set(TARGET_VIEWER OFF CACHE BOOL "" FORCE)
    if(EMSCRIPTEN)
        set(USE_SSE4_1 OFF CACHE BOOL "" FORCE)
        set(USE_SSE4_2 OFF CACHE BOOL "" FORCE)
        set(USE_AVX OFF CACHE BOOL "" FORCE)
        set(USE_AVX2 OFF CACHE BOOL "" FORCE)
        set(USE_AVX512 OFF CACHE BOOL "" FORCE)
        set(USE_LZCNT OFF CACHE BOOL "" FORCE)
        set(USE_TZCNT OFF CACHE BOOL "" FORCE)
        set(USE_F16C OFF CACHE BOOL "" FORCE)
        set(USE_FMADD OFF CACHE BOOL "" FORCE)
        set(CROSS_PLATFORM_DETERMINISTIC ON CACHE BOOL "" FORCE)
    endif()
    FetchContent_Declare(
        JoltPhysics
        GIT_REPOSITORY https://github.com/jrouwe/JoltPhysics.git
        GIT_TAG v5.2.0
        SOURCE_SUBDIR Build
    )
endif()

FetchContent_MakeAvailable(glm nlohmann_json stb)
if(NOT EMSCRIPTEN)
    FetchContent_MakeAvailable(glfw imgui imguizmo)
endif()
if(ORVEX_USE_JOLT_PHYSICS)
    FetchContent_MakeAvailable(JoltPhysics)
endif()

if(NOT EMSCRIPTEN)
    # GLAD OpenGL 4.5 Core loader
    FetchContent_GetProperties(glad)
    if(NOT glad_POPULATED)
        FetchContent_Populate(glad)
        add_subdirectory(${glad_SOURCE_DIR}/cmake ${glad_BINARY_DIR})
        glad_add_library(glad_gl_core_45 REPRODUCIBLE API gl:core=4.5)
    endif()

    # Dear ImGui + GLFW + OpenGL3 backend + ImGuizmo static library
    add_library(imgui_docking STATIC
        ${imgui_SOURCE_DIR}/imgui.cpp
        ${imgui_SOURCE_DIR}/imgui_demo.cpp
        ${imgui_SOURCE_DIR}/imgui_draw.cpp
        ${imgui_SOURCE_DIR}/imgui_tables.cpp
        ${imgui_SOURCE_DIR}/imgui_widgets.cpp
        ${imgui_SOURCE_DIR}/backends/imgui_impl_glfw.cpp
        ${imgui_SOURCE_DIR}/backends/imgui_impl_opengl3.cpp
        ${imguizmo_SOURCE_DIR}/ImGuizmo.cpp
    )
    target_include_directories(imgui_docking PUBLIC
        ${imgui_SOURCE_DIR}
        ${imgui_SOURCE_DIR}/backends
        ${imguizmo_SOURCE_DIR}
    )
    target_link_libraries(imgui_docking PUBLIC glfw glad_gl_core_45)
    target_compile_definitions(imgui_docking PUBLIC IMGUI_DEFINE_MATH_OPERATORS)
endif()

# stb_image implementation library
add_library(stb_impl STATIC
    Engine/Assets/StbImageImpl.cpp
)
target_include_directories(stb_impl PUBLIC ${stb_SOURCE_DIR})

# -----------------------------------------------------------------------------
# OrvexCore (Pure C++20 core, math, ECS, serialization, physics, C# VM, animation)
# -----------------------------------------------------------------------------
add_library(OrvexCore STATIC
    Engine/Core/UUID.cpp
    Engine/Core/Logger.cpp
    Engine/Core/Time.cpp
    Engine/Core/Input.cpp
    Engine/Core/SaveSystem.cpp
    Engine/Core/JobSystem.cpp
    Engine/Core/ReplayBuffer.cpp
    Engine/Core/Profiler.cpp
    Engine/AI/NavMesh.cpp
    Engine/AI/BehaviorTree.cpp
    Engine/Assets/AssetPipeline.cpp
    Engine/Assets/ProcMeshTools.cpp
    Engine/Network/LiveSyncBridge.cpp
    Engine/Network/ReplicationManager.cpp
    Engine/Scene/Components.cpp
    Engine/Scene/Entity.cpp
    Engine/Scene/Environment.cpp
    Engine/Scene/Scene.cpp
    Engine/Scene/SceneSerializer.cpp
    Engine/Project/Project.cpp
    Engine/Physics/PhysicsWorld.cpp
    Engine/Scripting/CSharpRuntime.cpp
    Engine/Animation/AnimationSystem.cpp
)
target_include_directories(OrvexCore PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${glm_SOURCE_DIR}
    ${nlohmann_json_SOURCE_DIR}/include
)
target_link_libraries(OrvexCore PUBLIC glm::glm nlohmann_json::nlohmann_json)
if(ORVEX_USE_JOLT_PHYSICS)
    target_compile_definitions(OrvexCore PUBLIC ORVEX_HAS_JOLT_PHYSICS=1)
    target_link_libraries(OrvexCore PUBLIC Jolt)
endif()
if(ORVEX_ENABLE_DOTNET_HOST)
    target_compile_definitions(OrvexCore PUBLIC ORVEX_HAS_DOTNET_HOST=1)
endif()
if(MSVC)
    target_compile_options(OrvexCore PRIVATE /W4)
else()
    target_compile_options(OrvexCore PRIVATE -Wall -Wextra -Wpedantic)
endif()

# -----------------------------------------------------------------------------
# ORVEX (Window, OpenGL Renderer, Assets, Audio, Application Loop)
# -----------------------------------------------------------------------------
add_library(ORVEX STATIC
    Engine/Core/Window.cpp
    Engine/Core/Application.cpp
    Engine/Audio/AudioSystem.cpp
    Engine/Renderer/Shader.cpp
    Engine/Renderer/Mesh.cpp
    Engine/Renderer/Texture.cpp
    Engine/Renderer/Material.cpp
    Engine/Renderer/Camera.cpp
    Engine/Renderer/Framebuffer.cpp
    Engine/Renderer/GridRenderer.cpp
    Engine/Renderer/Renderer3D.cpp
    Engine/Assets/AssetManager.cpp
)
target_include_directories(ORVEX PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${stb_SOURCE_DIR}
)
target_link_libraries(ORVEX PUBLIC
    OrvexCore
    stb_impl
)
if(NOT EMSCRIPTEN)
    target_link_libraries(ORVEX PUBLIC glfw glad_gl_core_45 imgui_docking)
endif()

# -----------------------------------------------------------------------------
# OrvexEditor (Desktop Dockable 3D Editor Application)
# -----------------------------------------------------------------------------
if(NOT EMSCRIPTEN)
    add_executable(OrvexEditor
        Editor/EditorLayer.cpp
        Editor/Panels/ProjectHubPanel.cpp
        Editor/Panels/ToolbarPanel.cpp
        Editor/Panels/SceneHierarchyPanel.cpp
        Editor/Panels/ViewportPanel.cpp
        Editor/Panels/InspectorPanel.cpp
        Editor/Panels/AssetBrowserPanel.cpp
        Editor/Panels/ConsolePanel.cpp
        Editor/main_editor.cpp
    )
    target_link_libraries(OrvexEditor PRIVATE ORVEX imgui_docking)
endif()

# -----------------------------------------------------------------------------
# OrvexRuntime (Standalone Native / Emscripten WebAssembly Game Runtime)
# -----------------------------------------------------------------------------
add_executable(OrvexRuntime
    Runtime/RuntimeLayer.cpp
    Runtime/main_runtime.cpp
)
target_link_libraries(OrvexRuntime PRIVATE ORVEX)

if(EMSCRIPTEN)
    set(ORVEX_WASM_FLAGS "-s USE_WEBGL2=1 -s FULL_ES3=1 -s WASM=1 -s ALLOW_MEMORY_GROWTH=1 -s MODULARIZE=1 -s EXPORT_NAME=createOrvexRuntimeModule -s EXPORTED_RUNTIME_METHODS=['ccall','cwrap']")
    if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/SandboxProject/Assets")
        set(ORVEX_WASM_FLAGS "${ORVEX_WASM_FLAGS} --preload-file ${CMAKE_CURRENT_SOURCE_DIR}/SandboxProject/Assets@/Assets")
    endif()
    if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/SandboxProject/Scenes")
        set(ORVEX_WASM_FLAGS "${ORVEX_WASM_FLAGS} --preload-file ${CMAKE_CURRENT_SOURCE_DIR}/SandboxProject/Scenes@/Scenes")
    endif()
    set_target_properties(OrvexRuntime PROPERTIES
        SUFFIX ".js"
        LINK_FLAGS "${ORVEX_WASM_FLAGS}"
    )
endif()

# -----------------------------------------------------------------------------
# OrvexServer (Headless C++20 Authoritative Dedicated Server)
# -----------------------------------------------------------------------------
if(NOT EMSCRIPTEN)
    add_executable(OrvexServer
        Server/main_server.cpp
    )
    target_link_libraries(OrvexServer PRIVATE OrvexCore)
endif()

# -----------------------------------------------------------------------------
# Unit Tests (Core, Scene, Serialization, Physics, C# Scripting, Animation)
# -----------------------------------------------------------------------------
if(NOT EMSCRIPTEN)
    enable_testing()
    add_executable(OrvexTests
        Tests/OrvexCoreTests.cpp
    )
    target_link_libraries(OrvexTests PRIVATE OrvexCore)
    add_test(NAME OrvexCoreTests COMMAND OrvexTests)
endif()
