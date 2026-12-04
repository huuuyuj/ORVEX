#pragma once

#include <cstdint>
#include <memory>
#include <string>

namespace Orvex {

class Texture {
public:
    Texture(uint32_t width, uint32_t height, const void* rgbaData, bool srgb = true);
    ~Texture();

    Texture(const Texture&) = delete;
    Texture& operator=(const Texture&) = delete;
    Texture(Texture&& other) noexcept;
    Texture& operator=(Texture&& other) noexcept;

    void Bind(uint32_t slot = 0) const;
    [[nodiscard]] unsigned int GetID() const noexcept { return m_TextureID; }
    [[nodiscard]] uint32_t Width() const noexcept { return m_Width; }
    [[nodiscard]] uint32_t Height() const noexcept { return m_Height; }
    [[nodiscard]] bool IsSRGB() const noexcept { return m_IsSRGB; }

    static std::shared_ptr<Texture> LoadFromFile(const std::string& path, bool srgb = true);
    static std::shared_ptr<Texture> CreateWhite1x1();

private:
    unsigned int m_TextureID = 0;
    uint32_t m_Width = 0;
    uint32_t m_Height = 0;
    bool m_IsSRGB = true;
};

} // namespace Orvex
