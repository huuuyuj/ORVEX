#include "Engine/Renderer/Texture.h"

#include <glad/gl.h>
#include <stb_image.h>
#include <algorithm>
#include <array>
#include <cmath>

namespace Orvex {

Texture::Texture(uint32_t width, uint32_t height, const void* rgbaData, bool srgb)
    : m_Width(std::max(1u, width)), m_Height(std::max(1u, height)), m_IsSRGB(srgb) {
    const uint32_t maxDim = std::max(m_Width, m_Height);
    const int mipLevels = 1 + static_cast<int>(std::floor(std::log2(static_cast<double>(maxDim))));
    const GLenum internalFormat = m_IsSRGB ? GL_SRGB8_ALPHA8 : GL_RGBA8;

    glCreateTextures(GL_TEXTURE_2D, 1, &m_TextureID);
    glTextureStorage2D(m_TextureID, mipLevels, internalFormat, static_cast<GLsizei>(m_Width), static_cast<GLsizei>(m_Height));

    glTextureParameteri(m_TextureID, GL_TEXTURE_MIN_FILTER, mipLevels > 1 ? GL_LINEAR_MIPMAP_LINEAR : GL_LINEAR);
    glTextureParameteri(m_TextureID, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    glTextureParameteri(m_TextureID, GL_TEXTURE_WRAP_S, GL_REPEAT);
    glTextureParameteri(m_TextureID, GL_TEXTURE_WRAP_T, GL_REPEAT);

    if (rgbaData) {
        glTextureSubImage2D(m_TextureID, 0, 0, 0, static_cast<GLsizei>(m_Width), static_cast<GLsizei>(m_Height), GL_RGBA, GL_UNSIGNED_BYTE, rgbaData);
        if (mipLevels > 1) {
            glGenerateTextureMipmap(m_TextureID);
        }
    }
}

Texture::~Texture() {
    if (m_TextureID != 0) {
        glDeleteTextures(1, &m_TextureID);
        m_TextureID = 0;
    }
}

Texture::Texture(Texture&& other) noexcept
    : m_TextureID(other.m_TextureID), m_Width(other.m_Width), m_Height(other.m_Height), m_IsSRGB(other.m_IsSRGB) {
    other.m_TextureID = 0;
    other.m_Width = 0;
    other.m_Height = 0;
}

Texture& Texture::operator=(Texture&& other) noexcept {
    if (this != &other) {
        if (m_TextureID != 0) glDeleteTextures(1, &m_TextureID);
        m_TextureID = other.m_TextureID;
        m_Width = other.m_Width;
        m_Height = other.m_Height;
        m_IsSRGB = other.m_IsSRGB;
        other.m_TextureID = 0;
        other.m_Width = 0;
        other.m_Height = 0;
    }
    return *this;
}

void Texture::Bind(uint32_t slot) const {
    glBindTextureUnit(slot, m_TextureID);
}

std::shared_ptr<Texture> Texture::LoadFromFile(const std::string& path, bool srgb) {
    stbi_set_flip_vertically_on_load(1);
    int w = 0, h = 0, channels = 0;
    unsigned char* pixels = stbi_load(path.c_str(), &w, &h, &channels, 4);
    if (!pixels || w <= 0 || h <= 0) {
        if (pixels) stbi_image_free(pixels);
        return nullptr;
    }
    auto tex = std::make_shared<Texture>(static_cast<uint32_t>(w), static_cast<uint32_t>(h), pixels, srgb);
    stbi_image_free(pixels);
    return tex;
}

std::shared_ptr<Texture> Texture::CreateWhite1x1() {
    const std::array<uint8_t, 4> whitePixel = {255, 255, 255, 255};
    return std::make_shared<Texture>(1, 1, whitePixel.data(), true);
}

} // namespace Orvex
