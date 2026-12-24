#pragma once

#include <array>
#include <cstdint>
#include <string>
#include <unordered_map>
#include <vector>

namespace Orvex {

struct EncryptedSaveEnvelope {
    int Version = 2;
    std::string Algorithm = "AES-256-CTR+HMAC-SHA256";
    std::vector<uint8_t> Salt;
    std::vector<uint8_t> Nonce;
    std::vector<uint8_t> Ciphertext;
    std::array<uint8_t, 32> HmacTag{};
};

class SaveSystem {
public:
    [[nodiscard]] static std::array<uint8_t, 32> Sha256(const std::vector<uint8_t>& data);
    [[nodiscard]] static std::array<uint8_t, 32> HmacSha256(const std::vector<uint8_t>& key,
                                                            const std::vector<uint8_t>& data);

    [[nodiscard]] static EncryptedSaveEnvelope SealEncrypted(
        const std::string& plaintextJson,
        const std::string& passphrase,
        const std::vector<uint8_t>& saltOverride = {},
        const std::vector<uint8_t>& nonceOverride = {});

    [[nodiscard]] static bool OpenEncrypted(
        const EncryptedSaveEnvelope& envelope,
        const std::string& passphrase,
        std::string& outPlaintextJson);
};

class LocalizationTable {
public:
    void SetEntry(const std::string& key, const std::string& locale, const std::string& text);
    [[nodiscard]] std::string Translate(const std::string& key, const std::string& locale, const std::string& fallbackLocale = "en") const;
    int ImportCsv(const std::string& csvText);

private:
    std::unordered_map<std::string, std::unordered_map<std::string, std::string>> m_Entries;
};

} // namespace Orvex
