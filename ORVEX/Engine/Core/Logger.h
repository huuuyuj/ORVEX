#pragma once

#include <cstddef>
#include <functional>
#include <mutex>
#include <string>
#include <vector>

namespace Orvex {

enum class LogLevel {
    Trace = 0,
    Info,
    Warn,
    Error
};

struct LogEntry {
    LogLevel Level = LogLevel::Info;
    std::string Timestamp;
    std::string Category;
    std::string Message;
};

class Logger {
public:
    explicit Logger(std::size_t maxEntries = 512);
    ~Logger() = default;

    Logger(const Logger&) = delete;
    Logger& operator=(const Logger&) = delete;

    void Log(LogLevel level, const std::string& category, const std::string& message);
    void Info(const std::string& category, const std::string& message);
    void Warn(const std::string& category, const std::string& message);
    void Error(const std::string& category, const std::string& message);

    [[nodiscard]] std::vector<LogEntry> GetEntries() const;
    void Clear();

    void SetSink(std::function<void(const LogEntry&)> sink);

private:
    static std::string CurrentTimestamp();

    mutable std::mutex m_Mutex;
    std::vector<LogEntry> m_Entries;
    std::size_t m_MaxEntries = 512;
    std::function<void(const LogEntry&)> m_Sink;
};

} // namespace Orvex
