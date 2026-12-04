#pragma once

#include "Engine/Renderer/Shader.h"

#include <glm/glm.hpp>
#include <memory>

namespace Orvex {

class GridRenderer {
public:
    GridRenderer();
    ~GridRenderer();

    GridRenderer(const GridRenderer&) = delete;
    GridRenderer& operator=(const GridRenderer&) = delete;

    void Draw(const glm::mat4& view, const glm::mat4& projection) const;

private:
    unsigned int m_VAO = 0;
    std::unique_ptr<Shader> m_GridShader;
};

} // namespace Orvex
