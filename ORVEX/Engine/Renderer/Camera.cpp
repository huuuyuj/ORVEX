#include "Engine/Renderer/Camera.h"
#include "Engine/Core/Input.h"

#include <glm/gtc/matrix_transform.hpp>
#define GLM_ENABLE_EXPERIMENTAL
#include <glm/gtx/quaternion.hpp>
#include <algorithm>
#include <cmath>

namespace Orvex {

EditorCamera::EditorCamera(float fovDeg, float aspectRatio, float nearClip, float farClip)
    : m_FovDeg(fovDeg), m_AspectRatio(aspectRatio), m_NearClip(nearClip), m_FarClip(farClip) {
    RecalculateProjection();
    RecalculateView();
}

void EditorCamera::SetViewportSize(float width, float height) {
    if (width <= 1.0f || height <= 1.0f) return;
    const float nextAspect = width / height;
    if (std::abs(nextAspect - m_AspectRatio) > 1e-5f) {
        m_AspectRatio = nextAspect;
        RecalculateProjection();
    }
}

void EditorCamera::Focus(const glm::vec3& target, float distance) {
    m_FocalPoint = target;
    m_Distance = std::clamp(distance, 0.5f, 200.0f);
    RecalculateView();
}

void EditorCamera::Update(const Input& input, float deltaTime, bool allowMouseStart, bool allowKeyboard) {
    const glm::vec2 delta = input.MouseDelta();
    const float scrollY = input.ScrollDelta().y;

    if (allowMouseStart && std::abs(scrollY) > 1e-4f) {
        const float zoomFactor = std::max(0.25f, m_Distance * 0.14f);
        m_Distance = std::clamp(m_Distance - scrollY * zoomFactor, 0.6f, 200.0f);
    }

    const bool shiftHeld = input.IsKeyDown(KeyCode::LeftShift) || input.IsKeyDown(KeyCode::RightShift);
    const bool altOrbit = !shiftHeld &&
                          input.IsMouseButtonDown(MouseButton::Left) &&
                          input.IsKeyDown(KeyCode::LeftAlt);
    const bool rightMouse = input.IsMouseButtonDown(MouseButton::Right);
    const bool middleMouse = input.IsMouseButtonDown(MouseButton::Middle);
    const bool shiftLeftPan = shiftHeld && input.IsMouseButtonDown(MouseButton::Left);

    const bool wantsOrbit = altOrbit || rightMouse;
    const bool wantsPan = middleMouse || shiftLeftPan;

    if (!wantsOrbit) m_IsOrbitDragging = false;
    else if (allowMouseStart) m_IsOrbitDragging = true;

    if (!wantsPan) m_IsPanDragging = false;
    else if (allowMouseStart) m_IsPanDragging = true;

    if (m_IsOrbitDragging) {
        constexpr float rotSpeed = 0.0045f;
        m_Yaw += delta.x * rotSpeed;
        m_Pitch = std::clamp(m_Pitch + delta.y * rotSpeed, -1.52f, 1.52f);
    }

    if (m_IsPanDragging) {
        const float panSpeed = 0.0018f * std::max(1.0f, m_Distance);
        m_FocalPoint -= GetRightDirection() * (delta.x * panSpeed);
        m_FocalPoint += GetUpDirection() * (delta.y * panSpeed);
    }

    const bool flyKeysAllowed = allowKeyboard || (m_IsOrbitDragging && rightMouse);
    if (flyKeysAllowed && deltaTime > 0.0f) {
        const float moveSpeed = (shiftHeld ? 14.0f : 6.0f) * deltaTime;
        if (input.IsKeyDown(KeyCode::W)) m_FocalPoint += GetForwardDirection() * moveSpeed;
        if (input.IsKeyDown(KeyCode::S)) m_FocalPoint -= GetForwardDirection() * moveSpeed;
        if (input.IsKeyDown(KeyCode::A)) m_FocalPoint -= GetRightDirection() * moveSpeed;
        if (input.IsKeyDown(KeyCode::D)) m_FocalPoint += GetRightDirection() * moveSpeed;
        if (input.IsKeyDown(KeyCode::E)) m_FocalPoint += glm::vec3(0.0f, 1.0f, 0.0f) * moveSpeed;
        if (input.IsKeyDown(KeyCode::Q)) m_FocalPoint -= glm::vec3(0.0f, 1.0f, 0.0f) * moveSpeed;
    }

    RecalculateView();
}

glm::vec3 EditorCamera::GetForwardDirection() const {
    const glm::quat orientation = glm::quat(glm::vec3(-m_Pitch, -m_Yaw, 0.0f));
    return glm::rotate(orientation, glm::vec3(0.0f, 0.0f, -1.0f));
}

glm::vec3 EditorCamera::GetRightDirection() const {
    const glm::quat orientation = glm::quat(glm::vec3(-m_Pitch, -m_Yaw, 0.0f));
    return glm::rotate(orientation, glm::vec3(1.0f, 0.0f, 0.0f));
}

glm::vec3 EditorCamera::GetUpDirection() const {
    const glm::quat orientation = glm::quat(glm::vec3(-m_Pitch, -m_Yaw, 0.0f));
    return glm::rotate(orientation, glm::vec3(0.0f, 1.0f, 0.0f));
}

void EditorCamera::RecalculateProjection() {
    m_ProjectionMatrix = glm::perspective(glm::radians(m_FovDeg), m_AspectRatio, m_NearClip, m_FarClip);
}

void EditorCamera::RecalculateView() {
    m_Position = m_FocalPoint - GetForwardDirection() * m_Distance;
    const glm::quat orientation = glm::quat(glm::vec3(-m_Pitch, -m_Yaw, 0.0f));
    m_ViewMatrix = glm::inverse(glm::translate(glm::mat4(1.0f), m_Position) * glm::toMat4(orientation));
}

} // namespace Orvex
