#pragma once

#include "Engine/Renderer/Shader.h"
#include "Engine/Renderer/Texture.h"

#include <glm/glm.hpp>
#include <memory>

namespace Orvex {

struct Material {
    std::shared_ptr<Shader> SurfaceShader;
    std::shared_ptr<Texture> AlbedoTexture;
    glm::vec4 AlbedoColor{0.82f, 0.84f, 0.88f, 1.0f};
    float Metallic = 0.15f;
    float Roughness = 0.45f;
    glm::vec3 EmissiveColor{0.0f, 0.0f, 0.0f};
    float EmissiveStrength = 0.0f;

    void ApplyUniforms() const;
};

} // namespace Orvex
