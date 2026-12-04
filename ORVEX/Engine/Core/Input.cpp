#include "Engine/Core/Input.h"

namespace Orvex {

void Input::BeginFrame() {
    m_PrevKeys = m_Keys;
    m_PrevMouseButtons = m_MouseButtons;
    m_MouseDelta = glm::vec2(0.0f);
    m_ScrollDelta = glm::vec2(0.0f);
}

void Input::ClearAll() {
    m_Keys.fill(false);
    m_PrevKeys.fill(false);
    m_MouseButtons.fill(false);
    m_PrevMouseButtons.fill(false);
    m_MouseDelta = glm::vec2(0.0f);
    m_ScrollDelta = glm::vec2(0.0f);
}

void Input::SetKeyState(int key, bool pressed) {
    if (key >= 0 && static_cast<std::size_t>(key) < MaxKeys) {
        m_Keys[static_cast<std::size_t>(key)] = pressed;
    }
}

void Input::SetMouseButtonState(int button, bool pressed) {
    if (button >= 0 && static_cast<std::size_t>(button) < MaxMouseButtons) {
        m_MouseButtons[static_cast<std::size_t>(button)] = pressed;
    }
}

void Input::SetMousePosition(float x, float y) {
    const glm::vec2 nextPos{x, y};
    if (!m_HasMousePosition) {
        m_MousePosition = nextPos;
        m_HasMousePosition = true;
        return;
    }
    m_MouseDelta += (nextPos - m_MousePosition);
    m_MousePosition = nextPos;
}

void Input::AddScrollDelta(float xOffset, float yOffset) {
    m_ScrollDelta += glm::vec2(xOffset, yOffset);
}

bool Input::IsKeyDown(KeyCode key) const {
    return IsKeyDown(static_cast<int>(key));
}

bool Input::IsKeyDown(int rawKey) const {
    if (rawKey < 0 || static_cast<std::size_t>(rawKey) >= MaxKeys) {
        return false;
    }
    return m_Keys[static_cast<std::size_t>(rawKey)];
}

bool Input::WasKeyPressed(KeyCode key) const {
    const int idx = static_cast<int>(key);
    if (idx < 0 || static_cast<std::size_t>(idx) >= MaxKeys) {
        return false;
    }
    return m_Keys[static_cast<std::size_t>(idx)] && !m_PrevKeys[static_cast<std::size_t>(idx)];
}

bool Input::IsMouseButtonDown(MouseButton button) const {
    const std::size_t idx = static_cast<std::size_t>(button);
    return idx < MaxMouseButtons && m_MouseButtons[idx];
}

bool Input::WasMouseButtonPressed(MouseButton button) const {
    const std::size_t idx = static_cast<std::size_t>(button);
    return idx < MaxMouseButtons && m_MouseButtons[idx] && !m_PrevMouseButtons[idx];
}

bool Input::WasMouseButtonReleased(MouseButton button) const {
    const std::size_t idx = static_cast<std::size_t>(button);
    return idx < MaxMouseButtons && !m_MouseButtons[idx] && m_PrevMouseButtons[idx];
}

} // namespace Orvex
