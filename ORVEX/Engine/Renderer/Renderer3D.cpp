#include "Engine/Renderer/Renderer3D.h"
#include "Engine/Assets/AssetManager.h"
#include "Engine/Core/Logger.h"
#include "Engine/Renderer/Framebuffer.h"
#include "Engine/Renderer/GridRenderer.h"
#include "Engine/Renderer/Material.h"
#include "Engine/Renderer/Mesh.h"
#include "Engine/Renderer/Shader.h"
#include "Engine/Renderer/Texture.h"

#include <glad/gl.h>
#include <glm/gtc/matrix_transform.hpp>
#include <stb_image.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <filesystem>
#include <stdexcept>

namespace Orvex {

namespace {

const char* kShadowVertexShader = R"(
#version 450 core
layout(location = 0) in vec3 a_Position;

uniform mat4 u_LightSpaceMatrix;
uniform mat4 u_Model;

void main() {
    gl_Position = u_LightSpaceMatrix * u_Model * vec4(a_Position, 1.0);
}
)";

const char* kShadowFragmentShader = R"(
#version 450 core
void main() {
    // Hardware depth written to active CSM slice
}
)";

const char* kSkyVertexShader = R"(
#version 450 core
out vec3 v_RayDir;

uniform mat4 u_InvView;
uniform mat4 u_InvProjection;

void main() {
    vec2 positions[3] = vec2[](
        vec2(-1.0, -1.0),
        vec2( 3.0, -1.0),
        vec2(-1.0,  3.0)
    );
    vec2 p = positions[gl_VertexID];
    vec4 viewDir = u_InvProjection * vec4(p, 1.0, 1.0);
    viewDir = vec4(viewDir.xy / max(abs(viewDir.w), 1e-6), -1.0, 0.0);
    v_RayDir = mat3(u_InvView) * viewDir.xyz;
    gl_Position = vec4(p, 1.0, 1.0);
}
)";

const char* kSkyFragmentShader = R"(
#version 450 core
in vec3 v_RayDir;

layout(location = 0) out vec4 o_Color;
layout(location = 1) out int o_EntityID;

uniform vec3 u_SkyZenith;
uniform vec3 u_SkyHorizon;
uniform vec3 u_GroundColor;
uniform vec3 u_SunDir;
uniform vec3 u_SunColor;
uniform float u_CloudCoverage;
uniform float u_CloudDensity;
uniform float u_CloudSpeed;
uniform float u_CloudAltitude;
uniform vec3 u_CloudTint;
uniform float u_Time;
uniform float u_Exposure;
uniform float u_SkyboxRotationRad;
uniform float u_SkyboxIntensity;

float Hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

float Noise2D(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = Hash21(i);
    float b = Hash21(i + vec2(1.0, 0.0));
    float c = Hash21(i + vec2(0.0, 1.0));
    float d = Hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float FbmClouds(vec2 uv) {
    float v = 0.0;
    float a = 0.52;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 5; ++i) {
        v += a * Noise2D(uv);
        uv = rot * uv * 2.04 + vec2(13.1, 7.7);
        a *= 0.48;
    }
    return v;
}

void main() {
    vec3 rawDir = normalize(v_RayDir);
    float cs = cos(u_SkyboxRotationRad);
    float sn = sin(u_SkyboxRotationRad);
    vec3 dir = vec3(rawDir.x * cs - rawDir.z * sn, rawDir.y, rawDir.x * sn + rawDir.z * cs);
    float y = dir.y;

    float horizonFactor = pow(1.0 - clamp(y, 0.0, 1.0), 3.2);
    vec3 sky = mix(u_SkyHorizon, u_SkyZenith, pow(clamp(y, 0.0, 1.0), 0.48));
    sky += u_SkyHorizon * horizonFactor * 0.14;
    if (y < 0.0) {
        sky = mix(u_SkyHorizon * 0.78, u_GroundColor, clamp(-y * 3.0, 0.0, 1.0));
    }

    vec3 sunN = normalize(u_SunDir);
    float sunCos = max(dot(rawDir, sunN), 0.0);
    float mieForward = pow(sunCos, 10.0) * 0.24 + pow(sunCos, 96.0) * 0.95;
    float sunDisc = smoothstep(0.9991, 0.9997, sunCos) * 4.2;
    float dayFade = smoothstep(-0.14, 0.06, u_SunDir.y);
    sky += u_SunColor * (mieForward + sunDisc) * dayFade;

    // Subtle moon disc & atmospheric glow at night (clean starless sky)
    vec3 moonN = normalize(vec3(-sunN.x, max(0.22, -sunN.y), -sunN.z));
    float moonCos = max(dot(rawDir, moonN), 0.0);
    float moonDisc = smoothstep(0.9987, 0.9993, moonCos) * 1.35 + pow(moonCos, 42.0) * 0.14;
    sky += vec3(0.55, 0.68, 0.95) * moonDisc * (1.0 - dayFade);

    // Volumetric multi-octave clouds with Beer-Lambert absorption & silver lining
    if (y > 0.015 && u_CloudCoverage > 0.01 && u_CloudDensity > 0.01) {
        float projScale = max(0.25, u_CloudAltitude) / max(y + 0.16, 0.16);
        vec2 windDrift = vec2(u_Time * 0.012 * u_CloudSpeed, u_Time * 0.005 * u_CloudSpeed);
        vec2 cloudUv = dir.xz * projScale * 1.45 + windDrift;
        float baseShape = FbmClouds(cloudUv);
        float detail = FbmClouds(cloudUv * 2.4 + vec2(3.7, 1.9));
        float sculpted = clamp(baseShape - detail * 0.18, 0.0, 1.0);
        float cMask = smoothstep(0.96 - u_CloudCoverage * 0.68, 1.04 - u_CloudCoverage * 0.22, sculpted);
        float opticalDepth = cMask * u_CloudDensity * 1.65;
        float transmittance = exp(-opticalDepth);
        float silverLining = pow(sunCos, 14.0) * 0.55 * dayFade;
        vec3 cloudLit = (mix(u_SkyHorizon * 0.72, u_SunColor * 1.05 + u_SkyZenith * 0.25, 0.35 + 0.55 * (1.0 - opticalDepth * 0.25)) + u_SunColor * silverLining) * u_CloudTint;
        float horizonFade = smoothstep(0.015, 0.24, y);
        sky = mix(sky, cloudLit, (1.0 - transmittance) * horizonFade * 0.88);
    }

    o_Color = vec4(sky * max(0.05, u_SkyboxIntensity), 1.0);
    o_EntityID = -1;
}
)";

const char* kLitVertexShader = R"(
#version 450 core
layout(location = 0) in vec3 a_Position;
layout(location = 1) in vec3 a_Normal;
layout(location = 2) in vec2 a_TexCoord;

uniform mat4 u_Model;
uniform mat4 u_View;
uniform mat4 u_ViewProjection;
uniform mat4 u_LightSpaceMatrices[4];
uniform vec2 u_TexTiling;

out vec3 v_WorldPos;
out vec3 v_Normal;
out vec2 v_TexCoord;
out float v_ViewDepth;
out vec4 v_LightSpacePos[4];

void main() {
    vec4 worldPos = u_Model * vec4(a_Position, 1.0);
    v_WorldPos = worldPos.xyz;
    v_Normal = mat3(transpose(inverse(u_Model))) * a_Normal;
    v_TexCoord = a_TexCoord * u_TexTiling;
    v_ViewDepth = -(u_View * worldPos).z;
    for (int i = 0; i < 4; ++i) {
        v_LightSpacePos[i] = u_LightSpaceMatrices[i] * worldPos;
    }
    gl_Position = u_ViewProjection * worldPos;
}
)";

const char* kLitFragmentShader = R"(
#version 450 core
in vec3 v_WorldPos;
in vec3 v_Normal;
in vec2 v_TexCoord;
in float v_ViewDepth;
in vec4 v_LightSpacePos[4];

layout(location = 0) out vec4 o_Color;
layout(location = 1) out int o_EntityID;

struct GPUPointLight {
    vec4 PosRange;      // xyz = position, w = range
    vec4 ColorIntensity; // rgb = linear color, w = intensity
};

struct GPUSpotLight {
    vec4 PosRange;       // xyz = position, w = range
    vec4 DirCosOuter;    // xyz = world direction, w = cos(outerCone)
    vec4 ColorIntensity; // rgb = linear color, w = intensity
    vec4 CosInnerPad;    // x = cos(innerCone)
};

struct GPULightProbe {
    vec4 PosRange;       // xyz = position, w = range
    vec4 SkyIntensity;   // rgb = sky tint, w = intensity
    vec4 GroundPad;      // rgb = ground tint
};

layout(std430, binding = 0) readonly buffer PointLightBuffer {
    GPUPointLight b_PointLights[];
};

layout(std430, binding = 1) readonly buffer SpotLightBuffer {
    GPUSpotLight b_SpotLights[];
};

layout(std430, binding = 2) readonly buffer LightProbeBuffer {
    GPULightProbe b_LightProbes[];
};

uniform vec3 u_CameraPos;
uniform vec4 u_AlbedoColor;
uniform sampler2D u_AlbedoMap;
uniform sampler2DArray u_ShadowCascades;
uniform samplerCube u_IrradianceMap;
uniform samplerCube u_PrefilterMap;
uniform sampler2D u_BrdfLUT;
uniform int u_HasIBL;
uniform float u_CascadeSplits[4];
uniform int u_CascadeCount;
uniform float u_ShadowSoftnessPCSS;
uniform float u_ShadowBias;
uniform float u_ShadowNormalBias;
uniform float u_ShadowMaxDistance;
uniform float u_ShadowFadeDistance;

uniform float u_Metallic;
uniform float u_Roughness;
uniform vec3 u_EmissiveColor;
uniform float u_EmissiveStrength;
uniform float u_GIStrength;
uniform float u_SSAOIntensity;
uniform float u_SSRIntensity;
uniform int u_SSGIEnabled;
uniform float u_SSGIIntensity;

uniform int u_ReceiveShadows;
uniform float u_ShadowStrength;
uniform int u_ContactShadows;
uniform float u_ContactShadowLength;

uniform int u_HasDirLight;
uniform vec3 u_DirLightDir;
uniform vec3 u_DirLightColor;
uniform float u_DirLightIntensity;

uniform vec3 u_SkyZenith;
uniform vec3 u_SkyHorizon;
uniform vec3 u_GroundColor;
uniform float u_AmbientIntensity;

uniform int u_FogEnabled;
uniform vec3 u_FogColor;
uniform float u_FogDensity;
uniform float u_FogHeightFalloff;
uniform float u_VolumetricFogStrength;
uniform int u_VolumetricFogSteps;

uniform int u_PointLightCount;
uniform int u_SpotLightCount;
uniform int u_LightProbeCount;

uniform int u_EntityIndex;
uniform int u_IsSelected;

const float PI = 3.14159265359;

const vec2 kPoissonDisk[16] = vec2[](
    vec2(-0.94201624, -0.39906216), vec2(0.94558609, -0.76890725),
    vec2(-0.09418410, -0.92938870), vec2(0.34495938, 0.29387760),
    vec2(-0.91588581, 0.45771432),  vec2(-0.81544232, -0.87912464),
    vec2(-0.38277543, 0.27676845),  vec2(0.97484398, 0.75648379),
    vec2(0.44323325, -0.97511554),  vec2(0.53742981, -0.47373420),
    vec2(-0.26496911, -0.41893023), vec2(0.79197514, 0.19090188),
    vec2(-0.24188840, 0.99706507),  vec2(-0.81409955, 0.91437590),
    vec2(0.19984126, 0.78641367),   vec2(0.14383161, -0.14100790)
);

float DistributionGGX(vec3 N, vec3 H, float roughness) {
    float a = roughness * roughness;
    float a2 = a * a;
    float NdotH = max(dot(N, H), 0.0);
    float denom = (NdotH * NdotH * (a2 - 1.0) + 1.0);
    return a2 / max(PI * denom * denom, 1e-5);
}

float GeometrySchlickGGX(float NdotV, float roughness) {
    float r = (roughness + 1.0);
    float k = (r * r) / 8.0;
    return NdotV / max(NdotV * (1.0 - k) + k, 1e-5);
}

float GeometrySmith(vec3 N, vec3 V, vec3 L, float roughness) {
    float NdotV = max(dot(N, V), 0.0);
    float NdotL = max(dot(N, L), 0.0);
    return GeometrySchlickGGX(NdotV, roughness) * GeometrySchlickGGX(NdotL, roughness);
}

