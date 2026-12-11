#include "Engine/Renderer/Framebuffer.h"

#include <glad/gl.h>
#include <algorithm>
#include <array>
#include <stdexcept>

namespace Orvex {

Framebuffer::Framebuffer(const FramebufferSpecification& spec)
    : m_Spec(spec) {
    Invalidate();
}

Framebuffer::~Framebuffer() {
    Release();
}

Framebuffer::Framebuffer(Framebuffer&& other) noexcept
    : m_Spec(other.m_Spec),
      m_FBO(other.m_FBO),
      m_ColorAttachment(other.m_ColorAttachment),
      m_EntityIDAttachment(other.m_EntityIDAttachment),
      m_DepthAttachment(other.m_DepthAttachment) {
    other.m_FBO = 0;
    other.m_ColorAttachment = 0;
    other.m_EntityIDAttachment = 0;
    other.m_DepthAttachment = 0;
}

Framebuffer& Framebuffer::operator=(Framebuffer&& other) noexcept {
    if (this != &other) {
        Release();
        m_Spec = other.m_Spec;
        m_FBO = other.m_FBO;
        m_ColorAttachment = other.m_ColorAttachment;
        m_EntityIDAttachment = other.m_EntityIDAttachment;
        m_DepthAttachment = other.m_DepthAttachment;

        other.m_FBO = 0;
        other.m_ColorAttachment = 0;
        other.m_EntityIDAttachment = 0;
        other.m_DepthAttachment = 0;
    }
    return *this;
}

void Framebuffer::Release() {
    if (m_ColorAttachment != 0) glDeleteTextures(1, &m_ColorAttachment);
    if (m_EntityIDAttachment != 0) glDeleteTextures(1, &m_EntityIDAttachment);
    if (m_DepthAttachment != 0) glDeleteTextures(1, &m_DepthAttachment);
    if (m_FBO != 0) glDeleteFramebuffers(1, &m_FBO);
    m_ColorAttachment = 0;
    m_EntityIDAttachment = 0;
    m_DepthAttachment = 0;
    m_FBO = 0;
}

void Framebuffer::Invalidate() {
    Release();

    m_Spec.Width = std::clamp(m_Spec.Width, 1u, 8192u);
    m_Spec.Height = std::clamp(m_Spec.Height, 1u, 8192u);

    glCreateFramebuffers(1, &m_FBO);
    glBindFramebuffer(GL_FRAMEBUFFER, m_FBO);

    // Color attachment 0 (RGBA8)
    glCreateTextures(GL_TEXTURE_2D, 1, &m_ColorAttachment);
    glTextureStorage2D(m_ColorAttachment, 1, GL_RGBA8, static_cast<GLsizei>(m_Spec.Width), static_cast<GLsizei>(m_Spec.Height));
    glTextureParameteri(m_ColorAttachment, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTextureParameteri(m_ColorAttachment, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    glTextureParameteri(m_ColorAttachment, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_ColorAttachment, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, m_ColorAttachment, 0);

    // Color attachment 1 (R32I for mouse object picking)
    glCreateTextures(GL_TEXTURE_2D, 1, &m_EntityIDAttachment);
    glTextureStorage2D(m_EntityIDAttachment, 1, GL_R32I, static_cast<GLsizei>(m_Spec.Width), static_cast<GLsizei>(m_Spec.Height));
    glTextureParameteri(m_EntityIDAttachment, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
    glTextureParameteri(m_EntityIDAttachment, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
    glTextureParameteri(m_EntityIDAttachment, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_EntityIDAttachment, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT1, GL_TEXTURE_2D, m_EntityIDAttachment, 0);

    // Depth24Stencil8 attachment
    glCreateTextures(GL_TEXTURE_2D, 1, &m_DepthAttachment);
    glTextureStorage2D(m_DepthAttachment, 1, GL_DEPTH24_STENCIL8, static_cast<GLsizei>(m_Spec.Width), static_cast<GLsizei>(m_Spec.Height));
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_DEPTH_STENCIL_ATTACHMENT, GL_TEXTURE_2D, m_DepthAttachment, 0);

    const std::array<GLenum, 2> buffers = {GL_COLOR_ATTACHMENT0, GL_COLOR_ATTACHMENT1};
    glDrawBuffers(static_cast<GLsizei>(buffers.size()), buffers.data());

    if (glCheckFramebufferStatus(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE) {
        glBindFramebuffer(GL_FRAMEBUFFER, 0);
        Release();
        throw std::runtime_error("Framebuffer is incomplete");
    }

    glBindFramebuffer(GL_FRAMEBUFFER, 0);
}

void Framebuffer::Resize(uint32_t width, uint32_t height) {
    if (width == 0 || height == 0) return;
    const uint32_t clampedW = std::clamp(width, 1u, 8192u);
    const uint32_t clampedH = std::clamp(height, 1u, 8192u);
    if (clampedW == m_Spec.Width && clampedH == m_Spec.Height) return;
    m_Spec.Width = clampedW;
    m_Spec.Height = clampedH;
    Invalidate();
}

void Framebuffer::Bind() const {
    glBindFramebuffer(GL_FRAMEBUFFER, m_FBO);
    glViewport(0, 0, static_cast<GLsizei>(m_Spec.Width), static_cast<GLsizei>(m_Spec.Height));
}

void Framebuffer::Unbind() const {
    glBindFramebuffer(GL_FRAMEBUFFER, 0);
}

void Framebuffer::ClearEntityIndexAttachment(int value) const {
    if (m_EntityIDAttachment != 0) {
        glClearTexImage(m_EntityIDAttachment, 0, GL_RED_INTEGER, GL_INT, &value);
    }
}

int Framebuffer::ReadEntityIndex(int x, int y) const {
    if (m_FBO == 0 || x < 0 || y < 0 || x >= static_cast<int>(m_Spec.Width) || y >= static_cast<int>(m_Spec.Height)) {
        return -1;
    }
    GLint prevFBO = 0;
    glGetIntegerv(GL_READ_FRAMEBUFFER_BINDING, &prevFBO);
    glBindFramebuffer(GL_READ_FRAMEBUFFER, m_FBO);
    glReadBuffer(GL_COLOR_ATTACHMENT1);
    int pixelData = -1;
    glReadPixels(x, y, 1, 1, GL_RED_INTEGER, GL_INT, &pixelData);
    glReadBuffer(GL_COLOR_ATTACHMENT0);
    glBindFramebuffer(GL_READ_FRAMEBUFFER, static_cast<GLuint>(prevFBO));
    return pixelData;
}

} // namespace Orvex
