#include "Engine/Renderer/Material.h"

namespace Orvex {

void Material::ApplyUniforms() const {
    if (!SurfaceShader) return;
    SurfaceShader->SetVec4("u_AlbedoColor", AlbedoColor);
    SurfaceShader->SetFloat("u_Metallic", Metallic);
    SurfaceShader->SetFloat("u_Roughness", Roughness);
    SurfaceShader->SetVec3("u_EmissiveColor", EmissiveColor);
    SurfaceShader->SetFloat("u_EmissiveStrength", EmissiveStrength);
    if (AlbedoTexture) {
        AlbedoTexture->Bind(0);
        SurfaceShader->SetInt("u_AlbedoMap", 0);
    }
}

} // namespace Orvex
