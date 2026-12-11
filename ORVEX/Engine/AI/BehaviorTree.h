#pragma once

#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>

namespace Orvex {

enum class BTStatus {
    Success = 0,
    Failure,
    Running
};

struct BTBlackboard {
    std::unordered_map<std::string, float> Numbers;
    std::unordered_map<std::string, bool> Flags;
    std::unordered_map<std::string, std::string> Strings;
};

struct BTNode {
    enum class Kind { Sequence, Selector, Condition, Action, Inverter, Repeater };
    std::string Name = "Node";
    Kind NodeKind = Kind::Action;
    int RepeatCount = 1;
    std::vector<std::shared_ptr<BTNode>> Children;
    std::function<bool(const BTBlackboard&)> ConditionFn;
    std::function<BTStatus(BTBlackboard&, float)> ActionFn;

    [[nodiscard]] BTStatus Tick(BTBlackboard& bb, float deltaTime) const;
    [[nodiscard]] BTStatus TickWithTrace(BTBlackboard& bb,
                                         float deltaTime,
                                         std::unordered_map<std::string, BTStatus>* traceOut = nullptr) const;
};

struct DungeonRoom {
    int X = 0;
    int Y = 0;
    int Width = 4;
    int Height = 4;
};

struct DungeonMap {
    int Width = 24;
    int Height = 24;
    std::vector<uint8_t> Tiles; // 0 = wall, 1 = floor, 2 = corridor, 3 = spawn/goal
    std::vector<DungeonRoom> Rooms;
};

class ProceduralDungeonGenerator {
public:
    [[nodiscard]] static DungeonMap GenerateBSP(int width = 24, int height = 24, uint32_t seed = 1337u, int targetRooms = 6);
};

} // namespace Orvex
