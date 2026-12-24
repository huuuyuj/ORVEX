#include "Engine/Core/Input.h"

#include <cmath>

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
    m_BufferedPressTime.clear();
    m_ActionHistory.clear();
    m_MouseDelta = glm::vec2(0.0f);
    m_ScrollDelta = glm::vec2(0.0f);
}

void Input::SetKeyState(int key, bool pressed, double timestampSec) {
    if (key >= 0 && static_cast<std::size_t>(key) < MaxKeys) {
        const bool wasDown = m_Keys[static_cast<std::size_t>(key)];
        m_Keys[static_cast<std::size_t>(key)] = pressed;
        if (pressed && !wasDown) {
            for (const auto& [name, b] : m_Bindings) {
                if (static_cast<int>(b.PrimaryKey) == key || static_cast<int>(b.SecondaryKey) == key) {
                    m_BufferedPressTime[name] = timestampSec;
                    m_ActionHistory.push_back({name, timestampSec});
                    if (m_ActionHistory.size() > 24) m_ActionHistory.erase(m_ActionHistory.begin());
                }
            }
        }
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

void Input::SetActiveActionMap(const std::string& mapName) {
    m_ActiveActionMap = mapName;
}

void Input::BindAction(const std::string& action, KeyCode primary, KeyCode secondary, const std::string& actionMap) {
    m_Bindings[action] = {action, actionMap, primary, secondary};
}

bool Input::IsActionDown(const std::string& action) const {
    auto it = m_Bindings.find(action);
    if (it == m_Bindings.end()) return false;
    const auto& b = it->second;
    if (m_ActiveActionMap != "Custom" && !b.ActionMap.empty() && b.ActionMap != m_ActiveActionMap) return false;
    return IsKeyDown(b.PrimaryKey) || (b.SecondaryKey != KeyCode::Unknown && IsKeyDown(b.SecondaryKey));
}

bool Input::WasActionPressed(const std::string& action) const {
    auto it = m_Bindings.find(action);
    if (it == m_Bindings.end()) return false;
    const auto& b = it->second;
    if (m_ActiveActionMap != "Custom" && !b.ActionMap.empty() && b.ActionMap != m_ActiveActionMap) return false;
    return WasKeyPressed(b.PrimaryKey) || (b.SecondaryKey != KeyCode::Unknown && WasKeyPressed(b.SecondaryKey));
}

float Input::GetAxis1D(const std::string& negativeAction, const std::string& positiveAction) const {
    const float neg = IsActionDown(negativeAction) ? 1.0f : 0.0f;
    const float pos = IsActionDown(positiveAction) ? 1.0f : 0.0f;
    return pos - neg;
}

glm::vec2 Input::GetAxis2D(const std::string& leftAction,
                           const std::string& rightAction,
                           const std::string& downAction,
                           const std::string& upAction) const {
    glm::vec2 v{GetAxis1D(leftAction, rightAction), GetAxis1D(downAction, upAction)};
    const float mag = std::hypot(v.x, v.y);
    if (mag > 1.0f) v /= mag;
    return v;
}

bool Input::ConsumeBufferedAction(const std::string& action, double windowSeconds, double nowSeconds) {
    auto it = m_BufferedPressTime.find(action);
    if (it == m_BufferedPressTime.end()) return false;
    if (nowSeconds - it->second <= windowSeconds) {
        m_BufferedPressTime.erase(it);
        return true;
    }
    return false;
}

bool Input::CheckComboSequence(const std::vector<std::string>& sequence, double windowSeconds, double nowSeconds) const {
    if (sequence.empty() || m_ActionHistory.size() < sequence.size()) return false;
    const std::size_t offset = m_ActionHistory.size() - sequence.size();
    if (nowSeconds - m_ActionHistory[offset].TimeSec > windowSeconds) return false;
    for (std::size_t i = 0; i < sequence.size(); ++i) {
        if (m_ActionHistory[offset + i].Action != sequence[i]) return false;
    }
    return true;
}

} // namespace Orvex