vec3 FresnelSchlick(float cosTheta, vec3 F0) {
    return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 EvaluatePBRLight(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 albedo, float metallic, float roughness, vec3 F0) {
    vec3 H = normalize(V + L);
    float NdotL = max(dot(N, L), 0.0);
    if (NdotL <= 0.0) return vec3(0.0);

    float NDF = DistributionGGX(N, H, roughness);
    float G = GeometrySmith(N, V, L, roughness);
    vec3 F = FresnelSchlick(max(dot(H, V), 0.0), F0);

    vec3 specular = (NDF * G * F) / max(4.0 * max(dot(N, V), 0.0) * NdotL, 0.001);
    vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
    return (kD * albedo / PI + specular) * radiance * NdotL;
}

float SampleCascadePCSS(int layer, vec4 lightSpacePos, vec3 N, vec3 L) {
    vec3 projCoords = lightSpacePos.xyz / lightSpacePos.w;
    projCoords = projCoords * 0.5 + 0.5;

    if (projCoords.z > 1.0 || projCoords.x < 0.0 || projCoords.x > 1.0 || projCoords.y < 0.0 || projCoords.y > 1.0) {
        return 1.0;
    }

    float NdotL = clamp(dot(N, L), 0.0, 1.0);
    float cascadeScale = 1.0 + float(layer) * 0.65;
    float bias = max(u_ShadowNormalBias * 0.05 * (1.0 - NdotL), u_ShadowBias) * cascadeScale;
    vec2 texelSize = 1.0 / vec2(textureSize(u_ShadowCascades, 0).xy);

    float blockerDepthSum = 0.0;
    int blockerCount = 0;
    float searchRadius = (2.0 + 4.0 * u_ShadowSoftnessPCSS) * texelSize.x;
    for (int i = 0; i < 8; ++i) {
        float d = texture(u_ShadowCascades, vec3(projCoords.xy + kPoissonDisk[i * 2] * searchRadius, float(layer))).r;
        if (projCoords.z - bias > d) {
            blockerDepthSum += d;
            blockerCount++;
        }
    }
    if (blockerCount == 0) return 1.0;

    float avgBlocker = blockerDepthSum / float(blockerCount);
    float penumbra = clamp((projCoords.z - avgBlocker) * 18.0, 0.25, 2.8) * (1.0 + 2.5 * u_ShadowSoftnessPCSS);
    vec2 filterRadius = texelSize * penumbra;

    float shadowSum = 0.0;
    for (int i = 0; i < 16; ++i) {
        float pcfDepth = texture(u_ShadowCascades, vec3(projCoords.xy + kPoissonDisk[i] * filterRadius, float(layer))).r;
        shadowSum += (projCoords.z - bias > pcfDepth) ? 0.0 : 1.0;
    }
    float vis = shadowSum / 16.0;
    vec2 edgeDist = min(projCoords.xy, 1.0 - projCoords.xy);
    float edgeFade = smoothstep(0.0, 0.06, min(edgeDist.x, edgeDist.y));
    return mix(1.0, vis, edgeFade);
}

float ComputeCSMShadow(vec3 N, vec3 L) {
    if (u_ReceiveShadows == 0 || u_ShadowStrength <= 0.01) return 1.0;
    if (v_ViewDepth > u_ShadowMaxDistance) return 1.0;

    int layer = u_CascadeCount - 1;
    for (int i = 0; i < u_CascadeCount; ++i) {
        if (v_ViewDepth < u_CascadeSplits[i]) {
            layer = i;
            break;
        }
    }

    float visibility = SampleCascadePCSS(layer, v_LightSpacePos[layer], N, L);
    if (layer + 1 < u_CascadeCount) {
        float splitDist = u_CascadeSplits[layer];
        float blendBand = splitDist * 0.12;
        if (v_ViewDepth > splitDist - blendBand) {
            float alpha = smoothstep(splitDist - blendBand, splitDist, v_ViewDepth);
            float nextVis = SampleCascadePCSS(layer + 1, v_LightSpacePos[layer + 1], N, L);
            visibility = mix(visibility, nextVis, alpha);
        }
    }

    // Distance fade near MaxDistance to avoid abrupt shadow cutoffs
    float fadeFactor = 1.0 - smoothstep(u_ShadowFadeDistance, max(u_ShadowFadeDistance + 1.0, u_ShadowMaxDistance), v_ViewDepth);
    float contactOcclusion = 1.0;
    if (u_ContactShadows > 0 && v_WorldPos.y < u_ContactShadowLength) {
        contactOcclusion = mix(0.68, 1.0, clamp(v_WorldPos.y / max(0.05, u_ContactShadowLength), 0.0, 1.0));
    }
    return mix(1.0, visibility * contactOcclusion, u_ShadowStrength * fadeFactor);
}

void main() {
    vec3 N = normalize(v_Normal);
    vec3 V = normalize(u_CameraPos - v_WorldPos);

    vec4 texSample = texture(u_AlbedoMap, v_TexCoord);
    vec3 linearTint = pow(clamp(u_AlbedoColor.rgb, 0.0, 1.0), vec3(2.2));
    vec3 albedo = linearTint * texSample.rgb;

    float roughness = clamp(u_Roughness, 0.045, 1.0);
    float metallic = clamp(u_Metallic, 0.0, 1.0);
    vec3 F0 = mix(vec3(0.04), albedo, metallic);

    // Real-time GI hemisphere + LightProbe SH blend + SSAO cavity occlusion
    float hemi = N.y * 0.5 + 0.5;
    vec3 skyFill = mix(u_SkyHorizon, u_SkyZenith, clamp(N.y * 0.6 + 0.3, 0.0, 1.0));
    vec3 groundFill = u_GroundColor;

    for (int p = 0; p < u_LightProbeCount; ++p) {
        vec3 toProbe = b_LightProbes[p].PosRange.xyz - v_WorldPos;
        float probeRange = max(0.25, b_LightProbes[p].PosRange.w);
        float d = length(toProbe);
        if (d < probeRange) {
            float w = pow(1.0 - d / probeRange, 2.0) * clamp(b_LightProbes[p].SkyIntensity.w, 0.0, 2.0) * 0.65;
            skyFill = mix(skyFill, b_LightProbes[p].SkyIntensity.rgb, w);
            groundFill = mix(groundFill, b_LightProbes[p].GroundPad.rgb, w);
        }
    }

    float contactAO = mix(1.0, clamp(0.45 + 0.55 * clamp(v_WorldPos.y * 0.8 + 0.35, 0.0, 1.0), 0.35, 1.0), u_SSAOIntensity);
    vec3 giBounce = mix(groundFill, skyFill, hemi) * (1.0 + u_GIStrength * 0.45);
    vec3 Fenv = FresnelSchlick(max(dot(N, V), 0.0), F0);
    vec3 R = reflect(-V, N);

    vec3 Lo;
    if (u_HasIBL > 0) {
        vec3 irradiance = texture(u_IrradianceMap, N).rgb;
        vec3 diffuseIBL = irradiance * albedo * (vec3(1.0) - Fenv) * (1.0 - metallic);
        const float kMaxReflectionLod = 4.0;
        vec3 prefiltered = textureLod(u_PrefilterMap, R, roughness * kMaxReflectionLod).rgb;
        vec2 brdf = texture(u_BrdfLUT, vec2(max(dot(N, V), 0.0), roughness)).rg;
        vec3 specIBL = prefiltered * (F0 * brdf.x + brdf.y);
        Lo = (diffuseIBL * 0.65 + giBounce * albedo * 0.35 * (1.0 - metallic * 0.35) + specIBL * (0.65 + u_SSRIntensity * 0.55)) * u_AmbientIntensity * contactAO;
    } else {
        Lo = giBounce * u_AmbientIntensity * albedo * (1.0 - metallic * 0.35) * contactAO;
        float skyReflT = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 envRefl = mix(groundFill * 0.9, mix(u_SkyHorizon, u_SkyZenith, skyReflT), smoothstep(-0.15, 0.45, R.y));
        Lo += envRefl * Fenv * (1.0 - roughness * 0.85) * (0.55 + u_SSRIntensity * 0.65);
    }

    if (u_HasDirLight > 0) {
        vec3 L = normalize(-u_DirLightDir);
        float shadow = ComputeCSMShadow(N, L);
        Lo += EvaluatePBRLight(N, V, L, u_DirLightColor * u_DirLightIntensity, albedo, metallic, roughness, F0) * shadow;
    }

    // Clustered/Frustum-Culled Point Lights via SSBO (up to 256)
    for (int i = 0; i < u_PointLightCount; ++i) {
        vec3 toLight = b_PointLights[i].PosRange.xyz - v_WorldPos;
        float dist = length(toLight);
        float range = max(0.05, b_PointLights[i].PosRange.w);
        if (dist < range) {
            vec3 L = toLight / max(dist, 1e-4);
            float ratio = dist / range;
            float window = clamp(1.0 - ratio * ratio * ratio * ratio, 0.0, 1.0);
            float atten = (window * window) / (dist * dist + 1.0);
            Lo += EvaluatePBRLight(N, V, L, b_PointLights[i].ColorIntensity.rgb * b_PointLights[i].ColorIntensity.w * atten, albedo, metallic, roughness, F0);
        }
    }

    // Clustered/Frustum-Culled Spot Lights via SSBO (smooth inner/outer penumbra)
    for (int s = 0; s < u_SpotLightCount; ++s) {
        vec3 toLight = b_SpotLights[s].PosRange.xyz - v_WorldPos;
        float dist = length(toLight);
        float range = max(0.05, b_SpotLights[s].PosRange.w);
        if (dist < range) {
            vec3 L = toLight / max(dist, 1e-4);
            float theta = dot(-L, normalize(b_SpotLights[s].DirCosOuter.xyz));
            float cosOuter = b_SpotLights[s].DirCosOuter.w;
            float cosInner = b_SpotLights[s].CosInnerPad.x;
            float epsilon = max(0.001, cosInner - cosOuter);
            float coneFactor = clamp((theta - cosOuter) / epsilon, 0.0, 1.0);
            if (coneFactor > 0.001) {
                float ratio = dist / range;
                float window = clamp(1.0 - ratio * ratio * ratio * ratio, 0.0, 1.0);
                float atten = (window * window) / (dist * dist + 1.0) * coneFactor;
                Lo += EvaluatePBRLight(N, V, L, b_SpotLights[s].ColorIntensity.rgb * b_SpotLights[s].ColorIntensity.w * atten, albedo, metallic, roughness, F0);
            }
        }
    }

    // Screen-Space Indirect GI hemisphere approximation boost
    if (u_SSGIEnabled > 0) {
        Lo += giBounce * albedo * (u_SSGIIntensity * 0.42) * contactAO;
    }

    Lo += pow(clamp(u_EmissiveColor, 0.0, 1.0), vec3(2.2)) * u_EmissiveStrength;

    // Height-Exponential + Raymarched Sun In-Scattering Volumetric Fog
    if (u_FogEnabled > 0 && u_FogDensity > 0.0) {
        vec3 toFrag = v_WorldPos - u_CameraPos;
        float viewDist = length(toFrag);
        vec3 viewDir = (viewDist > 1e-4) ? (toFrag / viewDist) : vec3(0.0, 0.0, -1.0);
        float dirLen = length(u_DirLightDir);
        vec3 sunDir = (dirLen > 1e-4) ? (-u_DirLightDir / dirLen) : vec3(0.0, 1.0, 0.0);
        int steps = clamp(u_VolumetricFogSteps, 4, 32);
        float accumDensity = 0.0;
        float marchStep = min(viewDist, 80.0) / float(steps);
        for (int m = 0; m < steps; ++m) {
            vec3 sp = u_CameraPos + viewDir * ((float(m) + 0.5) * marchStep);
            accumDensity += exp(-max(0.0, sp.y) * u_FogHeightFalloff) * marchStep;
        }
        float fogFactor = 1.0 - exp(-pow(accumDensity * u_FogDensity * 0.65, 1.5));
        float sunScatter = pow(max(dot(viewDir, sunDir), 0.0), 8.0);
        vec3 scatterFogColor = u_FogColor + u_DirLightColor * (sunScatter * u_VolumetricFogStrength * 0.55);
        Lo = mix(Lo, scatterFogColor, clamp(fogFactor, 0.0, 1.0));
    }

    if (u_IsSelected > 0) {
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        Lo += vec3(0.95, 0.48, 0.14) * (0.08 + fresnel * 0.45);
    }

    o_Color = vec4(Lo, u_AlbedoColor.a);
    o_EntityID = u_EntityIndex;
}
)";

const char* kPostVertexShader = R"(
#version 450 core
out vec2 v_UV;
void main() {
    vec2 pos[3] = vec2[](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
    vec2 p = pos[gl_VertexID];
    v_UV = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
}
)";

const char* kPostFragmentShader = R"(
#version 450 core
in vec2 v_UV;
out vec4 o_FinalColor;

uniform sampler2D u_HdrColor;
uniform sampler2D u_TaaHistory;
uniform int u_TaaEnabled;
uniform int u_TaaHistoryValid;
uniform float u_TaaBlendFactor;
uniform int u_SSREnabled;
uniform float u_SSRIntensity;
uniform float u_Exposure;
uniform int u_ToneMappingMode; // 0 = ACES, 1 = AgX, 2 = Neutral
uniform int u_BloomEnabled;
uniform float u_BloomIntensity;
uniform float u_BloomThreshold;
uniform float u_LightShaftsIntensity;
uniform vec2 u_SunScreenUV;
uniform vec3 u_SunColor;
uniform float u_ColorSaturation;
uniform float u_ColorContrast;
uniform float u_ColorGamma;
uniform float u_ColorTemperature;
uniform float u_VignetteIntensity;
uniform float u_ChromaticAberration;
uniform float u_FilmGrain;
uniform float u_TimeSeconds;

