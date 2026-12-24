#include "Engine/Core/JobSystem.h"

#include <algorithm>
#include <memory>

namespace Orvex {

JobSystem::JobSystem(std::size_t threadCount) {
    const std::size_t hw = std::thread::hardware_concurrency();
    const std::size_t count = threadCount > 0 ? threadCount : std::max<std::size_t>(2, hw > 1 ? hw - 1 : 2);
    m_Workers.reserve(count);
    for (std::size_t i = 0; i < count; ++i) {
        m_Workers.emplace_back([this]() { WorkerLoop(); });
    }
}

JobSystem::~JobSystem() {
    {
        std::lock_guard<std::mutex> lock(m_Mutex);
        m_Stopping = true;
    }
    m_Condition.notify_all();
    for (auto& w : m_Workers) {
        if (w.joinable()) w.join();
    }
}

void JobSystem::WorkerLoop() {
    while (true) {
        std::function<void()> job;
        {
            std::unique_lock<std::mutex> lock(m_Mutex);
            m_Condition.wait(lock, [this]() { return m_Stopping || !m_Queue.empty(); });
            if (m_Stopping && m_Queue.empty()) return;
            job = std::move(m_Queue.front());
            m_Queue.pop();
            m_ActiveTasks.fetch_add(1);
        }
        job();
        m_CompletedJobs.fetch_add(1);
        if (m_ActiveTasks.fetch_sub(1) == 1) {
            std::lock_guard<std::mutex> lock(m_Mutex);
            if (m_Queue.empty()) {
                m_IdleCondition.notify_all();
            }
        }
    }
}

std::future<void> JobSystem::Enqueue(std::function<void()> task) {
    auto packaged = std::make_shared<std::packaged_task<void()>>(std::move(task));
    std::future<void> fut = packaged->get_future();
    {
        std::lock_guard<std::mutex> lock(m_Mutex);
        if (m_Stopping) {
            return fut;
        }
        m_Queue.emplace([packaged]() { (*packaged)(); });
    }
    m_Condition.notify_one();
    return fut;
}

void JobSystem::ParallelFor(std::size_t count,
                            std::size_t batchSize,
                            const std::function<void(std::size_t, std::size_t)>& rangeFn) {
    if (count == 0 || !rangeFn) return;
    const std::size_t effectiveBatch = std::max<std::size_t>(1, batchSize);
    if (count <= effectiveBatch) {
        rangeFn(0, count);
        return;
    }
    std::vector<std::future<void>> futures;
    for (std::size_t start = 0; start < count; start += effectiveBatch) {
        const std::size_t end = std::min(count, start + effectiveBatch);
        futures.push_back(Enqueue([start, end, &rangeFn]() {
            rangeFn(start, end);
        }));
    }
    for (auto& f : futures) {
        if (f.valid()) f.wait();
    }
}

void JobSystem::WaitIdle() {
    std::unique_lock<std::mutex> lock(m_Mutex);
    m_IdleCondition.wait(lock, [this]() {
        return m_Queue.empty() && m_ActiveTasks.load() == 0;
    });
}

} // namespace Orvex
