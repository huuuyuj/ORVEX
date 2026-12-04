#pragma once

#include <glm/glm.hpp>
#include <string>
#include <unordered_map>

namespace Orvex {

class Shader {
public:
    Shader(const std::string& vertexSource, const std::string& fragmentSource);
    ~Shader();

    Shader(const Shader&) = delete;
    Shader& operator=(const Shader&) = delete;
    Shader(Shader&& other) noexcept;
    Shader& operator=(Shader&& other) noexcept;

    void Bind() const;
    void Unbind() const;

    [[nodiscard]] bool IsValid() const noexcept { return m_ProgramID != 0; }
    [[nodiscard]] unsigned int GetID() const noexcept { return m_ProgramID; }

    void SetInt(const std::string& name, int value) const;
    void SetFloat(const std::string& name, float value) const;
    void SetVec3(const std::string& name, const glm::vec3& value) const;
    void SetVec4(const std::string& name, const glm::vec4& value) const;
    void SetMat4(const std::string& name, const glm::mat4& value) const;

private:
    int GetUniformLocation(const std::string& name) const;
    static unsigned int CompileStage(unsigned int type, const std::string& source);

    unsigned int m_ProgramID = 0;
    mutable std::unordered_map<std::string, int> m_UniformCache;
};

} // namespace Orvex
