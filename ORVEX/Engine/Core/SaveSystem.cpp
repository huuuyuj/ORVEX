#include "Engine/Core/SaveSystem.h"

#include <algorithm>
#include <cstring>
#include <random>
#include <sstream>

namespace Orvex {

namespace {

constexpr uint32_t kSha256K[64] = {
    0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u, 0x3956c25bu, 0x59f111f1u, 0x923f82a4u, 0xab1c5ed5u,
    0xd807aa98u, 0x12835b01u, 0x243185beu, 0x550c7dc3u, 0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u, 0xc19bf174u,
    0xe49b69c1u, 0xefbe4786u, 0x0fc19dc6u, 0x240ca1ccu, 0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau,
    0x983e5152u, 0xa831c66du, 0xb00327c8u, 0xbf597fc7u, 0xc6e00bf3u, 0xd5a79147u, 0x06ca6351u, 0x14292967u,
    0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu, 0x53380d13u, 0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u,
    0xa2bfe8a1u, 0xa81a664bu, 0xc24b8b70u, 0xc76c51a3u, 0xd192e819u, 0xd6990624u, 0xf40e3585u, 0x106aa070u,
    0x19a4c116u, 0x1e376c08u, 0x2748774cu, 0x34b0bcb5u, 0x391c0cb3u, 0x4ed8aa4au, 0x5b9cca4fu, 0x682e6ff3u,
    0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u, 0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u
};

inline uint32_t RotR(uint32_t v, int bits) {
    return (v >> bits) | (v << (32 - bits));
}

// FIPS-197 AES S-Box & Rcon for genuine AES-256 block cipher
constexpr uint8_t kAesSbox[256] = {
    0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
    0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
    0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
    0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
    0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
    0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
    0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
    0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
    0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
    0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
    0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
    0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
    0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
    0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
    0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
    0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16
};

constexpr uint8_t kRcon[11] = {0x00, 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36};

uint8_t XTime(uint8_t x) {
    return static_cast<uint8_t>((x << 1) ^ (((x >> 7) & 1) * 0x1b));
}

void Aes256KeyExpand(const std::array<uint8_t, 32>& key, std::array<uint8_t, 240>& rk) {
    std::memcpy(rk.data(), key.data(), 32);
    for (int i = 8; i < 60; ++i) {
        uint8_t t[4];
        std::memcpy(t, &rk[(i - 1) * 4], 4);
        if (i % 8 == 0) {
            const uint8_t tmp = t[0];
            t[0] = kAesSbox[t[1]] ^ kRcon[i / 8];
            t[1] = kAesSbox[t[2]];
            t[2] = kAesSbox[t[3]];
            t[3] = kAesSbox[tmp];
        } else if (i % 8 == 4) {
            for (int j = 0; j < 4; ++j) t[j] = kAesSbox[t[j]];
        }
        for (int j = 0; j < 4; ++j) {
            rk[i * 4 + j] = rk[(i - 8) * 4 + j] ^ t[j];
        }
    }
}

void Aes256EncryptBlock(const std::array<uint8_t, 240>& rk, const uint8_t in[16], uint8_t out[16]) {
    uint8_t s[16];
    for (int i = 0; i < 16; ++i) s[i] = in[i] ^ rk[i];

    for (int round = 1; round <= 14; ++round) {
        for (int i = 0; i < 16; ++i) s[i] = kAesSbox[s[i]];

        // ShiftRows (column-major)
        uint8_t tmp = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = tmp;
        std::swap(s[2], s[10]); std::swap(s[6], s[14]);
        tmp = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = tmp;

        if (round < 14) {
            for (int c = 0; c < 4; ++c) {
                const int idx = c * 4;
                const uint8_t a = s[idx], b = s[idx + 1], cc = s[idx + 2], d = s[idx + 3];
                const uint8_t t = a ^ b ^ cc ^ d;
                s[idx] ^= t ^ XTime(a ^ b);
                s[idx + 1] ^= t ^ XTime(b ^ cc);
                s[idx + 2] ^= t ^ XTime(cc ^ d);
                s[idx + 3] ^= t ^ XTime(d ^ a);
            }
        }
        for (int i = 0; i < 16; ++i) s[i] ^= rk[round * 16 + i];
    }
    std::memcpy(out, s, 16);
}

void DeriveAesAndHmacKeys(const std::string& passphrase,
                          const std::vector<uint8_t>& salt,
                          std::array<uint8_t, 32>& outAesKey,
                          std::array<uint8_t, 32>& outHmacKey) {
    // Stretched iterated HMAC-SHA256 derivation (domain separated)
    std::vector<uint8_t> passBytes(passphrase.begin(), passphrase.end());
    std::vector<uint8_t> encSeed = salt;
    encSeed.insert(encSeed.end(), {'E', 'N', 'C'});
    std::vector<uint8_t> macSeed = salt;
    macSeed.insert(macSeed.end(), {'M', 'A', 'C'});

    auto digestEnc = SaveSystem::HmacSha256(passBytes, encSeed);
    auto digestMac = SaveSystem::HmacSha256(passBytes, macSeed);
    for (int iter = 0; iter < 1000; ++iter) {
        std::vector<uint8_t> prevE(digestEnc.begin(), digestEnc.end());
        digestEnc = SaveSystem::HmacSha256(passBytes, prevE);
        std::vector<uint8_t> prevM(digestMac.begin(), digestMac.end());
        digestMac = SaveSystem::HmacSha256(passBytes, prevM);
    }
    outAesKey = digestEnc;
    outHmacKey = digestMac;
}

std::vector<uint8_t> Aes256CtrXor(const std::array<uint8_t, 32>& key,
                                  const std::vector<uint8_t>& nonce16,
                                  const std::vector<uint8_t>& input) {
    std::array<uint8_t, 240> rk{};
    Aes256KeyExpand(key, rk);
    uint8_t counter[16]{};
    std::memcpy(counter, nonce16.data(), std::min<std::size_t>(16, nonce16.size()));

    std::vector<uint8_t> out(input.size());
    uint8_t keystream[16]{};
    for (std::size_t off = 0; off < input.size(); off += 16) {
        Aes256EncryptBlock(rk, counter, keystream);
        const std::size_t blockLen = std::min<std::size_t>(16, input.size() - off);
        for (std::size_t j = 0; j < blockLen; ++j) {
            out[off + j] = input[off + j] ^ keystream[j];
        }
        // Increment 128-bit big-endian counter
        for (int b = 15; b >= 0; --b) {
            if (++counter[b] != 0) break;
        }
    }
    return out;
}

std::vector<uint8_t> BuildEnvelopeMacInput(int version,
                                           const std::vector<uint8_t>& salt,
                                           const std::vector<uint8_t>& nonce,
                                           const std::vector<uint8_t>& ciphertext) {
    std::vector<uint8_t> data;
    const std::string hdr = "ORVEX-CPP-SAVE-v" + std::to_string(version);
    data.insert(data.end(), hdr.begin(), hdr.end());
    data.insert(data.end(), salt.begin(), salt.end());
    data.insert(data.end(), nonce.begin(), nonce.end());
    data.insert(data.end(), ciphertext.begin(), ciphertext.end());
    return data;
}

} // namespace

std::array<uint8_t, 32> SaveSystem::Sha256(const std::vector<uint8_t>& data) {
    std::array<uint32_t, 8> h = {
        0x6a09e667u, 0xbb67ae85u, 0x3c6ef372u, 0xa54ff53au,
        0x510e527fu, 0x9b05688cu, 0x1f83d9abu, 0x5be0cd19u
    };

    std::vector<uint8_t> padded = data;
    padded.push_back(0x80);
    while ((padded.size() % 64) != 56) padded.push_back(0x00);
    const uint64_t bitLen = static_cast<uint64_t>(data.size()) * 8ULL;
    for (int i = 7; i >= 0; --i) {
        padded.push_back(static_cast<uint8_t>((bitLen >> (i * 8)) & 0xffU));
    }

    uint32_t w[64]{};
    for (std::size_t off = 0; off < padded.size(); off += 64) {
        for (int i = 0; i < 16; ++i) {
            w[i] = (static_cast<uint32_t>(padded[off + i * 4]) << 24) |
                   (static_cast<uint32_t>(padded[off + i * 4 + 1]) << 16) |
                   (static_cast<uint32_t>(padded[off + i * 4 + 2]) << 8) |
                   static_cast<uint32_t>(padded[off + i * 4 + 3]);
        }
        for (int i = 16; i < 64; ++i) {
            const uint32_t s0 = RotR(w[i - 15], 7) ^ RotR(w[i - 15], 18) ^ (w[i - 15] >> 3);
            const uint32_t s1 = RotR(w[i - 2], 17) ^ RotR(w[i - 2], 19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16] + s0 + w[i - 7] + s1;
        }
        uint32_t a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
        for (int i = 0; i < 64; ++i) {
            const uint32_t S1 = RotR(e, 6) ^ RotR(e, 11) ^ RotR(e, 25);
            const uint32_t ch = (e & f) ^ ((~e) & g);
            const uint32_t temp1 = hh + S1 + ch + kSha256K[i] + w[i];
            const uint32_t S0 = RotR(a, 2) ^ RotR(a, 13) ^ RotR(a, 22);
            const uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
            const uint32_t temp2 = S0 + maj;
            hh = g; g = f; f = e; e = d + temp1;
            d = c; c = b; b = a; a = temp1 + temp2;
        }
        h[0] += a; h[1] += b; h[2] += c; h[3] += d;
        h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
    }

    std::array<uint8_t, 32> out{};
    for (int i = 0; i < 8; ++i) {
        out[i * 4] = static_cast<uint8_t>((h[i] >> 24) & 0xffU);
        out[i * 4 + 1] = static_cast<uint8_t>((h[i] >> 16) & 0xffU);
        out[i * 4 + 2] = static_cast<uint8_t>((h[i] >> 8) & 0xffU);
        out[i * 4 + 3] = static_cast<uint8_t>(h[i] & 0xffU);
    }
    return out;
}

std::array<uint8_t, 32> SaveSystem::HmacSha256(const std::vector<uint8_t>& key,
                                               const std::vector<uint8_t>& data) {
    std::array<uint8_t, 64> keyBlock{};
    if (key.size() > 64) {
        const auto hashed = Sha256(key);
        std::memcpy(keyBlock.data(), hashed.data(), 32);
    } else if (!key.empty()) {
        std::memcpy(keyBlock.data(), key.data(), key.size());
    }

    std::vector<uint8_t> inner(64 + data.size());
    std::vector<uint8_t> outer(64 + 32);
    for (int i = 0; i < 64; ++i) {
        inner[i] = keyBlock[i] ^ 0x36;
        outer[i] = keyBlock[i] ^ 0x5c;
    }
    std::memcpy(inner.data() + 64, data.data(), data.size());
    const auto innerHash = Sha256(inner);
    std::memcpy(outer.data() + 64, innerHash.data(), 32);
    return Sha256(outer);
}

EncryptedSaveEnvelope SaveSystem::SealEncrypted(const std::string& plaintextJson,
                                              const std::string& passphrase,
                                              const std::vector<uint8_t>& saltOverride,
                                              const std::vector<uint8_t>& nonceOverride) {
    EncryptedSaveEnvelope env{};
    std::random_device rd;
    env.Salt = saltOverride;
    if (env.Salt.empty()) {
        env.Salt.resize(16);
        for (auto& b : env.Salt) b = static_cast<uint8_t>(rd() & 0xff);
    }
    env.Nonce = nonceOverride;
    if (env.Nonce.empty()) {
        env.Nonce.resize(16);
        for (auto& b : env.Nonce) b = static_cast<uint8_t>(rd() & 0xff);
    }

    std::array<uint8_t, 32> aesKey{};
    std::array<uint8_t, 32> hmacKey{};
    DeriveAesAndHmacKeys(passphrase, env.Salt, aesKey, hmacKey);

    std::vector<uint8_t> plain(plaintextJson.begin(), plaintextJson.end());
    env.Ciphertext = Aes256CtrXor(aesKey, env.Nonce, plain);
    const auto macData = BuildEnvelopeMacInput(env.Version, env.Salt, env.Nonce, env.Ciphertext);
    env.HmacTag = HmacSha256(std::vector<uint8_t>(hmacKey.begin(), hmacKey.end()), macData);
    return env;
}

bool SaveSystem::OpenEncrypted(const EncryptedSaveEnvelope& envelope,
                               const std::string& passphrase,
                               std::string& outPlaintextJson) {
    if (envelope.Salt.empty() || envelope.Nonce.empty()) return false;
    std::array<uint8_t, 32> aesKey{};
    std::array<uint8_t, 32> hmacKey{};
    DeriveAesAndHmacKeys(passphrase, envelope.Salt, aesKey, hmacKey);

    const auto macData = BuildEnvelopeMacInput(envelope.Version, envelope.Salt, envelope.Nonce, envelope.Ciphertext);
    const auto computed = HmacSha256(std::vector<uint8_t>(hmacKey.begin(), hmacKey.end()), macData);

    uint8_t diff = 0;
    for (int i = 0; i < 32; ++i) diff |= (computed[i] ^ envelope.HmacTag[i]);
    if (diff != 0) return false;

    const auto plain = Aes256CtrXor(aesKey, envelope.Nonce, envelope.Ciphertext);
    outPlaintextJson.assign(plain.begin(), plain.end());
    return true;
}

void LocalizationTable::SetEntry(const std::string& key, const std::string& locale, const std::string& text) {
    if (!key.empty()) m_Entries[key][locale] = text;
}

std::string LocalizationTable::Translate(const std::string& key,
                                         const std::string& locale,
                                         const std::string& fallbackLocale) const {
    auto it = m_Entries.find(key);
    if (it == m_Entries.end()) return key;
    auto locIt = it->second.find(locale);
    if (locIt != it->second.end()) return locIt->second;
    auto fbIt = it->second.find(fallbackLocale);
    if (fbIt != it->second.end()) return fbIt->second;
    return key;
}

int LocalizationTable::ImportCsv(const std::string& csvText) {
    std::istringstream stream(csvText);
    std::string line;
    std::vector<std::string> headers;
    int imported = 0;

    auto splitLine = [](const std::string& l) {
        std::vector<std::string> cols;
        std::string cur;
        bool inQuotes = false;
        for (std::size_t i = 0; i < l.size(); ++i) {
            const char ch = l[i];
            if (ch == '\r') continue;
            if (inQuotes) {
                if (ch == '"' && i + 1 < l.size() && l[i + 1] == '"') {
                    cur.push_back('"');
                    ++i;
                } else if (ch == '"') {
                    inQuotes = false;
                } else {
                    cur.push_back(ch);
                }
            } else if (ch == '"') {
                inQuotes = true;
            } else if (ch == ',') {
                cols.push_back(cur);
                cur.clear();
            } else {
                cur.push_back(ch);
            }
        }
        cols.push_back(cur);
        return cols;
    };

    if (!std::getline(stream, line)) return 0;
    headers = splitLine(line);
    if (headers.empty() || headers[0] != "key") return 0;

    while (std::getline(stream, line)) {
        if (line.empty()) continue;
        const auto cols = splitLine(line);
        if (cols.empty() || cols[0].empty()) continue;
        for (std::size_t c = 1; c < std::min(headers.size(), cols.size()); ++c) {
            if (!cols[c].empty()) {
                SetEntry(cols[0], headers[c], cols[c]);
            }
        }
        ++imported;
    }
    return imported;
}

} // namespace Orvex
