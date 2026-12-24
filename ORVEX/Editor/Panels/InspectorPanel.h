#pragma once

#include "Engine/Core/UUID.h"
#include "Engine/Scene/Scene.h"

namespace Orvex {

class InspectorPanel {
public:
    void Render(Scene& scene, UUID selectedEntityId, bool readOnly);
};

} // namespace Orvex
