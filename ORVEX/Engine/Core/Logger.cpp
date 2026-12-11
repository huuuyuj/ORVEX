#include "Engine/Core/Logger.h"

#include <chrono>
#include <ctime>
#include <iomanip>
#include <iostream>
#include <sstream>

namespace Orvex {

Logger::Logger(std::size_t maxEntries)
    : m_MaxEntries(maxEntries) {
}

void Logger::Log(LogLevel level, const std::string& category, const std::string& message) {
    LogEntry entry;
    entry.Level = level;
    entry.Timestamp = CurrentTimestamp();
    entry.Category = category;
    entry.Message = message;

    std::function<void(const LogEntry&)> sinkCopy;
    {
        std::lock_guard<std::mutex> lock(m_Mutex);
        if (m_Entries.size() >= m_MaxEntries) {
            m_Entries.erase(m_Entries.begin());
        }
        m_Entries.push_back(entry);
        sinkCopy = m_Sink;
    }

    const char* levelLabel = "INFO";
    if (level == LogLevel::Trace) levelLabel = "TRACE";
    else if (level == LogLevel::Warn) levelLabel = "WARN";
    else if (level == LogLevel::Error) levelLabel = "ERROR";

    std::ostream& stream = (level == LogLevel::Error) ? std::cerr : std::cout;
    stream << "[" << entry.Timestamp << "] [" << levelLabel << "] [" << category << "] " << message << '\n';

    if (sinkCopy) {
        sinkCopy(entry);
    }
}

void Logger::Info(const std::string& category, const std::string& message) {
    Log(LogLevel::Info, category, message);
}

void Logger::Warn(const std::string& category, const std::string& message) {
    Log(LogLevel::Warn, category, message);
}

void Logger::Error(const std::string& category, const std::string& message) {
    Log(LogLevel::Error, category, message);
}

std::vector<LogEntry> Logger::GetEntries() const {
    std::lock_guard<std::mutex> lock(m_Mutex);
    return m_Entries;
}

void Logger::Clear() {
    std::lock_guard<std::mutex> lock(m_Mutex);
    m_Entries.clear();
}

void Logger::SetSink(std::function<void(const LogEntry&)> sink) {
    std::lock_guard<std::mutex> lock(m_Mutex);
    m_Sink = std::move(sink);
}

std::string Logger::CurrentTimestamp() {
    const auto now = std::chrono::system_clock::now();
    const std::time_t rawTime = std::chrono::system_clock::to_time_t(now);
    std::tm localTm{};
#if defined(_WIN32)
    localtime_s(&localTm, &rawTime);
#else
    localtime_r(&rawTime, &localTm);
#endif
    std::ostringstream oss;
    oss << std::put_time(&localTm, "%H:%M:%S");
    return oss.str();
}

} // namespace Orvex
