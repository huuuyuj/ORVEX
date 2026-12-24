#include "Engine/Core/UUID.h"

#include <iomanip>
#include <random>
#include <sstream>

namespace Orvex {

namespace {
uint64_t GenerateRandom64() {
    thread_local std::random_device rd;
    thread_local std::mt19937_64 engine(rd());
    thread_local std::uniform_int_distribution<uint64_t> dist(1, UINT64_MAX);
    return dist(engine);
}
} // namespace

UUID::UUID()
    : m_UUID(GenerateRandom64()) {
}

UUID::UUID(uint64_t uuid)
    : m_UUID(uuid) {
}

std::string UUID::ToString() const {
    std::ostringstream oss;
    oss << std::hex << std::setw(16) << std::setfill('0') << m_UUID;
    return oss.str();
}

UUID UUID::FromString(const std::string& hex) {
    if (hex.empty()) {
        return UUID(0);
    }
    try {
        return UUID(std::stoull(hex, nullptr, 16));
    } catch (...) {
        return UUID(0);
    }
}

} // namespace Orvex
