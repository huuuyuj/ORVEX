#include "Engine/Scene/Components.h"

namespace Orvex {

glm::mat4 TransformComponent::LocalMatrix() const {
    const glm::mat4 translation = glm::translate(glm::mat4(1.0f), Position);
    const glm::vec3 rad = glm::radians(RotationEulerDeg);
    const glm::quat qx = glm::angleAxis(rad.x, glm::vec3(1.0f, 0.0f, 0.0f));
    const glm::quat qy = glm::angleAxis(rad.y, glm::vec3(0.0f, 1.0f, 0.0f));
    const glm::quat qz = glm::angleAxis(rad.z, glm::vec3(0.0f, 0.0f, 1.0f));
    const glm::mat4 rotation = glm::toMat4(qx * qy * qz);
    const glm::mat4 scale = glm::scale(glm::mat4(1.0f), Scale);
    return translation * rotation * scale;
}

} // namespace Orvex
