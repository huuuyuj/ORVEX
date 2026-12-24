#pragma once

#include <cstddef>
#include <cstdint>
#include <functional>
#include <string>

namespace Orvex {

class UUID {
public:
    UUID();
    explicit UUID(uint64_t uuid);
    UUID(const UUID&) = default;
    UUID& operator=(const UUID&) = default;

    [[nodiscard]] uint64_t Value() const noexcept { return m_UUID; }
    [[nodiscard]] std::string ToString() const;
    [[nodiscard]] bool IsValid() const noexcept { return m_UUID != 0; }

    explicit operator uint64_t() const noexcept { return m_UUID; }
    bool operator==(const UUID& other) const noexcept { return m_UUID == other.m_UUID; }
    bool operator!=(const UUID& other) const noexcept { return m_UUID != other.m_UUID; }
    bool operator<(const UUID& other) const noexcept { return m_UUID < other.m_UUID; }

    static UUID FromString(const std::string& hex);

private:
    uint64_t m_UUID = 0;
};

} // namespace Orvex

namespace std {
template <>
struct hash<Orvex::UUID> {
    std::size_t operator()(const Orvex::UUID& uuid) const noexcept {
        return std::hash<uint64_t>{}(uuid.Value());
    }
};
} // namespace std
