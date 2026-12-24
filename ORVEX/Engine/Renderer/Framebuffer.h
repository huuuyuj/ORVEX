#pragma once

#include <cstdint>

namespace Orvex {

struct FramebufferSpecification {
    uint32_t Width = 1280;
    uint32_t Height = 720;
};

class Framebuffer {
public:
    explicit Framebuffer(const FramebufferSpecification& spec);
    ~Framebuffer();

    Framebuffer(const Framebuffer&) = delete;
    Framebuffer& operator=(const Framebuffer&) = delete;
    Framebuffer(Framebuffer&& other) noexcept;
    Framebuffer& operator=(Framebuffer&& other) noexcept;

    void Resize(uint32_t width, uint32_t height);
    void Bind() const;
    void Unbind() const;

    [[nodiscard]] int ReadEntityIndex(int x, int y) const;
    void ClearEntityIndexAttachment(int value = -1) const;

    [[nodiscard]] unsigned int GetColorAttachmentID() const noexcept { return m_ColorAttachment; }
    [[nodiscard]] const FramebufferSpecification& GetSpecification() const noexcept { return m_Spec; }

private:
    void Invalidate();
    void Release();

    FramebufferSpecification m_Spec;
    unsigned int m_FBO = 0;
    unsigned int m_ColorAttachment = 0;
    unsigned int m_EntityIDAttachment = 0;
    unsigned int m_DepthAttachment = 0;
};

} // namespace Orvex
