#include "Engine/Renderer/Shader.h"

#include <glad/gl.h>
#include <glm/gtc/type_ptr.hpp>
#include <algorithm>
#include <cstddef>
#include <stdexcept>
#include <vector>

namespace Orvex {

Shader::Shader(const std::string& vertexSource, const std::string& fragmentSource) {
    const unsigned int vs = CompileStage(GL_VERTEX_SHADER, vertexSource);
    const unsigned int fs = CompileStage(GL_FRAGMENT_SHADER, fragmentSource);

    m_ProgramID = glCreateProgram();
    glAttachShader(m_ProgramID, vs);
    glAttachShader(m_ProgramID, fs);
    glLinkProgram(m_ProgramID);

    int linked = 0;
    glGetProgramiv(m_ProgramID, GL_LINK_STATUS, &linked);
    glDeleteShader(vs);
    glDeleteShader(fs);

    if (!linked) {
        int logLength = 0;
        glGetProgramiv(m_ProgramID, GL_INFO_LOG_LENGTH, &logLength);
        std::vector<char> infoLog(static_cast<std::size_t>(std::max(1, logLength)));
        glGetProgramInfoLog(m_ProgramID, logLength, nullptr, infoLog.data());
        glDeleteProgram(m_ProgramID);
        m_ProgramID = 0;
        throw std::runtime_error(std::string("Shader link failed: ") + infoLog.data());
    }
}

Shader::~Shader() {
    if (m_ProgramID != 0) {
        glDeleteProgram(m_ProgramID);
        m_ProgramID = 0;
    }
}

Shader::Shader(Shader&& other) noexcept
    : m_ProgramID(other.m_ProgramID), m_UniformCache(std::move(other.m_UniformCache)) {
    other.m_ProgramID = 0;
}

Shader& Shader::operator=(Shader&& other) noexcept {
    if (this != &other) {
        if (m_ProgramID != 0) glDeleteProgram(m_ProgramID);
        m_ProgramID = other.m_ProgramID;
        m_UniformCache = std::move(other.m_UniformCache);
        other.m_ProgramID = 0;
    }
    return *this;
}

void Shader::Bind() const {
    glUseProgram(m_ProgramID);
}

void Shader::Unbind() const {
    glUseProgram(0);
}

int Shader::GetUniformLocation(const std::string& name) const {
    if (auto it = m_UniformCache.find(name); it != m_UniformCache.end()) {
        return it->second;
    }
    const int location = glGetUniformLocation(m_ProgramID, name.c_str());
    m_UniformCache.emplace(name, location);
    return location;
}

void Shader::SetInt(const std::string& name, int value) const {
    glUniform1i(GetUniformLocation(name), value);
}

void Shader::SetFloat(const std::string& name, float value) const {
    glUniform1f(GetUniformLocation(name), value);
}

void Shader::SetVec3(const std::string& name, const glm::vec3& value) const {
    glUniform3fv(GetUniformLocation(name), 1, glm::value_ptr(value));
}

void Shader::SetVec4(const std::string& name, const glm::vec4& value) const {
    glUniform4fv(GetUniformLocation(name), 1, glm::value_ptr(value));
}

void Shader::SetMat4(const std::string& name, const glm::mat4& value) const {
    glUniformMatrix4fv(GetUniformLocation(name), 1, GL_FALSE, glm::value_ptr(value));
}

unsigned int Shader::CompileStage(unsigned int type, const std::string& source) {
    const unsigned int id = glCreateShader(type);
    const char* src = source.c_str();
    glShaderSource(id, 1, &src, nullptr);
    glCompileShader(id);

    int compiled = 0;
    glGetShaderiv(id, GL_COMPILE_STATUS, &compiled);
    if (!compiled) {
        int logLength = 0;
        glGetShaderiv(id, GL_INFO_LOG_LENGTH, &logLength);
        std::vector<char> infoLog(static_cast<std::size_t>(std::max(1, logLength)));
        glGetShaderInfoLog(id, logLength, nullptr, infoLog.data());
        glDeleteShader(id);
        throw std::runtime_error(std::string("Shader compile failed: ") + infoLog.data());
    }
    return id;
}

} // namespace Orvex