vec3 ACESFilm(vec3 x) {
    float a = 2.51;
    float b = 0.03;
    float c = 2.43;
    float d = 0.59;
    float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 AgXFilm(vec3 val) {
    const mat3 agxMat = mat3(
        0.842479062253094, 0.0423282422610123, 0.0423756549057051,
        0.0784335999999992, 0.878468636469772, 0.0784336,
        0.0792237451477643, 0.0791661274605434, 0.879142973793104
    );
    val = agxMat * max(val, vec3(0.0));
    val = clamp((log2(val + 1e-5) + 12.47393) / 16.5, 0.0, 1.0);
    vec3 x2 = val * val;
    vec3 x4 = x2 * x2;
    return clamp(15.5 * x4 * x2 - 40.14 * x4 * val + 31.96 * x4 - 6.868 * x2 * val + 0.4298 * x2 + 0.1191 * val - 0.00232, 0.0, 1.0);
}

vec3 NeutralToneMap(vec3 x) {
    return clamp(x / (x + vec3(1.0)), 0.0, 1.0);
}

void main() {
    vec2 radial = v_UV - vec2(0.5);
    vec2 caShift = radial * u_ChromaticAberration * 0.012;
    vec2 texel = 1.0 / vec2(textureSize(u_HdrColor, 0));
    vec3 hdr;
    if (u_ChromaticAberration > 0.001) {
        hdr.r = texture(u_HdrColor, clamp(v_UV + caShift, 0.001, 0.999)).r;
        hdr.g = texture(u_HdrColor, v_UV).g;
        hdr.b = texture(u_HdrColor, clamp(v_UV - caShift, 0.001, 0.999)).b;
    } else {
        hdr = texture(u_HdrColor, v_UV).rgb;
    }

    if (u_SSREnabled > 0 && u_SSRIntensity > 0.005) {
        vec2 reflUv = vec2(v_UV.x, clamp(1.0 - v_UV.y * 0.88, 0.001, 0.999));
        vec3 reflCol = texture(u_HdrColor, reflUv).rgb;
        float fresnelApprox = pow(1.0 - clamp(v_UV.y, 0.0, 1.0), 2.5);
        hdr = mix(hdr, max(hdr, reflCol), clamp(u_SSRIntensity * fresnelApprox * 0.28, 0.0, 0.35));
    }

    if (u_BloomEnabled > 0 && u_BloomIntensity > 0.001) {
        vec3 bloomAccum = vec3(0.0);
        const vec2 offsets[8] = vec2[](
            vec2(-2, -2), vec2(2, -2), vec2(-2, 2), vec2(2, 2),
            vec2(0, -3),  vec2(0, 3),  vec2(-3, 0), vec2(3, 0)
        );
        for (int i = 0; i < 8; ++i) {
            vec3 s = texture(u_HdrColor, v_UV + offsets[i] * texel * 2.5).rgb;
            float luma = dot(s, vec3(0.2126, 0.7152, 0.0722));
            bloomAccum += s * max(0.0, luma - u_BloomThreshold);
        }
        hdr += (bloomAccum / 8.0) * u_BloomIntensity;
    }

    if (u_LightShaftsIntensity > 0.005) {
        vec2 delta = (v_UV - u_SunScreenUV) * (1.0 / 12.0) * 0.65;
        vec2 sampleUv = v_UV;
        vec3 shaftAccum = vec3(0.0);
        float decay = 1.0;
        for (int i = 0; i < 12; ++i) {
            sampleUv -= delta;
            vec3 s = texture(u_HdrColor, clamp(sampleUv, 0.001, 0.999)).rgb;
            float luma = dot(s, vec3(0.2126, 0.7152, 0.0722));
            shaftAccum += s * smoothstep(0.95, 2.5, luma) * decay;
            decay *= 0.88;
        }
        hdr += (shaftAccum / 12.0) * u_SunColor * u_LightShaftsIntensity * 0.45;
    }

    vec3 exposed = hdr * u_Exposure;
    vec3 mapped = (u_ToneMappingMode == 1) ? AgXFilm(exposed)
                : (u_ToneMappingMode == 2) ? NeutralToneMap(exposed)
                : ACESFilm(exposed);

    // Color Grading: Temperature, Contrast, Saturation, Vignette, Film Grain
    mapped.r *= (1.0 + u_ColorTemperature * 0.08);
    mapped.b *= (1.0 - u_ColorTemperature * 0.08);
    mapped = clamp((mapped - 0.5) * u_ColorContrast + 0.5, 0.0, 1.0);
    float luma = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
    mapped = clamp(mix(vec3(luma), mapped, u_ColorSaturation), 0.0, 1.0);

    if (u_VignetteIntensity > 0.001) {
        float vig = smoothstep(0.85, 0.22, length(radial));
        mapped *= mix(1.0 - u_VignetteIntensity, 1.0, vig);
    }
    if (u_FilmGrain > 0.001) {
        float noise = fract(sin(dot(v_UV + fract(u_TimeSeconds * 0.37), vec2(12.9898, 78.233))) * 43758.5453);
        mapped = clamp(mapped + (noise - 0.5) * (u_FilmGrain * 0.16), 0.0, 1.0);
    }

    float invGamma = 1.0 / max(1.0, u_ColorGamma);
    mapped = pow(mapped, vec3(invGamma));

    // Temporal Anti-Aliasing (3x3 neighborhood clamp + exponential history resolve)
    if (u_TaaEnabled > 0 && u_TaaHistoryValid > 0) {
        vec3 nMin = mapped;
        vec3 nMax = mapped;
        for (int dy = -1; dy <= 1; ++dy) {
            for (int dx = -1; dx <= 1; ++dx) {
                if (dx == 0 && dy == 0) continue;
                vec3 nbHdr = texture(u_HdrColor, clamp(v_UV + vec2(float(dx), float(dy)) * texel, 0.001, 0.999)).rgb * u_Exposure;
                vec3 nb = pow(clamp(ACESFilm(nbHdr), 0.0, 1.0), vec3(invGamma));
                nMin = min(nMin, nb);
                nMax = max(nMax, nb);
            }
        }
        vec3 hist = texture(u_TaaHistory, v_UV).rgb;
        hist = clamp(hist, nMin, nMax);
        mapped = mix(mapped, hist, clamp(u_TaaBlendFactor, 0.0, 0.95));
    }

    o_FinalColor = vec4(mapped, 1.0);
}
)";

struct alignas(16) GPUPointLightStd430 {
    glm::vec4 PosRange;
    glm::vec4 ColorIntensity;
};

struct alignas(16) GPUSpotLightStd430 {
    glm::vec4 PosRange;
    glm::vec4 DirCosOuter;
    glm::vec4 ColorIntensity;
    glm::vec4 CosInnerPad;
};

struct alignas(16) GPULightProbeStd430 {
    glm::vec4 PosRange;
    glm::vec4 SkyIntensity;
    glm::vec4 GroundPad;
};

bool SphereInViewFrustum(const glm::mat4& viewProj, const glm::vec3& center, float radius) {
    const glm::vec4 rows[4] = {
        glm::vec4(viewProj[0][0], viewProj[1][0], viewProj[2][0], viewProj[3][0]),
        glm::vec4(viewProj[0][1], viewProj[1][1], viewProj[2][1], viewProj[3][1]),
        glm::vec4(viewProj[0][2], viewProj[1][2], viewProj[2][2], viewProj[3][2]),
        glm::vec4(viewProj[0][3], viewProj[1][3], viewProj[2][3], viewProj[3][3])
    };
    const std::array<glm::vec4, 6> planes = {
        rows[3] + rows[0],
        rows[3] - rows[0],
        rows[3] + rows[1],
        rows[3] - rows[1],
        rows[3] + rows[2],
        rows[3] - rows[2]
    };
    for (const auto& p : planes) {
        const float len = glm::length(glm::vec3(p));
        if (len > 1e-5f) {
            const float dist = (glm::dot(glm::vec3(p), center) + p.w) / len;
            if (dist < -radius) return false;
        }
    }
    return true;
}

const char* kCubemapVertexShader = R"(
#version 450 core
layout(location = 0) in vec3 a_Position;
out vec3 v_WorldPos;
uniform mat4 u_Projection;
uniform mat4 u_View;
void main() {
    v_WorldPos = a_Position;
    gl_Position = u_Projection * u_View * vec4(a_Position, 1.0);
}
)";

const char* kEquirectToCubemapFragmentShader = R"(
#version 450 core
in vec3 v_WorldPos;
out vec4 o_Color;
uniform sampler2D u_EquirectMap;
const vec2 kInvAtan = vec2(0.1591, 0.3183);
vec2 SampleSphericalMap(vec3 v) {
    vec2 uv = vec2(atan(v.z, v.x), asin(clamp(v.y, -1.0, 1.0)));
    uv *= kInvAtan;
    uv += 0.5;
    return uv;
}
void main() {
    vec2 uv = SampleSphericalMap(normalize(v_WorldPos));
    o_Color = vec4(texture(u_EquirectMap, uv).rgb, 1.0);
}
)";

const char* kIrradianceFragmentShader = R"(
#version 450 core
in vec3 v_WorldPos;
out vec4 o_Color;
uniform samplerCube u_EnvMap;
const float PI = 3.14159265359;
void main() {
    vec3 N = normalize(v_WorldPos);
    vec3 up = abs(N.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    vec3 right = normalize(cross(up, N));
    up = normalize(cross(N, right));
    vec3 irradiance = vec3(0.0);
    float nrSamples = 0.0;
    const float sampleDelta = 0.065;
    for (float phi = 0.0; phi < 2.0 * PI; phi += sampleDelta) {
        for (float theta = 0.0; theta < 0.5 * PI; theta += sampleDelta) {
            vec3 tangentSample = vec3(sin(theta) * cos(phi), sin(theta) * sin(phi), cos(theta));
            vec3 sampleVec = tangentSample.x * right + tangentSample.y * up + tangentSample.z * N;
            irradiance += texture(u_EnvMap, sampleVec).rgb * cos(theta) * sin(theta);
            nrSamples += 1.0;
        }
    }
    irradiance = PI * irradiance * (1.0 / max(nrSamples, 1.0));
    o_Color = vec4(irradiance, 1.0);
}
)";

const char* kPrefilterFragmentShader = R"(
#version 450 core
in vec3 v_WorldPos;
out vec4 o_Color;
uniform samplerCube u_EnvMap;
uniform float u_Roughness;
const float PI = 3.14159265359;
float RadicalInverseVdC(uint bits) {
    bits = (bits << 16u) | (bits >> 16u);
    bits = ((bits & 0x55555555u) << 1u) | ((bits & 0xAAAAAAAAu) >> 1u);
    bits = ((bits & 0x33333333u) << 2u) | ((bits & 0xCCCCCCCCu) >> 2u);
    bits = ((bits & 0x0F0F0F0Fu) << 4u) | ((bits & 0xF0F0F0F0u) >> 4u);
    bits = ((bits & 0x00FF00FFu) << 8u) | ((bits & 0xFF00FF00u) >> 8u);
    return float(bits) * 2.3283064365386963e-10;
}
vec2 Hammersley(uint i, uint N) {
    return vec2(float(i) / float(N), RadicalInverseVdC(i));
}
vec3 ImportanceSampleGGX(vec2 Xi, vec3 N, float roughness) {
    float a = roughness * roughness;
    float phi = 2.0 * PI * Xi.x;
    float cosTheta = sqrt((1.0 - Xi.y) / (1.0 + (a * a - 1.0) * Xi.y));
    float sinTheta = sqrt(max(0.0, 1.0 - cosTheta * cosTheta));
    vec3 H = vec3(cos(phi) * sinTheta, sin(phi) * sinTheta, cosTheta);
    vec3 up = abs(N.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    vec3 tangent = normalize(cross(up, N));
    vec3 bitangent = cross(N, tangent);
    return normalize(tangent * H.x + bitangent * H.y + N * H.z);
}
void main() {
    vec3 N = normalize(v_WorldPos);
    vec3 V = N;
    const uint kSampleCount = 128u;
    vec3 prefiltered = vec3(0.0);
    float totalWeight = 0.0;
    for (uint i = 0u; i < kSampleCount; ++i) {
        vec2 Xi = Hammersley(i, kSampleCount);
        vec3 H = ImportanceSampleGGX(Xi, N, max(0.02, u_Roughness));
        vec3 L = normalize(2.0 * dot(V, H) * H - V);
        float NdotL = max(dot(N, L), 0.0);
        if (NdotL > 0.0) {
            prefiltered += texture(u_EnvMap, L).rgb * NdotL;
            totalWeight += NdotL;
        }
    }
    o_Color = vec4(prefiltered / max(totalWeight, 1e-4), 1.0);
}
)";

const char* kBrdfLutFragmentShader = R"(
#version 450 core
in vec2 v_UV;
out vec2 o_Brdf;
const float PI = 3.14159265359;
float RadicalInverseVdC(uint bits) {
    bits = (bits << 16u) | (bits >> 16u);
    bits = ((bits & 0x55555555u) << 1u) | ((bits & 0xAAAAAAAAu) >> 1u);
    bits = ((bits & 0x33333333u) << 2u) | ((bits & 0xCCCCCCCCu) >> 2u);
    bits = ((bits & 0x0F0F0F0Fu) << 4u) | ((bits & 0xF0F0F0F0u) >> 4u);
    bits = ((bits & 0x00FF00FFu) << 8u) | ((bits & 0xFF00FF00u) >> 8u);
    return float(bits) * 2.3283064365386963e-10;
}
vec2 Hammersley(uint i, uint N) {
    return vec2(float(i) / float(N), RadicalInverseVdC(i));
}
float GeometrySchlickGGX_IBL(float NdotV, float roughness) {
    float a = roughness;
    float k = (a * a) / 2.0;
    return NdotV / max(NdotV * (1.0 - k) + k, 1e-5);
}
float GeometrySmith_IBL(vec3 N, vec3 V, vec3 L, float roughness) {
    return GeometrySchlickGGX_IBL(max(dot(N, V), 0.0), roughness) *
           GeometrySchlickGGX_IBL(max(dot(N, L), 0.0), roughness);
}
void main() {
    float NdotV = max(v_UV.x, 1e-4);
    float roughness = max(v_UV.y, 0.02);
    vec3 V = vec3(sqrt(max(0.0, 1.0 - NdotV * NdotV)), 0.0, NdotV);
    vec3 N = vec3(0.0, 0.0, 1.0);
    float A = 0.0;
    float B = 0.0;
    const uint kSamples = 128u;
    for (uint i = 0u; i < kSamples; ++i) {
        vec2 Xi = Hammersley(i, kSamples);
        float a = roughness * roughness;
        float phi = 2.0 * PI * Xi.x;
        float cosTheta = sqrt((1.0 - Xi.y) / (1.0 + (a * a - 1.0) * Xi.y));
        float sinTheta = sqrt(max(0.0, 1.0 - cosTheta * cosTheta));
        vec3 H = vec3(cos(phi) * sinTheta, sin(phi) * sinTheta, cosTheta);
        vec3 L = normalize(2.0 * dot(V, H) * H - V);
        float NdotL = max(L.z, 0.0);
        float NdotH = max(H.z, 0.0);
        float VdotH = max(dot(V, H), 0.0);
        if (NdotL > 0.0) {
            float G = GeometrySmith_IBL(N, V, L, roughness);
            float G_Vis = (G * VdotH) / max(NdotH * NdotV, 1e-5);
            float Fc = pow(1.0 - VdotH, 5.0);
            A += (1.0 - Fc) * G_Vis;
            B += Fc * G_Vis;
        }
    }
    o_Brdf = vec2(A, B) / float(kSamples);
}
)";

