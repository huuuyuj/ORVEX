#pragma once

#include <cstdint>
#include <functional>
#include <string>

#ifdef __EMSCRIPTEN__
#include <emscripten/html5.h>
#else
struct GLFWwindow;
#endif

namespace Orvex {

class Input;
class Logger;

struct WindowSpecification {
    std::string Title = "ORVEX";
    uint32_t Width = 1600;
    uint32_t Height = 900;
    bool VSync = true;
};

class Window {
public:
    Window(const WindowSpecification& spec, Input& input, Logger& logger);
    ~Window();

    Window(const Window&) = delete;
    Window& operator=(const Window&) = delete;

    void PollEvents();
    void SwapBuffers();
    [[nodiscard]] bool ShouldClose() const;
    void SetShouldClose(bool value);
    void SetTitle(const std::string& title);

    [[nodiscard]] uint32_t Width() const noexcept { return m_Width; }
    [[nodiscard]] uint32_t Height() const noexcept { return m_Height; }
#ifdef __EMSCRIPTEN__
    [[nodiscard]] void* NativeHandle() const noexcept { return nullptr; }
#else
    [[nodiscard]] GLFWwindow* NativeHandle() const noexcept { return m_Handle; }
#endif

    void SetResizeCallback(std::function<void(uint32_t, uint32_t)> callback);

private:
    void Shutdown();

#ifdef __EMSCRIPTEN__
    EMSCRIPTEN_WEBGL_CONTEXT_HANDLE m_WebglContext = 0;
    bool m_ShouldClose = false;
#else
    GLFWwindow* m_Handle = nullptr;
#endif
    uint32_t m_Width = 1600;
    uint32_t m_Height = 900;
    Input& m_Input;
    Logger& m_Logger;
    std::function<void(uint32_t, uint32_t)> m_ResizeCallback;
};

} // namespace Orvex
