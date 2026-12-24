#include "Editor/Panels/SceneHierarchyPanel.h"

#include <imgui.h>
#include <algorithm>
#include <cctype>
#include <cstdint>
#include <string>
#include <vector>

namespace Orvex {

namespace {

struct FlatHierarchyRow {
    UUID Id;
    int Depth = 0;
    bool HasChildren = false;
    bool Expanded = true;
};

bool ContainsCaseInsensitive(const std::string& haystack, const std::string& needle) {
    if (needle.empty()) return true;
    auto it = std::search(
        haystack.begin(), haystack.end(),
        needle.begin(), needle.end(),
        [](char a, char b) {
            return std::tolower(static_cast<unsigned char>(a)) ==
                   std::tolower(static_cast<unsigned char>(b));
        });
    return it != haystack.end();
}

void CollectVisibleRows(
    const Scene& scene,
    UUID entityId,
    int depth,
    ImGuiStorage* storage,
    std::vector<FlatHierarchyRow>& outRows) {
    const EntityData* entity = scene.FindEntityData(entityId);
    if (!entity) return;

    const bool hasChildren = !entity->Children.empty();
    const ImGuiID stateId = static_cast<ImGuiID>(entityId.Value() ^ (entityId.Value() >> 32));
    const bool expanded = hasChildren ? (storage->GetInt(stateId, 1) != 0) : true;

    outRows.push_back(FlatHierarchyRow{entityId, depth, hasChildren, expanded});
    if (hasChildren && expanded) {
        for (UUID childId : entity->Children) {
            CollectVisibleRows(scene, childId, depth + 1, storage, outRows);
        }
    }
}

} // namespace

void SceneHierarchyPanel::Render(Scene& scene, UUID& selectedEntityId, bool readOnly) {
    ImGui::Begin("Scene Hierarchy");

    if (!readOnly && ImGui::Button("+ Entity")) {
        Entity created = scene.CreateEntity("New Entity");
        selectedEntityId = created.GetId();
    }
    ImGui::SameLine();
    if (!readOnly && ImGui::Button("+ Cube")) {
        Entity created = scene.CreateEntity("Cube");
        created.Data()->MeshRenderer = MeshRendererComponent{};
        selectedEntityId = created.GetId();
    }
    ImGui::SameLine();
    if (!readOnly && ImGui::Button("+ Point")) {
        Entity created = scene.CreateEntity("Point Light");
        created.Transform().Position = {0.0f, 3.0f, 0.0f};
        created.Data()->PointLight = PointLightComponent{};
        selectedEntityId = created.GetId();
    }
    ImGui::SameLine();
    if (!readOnly && ImGui::Button("+ Spot")) {
        Entity created = scene.CreateEntity("Spot Light");
        created.Transform().Position = {0.0f, 4.0f, 2.0f};
        created.Transform().RotationEulerDeg = {-45.0f, 0.0f, 0.0f};
        created.Data()->SpotLight = SpotLightComponent{};
        selectedEntityId = created.GetId();
    }
    ImGui::SameLine();
    if (!readOnly && ImGui::Button("+ Probe")) {
        Entity created = scene.CreateEntity("Light Probe");
        created.Transform().Position = {0.0f, 2.5f, 0.0f};
        created.Data()->LightProbe = LightProbeComponent{};
        selectedEntityId = created.GetId();
    }

    ImGuiStorage* storage = ImGui::GetStateStorage();
    static char filterBuf[128] = "";
    ImGui::SetNextItemWidth(-1.0f);
    ImGui::InputTextWithHint("##HierarchyFilter", "Filter entities...", filterBuf, sizeof(filterBuf));
    const std::string filterStr(filterBuf);

    ImGui::Separator();

    std::vector<FlatHierarchyRow> rows;
    rows.reserve(scene.GetAllEntities().size());
    if (!filterStr.empty()) {
        for (const auto& [id, data] : scene.GetAllEntities()) {
            if (ContainsCaseInsensitive(data.Name, filterStr)) {
                rows.push_back(FlatHierarchyRow{id, 0, false, false});
            }
        }
    } else {
        const auto rootsCopy = scene.GetRootEntities();
        for (UUID rootId : rootsCopy) {
            CollectVisibleRows(scene, rootId, 0, storage, rows);
        }
    }

    // Virtualized tree list using ImGuiListClipper for hundreds of entities at steady 60+ FPS
    ImGui::BeginChild("##HierarchyTreeScroll", ImVec2(0.0f, -24.0f), false);
    ImGuiListClipper clipper;
    clipper.Begin(static_cast<int>(rows.size()));
    UUID pendingDelete{0};
    while (clipper.Step()) {
        for (int i = clipper.DisplayStart; i < clipper.DisplayEnd; ++i) {
            const FlatHierarchyRow& row = rows[static_cast<size_t>(i)];
            const EntityData* entity = scene.FindEntityData(row.Id);
            if (!entity) continue;

            ImGui::PushID(static_cast<int>(row.Id.Value()));
            if (row.Depth > 0) ImGui::Indent(static_cast<float>(row.Depth) * 14.0f);

            if (row.HasChildren) {
                const ImGuiID stateId = static_cast<ImGuiID>(row.Id.Value() ^ (row.Id.Value() >> 32));
                if (ImGui::SmallButton(row.Expanded ? "v" : ">")) {
                    storage->SetInt(stateId, row.Expanded ? 0 : 1);
                }
                ImGui::SameLine();
            } else {
                ImGui::Dummy(ImVec2(14.0f, 0.0f));
                ImGui::SameLine();
            }

            const bool isSelected = (selectedEntityId == row.Id);
            const std::string label = entity->Active ? entity->Name : (entity->Name + " (Inactive)");
            if (ImGui::Selectable(label.c_str(), isSelected, ImGuiSelectableFlags_SpanAvailWidth)) {
                selectedEntityId = row.Id;
            }

            if (!readOnly && ImGui::BeginDragDropSource()) {
                const uint64_t rawId = row.Id.Value();
                ImGui::SetDragDropPayload("ORVEX_ENTITY_UUID", &rawId, sizeof(rawId));
                ImGui::Text("%s", entity->Name.c_str());
                ImGui::EndDragDropSource();
            }

            if (!readOnly && ImGui::BeginDragDropTarget()) {
                if (const ImGuiPayload* payload = ImGui::AcceptDragDropPayload("ORVEX_ENTITY_UUID")) {
                    const uint64_t rawId = *static_cast<const uint64_t*>(payload->Data);
                    scene.SetParent(UUID{rawId}, row.Id);
                }
                ImGui::EndDragDropTarget();
            }

            if (!readOnly && ImGui::BeginPopupContextItem()) {
                if (ImGui::MenuItem("Create Child Entity")) {
                    Entity child = scene.CreateEntity("Child Entity", row.Id);
                    selectedEntityId = child.GetId();
                }
                if (entity->ParentId.IsValid() && ImGui::MenuItem("Unparent to Root")) {
                    scene.SetParent(row.Id, UUID{0});
                }
                if (ImGui::BeginMenu("Reparent To...")) {
                    for (const auto& [candidateId, candidateData] : scene.GetAllEntities()) {
                        if (candidateId == row.Id || scene.IsDescendantOf(candidateId, row.Id)) continue;
                        if (ImGui::MenuItem(candidateData.Name.c_str())) {
                            scene.SetParent(row.Id, candidateId);
                        }
                    }
                    ImGui::EndMenu();
                }
                ImGui::Separator();
                if (ImGui::MenuItem("Duplicate")) {
                    Entity dup = scene.DuplicateEntity(row.Id);
                    selectedEntityId = dup.GetId();
                }
                if (ImGui::MenuItem("Delete")) {
                    pendingDelete = row.Id;
                }
                ImGui::EndPopup();
            }

            if (row.Depth > 0) ImGui::Unindent(static_cast<float>(row.Depth) * 14.0f);
            ImGui::PopID();
        }
    }
    if (pendingDelete.IsValid()) {
        if (selectedEntityId == pendingDelete) selectedEntityId = UUID{0};
        scene.DestroyEntity(pendingDelete);
    }

    // Drop target on empty hierarchy area to unparent to root
    const ImVec2 avail = ImGui::GetContentRegionAvail();
    if (avail.y > 16.0f) {
        ImGui::InvisibleButton("##HierarchyDropRoot", ImVec2(-1.0f, avail.y));
        if (!readOnly && ImGui::BeginDragDropTarget()) {
            if (const ImGuiPayload* payload = ImGui::AcceptDragDropPayload("ORVEX_ENTITY_UUID")) {
                const uint64_t rawId = *static_cast<const uint64_t*>(payload->Data);
                scene.SetParent(UUID{rawId}, UUID{0});
            }
            ImGui::EndDragDropTarget();
        }
        if (ImGui::IsItemClicked(ImGuiMouseButton_Left)) {
            selectedEntityId = UUID{0};
        }
    }

    if (!readOnly && ImGui::BeginPopupContextWindow("HierarchyContext", ImGuiPopupFlags_MouseButtonRight | ImGuiPopupFlags_NoOpenOverItems)) {
        if (ImGui::MenuItem("Create Empty Entity")) {
            selectedEntityId = scene.CreateEntity("Empty Entity").GetId();
        }
        if (ImGui::MenuItem("Create Cube")) {
            Entity e = scene.CreateEntity("Cube");
            e.Data()->MeshRenderer = MeshRendererComponent{};
            selectedEntityId = e.GetId();
        }
        if (ImGui::MenuItem("Create Sphere")) {
            Entity e = scene.CreateEntity("Sphere");
            MeshRendererComponent mr;
            mr.MeshType = PrimitiveMeshType::Sphere;
            e.Data()->MeshRenderer = mr;
            selectedEntityId = e.GetId();
        }
        if (ImGui::MenuItem("Create Point Light")) {
            Entity e = scene.CreateEntity("Point Light");
            e.Transform().Position = {0.0f, 3.0f, 0.0f};
            e.Data()->PointLight = PointLightComponent{};
            selectedEntityId = e.GetId();
        }
        if (ImGui::MenuItem("Create Spot Light")) {
            Entity e = scene.CreateEntity("Spot Light");
            e.Transform().Position = {0.0f, 4.0f, 2.0f};
            e.Transform().RotationEulerDeg = {-45.0f, 0.0f, 0.0f};
            e.Data()->SpotLight = SpotLightComponent{};
            selectedEntityId = e.GetId();
        }
        if (ImGui::MenuItem("Create Light Probe")) {
            Entity e = scene.CreateEntity("Light Probe");
            e.Transform().Position = {0.0f, 2.5f, 0.0f};
            e.Data()->LightProbe = LightProbeComponent{};
            selectedEntityId = e.GetId();
        }
        if (ImGui::MenuItem("Create Camera")) {
            Entity e = scene.CreateEntity("Camera");
            e.Data()->Camera = CameraComponent{};
            selectedEntityId = e.GetId();
        }
        ImGui::EndPopup();
    }

    ImGui::EndChild();
    ImGui::End();
}

void SceneHierarchyPanel::DrawEntityNode(Scene&, UUID, UUID&, bool) {
    // Legacy recursive helper kept for header ABI compatibility; Render() uses virtualized FlatHierarchyRow list.
}

} // namespace Orvex