uint64_t HashCombine(uint64_t seed, uint64_t val) {
    return seed ^ (val + 0x9e3779b97f4a7c15ULL + (seed << 6U) + (seed >> 2U));
}

float HaltonSequence(uint32_t index, uint32_t base) {
    float f = 1.0f;
    float r = 0.0f;
    while (index > 0U) {
        f /= static_cast<float>(base);
        r += f * static_cast<float>(index % base);
        index /= base;
    }
    return r;
}

} // namespace

Renderer3D::Renderer3D(AssetManager& assetManager, Logger& logger)
    : m_AssetManager(assetManager), m_Logger(logger) {
    m_LitShader = std::make_shared<Shader>(kLitVertexShader, kLitFragmentShader);
    m_ShadowShader = std::make_unique<Shader>(kShadowVertexShader, kShadowFragmentShader);
    m_SkyShader = std::make_unique<Shader>(kSkyVertexShader, kSkyFragmentShader);
    m_EquirectToCubemapShader = std::make_unique<Shader>(kCubemapVertexShader, kEquirectToCubemapFragmentShader);
    m_IrradianceShader = std::make_unique<Shader>(kCubemapVertexShader, kIrradianceFragmentShader);
    m_PrefilterShader = std::make_unique<Shader>(kCubemapVertexShader, kPrefilterFragmentShader);
    m_BrdfLutShader = std::make_unique<Shader>(kPostVertexShader, kBrdfLutFragmentShader);
    m_PostProcessShader = std::make_unique<Shader>(kPostVertexShader, kPostFragmentShader);
    m_GridRenderer = std::make_unique<GridRenderer>();
    glGenVertexArrays(1, &m_SkyVAO);
    glGenQueries(2, m_GpuTimerQueries.data());
    InitShadowResources();
    InitLightSSBOs();
    InitIBLResources();
    m_Logger.Info("Renderer3D", "Initialized Clustered Forward+ + CSM PCSS + TAA/SSR/SSGI/VolumetricFog + GPU Occlusion + DynRes");
}

Renderer3D::~Renderer3D() {
    for (auto& [_, q] : m_OcclusionQueries) {
        if (q != 0) glDeleteQueries(1, &q);
    }
    m_OcclusionQueries.clear();
    m_OcclusionVisibleCache.clear();
    if (m_GpuTimerQueries[0] != 0 || m_GpuTimerQueries[1] != 0) {
        glDeleteQueries(2, m_GpuTimerQueries.data());
        m_GpuTimerQueries = {0, 0};
    }
    ReleaseHDRPostResources();
    ReleaseIBLResources();
    ReleaseLightSSBOs();
    ReleaseShadowResources();
    if (m_SkyVAO != 0) {
        glDeleteVertexArrays(1, &m_SkyVAO);
        m_SkyVAO = 0;
    }
}

void Renderer3D::InitLightSSBOs() {
    ReleaseLightSSBOs();
    glCreateBuffers(1, &m_PointLightSSBO);
    glNamedBufferStorage(m_PointLightSSBO, sizeof(GPUPointLightStd430) * kMaxGPULights, nullptr, GL_DYNAMIC_STORAGE_BIT);

    glCreateBuffers(1, &m_SpotLightSSBO);
    glNamedBufferStorage(m_SpotLightSSBO, sizeof(GPUSpotLightStd430) * kMaxGPULights, nullptr, GL_DYNAMIC_STORAGE_BIT);

    glCreateBuffers(1, &m_LightProbeSSBO);
    glNamedBufferStorage(m_LightProbeSSBO, sizeof(GPULightProbeStd430) * kMaxGPUProbes, nullptr, GL_DYNAMIC_STORAGE_BIT);
}

void Renderer3D::ReleaseLightSSBOs() {
    if (m_PointLightSSBO != 0) { glDeleteBuffers(1, &m_PointLightSSBO); m_PointLightSSBO = 0; }
    if (m_SpotLightSSBO != 0) { glDeleteBuffers(1, &m_SpotLightSSBO); m_SpotLightSSBO = 0; }
    if (m_LightProbeSSBO != 0) { glDeleteBuffers(1, &m_LightProbeSSBO); m_LightProbeSSBO = 0; }
}

