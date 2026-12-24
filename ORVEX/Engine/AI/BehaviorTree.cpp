#include "Engine/AI/BehaviorTree.h"

#include <algorithm>
#include <random>

namespace Orvex {

BTStatus BTNode::Tick(BTBlackboard& bb, float deltaTime) const {
    return TickWithTrace(bb, deltaTime, nullptr);
}

BTStatus BTNode::TickWithTrace(BTBlackboard& bb,
                               float deltaTime,
                               std::unordered_map<std::string, BTStatus>* traceOut) const {
    BTStatus result = BTStatus::Failure;
    switch (NodeKind) {
        case Kind::Sequence: {
            result = BTStatus::Success;
            for (const auto& ch : Children) {
                if (!ch) continue;
                const BTStatus st = ch->TickWithTrace(bb, deltaTime, traceOut);
                if (st != BTStatus::Success) {
                    result = st;
                    break;
                }
            }
            break;
        }
        case Kind::Selector: {
            result = BTStatus::Failure;
            for (const auto& ch : Children) {
                if (!ch) continue;
                const BTStatus st = ch->TickWithTrace(bb, deltaTime, traceOut);
                if (st != BTStatus::Failure) {
                    result = st;
                    break;
                }
            }
            break;
        }
        case Kind::Inverter: {
            if (Children.empty() || !Children[0]) {
                result = BTStatus::Failure;
            } else {
                const BTStatus st = Children[0]->TickWithTrace(bb, deltaTime, traceOut);
                if (st == BTStatus::Success) result = BTStatus::Failure;
                else if (st == BTStatus::Failure) result = BTStatus::Success;
                else result = BTStatus::Running;
            }
            break;
        }
        case Kind::Repeater: {
            if (Children.empty() || !Children[0]) {
                result = BTStatus::Failure;
            } else {
                const int count = std::max(1, RepeatCount);
                result = BTStatus::Success;
                for (int i = 0; i < count; ++i) {
                    const BTStatus st = Children[0]->TickWithTrace(bb, deltaTime, traceOut);
                    if (st == BTStatus::Failure) {
                        result = BTStatus::Failure;
                        break;
                    }
                    result = st;
                }
            }
            break;
        }
        case Kind::Condition:
            result = (ConditionFn && ConditionFn(bb)) ? BTStatus::Success : BTStatus::Failure;
            break;
        case Kind::Action:
            result = ActionFn ? ActionFn(bb, deltaTime) : BTStatus::Success;
            break;
    }
    if (traceOut && !Name.empty()) {
        (*traceOut)[Name] = result;
    }
    return result;
}

DungeonMap ProceduralDungeonGenerator::GenerateBSP(int width, int height, uint32_t seed, int targetRooms) {
    DungeonMap map;
    map.Width = std::clamp(width, 12, 128);
    map.Height = std::clamp(height, 12, 128);
    map.Tiles.assign(static_cast<std::size_t>(map.Width * map.Height), 0);

    std::mt19937 rng(seed);
    std::uniform_int_distribution<int> sizeDist(3, 6);

    const int roomCount = std::clamp(targetRooms, 2, 16);
    for (int r = 0; r < roomCount * 3 && static_cast<int>(map.Rooms.size()) < roomCount; ++r) {
        const int rw = std::min(map.Width - 4, sizeDist(rng));
        const int rh = std::min(map.Height - 4, sizeDist(rng));
        std::uniform_int_distribution<int> xDist(1, std::max(1, map.Width - rw - 2));
        std::uniform_int_distribution<int> yDist(1, std::max(1, map.Height - rh - 2));
        DungeonRoom room{xDist(rng), yDist(rng), rw, rh};

        bool overlaps = false;
        for (const auto& existing : map.Rooms) {
            if (room.X <= existing.X + existing.Width + 1 &&
                room.X + room.Width + 1 >= existing.X &&
                room.Y <= existing.Y + existing.Height + 1 &&
                room.Y + room.Height + 1 >= existing.Y) {
                overlaps = true;
                break;
            }
        }
        if (overlaps) continue;

        map.Rooms.push_back(room);
        for (int y = room.Y; y < room.Y + room.Height; ++y) {
            for (int x = room.X; x < room.X + room.Width; ++x) {
                map.Tiles[static_cast<std::size_t>(y * map.Width + x)] = 1;
            }
        }
    }

    for (std::size_t i = 1; i < map.Rooms.size(); ++i) {
        const auto& a = map.Rooms[i - 1];
        const auto& b = map.Rooms[i];
        int cx = a.X + a.Width / 2;
        int cy = a.Y + a.Height / 2;
        const int tx = b.X + b.Width / 2;
        const int ty = b.Y + b.Height / 2;
        while (cx != tx) {
            auto& tile = map.Tiles[static_cast<std::size_t>(cy * map.Width + cx)];
            if (tile == 0) tile = 2;
            cx += (tx > cx) ? 1 : -1;
        }
        while (cy != ty) {
            auto& tile = map.Tiles[static_cast<std::size_t>(cy * map.Width + cx)];
            if (tile == 0) tile = 2;
            cy += (ty > cy) ? 1 : -1;
        }
    }

    if (!map.Rooms.empty()) {
        const auto& first = map.Rooms.front();
        map.Tiles[static_cast<std::size_t>((first.Y + first.Height / 2) * map.Width + (first.X + first.Width / 2))] = 3;
        const auto& last = map.Rooms.back();
        map.Tiles[static_cast<std::size_t>((last.Y + last.Height / 2) * map.Width + (last.X + last.Width / 2))] = 3;
    }

    return map;
}

} // namespace Orvex
