#pragma once

#include <glm/glm.hpp>

namespace Orvex {

class Input;

class EditorCamera {
public:
    EditorCamera(float fovDeg = 55.0f, float aspectRatio = 16.0f / 9.0f, float nearClip = 0.1f, float farClip = 500.0f);

    void SetViewportSize(float width, float height);
    void Update(const Input& input, float deltaTime, bool allowMouseStart, bool allowKeyboard);

    void Focus(const glm::vec3& target, float distance = 5.5f);

    [[nodiscard]] bool IsDragging() const noexcept { return m_IsOrbitDragging || m_IsPanDragging; }

    [[nodiscard]] const glm::mat4& GetViewMatrix() const noexcept { return m_ViewMatrix; }
    [[nodiscard]] const glm::mat4& GetProjectionMatrix() const noexcept { return m_ProjectionMatrix; }
    [[nodiscard]] glm::mat4 GetViewProjection() const noexcept { return m_ProjectionMatrix * m_ViewMatrix; }

    [[nodiscard]] glm::vec3 GetPosition() const noexcept { return m_Position; }
    [[nodiscard]] glm::vec3 GetForwardDirection() const;
    [[nodiscard]] glm::vec3 GetRightDirection() const;
    [[nodiscard]] glm::vec3 GetUpDirection() const;

    [[nodiscard]] const glm::vec3& GetFocalPoint() const noexcept { return m_FocalPoint; }
    [[nodiscard]] float GetDistance() const noexcept { return m_Distance; }
    [[nodiscard]] float GetPitch() const noexcept { return m_Pitch; }
    [[nodiscard]] float GetYaw() const noexcept { return m_Yaw; }

private:
    void RecalculateProjection();
    void RecalculateView();

    float m_FovDeg = 55.0f;
    float m_AspectRatio = 16.0f / 9.0f;
    float m_NearClip = 0.1f;
    float m_FarClip = 500.0f;

    glm::vec3 m_FocalPoint{0.0f, 0.8f, 0.0f};
    glm::vec3 m_Position{0.0f, 0.0f, 0.0f};
    float m_Distance = 8.5f;
    float m_Pitch = 0.42f;
    float m_Yaw = 0.65f;

    bool m_IsOrbitDragging = false;
    bool m_IsPanDragging = false;

    glm::mat4 m_ViewMatrix{1.0f};
    glm::mat4 m_ProjectionMatrix{1.0f};
};

} // namespace Orvex