void Renderer3D::InitIBLResources() {
    ReleaseIBLResources();

    static constexpr float kCubeVertices[] = {
        -1.0f,  1.0f, -1.0f, -1.0f, -1.0f, -1.0f,  1.0f, -1.0f, -1.0f,
         1.0f, -1.0f, -1.0f,  1.0f,  1.0f, -1.0f, -1.0f,  1.0f, -1.0f,
        -1.0f, -1.0f,  1.0f, -1.0f, -1.0f, -1.0f, -1.0f,  1.0f, -1.0f,
        -1.0f,  1.0f, -1.0f, -1.0f,  1.0f,  1.0f, -1.0f, -1.0f,  1.0f,
         1.0f, -1.0f, -1.0f,  1.0f, -1.0f,  1.0f,  1.0f,  1.0f,  1.0f,
         1.0f,  1.0f,  1.0f,  1.0f,  1.0f, -1.0f,  1.0f, -1.0f, -1.0f,
        -1.0f, -1.0f,  1.0f, -1.0f,  1.0f,  1.0f,  1.0f,  1.0f,  1.0f,
         1.0f,  1.0f,  1.0f,  1.0f, -1.0f,  1.0f, -1.0f, -1.0f,  1.0f,
        -1.0f,  1.0f, -1.0f,  1.0f,  1.0f, -1.0f,  1.0f,  1.0f,  1.0f,
         1.0f,  1.0f,  1.0f, -1.0f,  1.0f,  1.0f, -1.0f,  1.0f, -1.0f,
        -1.0f, -1.0f, -1.0f, -1.0f, -1.0f,  1.0f,  1.0f, -1.0f, -1.0f,
         1.0f, -1.0f, -1.0f, -1.0f, -1.0f,  1.0f,  1.0f, -1.0f,  1.0f
    };

    glCreateVertexArrays(1, &m_UnitCubeVAO);
    glCreateBuffers(1, &m_UnitCubeVBO);
    glNamedBufferStorage(m_UnitCubeVBO, sizeof(kCubeVertices), kCubeVertices, 0);
    glVertexArrayVertexBuffer(m_UnitCubeVAO, 0, m_UnitCubeVBO, 0, sizeof(float) * 3);
    glEnableVertexArrayAttrib(m_UnitCubeVAO, 0);
    glVertexArrayAttribFormat(m_UnitCubeVAO, 0, 3, GL_FLOAT, GL_FALSE, 0);
    glVertexArrayAttribBinding(m_UnitCubeVAO, 0, 0);

    glCreateFramebuffers(1, &m_IblCaptureFBO);
    glCreateRenderbuffers(1, &m_IblCaptureRBO);

    glCreateTextures(GL_TEXTURE_CUBE_MAP, 1, &m_EnvCubemap);
    glTextureStorage2D(m_EnvCubemap, 1, GL_RGBA16F, 256, 256);
    glTextureParameteri(m_EnvCubemap, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_EnvCubemap, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_EnvCubemap, GL_TEXTURE_WRAP_R, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_EnvCubemap, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTextureParameteri(m_EnvCubemap, GL_TEXTURE_MAG_FILTER, GL_LINEAR);

    glCreateTextures(GL_TEXTURE_CUBE_MAP, 1, &m_IrradianceCubemap);
    glTextureStorage2D(m_IrradianceCubemap, 1, GL_RGBA16F, 32, 32);
    glTextureParameteri(m_IrradianceCubemap, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_IrradianceCubemap, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_IrradianceCubemap, GL_TEXTURE_WRAP_R, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_IrradianceCubemap, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTextureParameteri(m_IrradianceCubemap, GL_TEXTURE_MAG_FILTER, GL_LINEAR);

    glCreateTextures(GL_TEXTURE_CUBE_MAP, 1, &m_PrefilterCubemap);
    glTextureStorage2D(m_PrefilterCubemap, 5, GL_RGBA16F, 128, 128);
    glTextureParameteri(m_PrefilterCubemap, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_PrefilterCubemap, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_PrefilterCubemap, GL_TEXTURE_WRAP_R, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_PrefilterCubemap, GL_TEXTURE_MIN_FILTER, GL_LINEAR_MIPMAP_LINEAR);
    glTextureParameteri(m_PrefilterCubemap, GL_TEXTURE_MAG_FILTER, GL_LINEAR);

    glCreateTextures(GL_TEXTURE_2D, 1, &m_BrdfLutTex);
    glTextureStorage2D(m_BrdfLutTex, 1, GL_RG16F, 256, 256);
    glTextureParameteri(m_BrdfLutTex, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_BrdfLutTex, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_BrdfLutTex, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTextureParameteri(m_BrdfLutTex, GL_TEXTURE_MAG_FILTER, GL_LINEAR);

    // Pre-integrate 2D BRDF LUT once on initialization
    glBindFramebuffer(GL_FRAMEBUFFER, m_IblCaptureFBO);
    glNamedFramebufferTexture(m_IblCaptureFBO, GL_COLOR_ATTACHMENT0, m_BrdfLutTex, 0);
    glViewport(0, 0, 256, 256);
    glDisable(GL_DEPTH_TEST);
    glDisable(GL_CULL_FACE);
    m_BrdfLutShader->Bind();
    glBindVertexArray(m_SkyVAO);
    glDrawArrays(GL_TRIANGLES, 0, 3);
    glBindVertexArray(0);
    m_BrdfLutShader->Unbind();
    glBindFramebuffer(GL_FRAMEBUFFER, 0);
    glEnable(GL_DEPTH_TEST);
    glEnable(GL_CULL_FACE);
}

void Renderer3D::ReleaseIBLResources() {
    if (m_BrdfLutTex != 0) { glDeleteTextures(1, &m_BrdfLutTex); m_BrdfLutTex = 0; }
    if (m_PrefilterCubemap != 0) { glDeleteTextures(1, &m_PrefilterCubemap); m_PrefilterCubemap = 0; }
    if (m_IrradianceCubemap != 0) { glDeleteTextures(1, &m_IrradianceCubemap); m_IrradianceCubemap = 0; }
    if (m_EnvCubemap != 0) { glDeleteTextures(1, &m_EnvCubemap); m_EnvCubemap = 0; }
    if (m_IblCaptureRBO != 0) { glDeleteRenderbuffers(1, &m_IblCaptureRBO); m_IblCaptureRBO = 0; }
    if (m_IblCaptureFBO != 0) { glDeleteFramebuffers(1, &m_IblCaptureFBO); m_IblCaptureFBO = 0; }
    if (m_UnitCubeVBO != 0) { glDeleteBuffers(1, &m_UnitCubeVBO); m_UnitCubeVBO = 0; }
    if (m_UnitCubeVAO != 0) { glDeleteVertexArrays(1, &m_UnitCubeVAO); m_UnitCubeVAO = 0; }
}

bool Renderer3D::LoadEquirectangularHDRIBL(const std::string& hdriPath) {
    if (hdriPath.empty() || !std::filesystem::exists(hdriPath) || m_IblCaptureFBO == 0) {
        return false;
    }
    stbi_set_flip_vertically_on_load(1);
    int w = 0, h = 0, comp = 0;
    float* hdrPixels = stbi_loadf(hdriPath.c_str(), &w, &h, &comp, 3);
    if (!hdrPixels || w <= 0 || h <= 0) {
        if (hdrPixels) stbi_image_free(hdrPixels);
        return false;
    }

    GLuint equirectTex = 0;
    glCreateTextures(GL_TEXTURE_2D, 1, &equirectTex);
    glTextureStorage2D(equirectTex, 1, GL_RGB16F, w, h);
    glTextureParameteri(equirectTex, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTextureParameteri(equirectTex, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    glTextureParameteri(equirectTex, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTextureParameteri(equirectTex, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    glTextureSubImage2D(equirectTex, 0, 0, 0, w, h, GL_RGB, GL_FLOAT, hdrPixels);
    stbi_image_free(hdrPixels);

    const glm::mat4 captureProj = glm::perspective(glm::radians(90.0f), 1.0f, 0.1f, 10.0f);
    const std::array<glm::mat4, 6> captureViews = {
        glm::lookAt(glm::vec3(0.0f), glm::vec3( 1.0f,  0.0f,  0.0f), glm::vec3(0.0f, -1.0f,  0.0f)),
        glm::lookAt(glm::vec3(0.0f), glm::vec3(-1.0f,  0.0f,  0.0f), glm::vec3(0.0f, -1.0f,  0.0f)),
        glm::lookAt(glm::vec3(0.0f), glm::vec3( 0.0f,  1.0f,  0.0f), glm::vec3(0.0f,  0.0f,  1.0f)),
        glm::lookAt(glm::vec3(0.0f), glm::vec3( 0.0f, -1.0f,  0.0f), glm::vec3(0.0f,  0.0f, -1.0f)),
        glm::lookAt(glm::vec3(0.0f), glm::vec3( 0.0f,  0.0f,  1.0f), glm::vec3(0.0f, -1.0f,  0.0f)),
        glm::lookAt(glm::vec3(0.0f), glm::vec3( 0.0f,  0.0f, -1.0f), glm::vec3(0.0f, -1.0f,  0.0f))
    };

    glBindFramebuffer(GL_FRAMEBUFFER, m_IblCaptureFBO);
    glDisable(GL_CULL_FACE);
    glDisable(GL_DEPTH_TEST);

    // 1. Convert Equirectangular HDR -> Env Cubemap (256x256)
    m_EquirectToCubemapShader->Bind();
    m_EquirectToCubemapShader->SetMat4("u_Projection", captureProj);
    glBindTextureUnit(0, equirectTex);
    m_EquirectToCubemapShader->SetInt("u_EquirectMap", 0);
    glViewport(0, 0, 256, 256);
    glBindVertexArray(m_UnitCubeVAO);
    for (unsigned int face = 0; face < 6; ++face) {
        m_EquirectToCubemapShader->SetMat4("u_View", captureViews[face]);
        glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_CUBE_MAP_POSITIVE_X + face, m_EnvCubemap, 0);
        glDrawArrays(GL_TRIANGLES, 0, 36);
    }
    m_EquirectToCubemapShader->Unbind();
    glDeleteTextures(1, &equirectTex);

    // 2. Convolve Diffuse Irradiance Cubemap (32x32)
    m_IrradianceShader->Bind();
    m_IrradianceShader->SetMat4("u_Projection", captureProj);
    glBindTextureUnit(0, m_EnvCubemap);
    m_IrradianceShader->SetInt("u_EnvMap", 0);
    glViewport(0, 0, 32, 32);
    for (unsigned int face = 0; face < 6; ++face) {
        m_IrradianceShader->SetMat4("u_View", captureViews[face]);
        glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_CUBE_MAP_POSITIVE_X + face, m_IrradianceCubemap, 0);
        glDrawArrays(GL_TRIANGLES, 0, 36);
    }
    m_IrradianceShader->Unbind();

    // 3. Prefilter GGX Specular Cubemap across 5 mip levels
    m_PrefilterShader->Bind();
    m_PrefilterShader->SetMat4("u_Projection", captureProj);
    m_PrefilterShader->SetInt("u_EnvMap", 0);
    for (unsigned int mip = 0; mip < 5; ++mip) {
        const GLsizei mipRes = static_cast<GLsizei>(128u >> mip);
        glViewport(0, 0, mipRes, mipRes);
        const float roughness = static_cast<float>(mip) / 4.0f;
        m_PrefilterShader->SetFloat("u_Roughness", roughness);
        for (unsigned int face = 0; face < 6; ++face) {
            m_PrefilterShader->SetMat4("u_View", captureViews[face]);
            glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_CUBE_MAP_POSITIVE_X + face, m_PrefilterCubemap, static_cast<GLint>(mip));
            glDrawArrays(GL_TRIANGLES, 0, 36);
        }
    }
    m_PrefilterShader->Unbind();

    glBindVertexArray(0);
    glBindFramebuffer(GL_FRAMEBUFFER, 0);
    glEnable(GL_DEPTH_TEST);
    glEnable(GL_CULL_FACE);
    m_LoadedIblHdriPath = hdriPath;
    return true;
}

void Renderer3D::RebuildSkyIBLCubemaps(const EnvironmentState& env, float skyboxRotRad) {
    if (m_IblCaptureFBO == 0 || m_EnvCubemap == 0) return;

    const glm::mat4 captureProj = glm::perspective(glm::radians(90.0f), 1.0f, 0.1f, 10.0f);
    const std::array<glm::mat4, 6> captureViews = {
        glm::lookAt(glm::vec3(0.0f), glm::vec3( 1.0f,  0.0f,  0.0f), glm::vec3(0.0f, -1.0f,  0.0f)),
        glm::lookAt(glm::vec3(0.0f), glm::vec3(-1.0f,  0.0f,  0.0f), glm::vec3(0.0f, -1.0f,  0.0f)),
        glm::lookAt(glm::vec3(0.0f), glm::vec3( 0.0f,  1.0f,  0.0f), glm::vec3(0.0f,  0.0f,  1.0f)),
        glm::lookAt(glm::vec3(0.0f), glm::vec3( 0.0f, -1.0f,  0.0f), glm::vec3(0.0f,  0.0f, -1.0f)),
        glm::lookAt(glm::vec3(0.0f), glm::vec3( 0.0f,  0.0f,  1.0f), glm::vec3(0.0f, -1.0f,  0.0f)),
        glm::lookAt(glm::vec3(0.0f), glm::vec3( 0.0f,  0.0f, -1.0f), glm::vec3(0.0f, -1.0f,  0.0f))
    };

    glBindFramebuffer(GL_FRAMEBUFFER, m_IblCaptureFBO);
    glDisable(GL_CULL_FACE);
    glDisable(GL_DEPTH_TEST);

    // Capture procedural sky into EnvCubemap
    m_SkyShader->Bind();
    m_SkyShader->SetMat4("u_InvProjection", glm::inverse(captureProj));
    m_SkyShader->SetVec3("u_SkyZenith", env.SkyZenithColor);
    m_SkyShader->SetVec3("u_SkyHorizon", env.SkyHorizonColor);
    m_SkyShader->SetVec3("u_GroundColor", env.GroundBounceColor);
    m_SkyShader->SetVec3("u_SunDir", env.SunDirection);
    m_SkyShader->SetVec3("u_SunColor", env.SunColor);
    m_SkyShader->SetFloat("u_CloudCoverage", env.CloudCoverage);
    m_SkyShader->SetFloat("u_CloudDensity", env.CloudDensity);
    m_SkyShader->SetFloat("u_CloudSpeed", 0.0f);
    m_SkyShader->SetFloat("u_CloudAltitude", env.CloudAltitude);
    m_SkyShader->SetVec3("u_CloudTint", env.CloudTint);
    m_SkyShader->SetFloat("u_Time", 0.0f);
    m_SkyShader->SetFloat("u_Exposure", env.Exposure);
    m_SkyShader->SetFloat("u_SkyboxRotationRad", skyboxRotRad);
    m_SkyShader->SetFloat("u_SkyboxIntensity", 1.0f);
    glViewport(0, 0, 256, 256);
    glBindVertexArray(m_SkyVAO);
    for (unsigned int face = 0; face < 6; ++face) {
        m_SkyShader->SetMat4("u_InvView", glm::inverse(captureViews[face]));
        glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_CUBE_MAP_POSITIVE_X + face, m_EnvCubemap, 0);
        glDrawArrays(GL_TRIANGLES, 0, 3);
    }
    m_SkyShader->Unbind();

    // Convolve Diffuse Irradiance
    m_IrradianceShader->Bind();
    m_IrradianceShader->SetMat4("u_Projection", captureProj);
    glBindTextureUnit(0, m_EnvCubemap);
    m_IrradianceShader->SetInt("u_EnvMap", 0);
    glViewport(0, 0, 32, 32);
    glBindVertexArray(m_UnitCubeVAO);
    for (unsigned int face = 0; face < 6; ++face) {
        m_IrradianceShader->SetMat4("u_View", captureViews[face]);
        glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_CUBE_MAP_POSITIVE_X + face, m_IrradianceCubemap, 0);
        glDrawArrays(GL_TRIANGLES, 0, 36);
    }
    m_IrradianceShader->Unbind();

    // Prefilter GGX Specular Mips
    m_PrefilterShader->Bind();
    m_PrefilterShader->SetMat4("u_Projection", captureProj);
    m_PrefilterShader->SetInt("u_EnvMap", 0);
    for (unsigned int mip = 0; mip < 5; ++mip) {
        const GLsizei mipRes = static_cast<GLsizei>(128u >> mip);
        glViewport(0, 0, mipRes, mipRes);
        m_PrefilterShader->SetFloat("u_Roughness", static_cast<float>(mip) / 4.0f);
        for (unsigned int face = 0; face < 6; ++face) {
            m_PrefilterShader->SetMat4("u_View", captureViews[face]);
            glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_CUBE_MAP_POSITIVE_X + face, m_PrefilterCubemap, static_cast<GLint>(mip));
            glDrawArrays(GL_TRIANGLES, 0, 36);
        }
    }
    m_PrefilterShader->Unbind();

    glBindVertexArray(0);
    glBindFramebuffer(GL_FRAMEBUFFER, 0);
    glEnable(GL_DEPTH_TEST);
    glEnable(GL_CULL_FACE);
}

void Renderer3D::InitShadowResources() {
    ReleaseShadowResources();

    glCreateFramebuffers(1, &m_ShadowFBO);
    glCreateTextures(GL_TEXTURE_2D_ARRAY, 1, &m_ShadowCascadeArrayTex);
    glTextureStorage3D(m_ShadowCascadeArrayTex, 1, GL_DEPTH_COMPONENT32F, kShadowMapSize, kShadowMapSize, kShadowCascadeCount);
    glTextureParameteri(m_ShadowCascadeArrayTex, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTextureParameteri(m_ShadowCascadeArrayTex, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    glTextureParameteri(m_ShadowCascadeArrayTex, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_BORDER);
    glTextureParameteri(m_ShadowCascadeArrayTex, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_BORDER);
    const std::array<float, 4> border = {1.0f, 1.0f, 1.0f, 1.0f};
    glTextureParameterfv(m_ShadowCascadeArrayTex, GL_TEXTURE_BORDER_COLOR, border.data());

    glNamedFramebufferTextureLayer(m_ShadowFBO, GL_DEPTH_ATTACHMENT, m_ShadowCascadeArrayTex, 0, 0);
    glNamedFramebufferDrawBuffer(m_ShadowFBO, GL_NONE);
    glNamedFramebufferReadBuffer(m_ShadowFBO, GL_NONE);

    if (glCheckNamedFramebufferStatus(m_ShadowFBO, GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE) {
        ReleaseShadowResources();
        throw std::runtime_error("CSM ShadowMap framebuffer incomplete");
    }
}

void Renderer3D::ReleaseShadowResources() {
    if (m_ShadowCascadeArrayTex != 0) {
        glDeleteTextures(1, &m_ShadowCascadeArrayTex);
        m_ShadowCascadeArrayTex = 0;
    }
    if (m_ShadowFBO != 0) {
        glDeleteFramebuffers(1, &m_ShadowFBO);
        m_ShadowFBO = 0;
    }
}

void Renderer3D::InitHDRPostResources(uint32_t width, uint32_t height) {
    const uint32_t clampedW = std::clamp(width, 1u, 8192u);
    const uint32_t clampedH = std::clamp(height, 1u, 8192u);
    if (m_HdrFBO != 0 && m_HdrWidth == clampedW && m_HdrHeight == clampedH) return;
    ReleaseHDRPostResources();
    m_HdrWidth = clampedW;
    m_HdrHeight = clampedH;

    glCreateFramebuffers(1, &m_HdrFBO);
    glCreateTextures(GL_TEXTURE_2D, 1, &m_HdrColorTex);
    glTextureStorage2D(m_HdrColorTex, 1, GL_RGBA16F, static_cast<int>(m_HdrWidth), static_cast<int>(m_HdrHeight));
    glTextureParameteri(m_HdrColorTex, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTextureParameteri(m_HdrColorTex, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    glTextureParameteri(m_HdrColorTex, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_HdrColorTex, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);

    glCreateTextures(GL_TEXTURE_2D, 1, &m_HdrDepthTex);
    glTextureStorage2D(m_HdrDepthTex, 1, GL_DEPTH24_STENCIL8, static_cast<int>(m_HdrWidth), static_cast<int>(m_HdrHeight));

    glNamedFramebufferTexture(m_HdrFBO, GL_COLOR_ATTACHMENT0, m_HdrColorTex, 0);
    glNamedFramebufferTexture(m_HdrFBO, GL_DEPTH_STENCIL_ATTACHMENT, m_HdrDepthTex, 0);

    glCreateFramebuffers(1, &m_TaaHistoryFBO);
    glCreateTextures(GL_TEXTURE_2D, 1, &m_TaaHistoryTex);
    glTextureStorage2D(m_TaaHistoryTex, 1, GL_RGBA8, static_cast<int>(m_HdrWidth), static_cast<int>(m_HdrHeight));
    glTextureParameteri(m_TaaHistoryTex, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTextureParameteri(m_TaaHistoryTex, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    glTextureParameteri(m_TaaHistoryTex, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTextureParameteri(m_TaaHistoryTex, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    glNamedFramebufferTexture(m_TaaHistoryFBO, GL_COLOR_ATTACHMENT0, m_TaaHistoryTex, 0);
    m_TaaHistoryValid = false;

    if (glCheckNamedFramebufferStatus(m_HdrFBO, GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE ||
        glCheckNamedFramebufferStatus(m_TaaHistoryFBO, GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE) {
        ReleaseHDRPostResources();
    }
}

void Renderer3D::ReleaseHDRPostResources() {
    if (m_TaaHistoryTex != 0) { glDeleteTextures(1, &m_TaaHistoryTex); m_TaaHistoryTex = 0; }
    if (m_TaaHistoryFBO != 0) { glDeleteFramebuffers(1, &m_TaaHistoryFBO); m_TaaHistoryFBO = 0; }
    m_TaaHistoryValid = false;
    if (m_HdrColorTex != 0) { glDeleteTextures(1, &m_HdrColorTex); m_HdrColorTex = 0; }
    if (m_HdrDepthTex != 0) { glDeleteTextures(1, &m_HdrDepthTex); m_HdrDepthTex = 0; }
    if (m_HdrFBO != 0) { glDeleteFramebuffers(1, &m_HdrFBO); m_HdrFBO = 0; }
    m_HdrWidth = 0;
    m_HdrHeight = 0;
}

glm::mat4 Renderer3D::ComputeTexelSnappedLightSpace(const glm::vec3& lightTravelDir,
                                                    const glm::vec3& focusPoint,
                                                    float orthoHalfExtent,
                                                    uint32_t shadowRes) const {
    const float dirLen = glm::length(lightTravelDir);
    const glm::vec3 forward = (dirLen > 1e-4f) ? (lightTravelDir / dirLen) : glm::vec3(0.0f, -1.0f, 0.0f);
    const glm::vec3 upAxis = (std::abs(forward.y) > 0.98f) ? glm::vec3(0.0f, 0.0f, 1.0f) : glm::vec3(0.0f, 1.0f, 0.0f);

    const float worldUnitsPerTexel = (orthoHalfExtent * 2.0f) / static_cast<float>(std::max(128u, shadowRes));
    const glm::mat4 rotationView = glm::lookAt(glm::vec3(0.0f), forward, upAxis);
    glm::vec3 focusLightSpace = glm::vec3(rotationView * glm::vec4(focusPoint, 1.0f));
    focusLightSpace.x = std::floor(focusLightSpace.x / worldUnitsPerTexel) * worldUnitsPerTexel;
    focusLightSpace.y = std::floor(focusLightSpace.y / worldUnitsPerTexel) * worldUnitsPerTexel;
    const glm::vec3 snappedCenter = glm::vec3(glm::inverse(rotationView) * glm::vec4(focusLightSpace, 1.0f));

    const glm::vec3 lightPos = snappedCenter - forward * (orthoHalfExtent * 1.6f + 16.0f);
    const glm::mat4 lightView = glm::lookAt(lightPos, snappedCenter, upAxis);
    const glm::mat4 lightProj = glm::ortho(-orthoHalfExtent, orthoHalfExtent, -orthoHalfExtent, orthoHalfExtent, 0.5f, orthoHalfExtent * 3.5f + 40.0f);
    return lightProj * lightView;
}

void Renderer3D::RenderScene(const Scene& scene, const RenderView& view, Framebuffer* targetFramebuffer) {
    const auto& envSettings = scene.GetEnvironment();
    m_LastEnvState = EnvironmentSystem::Evaluate(envSettings);
    m_LastStats = RenderStats{};
    ++m_FrameCounter;
    m_LastStats.TaaFrameIndex = m_FrameCounter % 16U;

    const int readTimerIdx = 1 - m_GpuTimerWriteIdx;
    if (m_GpuTimerPrimed && m_GpuTimerQueries[readTimerIdx] != 0) {
        GLuint avail = 0;
        glGetQueryObjectuiv(m_GpuTimerQueries[readTimerIdx], GL_QUERY_RESULT_AVAILABLE, &avail);
        if (avail != 0) {
            GLuint64 ns = 0;
            glGetQueryObjectui64v(m_GpuTimerQueries[readTimerIdx], GL_QUERY_RESULT, &ns);
            const float gpuMs = static_cast<float>(static_cast<double>(ns) / 1e6);
            m_GpuFrameEmaMs = m_GpuFrameEmaMs * 0.85f + gpuMs * 0.15f;
        }
    }
    m_LastStats.GpuFrameMs = m_GpuFrameEmaMs;

    if (envSettings.PostProcess.DynamicResolutionEnabled) {
        const float targetMs = std::max(4.0f, envSettings.PostProcess.TargetFrameMs);
        const float minScale = std::clamp(envSettings.PostProcess.DynamicResolutionMin, 0.4f, 1.0f);
        if (m_GpuFrameEmaMs > targetMs * 1.06f) {
            m_CurrentRenderScale = std::max(minScale, m_CurrentRenderScale - 0.025f);
        } else if (m_GpuFrameEmaMs < targetMs * 0.86f) {
            m_CurrentRenderScale = std::min(1.0f, m_CurrentRenderScale + 0.015f);
        }
    } else {
        m_CurrentRenderScale = 1.0f;
    }
    m_LastStats.RenderScale = m_CurrentRenderScale;

    if (m_GpuTimerQueries[m_GpuTimerWriteIdx] != 0) {
        glBeginQuery(GL_TIME_ELAPSED, m_GpuTimerQueries[m_GpuTimerWriteIdx]);
    }

    bool hasDirLight = false;
    bool dirLightCastsShadows = true;
    glm::vec3 dirLightDir = m_LastEnvState.LightTravelDir;
    glm::vec3 dirLightColor = m_LastEnvState.SunColor;
    float dirLightIntensity = m_LastEnvState.SunIntensity;
    float effectiveShadowSoftness = envSettings.Shadows.SoftnessPCSS;
    float effectiveShadowBias = envSettings.Shadows.Bias;

    const int lightBudget = std::clamp(EnvironmentSystem::GetMaxActiveLightsForPreset(envSettings.Quality), 4, kMaxGPULights);
    glm::mat4 jitteredProj = view.Projection;
    if (envSettings.PostProcess.TaaEnabled && targetFramebuffer) {
        const auto& spec = targetFramebuffer->GetSpecification();
        const float jScale = envSettings.PostProcess.TaaJitterScale;
        const float hx = (HaltonSequence((m_FrameCounter % 16U) + 1U, 2U) - 0.5f) * 2.0f * jScale;
        const float hy = (HaltonSequence((m_FrameCounter % 16U) + 1U, 3U) - 0.5f) * 2.0f * jScale;
        jitteredProj[2][0] += hx / static_cast<float>(std::max(1u, spec.Width));
        jitteredProj[2][1] += hy / static_cast<float>(std::max(1u, spec.Height));
    }
    const glm::mat4 viewProj = jitteredProj * view.View;

    struct RankedPointLight {
        float Score;
        GPUPointLightStd430 Data;
    };
    struct RankedSpotLight {
        float Score;
        GPUSpotLightStd430 Data;
    };
    std::vector<RankedPointLight> pointCandidates;
    std::vector<RankedSpotLight> spotCandidates;
    std::vector<GPULightProbeStd430> probes;

    const bool useDynamicSun = (envSettings.Mode == SkyMode::DynamicDayNight ||
                                envSettings.Mode == SkyMode::NightClear);

    uint64_t shadowSceneHash = 14695981039346656037ULL;
    shadowSceneHash = HashCombine(shadowSceneHash, static_cast<uint64_t>(std::round(view.FocusPoint.x * 4.0f)));
    shadowSceneHash = HashCombine(shadowSceneHash, static_cast<uint64_t>(std::round(view.FocusPoint.z * 4.0f)));
    shadowSceneHash = HashCombine(shadowSceneHash, static_cast<uint64_t>(std::round(dirLightDir.x * 1000.0f)));
    shadowSceneHash = HashCombine(shadowSceneHash, static_cast<uint64_t>(std::round(dirLightDir.y * 1000.0f)));
    shadowSceneHash = HashCombine(shadowSceneHash, static_cast<uint64_t>(envSettings.Shadows.CascadeCount));
    shadowSceneHash = HashCombine(shadowSceneHash, static_cast<uint64_t>(envSettings.Shadows.Resolution));

    for (const auto& [id, entity] : scene.GetAllEntities()) {
        if (!entity.Active) continue;
        const glm::mat4 world = scene.GetWorldTransformMatrix(id);
        const glm::vec3 worldPos = glm::vec3(world[3]);

        if (entity.MeshRenderer && entity.MeshRenderer->Enabled && entity.MeshRenderer->CastShadows) {
            shadowSceneHash = HashCombine(shadowSceneHash, id.Value());
            shadowSceneHash = HashCombine(shadowSceneHash, static_cast<uint64_t>(std::round(worldPos.x * 100.0f)));
            shadowSceneHash = HashCombine(shadowSceneHash, static_cast<uint64_t>(std::round(worldPos.y * 100.0f)));
            shadowSceneHash = HashCombine(shadowSceneHash, static_cast<uint64_t>(std::round(worldPos.z * 100.0f)));
        }

        if (!hasDirLight && entity.DirectionalLight && entity.DirectionalLight->Enabled) {
            hasDirLight = true;
            dirLightCastsShadows = entity.DirectionalLight->CastShadows;
            const glm::vec3 rawColor = entity.DirectionalLight->UseKelvin
                ? EnvironmentSystem::KelvinToRGB(entity.DirectionalLight->Kelvin)
                : entity.DirectionalLight->Color;
            const glm::vec3 linearTint = glm::pow(glm::clamp(rawColor, 0.0f, 1.0f), glm::vec3(2.2f));
            effectiveShadowSoftness = entity.DirectionalLight->ShadowSoftness;
            effectiveShadowBias = entity.DirectionalLight->ShadowBias;

            if (!useDynamicSun) {
                dirLightDir = glm::normalize(glm::vec3(world * glm::vec4(0.0f, 0.0f, -1.0f, 0.0f)));
                dirLightColor = linearTint;
                dirLightIntensity = entity.DirectionalLight->Intensity;
            } else {
                dirLightColor = m_LastEnvState.SunColor * linearTint;
                dirLightIntensity = m_LastEnvState.SunIntensity * (entity.DirectionalLight->Intensity / 1.8f);
            }
        }

        if (entity.PointLight && entity.PointLight->Enabled) {
            m_LastStats.TotalLights++;
            const float range = std::max(0.25f, entity.PointLight->Range);
            const bool visible = !envSettings.Shadows.FrustumCulling || SphereInViewFrustum(viewProj, worldPos, range);
            const float dist = glm::distance(view.CameraPosition, worldPos);
            if (visible && dist <= envSettings.Shadows.MaxDistance + range * 1.5f) {
                const glm::vec3 rgb = entity.PointLight->UseKelvin
                    ? EnvironmentSystem::KelvinToRGB(entity.PointLight->Kelvin)
                    : entity.PointLight->Color;
                const float score = (entity.PointLight->Intensity * range) / (dist * dist + 1.0f);
                pointCandidates.push_back({
                    score,
                    {glm::vec4(worldPos, range), glm::vec4(glm::pow(glm::clamp(rgb, 0.0f, 1.0f), glm::vec3(2.2f)), entity.PointLight->Intensity)}
                });
            } else {
                m_LastStats.CulledLights++;
            }
        }

        if (entity.SpotLight && entity.SpotLight->Enabled) {
            m_LastStats.TotalLights++;
            const float range = std::max(0.25f, entity.SpotLight->Range);
            const bool visible = !envSettings.Shadows.FrustumCulling || SphereInViewFrustum(viewProj, worldPos, range);
            const float dist = glm::distance(view.CameraPosition, worldPos);
            if (visible && dist <= envSettings.Shadows.MaxDistance + range * 1.5f) {
                const glm::vec3 rgb = entity.SpotLight->UseKelvin
                    ? EnvironmentSystem::KelvinToRGB(entity.SpotLight->Kelvin)
                    : entity.SpotLight->Color;
                const glm::vec3 spotDir = glm::normalize(glm::vec3(world * glm::vec4(0.0f, 0.0f, -1.0f, 0.0f)));
                const float innerRad = glm::radians(std::clamp(entity.SpotLight->InnerConeDeg, 1.0f, 80.0f));
                const float outerRad = glm::radians(std::clamp(entity.SpotLight->OuterConeDeg, entity.SpotLight->InnerConeDeg + 1.0f, 88.0f));
                const float score = (entity.SpotLight->Intensity * range * 1.15f) / (dist * dist + 1.0f);
                spotCandidates.push_back({
                    score,
                    {
                        glm::vec4(worldPos, range),
                        glm::vec4(spotDir, std::cos(outerRad)),
                        glm::vec4(glm::pow(glm::clamp(rgb, 0.0f, 1.0f), glm::vec3(2.2f)), entity.SpotLight->Intensity),
                        glm::vec4(std::cos(innerRad), 0.0f, 0.0f, 0.0f)
                    }
                });
            } else {
                m_LastStats.CulledLights++;
            }
        }

        if (entity.LightProbe && entity.LightProbe->Enabled && probes.size() < kMaxGPUProbes) {
            probes.push_back({
                glm::vec4(worldPos, std::max(0.5f, entity.LightProbe->Range)),
                glm::vec4(glm::pow(glm::clamp(entity.LightProbe->SkyTint, 0.0f, 1.0f), glm::vec3(2.2f)), entity.LightProbe->Intensity),
                glm::vec4(glm::pow(glm::clamp(entity.LightProbe->GroundTint, 0.0f, 1.0f), glm::vec3(2.2f)), 0.0f)
            });
        }
    }

    std::sort(pointCandidates.begin(), pointCandidates.end(), [](const RankedPointLight& a, const RankedPointLight& b) {
        return a.Score > b.Score;
    });
    std::sort(spotCandidates.begin(), spotCandidates.end(), [](const RankedSpotLight& a, const RankedSpotLight& b) {
        return a.Score > b.Score;
    });

    std::vector<GPUPointLightStd430> pointGPU;
    std::vector<GPUSpotLightStd430> spotGPU;
    const int maxPointBudget = std::max(1, (lightBudget * 2) / 3);
    for (const auto& c : pointCandidates) {
        if (static_cast<int>(pointGPU.size()) < maxPointBudget && static_cast<int>(pointGPU.size()) < kMaxGPULights) {
            pointGPU.push_back(c.Data);
        } else {
            m_LastStats.CulledLights++;
        }
    }
    const int remainingBudget = std::max(1, lightBudget - static_cast<int>(pointGPU.size()));
    for (const auto& c : spotCandidates) {
        if (static_cast<int>(spotGPU.size()) < remainingBudget && static_cast<int>(spotGPU.size()) < kMaxGPULights) {
            spotGPU.push_back(c.Data);
        } else {
            m_LastStats.CulledLights++;
        }
    }

    if (m_PointLightSSBO != 0 && !pointGPU.empty()) {
        glNamedBufferSubData(m_PointLightSSBO, 0, static_cast<GLsizeiptr>(pointGPU.size() * sizeof(GPUPointLightStd430)), pointGPU.data());
    }
    if (m_SpotLightSSBO != 0 && !spotGPU.empty()) {
        glNamedBufferSubData(m_SpotLightSSBO, 0, static_cast<GLsizeiptr>(spotGPU.size() * sizeof(GPUSpotLightStd430)), spotGPU.data());
    }
    if (m_LightProbeSSBO != 0 && !probes.empty()) {
        glNamedBufferSubData(m_LightProbeSSBO, 0, static_cast<GLsizeiptr>(probes.size() * sizeof(GPULightProbeStd430)), probes.data());
    }

    m_LastStats.ActivePointLights = static_cast<int>(pointGPU.size());
    m_LastStats.ActiveSpotLights = static_cast<int>(spotGPU.size());
    m_LastStats.ActiveLightProbes = static_cast<int>(probes.size());

    if (!hasDirLight && envSettings.Mode == SkyMode::DynamicDayNight) {
        hasDirLight = true;
        dirLightCastsShadows = true;
    }

    const uint32_t effectiveShadowRes = static_cast<uint32_t>(std::clamp(envSettings.Shadows.Resolution, 512, static_cast<int>(kShadowMapSize)));
    const int activeCascades = std::clamp(envSettings.Shadows.CascadeCount, 1, kShadowCascadeCount);
    const std::array<float, 4> cascadeExtents = envSettings.Shadows.CrispMode
        ? std::array<float, 4>{6.5f, 14.0f, 30.0f, std::max(45.0f, envSettings.Shadows.MaxDistance * 0.68f)}
        : std::array<float, 4>{8.0f, 18.0f, 36.0f, std::max(50.0f, envSettings.Shadows.MaxDistance * 0.75f)};
    if (envSettings.Shadows.CrispMode) {
        effectiveShadowSoftness = std::min(effectiveShadowSoftness, 0.35f);
    }
    std::array<glm::mat4, 4> lightMatrices{};
    for (int c = 0; c < 4; ++c) {
        const uint32_t cascadeRes = (envSettings.Shadows.DynamicResolutionScale && c >= 2)
            ? std::max(512u, effectiveShadowRes / 2u)
            : effectiveShadowRes;
        lightMatrices[static_cast<std::size_t>(c)] = ComputeTexelSnappedLightSpace(
            dirLightDir, view.FocusPoint, cascadeExtents[static_cast<std::size_t>(c)], cascadeRes);
    }

    // 1. 4-Cascade Shadow Depth Pass with Static Shadow Caching & Distance/Frustum Culling
    const bool canSkipShadowPass = envSettings.Shadows.StaticCacheEnabled &&
        shadowSceneHash == m_LastShadowSceneHash &&
        m_FramesSinceShadowRender < std::max(1, envSettings.Shadows.StaticCacheIntervalFrames);

    if (m_ShadowFBO != 0 && hasDirLight && dirLightCastsShadows && envSettings.Shadows.Enabled) {
        if (canSkipShadowPass) {
            m_FramesSinceShadowRender++;
            m_LastStats.ShadowCacheHit = true;
        } else {
            m_LastShadowSceneHash = shadowSceneHash;
            m_FramesSinceShadowRender = 0;
            m_LastStats.ShadowCacheHit = false;

            glBindFramebuffer(GL_FRAMEBUFFER, m_ShadowFBO);
            glEnable(GL_DEPTH_TEST);
            glDepthFunc(GL_LESS);
            glDepthMask(GL_TRUE);
            glDisable(GL_BLEND);
            glEnable(GL_POLYGON_OFFSET_FILL);
            if (envSettings.Shadows.CrispMode) {
                glPolygonOffset(1.05f, 1.85f);
            } else {
                glPolygonOffset(1.6f, 3.2f);
            }
            m_ShadowShader->Bind();

            for (int c = 0; c < activeCascades; ++c) {
                const uint32_t cascadeRes = (envSettings.Shadows.DynamicResolutionScale && c >= 2)
                    ? std::max(512u, effectiveShadowRes / 2u)
                    : effectiveShadowRes;
                glViewport(0, 0, static_cast<GLsizei>(cascadeRes), static_cast<GLsizei>(cascadeRes));
                glNamedFramebufferTextureLayer(m_ShadowFBO, GL_DEPTH_ATTACHMENT, m_ShadowCascadeArrayTex, 0, c);
                glClear(GL_DEPTH_BUFFER_BIT);
                m_ShadowShader->SetMat4("u_LightSpaceMatrix", lightMatrices[static_cast<std::size_t>(c)]);

                for (const auto& [id, entity] : scene.GetAllEntities()) {
                    if (!entity.Active || !entity.MeshRenderer || !entity.MeshRenderer->Enabled || !entity.MeshRenderer->CastShadows) {
                        continue;
                    }
                    const glm::mat4 worldMat = scene.GetWorldTransformMatrix(id);
                    if (envSettings.Shadows.FrustumCulling) {
                        const glm::vec3 pos = glm::vec3(worldMat[3]);
                        const float boundRadius = std::max(entity.Transform.Scale.x, std::max(entity.Transform.Scale.y, entity.Transform.Scale.z)) * 1.8f;
                        if (glm::distance(pos, view.FocusPoint) > envSettings.Shadows.MaxDistance + boundRadius) {
                            continue;
                        }
                    }
                    const auto mesh = m_AssetManager.GetPrimitiveMesh(entity.MeshRenderer->MeshType);
                    if (!mesh) continue;
                    if (entity.MeshRenderer->MeshType == PrimitiveMeshType::Plane) glDisable(GL_CULL_FACE);
                    else glEnable(GL_CULL_FACE);

                    m_ShadowShader->SetMat4("u_Model", worldMat);
                    mesh->Draw();
                    m_LastStats.ShadowDrawCalls++;
                }
            }

            glDisable(GL_POLYGON_OFFSET_FILL);
            m_ShadowShader->Unbind();
            glBindFramebuffer(GL_FRAMEBUFFER, 0);
        }
    }

    // 2. HDR Forward Pass (into HDR FBO scaled by Dynamic Resolution + EntityID into targetFramebuffer)
    const bool useHdrPost = envSettings.PostProcess.HDREnabled && targetFramebuffer && m_PostProcessShader;
    if (targetFramebuffer) {
        const auto& spec = targetFramebuffer->GetSpecification();
        if (useHdrPost) {
            const uint32_t scaledW = std::max(1u, static_cast<uint32_t>(std::round(static_cast<float>(spec.Width) * m_CurrentRenderScale)));
            const uint32_t scaledH = std::max(1u, static_cast<uint32_t>(std::round(static_cast<float>(spec.Height) * m_CurrentRenderScale)));
            InitHDRPostResources(scaledW, scaledH);
        }
        targetFramebuffer->Bind();
        targetFramebuffer->ClearEntityIndexAttachment(-1);
    }

    if (useHdrPost && m_HdrFBO != 0) {
        glBindFramebuffer(GL_FRAMEBUFFER, m_HdrFBO);
        glViewport(0, 0, static_cast<int>(m_HdrWidth), static_cast<int>(m_HdrHeight));
    }

    glEnable(GL_DEPTH_TEST);
    glDepthFunc(GL_LESS);
    glDepthMask(GL_TRUE);
    glDisable(GL_BLEND);
    glEnable(GL_CULL_FACE);
    glCullFace(GL_BACK);
    glClearColor(view.ClearColor.r, view.ClearColor.g, view.ClearColor.b, view.ClearColor.a);
    glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);

    if (view.UseEnvironmentSky && m_SkyShader && m_SkyVAO != 0) {
        glDepthFunc(GL_LEQUAL);
        glDepthMask(GL_FALSE);
        glDisable(GL_CULL_FACE);

        m_SkyShader->Bind();
        m_SkyShader->SetMat4("u_InvView", glm::inverse(view.View));
        m_SkyShader->SetMat4("u_InvProjection", glm::inverse(view.Projection));
        m_SkyShader->SetVec3("u_SkyZenith", m_LastEnvState.SkyZenithColor);
        m_SkyShader->SetVec3("u_SkyHorizon", m_LastEnvState.SkyHorizonColor);
        m_SkyShader->SetVec3("u_GroundColor", m_LastEnvState.GroundBounceColor);
        m_SkyShader->SetVec3("u_SunDir", m_LastEnvState.SunDirection);
        m_SkyShader->SetVec3("u_SunColor", m_LastEnvState.SunColor);
        m_SkyShader->SetFloat("u_CloudCoverage", m_LastEnvState.CloudCoverage);
        m_SkyShader->SetFloat("u_CloudDensity", m_LastEnvState.CloudDensity);
        m_SkyShader->SetFloat("u_CloudSpeed", m_LastEnvState.CloudSpeed);
        m_SkyShader->SetFloat("u_CloudAltitude", m_LastEnvState.CloudAltitude);
        m_SkyShader->SetVec3("u_CloudTint", m_LastEnvState.CloudTint);
        m_SkyShader->SetFloat("u_Time", view.ElapsedSeconds);
        m_SkyShader->SetFloat("u_Exposure", m_LastEnvState.Exposure);
        m_SkyShader->SetFloat("u_SkyboxRotationRad", glm::radians(envSettings.SkyboxRotationDeg));
        m_SkyShader->SetFloat("u_SkyboxIntensity", envSettings.SkyboxIntensity);

        glBindVertexArray(m_SkyVAO);
        glDrawArrays(GL_TRIANGLES, 0, 3);
        glBindVertexArray(0);
        m_SkyShader->Unbind();

        glEnable(GL_CULL_FACE);
        glDepthMask(GL_TRUE);
        glDepthFunc(GL_LESS);
    }

    m_LastRenderedEntityOrder.clear();

    m_LitShader->Bind();
    if (m_PointLightSSBO != 0) glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 0, m_PointLightSSBO);
    if (m_SpotLightSSBO != 0) glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 1, m_SpotLightSSBO);
    if (m_LightProbeSSBO != 0) glBindBufferBase(GL_SHADER_STORAGE_BUFFER, 2, m_LightProbeSSBO);

    m_LitShader->SetMat4("u_View", view.View);
    m_LitShader->SetMat4("u_ViewProjection", viewProj);
    for (int c = 0; c < 4; ++c) {
        m_LitShader->SetMat4("u_LightSpaceMatrices[" + std::to_string(c) + "]", lightMatrices[static_cast<std::size_t>(c)]);
        m_LitShader->SetFloat("u_CascadeSplits[" + std::to_string(c) + "]", m_LastEnvState.CascadeSplits[static_cast<std::size_t>(c)]);
    }
    m_LitShader->SetInt("u_CascadeCount", activeCascades);
    m_LitShader->SetFloat("u_ShadowSoftnessPCSS", effectiveShadowSoftness);
    m_LitShader->SetFloat("u_ShadowBias", effectiveShadowBias);
    m_LitShader->SetFloat("u_ShadowNormalBias", envSettings.Shadows.NormalBias);
    m_LitShader->SetFloat("u_ShadowMaxDistance", envSettings.Shadows.MaxDistance);
    m_LitShader->SetFloat("u_ShadowFadeDistance", envSettings.Shadows.FadeDistance);
    m_LitShader->SetInt("u_ContactShadows", envSettings.Shadows.ContactShadows ? 1 : 0);
    m_LitShader->SetFloat("u_ContactShadowLength", envSettings.Shadows.ContactShadowLength);
    m_LitShader->SetVec3("u_CameraPos", view.CameraPosition);

    m_LitShader->SetInt("u_HasDirLight", hasDirLight ? 1 : 0);
    m_LitShader->SetVec3("u_DirLightDir", dirLightDir);
    m_LitShader->SetVec3("u_DirLightColor", dirLightColor);
    m_LitShader->SetFloat("u_DirLightIntensity", dirLightIntensity);
    m_LitShader->SetFloat("u_ShadowStrength", (envSettings.Shadows.Enabled && dirLightCastsShadows && m_ShadowCascadeArrayTex != 0) ? m_LastEnvState.ShadowStrength : 0.0f);

    m_LitShader->SetVec3("u_SkyZenith", m_LastEnvState.SkyZenithColor);
    m_LitShader->SetVec3("u_SkyHorizon", m_LastEnvState.SkyHorizonColor);
    m_LitShader->SetVec3("u_GroundColor", m_LastEnvState.GroundBounceColor);
    m_LitShader->SetFloat("u_AmbientIntensity", m_LastEnvState.AmbientIntensity);
    m_LitShader->SetFloat("u_GIStrength", envSettings.PostProcess.SSGIEnabled ? std::max(envSettings.PostProcess.GIStrength, envSettings.PostProcess.SSGIIntensity) : envSettings.PostProcess.GIStrength);
    m_LitShader->SetFloat("u_SSAOIntensity", envSettings.PostProcess.SSAOEnabled ? envSettings.PostProcess.SSAOIntensity : 0.0f);
    m_LitShader->SetFloat("u_SSRIntensity", envSettings.PostProcess.SSREnabled ? envSettings.PostProcess.SSRIntensity : 0.0f);
    m_LitShader->SetInt("u_SSGIEnabled", envSettings.PostProcess.SSGIEnabled ? 1 : 0);
    m_LitShader->SetFloat("u_SSGIIntensity", envSettings.PostProcess.SSGIIntensity);

    m_LitShader->SetInt("u_FogEnabled", (m_LastEnvState.FogEnabled && envSettings.PostProcess.VolumetricFogEnabled) ? 1 : 0);
    m_LitShader->SetVec3("u_FogColor", m_LastEnvState.FogColor);
    m_LitShader->SetFloat("u_FogDensity", m_LastEnvState.FogDensity);
    m_LitShader->SetFloat("u_FogHeightFalloff", m_LastEnvState.FogHeightFalloff);
    m_LitShader->SetFloat("u_VolumetricFogStrength", m_LastEnvState.VolumetricFogStrength);
    m_LitShader->SetInt("u_VolumetricFogSteps", envSettings.PostProcess.VolumetricFogSteps);

    // Synchronize GPU IBL Cubemaps (Equirectangular HDRI or Procedural Sky Convolution)
    if (!envSettings.EnvironmentHdriPath.empty()) {
        if (m_LoadedIblHdriPath != envSettings.EnvironmentHdriPath) {
            if (!LoadEquirectangularHDRIBL(envSettings.EnvironmentHdriPath)) {
                RebuildSkyIBLCubemaps(m_LastEnvState, glm::radians(envSettings.SkyboxRotationDeg));
                m_LoadedIblHdriPath = envSettings.EnvironmentHdriPath;
            }
        }
    } else {
        uint64_t iblHash = 14695981039346656037ULL;
        iblHash = HashCombine(iblHash, static_cast<uint64_t>(std::round(m_LastEnvState.SkyZenithColor.r * 32.0f)));
        iblHash = HashCombine(iblHash, static_cast<uint64_t>(std::round(m_LastEnvState.SunDirection.y * 24.0f)));
        iblHash = HashCombine(iblHash, static_cast<uint64_t>(std::round(envSettings.SkyboxRotationDeg)));
        if (!m_LoadedIblHdriPath.empty() || iblHash != m_LastIblSkyHash) {
            m_LoadedIblHdriPath.clear();
            m_LastIblSkyHash = iblHash;
            RebuildSkyIBLCubemaps(m_LastEnvState, glm::radians(envSettings.SkyboxRotationDeg));
        }
    }

    if (m_ShadowCascadeArrayTex != 0) {
        glBindTextureUnit(1, m_ShadowCascadeArrayTex);
        m_LitShader->SetInt("u_ShadowCascades", 1);
    }
    const bool hasIblReady = (m_IrradianceCubemap != 0 && m_PrefilterCubemap != 0 && m_BrdfLutTex != 0);
    m_LitShader->SetInt("u_HasIBL", hasIblReady ? 1 : 0);
    if (hasIblReady) {
        glBindTextureUnit(2, m_IrradianceCubemap);
        m_LitShader->SetInt("u_IrradianceMap", 2);
        glBindTextureUnit(3, m_PrefilterCubemap);
        m_LitShader->SetInt("u_PrefilterMap", 3);
        glBindTextureUnit(4, m_BrdfLutTex);
        m_LitShader->SetInt("u_BrdfLUT", 4);
    }

    m_LitShader->SetInt("u_PointLightCount", static_cast<int>(pointGPU.size()));
    m_LitShader->SetInt("u_SpotLightCount", static_cast<int>(spotGPU.size()));
    m_LitShader->SetInt("u_LightProbeCount", static_cast<int>(probes.size()));

    const auto whiteTex = m_AssetManager.GetWhiteTexture();
    for (const auto& [id, entity] : scene.GetAllEntities()) {
        if (!entity.Active) continue;
        if (entity.Decal && entity.Decal->Enabled) {
            m_LastStats.ActiveDecals++;
        }
        if (!entity.MeshRenderer || !entity.MeshRenderer->Enabled) continue;

        const glm::mat4 worldMat = scene.GetWorldTransformMatrix(id);
        const glm::vec3 worldPos = glm::vec3(worldMat[3]);
        const float boundRadius = std::max(entity.Transform.Scale.x, std::max(entity.Transform.Scale.y, entity.Transform.Scale.z)) * 1.8f;
        if (envSettings.Shadows.FrustumCulling && !SphereInViewFrustum(viewProj, worldPos, std::max(1.5f, boundRadius))) {
            m_LastStats.CulledMeshes++;
            continue;
        }
        if (entity.LODGroup && entity.LODGroup->Enabled) {
            const float camDist = glm::distance(view.CameraPosition, worldPos);
            if (camDist > entity.LODGroup->CullDistance) {
                m_LastStats.CulledMeshes++;
                continue;
            }
        }

        // Hardware GPU Occlusion Culling (GL_ANY_SAMPLES_PASSED asynchronous query)
        GLuint occlusionQuery = 0;
        if (envSettings.PostProcess.GpuOcclusionCulling) {
            auto& qRef = m_OcclusionQueries[id.Value()];
            if (qRef == 0) {
                glGenQueries(1, &qRef);
            } else {
                GLuint avail = 0;
                glGetQueryObjectuiv(qRef, GL_QUERY_RESULT_AVAILABLE, &avail);
                if (avail != 0) {
                    GLuint samples = 1;
                    glGetQueryObjectuiv(qRef, GL_QUERY_RESULT, &samples);
                    m_OcclusionVisibleCache[id.Value()] = (samples > 0U);
                }
            }
            occlusionQuery = qRef;
            // Probe occlusion every 8th frame even if marked occluded to catch newly unoccluded objects
            if ((m_FrameCounter % 8U) != 0U) {
                auto visIt = m_OcclusionVisibleCache.find(id.Value());
                if (visIt != m_OcclusionVisibleCache.end() && !visIt->second && id != view.SelectedEntityId) {
                    m_LastStats.CulledMeshes++;
                    m_LastStats.OcclusionCulledMeshes++;
                    continue;
                }
            }
        }

        const int entityIdx = static_cast<int>(m_LastRenderedEntityOrder.size());
        m_LastRenderedEntityOrder.push_back(id);

        const auto& mr = *entity.MeshRenderer;
        std::shared_ptr<Mesh> mesh = m_AssetManager.GetPrimitiveMesh(mr.MeshType);
        if (!mesh) continue;

        if (mr.MeshType == PrimitiveMeshType::Plane || mr.DoubleSided) glDisable(GL_CULL_FACE);
        else glEnable(GL_CULL_FACE);

        Material mat;
        mat.SurfaceShader = m_LitShader;
        mat.AlbedoTexture = mr.AlbedoTexturePath.empty() ? whiteTex : m_AssetManager.LoadTexture(mr.AlbedoTexturePath);
        mat.AlbedoColor = mr.AlbedoColor;
        mat.Metallic = mr.Metallic;
        mat.Roughness = std::max(0.045f, mr.Roughness);
        mat.EmissiveColor = mr.EmissiveColor;
        mat.EmissiveStrength = mr.EmissiveStrength;
        mat.ApplyUniforms();

        m_LitShader->SetVec2("u_TexTiling", mr.TextureTiling);
        m_LitShader->SetMat4("u_Model", worldMat);
        m_LitShader->SetInt("u_ReceiveShadows", mr.ReceiveShadows ? 1 : 0);
        m_LitShader->SetInt("u_EntityIndex", entityIdx);
        m_LitShader->SetInt("u_IsSelected", (id == view.SelectedEntityId) ? 1 : 0);

        if (occlusionQuery != 0) glBeginQuery(GL_ANY_SAMPLES_PASSED, occlusionQuery);
        mesh->Draw();
        if (occlusionQuery != 0) glEndQuery(GL_ANY_SAMPLES_PASSED);

        m_LastStats.DrawCalls++;
        m_LastStats.Triangles += static_cast<uint64_t>(mesh->IndexCount() / 3U);
    }

    glBindTextureUnit(4, 0);
    glBindTextureUnit(3, 0);
    glBindTextureUnit(2, 0);
    glBindTextureUnit(1, 0);
    glBindTextureUnit(0, 0);
    m_LitShader->Unbind();

    if (view.ShowGrid && m_GridRenderer) {
        glDisable(GL_CULL_FACE);
        m_GridRenderer->Draw(view.View, view.Projection);
        glEnable(GL_CULL_FACE);
    }

    // 3. HDR Post-Processing Pass (SSR + Light Shafts + Bloom + ACES/AgX/Neutral + Color Grading + TAA Resolve)
    if (useHdrPost && m_HdrFBO != 0 && targetFramebuffer) {
        targetFramebuffer->Bind();
        glDisable(GL_DEPTH_TEST);
        glDisable(GL_CULL_FACE);

        const glm::vec4 sunClip = viewProj * glm::vec4(view.CameraPosition + m_LastEnvState.SunDirection * 120.0f, 1.0f);
        glm::vec2 sunScreenUV(0.5f, 0.5f);
        float shaftsStrength = 0.0f;
        if (sunClip.w > 0.01f && m_LastEnvState.SunDirection.y > -0.05f) {
            sunScreenUV = (glm::vec2(sunClip.x, sunClip.y) / sunClip.w) * 0.5f + 0.5f;
            shaftsStrength = envSettings.PostProcess.LightShaftsIntensity;
        }

        m_PostProcessShader->Bind();
        glBindTextureUnit(0, m_HdrColorTex);
        m_PostProcessShader->SetInt("u_HdrColor", 0);
        if (m_TaaHistoryTex != 0) {
            glBindTextureUnit(1, m_TaaHistoryTex);
            m_PostProcessShader->SetInt("u_TaaHistory", 1);
        }
        m_PostProcessShader->SetInt("u_TaaEnabled", envSettings.PostProcess.TaaEnabled ? 1 : 0);
        m_PostProcessShader->SetInt("u_TaaHistoryValid", m_TaaHistoryValid ? 1 : 0);
        m_PostProcessShader->SetFloat("u_TaaBlendFactor", envSettings.PostProcess.TaaBlendFactor);
        m_PostProcessShader->SetInt("u_SSREnabled", envSettings.PostProcess.SSREnabled ? 1 : 0);
        m_PostProcessShader->SetFloat("u_SSRIntensity", envSettings.PostProcess.SSRIntensity);
        m_PostProcessShader->SetFloat("u_Exposure", m_LastEnvState.Exposure);
        m_PostProcessShader->SetInt("u_ToneMappingMode", static_cast<int>(envSettings.PostProcess.ToneMapper));
        m_PostProcessShader->SetInt("u_BloomEnabled", envSettings.PostProcess.BloomEnabled ? 1 : 0);
        m_PostProcessShader->SetFloat("u_BloomIntensity", envSettings.PostProcess.BloomIntensity);
        m_PostProcessShader->SetFloat("u_BloomThreshold", envSettings.PostProcess.BloomThreshold);
        m_PostProcessShader->SetFloat("u_LightShaftsIntensity", shaftsStrength);
        m_PostProcessShader->SetVec2("u_SunScreenUV", sunScreenUV);
        m_PostProcessShader->SetVec3("u_SunColor", m_LastEnvState.SunColor);
        m_PostProcessShader->SetFloat("u_ColorSaturation", envSettings.PostProcess.ColorSaturation);
        m_PostProcessShader->SetFloat("u_ColorContrast", envSettings.PostProcess.ColorContrast);
        m_PostProcessShader->SetFloat("u_ColorGamma", envSettings.PostProcess.ColorGamma);
        m_PostProcessShader->SetFloat("u_ColorTemperature", envSettings.PostProcess.ColorTemperature);
        m_PostProcessShader->SetFloat("u_VignetteIntensity", envSettings.PostProcess.VignetteIntensity);
        m_PostProcessShader->SetFloat("u_ChromaticAberration", envSettings.PostProcess.ChromaticAberration);
        m_PostProcessShader->SetFloat("u_FilmGrain", envSettings.PostProcess.FilmGrain);
        m_PostProcessShader->SetFloat("u_TimeSeconds", view.ElapsedSeconds);

        glBindVertexArray(m_SkyVAO);
        glDrawArrays(GL_TRIANGLES, 0, 3);
        glBindVertexArray(0);
        glBindTextureUnit(1, 0);
        glBindTextureUnit(0, 0);
        m_PostProcessShader->Unbind();
        glEnable(GL_DEPTH_TEST);
        glEnable(GL_CULL_FACE);

        if (m_TaaHistoryFBO != 0 && envSettings.PostProcess.TaaEnabled) {
            const auto& fbSpec = targetFramebuffer->GetSpecification();
            glBindFramebuffer(GL_READ_FRAMEBUFFER, 0);
            glBindFramebuffer(GL_DRAW_FRAMEBUFFER, m_TaaHistoryFBO);
            targetFramebuffer->Bind();
            glBindFramebuffer(GL_DRAW_FRAMEBUFFER, m_TaaHistoryFBO);
            glBlitFramebuffer(0, 0, static_cast<GLint>(fbSpec.Width), static_cast<GLint>(fbSpec.Height),
                              0, 0, static_cast<GLint>(m_HdrWidth), static_cast<GLint>(m_HdrHeight),
                              GL_COLOR_BUFFER_BIT, GL_LINEAR);
            m_TaaHistoryValid = true;
        }
    }

    if (m_GpuTimerQueries[m_GpuTimerWriteIdx] != 0) {
        glEndQuery(GL_TIME_ELAPSED);
        m_GpuTimerWriteIdx = 1 - m_GpuTimerWriteIdx;
        m_GpuTimerPrimed = true;
    }

    if (targetFramebuffer) {
        targetFramebuffer->Unbind();
    }
}

UUID Renderer3D::ResolveEntityAtIndex(int index) const {
    if (index < 0 || static_cast<std::size_t>(index) >= m_LastRenderedEntityOrder.size()) {
        return UUID{0};
    }
    return m_LastRenderedEntityOrder[static_cast<std::size_t>(index)];
}

glm::vec3 Renderer3D::BakeLightProbeIrradiance(const Scene& scene, const glm::vec3& samplePos) const {
    const auto envState = EnvironmentSystem::Evaluate(scene.GetEnvironment());
    glm::vec3 accum = envState.SkyZenithColor * 0.45f * envState.AmbientIntensity;
    for (const auto& [id, ent] : scene.GetAllEntities()) {
        if (!ent.Active) continue;
        const glm::vec3 lightPos = glm::vec3(scene.GetWorldTransformMatrix(id)[3]);
        if (ent.PointLight && ent.PointLight->Enabled) {
            const float dist = glm::distance(samplePos, lightPos);
            const float range = std::max(0.25f, ent.PointLight->Range);
            if (dist < range) {
                const float falloff = std::max(0.0f, 1.0f - (dist / range));
                accum += ent.PointLight->Color * (ent.PointLight->Intensity * falloff * falloff * 0.35f);
            }
        }
    }
    return glm::clamp(accum, 0.0f, 8.0f);
}

} // namespace Orvex
