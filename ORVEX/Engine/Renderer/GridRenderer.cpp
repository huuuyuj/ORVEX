#include "Engine/Renderer/GridRenderer.h"

#include <glad/gl.h>

namespace Orvex {

namespace {
const char* kGridVertexShader = R"(
#version 450 core
layout(location = 0) out vec3 v_NearPoint;
layout(location = 1) out vec3 v_FarPoint;

uniform mat4 u_View;
uniform mat4 u_Projection;

vec3 UnprojectPoint(float x, float y, float z, mat4 invViewProj) {
    vec4 unprojected = invViewProj * vec4(x, y, z, 1.0);
    return unprojected.xyz / max(abs(unprojected.w), 1e-6) * sign(unprojected.w);
}

void main() {
    vec2 positions[6] = vec2[](
        vec2( 1.0,  1.0), vec2(-1.0, -1.0), vec2(-1.0,  1.0),
        vec2(-1.0, -1.0), vec2( 1.0,  1.0), vec2( 1.0, -1.0)
    );
    vec2 p = positions[gl_VertexID];
    mat4 invViewProj = inverse(u_Projection * u_View);
    v_NearPoint = UnprojectPoint(p.x, p.y, -1.0, invViewProj);
    v_FarPoint = UnprojectPoint(p.x, p.y,  1.0, invViewProj);
    gl_Position = vec4(p, 0.0, 1.0);
}
)";

const char* kGridFragmentShader = R"(
#version 450 core
layout(location = 0) in vec3 v_NearPoint;
layout(location = 1) in vec3 v_FarPoint;

layout(location = 0) out vec4 o_Color;
layout(location = 1) out int o_EntityID;

uniform mat4 u_View;
uniform mat4 u_Projection;

vec4 GridLine(vec3 fragPos, float scale, float lineWidth) {
    vec2 coord = fragPos.xz * scale;
    vec2 derivative = max(fwidth(coord), vec2(1e-5));
    vec2 grid = abs(fract(coord - 0.5) - 0.5) / derivative;
    float line = min(grid.x, grid.y);
    float minimumz = min(derivative.y, 1.0);
    float minimumx = min(derivative.x, 1.0);
    float alpha = 1.0 - min(line / lineWidth, 1.0);
    vec4 color = vec4(0.28, 0.32, 0.39, alpha);
    if (fragPos.x > -0.06 * minimumx && fragPos.x < 0.06 * minimumx) {
        color = vec4(0.25, 0.52, 0.92, alpha);
    }
    if (fragPos.z > -0.06 * minimumz && fragPos.z < 0.06 * minimumz) {
        color = vec4(0.90, 0.30, 0.28, alpha);
    }
    return color;
}

float ComputeDepth(vec3 pos) {
    vec4 clipPos = u_Projection * u_View * vec4(pos, 1.0);
    float ndcDepth = clipPos.z / clipPos.w;
    return (ndcDepth * 0.5) + 0.5;
}

void main() {
    float denom = v_FarPoint.y - v_NearPoint.y;
    if (abs(denom) < 1e-5) discard;

    // Slight +0.002 Y lift prevents Z-fighting with ground planes seated at Y = 0
    float t = (0.002 - v_NearPoint.y) / denom;
    if (t <= 0.0 || t >= 1.0) discard;

    vec3 fragPos = v_NearPoint + t * (v_FarPoint - v_NearPoint);
    float depth = ComputeDepth(fragPos);
    if (depth <= 0.0 || depth >= 1.0) discard;
    gl_FragDepth = depth - 1e-5;

    float dist = length(fragPos.xz);
    float fade = clamp(1.0 - smoothstep(28.0, 85.0, dist), 0.0, 1.0);

    vec4 major = GridLine(fragPos, 0.2, 1.25);
    vec4 minor = GridLine(fragPos, 1.0, 0.85) * 0.42;
    o_Color = (major + minor) * fade;
    o_Color.a = clamp(o_Color.a, 0.0, 0.82);
    if (o_Color.a < 0.01) discard;
    o_EntityID = -1;
}
)";
} // namespace

GridRenderer::GridRenderer() {
    glGenVertexArrays(1, &m_VAO);
    m_GridShader = std::make_unique<Shader>(kGridVertexShader, kGridFragmentShader);
}

GridRenderer::~GridRenderer() {
    if (m_VAO != 0) {
        glDeleteVertexArrays(1, &m_VAO);
        m_VAO = 0;
    }
}

void GridRenderer::Draw(const glm::mat4& view, const glm::mat4& projection) const {
    if (!m_GridShader || m_VAO == 0) return;

    glEnable(GL_BLEND);
    glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
    glEnable(GL_DEPTH_TEST);
    glDepthMask(GL_FALSE);

    m_GridShader->Bind();
    m_GridShader->SetMat4("u_View", view);
    m_GridShader->SetMat4("u_Projection", projection);

    glBindVertexArray(m_VAO);
    glDrawArrays(GL_TRIANGLES, 0, 6);
    glBindVertexArray(0);

    m_GridShader->Unbind();
    glDepthMask(GL_TRUE);
    glDisable(GL_BLEND);
}

} // namespace Orvex
