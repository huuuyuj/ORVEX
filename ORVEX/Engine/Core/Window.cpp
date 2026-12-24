#include "Engine/Core/Window.h"
#include "Engine/Core/Input.h"
#include "Engine/Core/Logger.h"

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#include <emscripten/html5.h>
#include <GLES3/gl3.h>
#else
#include <glad/gl.h>
#include <GLFW/glfw3.h>
#endif
#include <stdexcept>

namespace Orvex {

#ifdef __EMSCRIPTEN__

Window::Window(const WindowSpecification& spec, Input& input, Logger& logger)
    : m_Width(spec.Width), m_Height(spec.Height), m_Input(input), m_Logger(logger) {
    emscripten_set_canvas_element_size("#canvas", static_cast<int>(m_Width), static_cast<int>(m_Height));

    EmscriptenWebGLContextAttributes attrs;
    emscripten_webgl_init_context_attributes(&attrs);
    attrs.majorVersion = 2;
    attrs.minorVersion = 0;
    attrs.antialias = EM_TRUE;
    attrs.depth = EM_TRUE;
    attrs.stencil = EM_TRUE;
    attrs.powerPreference = EM_WEBGL_POWER_PREFERENCE_HIGH_PERFORMANCE;

    m_WebglContext = emscripten_webgl_create_context("#canvas", &attrs);
    if (m_WebglContext <= 0) {
        m_Logger.Error("Window", "Failed to create Emscripten WebGL2 context on #canvas");
        throw std::runtime_error("Emscripten WebGL2 initialization failed");
    }
    emscripten_webgl_make_context_current(m_WebglContext);
    glViewport(0, 0, static_cast<GLsizei>(m_Width), static_cast<GLsizei>(m_Height));

    emscripten_set_keydown_callback(EMSCRIPTEN_EVENT_TARGET_WINDOW, this, EM_TRUE,
        [](int /*eventType*/, const EmscriptenKeyboardEvent* e, void* userData) -> EM_BOOL {
            auto* self = static_cast<Window*>(userData);
            if (self && e) self->m_Input.SetKeyState(static_cast<int>(e->keyCode), true);
            return EM_FALSE;
        });

    emscripten_set_keyup_callback(EMSCRIPTEN_EVENT_TARGET_WINDOW, this, EM_TRUE,
        [](int /*eventType*/, const EmscriptenKeyboardEvent* e, void* userData) -> EM_BOOL {
            auto* self = static_cast<Window*>(userData);
            if (self && e) self->m_Input.SetKeyState(static_cast<int>(e->keyCode), false);
            return EM_FALSE;
        });

    emscripten_set_mousedown_callback("#canvas", this, EM_TRUE,
        [](int /*eventType*/, const EmscriptenMouseEvent* e, void* userData) -> EM_BOOL {
            auto* self = static_cast<Window*>(userData);
            if (self && e) self->m_Input.SetMouseButtonState(e->button, true);
            return EM_FALSE;
        });

    emscripten_set_mouseup_callback("#canvas", this, EM_TRUE,
        [](int /*eventType*/, const EmscriptenMouseEvent* e, void* userData) -> EM_BOOL {
            auto* self = static_cast<Window*>(userData);
            if (self && e) self->m_Input.SetMouseButtonState(e->button, false);
            return EM_FALSE;
        });

    emscripten_set_mousemove_callback("#canvas", this, EM_TRUE,
        [](int /*eventType*/, const EmscriptenMouseEvent* e, void* userData) -> EM_BOOL {
            auto* self = static_cast<Window*>(userData);
            if (self && e) {
                self->m_Input.SetMousePosition(static_cast<float>(e->targetX), static_cast<float>(e->targetY));
            }
            return EM_FALSE;
        });

    emscripten_set_wheel_callback("#canvas", this, EM_TRUE,
        [](int /*eventType*/, const EmscriptenWheelEvent* e, void* userData) -> EM_BOOL {
            auto* self = static_cast<Window*>(userData);
            if (self && e) {
                self->m_Input.AddScrollDelta(static_cast<float>(e->deltaX), static_cast<float>(e->deltaY));
            }
            return EM_FALSE;
        });

    emscripten_set_resize_callback(EMSCRIPTEN_EVENT_TARGET_WINDOW, this, EM_TRUE,
        [](int /*eventType*/, const EmscriptenUiEvent* /*e*/, void* userData) -> EM_BOOL {
            auto* self = static_cast<Window*>(userData);
            if (!self) return EM_FALSE;
            int w = 0, h = 0;
            emscripten_get_canvas_element_size("#canvas", &w, &h);
            if (w > 0 && h > 0) {
                self->m_Width = static_cast<uint32_t>(w);
                self->m_Height = static_cast<uint32_t>(h);
                glViewport(0, 0, w, h);
                if (self->m_ResizeCallback) {
                    self->m_ResizeCallback(self->m_Width, self->m_Height);
                }
            }
            return EM_FALSE;
        });

    m_Logger.Info("Window", "Initialized Emscripten OpenGL ES 3.0 / WebGL2 context");
}

Window::~Window() { Shutdown(); }

void Window::Shutdown() {
    if (m_WebglContext > 0) {
        emscripten_webgl_destroy_context(m_WebglContext);
        m_WebglContext = 0;
    }
}

void Window::PollEvents() {}
void Window::SwapBuffers() {}
bool Window::ShouldClose() const { return m_ShouldClose; }
void Window::SetShouldClose(bool value) { m_ShouldClose = value; }
void Window::SetTitle(const std::string& title) { emscripten_set_window_title(title.c_str()); }

#else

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

#endif

void Window::SetResizeCallback(std::function<void(uint32_t, uint32_t)> callback) {
    m_ResizeCallback = std::move(callback);
}

} // namespace Orvex
