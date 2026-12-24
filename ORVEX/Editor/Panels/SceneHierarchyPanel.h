#pragma once

#include "Engine/Core/UUID.h"
#include "Engine/Scene/Scene.h"

namespace Orvex {

class SceneHierarchyPanel {
public:
    void Render(Scene& scene, UUID& selectedEntityId, bool readOnly);

private:
    void DrawEntityNode(Scene& scene, UUID entityId, UUID& selectedEntityId, bool readOnly);
};

} // namespace Orvex
