#include "Engine/Core/Window.h"
#include "Engine/Core/Input.h"
#include "Engine/Core/Logger.h"

#include <glad/gl.h>
#include <GLFW/glfw3.h>
#include <stdexcept>

namespace Orvex {

Window::Window(const WindowSpecification& spec, Input& input, Logger& logger)
    : m_Width(spec.Width), m_Height(spec.Height), m_Input(input), m_Logger(logger) {
    if (!glfwInit()) {
        m_Logger.Error("Window", "Failed to initialize GLFW");
        throw std::runtime_error("GLFW initialization failed");
    }

    glfwWindowHint(GLFW_CONTEXT_VERSION_MAJOR, 4);
    glfwWindowHint(GLFW_CONTEXT_VERSION_MINOR, 5);
    glfwWindowHint(GLFW_OPENGL_PROFILE, GLFW_OPENGL_CORE_PROFILE);
#ifdef __APPLE__
    glfwWindowHint(GLFW_OPENGL_FORWARD_COMPAT, GL_TRUE);
#endif

    m_Handle = glfwCreateWindow(static_cast<int>(m_Width), static_cast<int>(m_Height), spec.Title.c_str(), nullptr, nullptr);
    if (!m_Handle) {
        glfwTerminate();
        m_Logger.Error("Window", "Failed to create GLFW window");
        throw std::runtime_error("GLFW window creation failed");
    }

    glfwMakeContextCurrent(m_Handle);
    if (!gladLoadGL(glfwGetProcAddress)) {
        glfwDestroyWindow(m_Handle);
        m_Handle = nullptr;
        glfwTerminate();
        m_Logger.Error("Window", "Failed to initialize GLAD OpenGL 4.5 loader");
        throw std::runtime_error("GLAD initialization failed");
    }

    glfwSwapInterval(spec.VSync ? 1 : 0);
    glfwSetWindowUserPointer(m_Handle, this);

    glfwSetFramebufferSizeCallback(m_Handle, [](GLFWwindow* win, int width, int height) {
        auto* self = static_cast<Window*>(glfwGetWindowUserPointer(win));
        if (!self || width <= 0 || height <= 0) return;
        self->m_Width = static_cast<uint32_t>(width);
        self->m_Height = static_cast<uint32_t>(height);
        glViewport(0, 0, width, height);
        if (self->m_ResizeCallback) {
            self->m_ResizeCallback(self->m_Width, self->m_Height);
        }
    });

    glfwSetKeyCallback(m_Handle, [](GLFWwindow* win, int key, int /*scancode*/, int action, int /*mods*/) {
        auto* self = static_cast<Window*>(glfwGetWindowUserPointer(win));
        if (!self) return;
        if (action == GLFW_PRESS) self->m_Input.SetKeyState(key, true);
        else if (action == GLFW_RELEASE) self->m_Input.SetKeyState(key, false);
    });

    glfwSetMouseButtonCallback(m_Handle, [](GLFWwindow* win, int button, int action, int /*mods*/) {
        auto* self = static_cast<Window*>(glfwGetWindowUserPointer(win));
        if (!self) return;
        if (action == GLFW_PRESS) self->m_Input.SetMouseButtonState(button, true);
        else if (action == GLFW_RELEASE) self->m_Input.SetMouseButtonState(button, false);
    });

    glfwSetCursorPosCallback(m_Handle, [](GLFWwindow* win, double xPos, double yPos) {
        auto* self = static_cast<Window*>(glfwGetWindowUserPointer(win));
        if (!self) return;
        self->m_Input.SetMousePosition(static_cast<float>(xPos), static_cast<float>(yPos));
    });

    glfwSetScrollCallback(m_Handle, [](GLFWwindow* win, double xOff, double yOff) {
        auto* self = static_cast<Window*>(glfwGetWindowUserPointer(win));
        if (!self) return;
        self->m_Input.AddScrollDelta(static_cast<float>(xOff), static_cast<float>(yOff));
    });

    glfwSetWindowFocusCallback(m_Handle, [](GLFWwindow* win, int focused) {
        auto* self = static_cast<Window*>(glfwGetWindowUserPointer(win));
        if (!self) return;
        if (focused == GLFW_FALSE) {
            self->m_Input.ClearAll();
        }
    });

    m_Logger.Info("Window", "Initialized OpenGL 4.5 context (" + std::to_string(m_Width) + "x" + std::to_string(m_Height) + ")");
}

Window::~Window() {
    Shutdown();
}

void Window::Shutdown() {
    if (m_Handle) {
        glfwDestroyWindow(m_Handle);
        m_Handle = nullptr;
        glfwTerminate();
    }
}

void Window::PollEvents() {
    glfwPollEvents();
}

void Window::SwapBuffers() {
    if (m_Handle) {
        glfwSwapBuffers(m_Handle);
    }
}

bool Window::ShouldClose() const {
    return !m_Handle || glfwWindowShouldClose(m_Handle) != 0;
}

void Window::SetShouldClose(bool value) {
    if (m_Handle) {
        glfwSetWindowShouldClose(m_Handle, value ? GLFW_TRUE : GLFW_FALSE);
    }
}

void Window::SetTitle(const std::string& title) {
    if (m_Handle) {
        glfwSetWindowTitle(m_Handle, title.c_str());
    }
}

void Window::SetResizeCallback(std::function<void(uint32_t, uint32_t)> callback) {
    m_ResizeCallback = std::move(callback);
}

} // namespace Orvex
