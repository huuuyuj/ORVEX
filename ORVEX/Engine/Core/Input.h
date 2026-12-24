#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <glm/vec2.hpp>
#include <string>
#include <unordered_map>
#include <vector>

namespace Orvex {

enum class KeyCode : uint16_t {
    Unknown = 0,
    Space = 32,
    W = 87,
    A = 65,
    S = 83,
    D = 68,
    Q = 81,
    E = 69,
    R = 82,
    F = 70,
    N = 78,
    P = 80,
    Delete = 261,
    LeftShift = 340,
    LeftControl = 341,
    LeftAlt = 342,
    RightShift = 344,
    RightControl = 345,
    Escape = 256
};

enum class MouseButton : uint8_t {
    Left = 0,
    Right = 1,
    Middle = 2
};

struct InputActionBinding {
    std::string Action;
    std::string ActionMap = "Gameplay";
    KeyCode PrimaryKey = KeyCode::Unknown;
    KeyCode SecondaryKey = KeyCode::Unknown;
};

class Input {
public:
    static constexpr std::size_t MaxKeys = 512;
    static constexpr std::size_t MaxMouseButtons = 8;

    void BeginFrame();
    void ClearAll();
    void SetKeyState(int key, bool pressed, double timestampSec = 0.0);
    void SetMouseButtonState(int button, bool pressed);
    void SetMousePosition(float x, float y);
    void AddScrollDelta(float xOffset, float yOffset);

    [[nodiscard]] bool IsKeyDown(KeyCode key) const;
    [[nodiscard]] bool IsKeyDown(int rawKey) const;
    [[nodiscard]] bool WasKeyPressed(KeyCode key) const;

    [[nodiscard]] bool IsMouseButtonDown(MouseButton button) const;
    [[nodiscard]] bool WasMouseButtonPressed(MouseButton button) const;
    [[nodiscard]] bool WasMouseButtonReleased(MouseButton button) const;

    // Action Map, 1D/2D Axes, Input Buffering & Combo Detection
    void SetActiveActionMap(const std::string& mapName);
    [[nodiscard]] const std::string& GetActiveActionMap() const noexcept { return m_ActiveActionMap; }
    void BindAction(const std::string& action, KeyCode primary, KeyCode secondary = KeyCode::Unknown, const std::string& actionMap = "Gameplay");
    [[nodiscard]] bool IsActionDown(const std::string& action) const;
    [[nodiscard]] bool WasActionPressed(const std::string& action) const;
    [[nodiscard]] float GetAxis1D(const std::string& negativeAction, const std::string& positiveAction) const;
    [[nodiscard]] glm::vec2 GetAxis2D(const std::string& leftAction,
                                      const std::string& rightAction,
                                      const std::string& downAction,
                                      const std::string& upAction) const;
    bool ConsumeBufferedAction(const std::string& action, double windowSeconds, double nowSeconds);
    [[nodiscard]] bool CheckComboSequence(const std::vector<std::string>& sequence, double windowSeconds, double nowSeconds) const;

    [[nodiscard]] glm::vec2 MousePosition() const noexcept { return m_MousePosition; }
    [[nodiscard]] glm::vec2 MouseDelta() const noexcept { return m_MouseDelta; }
    [[nodiscard]] glm::vec2 ScrollDelta() const noexcept { return m_ScrollDelta; }

private:
    std::array<bool, MaxKeys> m_Keys{};
    std::array<bool, MaxKeys> m_PrevKeys{};
    std::array<bool, MaxMouseButtons> m_MouseButtons{};
    std::array<bool, MaxMouseButtons> m_PrevMouseButtons{};

    std::string m_ActiveActionMap = "Gameplay";
    std::unordered_map<std::string, InputActionBinding> m_Bindings;
    std::unordered_map<std::string, double> m_BufferedPressTime;
    struct ActionStamp {
        std::string Action;
        double TimeSec = 0.0;
    };
    std::vector<ActionStamp> m_ActionHistory;

    glm::vec2 m_MousePosition{0.0f, 0.0f};
    glm::vec2 m_MouseDelta{0.0f, 0.0f};
    glm::vec2 m_ScrollDelta{0.0f, 0.0f};
    bool m_HasMousePosition = false;
};

} // namespace Orvex
