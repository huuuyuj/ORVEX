#pragma once

#include <atomic>
#include <condition_variable>
#include <cstddef>
#include <functional>
#include <future>
#include <mutex>
#include <queue>
#include <thread>
#include <vector>

namespace Orvex {

class JobSystem {
public:
    explicit JobSystem(std::size_t threadCount = 0);
    ~JobSystem();

    JobSystem(const JobSystem&) = delete;
    JobSystem& operator=(const JobSystem&) = delete;

    std::future<void> Enqueue(std::function<void()> task);
    void ParallelFor(std::size_t count, std::size_t batchSize, const std::function<void(std::size_t, std::size_t)>& rangeFn);
    void WaitIdle();

    [[nodiscard]] std::size_t GetWorkerCount() const noexcept { return m_Workers.size(); }
    [[nodiscard]] std::size_t GetCompletedJobCount() const noexcept { return m_CompletedJobs.load(); }

private:
    void WorkerLoop();

    std::vector<std::thread> m_Workers;
    std::queue<std::function<void()>> m_Queue;
    std::mutex m_Mutex;
    std::condition_variable m_Condition;
    std::condition_variable m_IdleCondition;
    std::atomic<std::size_t> m_ActiveTasks{0};
    std::atomic<std::size_t> m_CompletedJobs{0};
    bool m_Stopping = false;
};

} // namespace Orvex
