#include "Engine/Scene/SceneSerializer.h"

#include <nlohmann/json.hpp>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <fstream>
#include <sstream>
#include <unordered_map>

namespace Orvex {

using json = nlohmann::json;

namespace {

float JsonFiniteFloat(const json& j, float fallback) {
    if (!j.is_number()) return fallback;
    const double val = j.get<double>();
    return std::isfinite(val) ? static_cast<float>(val) : fallback;
}

std::vector<float> JsonToFloatVector(const json& j) {
    std::vector<float> out;
    if (!j.is_array()) return out;
    out.reserve(j.size());
    for (const auto& item : j) {
        if (!item.is_number()) {
            out.push_back(0.0f);
            continue;
        }
        const double v = item.get<double>();
        out.push_back(std::isfinite(v) ? static_cast<float>(v) : 0.0f);
    }
    return out;
}

std::vector<uint8_t> JsonToByteVector(const json& j) {
    std::vector<uint8_t> out;
    if (!j.is_array()) return out;
    out.reserve(j.size());
    for (const auto& item : j) {
        if (item.is_number()) {
            const double v = item.get<double>();
            out.push_back(std::isfinite(v) && v > 0.0 ? 1u : 0u);
        } else if (item.is_boolean()) {
            out.push_back(item.get<bool>() ? 1u : 0u);
        } else {
            out.push_back(0u);
        }
    }
    return out;
}

json Vec2ToJson(const glm::vec2& v) { return json::array({v.x, v.y}); }
json Vec3ToJson(const glm::vec3& v) { return json::array({v.x, v.y, v.z}); }
json Vec4ToJson(const glm::vec4& v) { return json::array({v.x, v.y, v.z, v.w}); }

glm::vec2 JsonToVec2(const json& j, const glm::vec2& fallback = glm::vec2(1.0f)) {
    if (!j.is_array() || j.size() < 2) return fallback;
    return glm::vec2(
        JsonFiniteFloat(j[0], fallback.x),
        JsonFiniteFloat(j[1], fallback.y));
}

glm::vec3 JsonToVec3(const json& j, const glm::vec3& fallback = glm::vec3(0.0f)) {
    if (!j.is_array() || j.size() < 3) return fallback;
    return glm::vec3(
        JsonFiniteFloat(j[0], fallback.x),
        JsonFiniteFloat(j[1], fallback.y),
        JsonFiniteFloat(j[2], fallback.z));
}

glm::vec4 JsonToVec4(const json& j, const glm::vec4& fallback = glm::vec4(1.0f)) {
    if (!j.is_array() || j.size() < 4) return fallback;
    return glm::vec4(
        JsonFiniteFloat(j[0], fallback.x),
        JsonFiniteFloat(j[1], fallback.y),
        JsonFiniteFloat(j[2], fallback.z),
        JsonFiniteFloat(j[3], fallback.w));
}

#include "Engine/Scene/GeneratedSceneSerializer.inl"

const char* PrimitiveToString(PrimitiveMeshType t) {
    switch (t) {
        case PrimitiveMeshType::Cube: return "Cube";
        case PrimitiveMeshType::Sphere: return "Sphere";
        case PrimitiveMeshType::Plane: return "Plane";
        case PrimitiveMeshType::Cylinder: return "Cylinder";
        case PrimitiveMeshType::Capsule: return "Capsule";
        case PrimitiveMeshType::Terrain: return "Terrain";
        case PrimitiveMeshType::WaterPlane: return "WaterPlane";
        case PrimitiveMeshType::ClothBanner: return "ClothBanner";
    }
    return "Cube";
}

PrimitiveMeshType StringToPrimitive(const std::string& s) {
    if (s == "Sphere") return PrimitiveMeshType::Sphere;
    if (s == "Plane") return PrimitiveMeshType::Plane;
    if (s == "Cylinder") return PrimitiveMeshType::Cylinder;
    if (s == "Capsule") return PrimitiveMeshType::Capsule;
    if (s == "Terrain") return PrimitiveMeshType::Terrain;
    if (s == "WaterPlane") return PrimitiveMeshType::WaterPlane;
    if (s == "ClothBanner") return PrimitiveMeshType::ClothBanner;
    return PrimitiveMeshType::Cube;
}

const char* BodyTypeToString(BodyType t) {
    switch (t) {
        case BodyType::Static: return "Static";
        case BodyType::Dynamic: return "Dynamic";
        case BodyType::Kinematic: return "Kinematic";
    }
    return "Dynamic";
}

BodyType StringToBodyType(const std::string& s) {
    if (s == "Static") return BodyType::Static;
    if (s == "Kinematic") return BodyType::Kinematic;
    return BodyType::Dynamic;
}

const char* ColliderShapeToString(ColliderShape s) {
    switch (s) {
        case ColliderShape::Box: return "Box";
        case ColliderShape::Sphere: return "Sphere";
        case ColliderShape::Capsule: return "Capsule";
        case ColliderShape::Mesh: return "Mesh";
    }
    return "Box";
}

ColliderShape StringToColliderShape(const std::string& s) {
    if (s == "Sphere") return ColliderShape::Sphere;
    if (s == "Capsule") return ColliderShape::Capsule;
    if (s == "Mesh") return ColliderShape::Mesh;
    return ColliderShape::Box;
}

const char* JointTypeToString(JointType t) {
    switch (t) {
        case JointType::Distance: return "Distance";
        case JointType::Spring: return "Spring";
        case JointType::Hinge: return "Hinge";
        case JointType::Fixed: return "Fixed";
        case JointType::BallSocket: return "BallSocket";
    }
    return "Spring";
}

JointType ParseJointType(const json& val) {
    if (val.is_string()) {
        const auto s = val.get<std::string>();
        if (s == "Distance") return JointType::Distance;
        if (s == "Hinge") return JointType::Hinge;
        if (s == "Fixed") return JointType::Fixed;
        if (s == "BallSocket") return JointType::BallSocket;
        return JointType::Spring;
    }
    if (val.is_number_integer()) {
        const int idx = val.get<int>();
        if (idx >= 0 && idx <= static_cast<int>(JointType::BallSocket)) {
            return static_cast<JointType>(idx);
        }
    }
    return JointType::Spring;
}

const char* SkyModeToString(SkyMode m) {
    switch (m) {
        case SkyMode::DynamicDayNight: return "DynamicDayNight";
        case SkyMode::StudioOvercast: return "StudioOvercast";
        case SkyMode::NightClear: return "NightClear";
    }
    return "DynamicDayNight";
}

SkyMode StringToSkyMode(const std::string& s) {
    if (s == "StudioOvercast") return SkyMode::StudioOvercast;
    if (s == "NightClear") return SkyMode::NightClear;
    return SkyMode::DynamicDayNight;
}

const char* WeatherToString(WeatherType w) {
    switch (w) {
        case WeatherType::Clear: return "Clear";
        case WeatherType::Rain: return "Rain";
        case WeatherType::Snow: return "Snow";
        case WeatherType::Storm: return "Storm";
    }
    return "Clear";
}

WeatherType StringToWeather(const std::string& s) {
    if (s == "Rain") return WeatherType::Rain;
    if (s == "Snow") return WeatherType::Snow;
    if (s == "Storm") return WeatherType::Storm;
    return WeatherType::Clear;
}

const char* QualityPresetToString(QualityPreset q) {
    switch (q) {
        case QualityPreset::Low: return "Low";
        case QualityPreset::Medium: return "Medium";
        case QualityPreset::High: return "High";
        case QualityPreset::Ultra: return "Ultra";
        case QualityPreset::Custom: return "Custom";
    }
    return "High";
}

QualityPreset StringToQualityPreset(const std::string& s) {
    if (s == "Low") return QualityPreset::Low;
    if (s == "Medium") return QualityPreset::Medium;
    if (s == "Ultra") return QualityPreset::Ultra;
    if (s == "Custom") return QualityPreset::Custom;
    return QualityPreset::High;
}

const char* ToneMappingToString(ToneMappingMode m) {
    switch (m) {
        case ToneMappingMode::ACES: return "ACES";
        case ToneMappingMode::AgX: return "AgX";
        case ToneMappingMode::Neutral: return "Neutral";
    }
    return "AgX";
}

ToneMappingMode StringToToneMapping(const std::string& s) {
    if (s == "ACES") return ToneMappingMode::ACES;
    if (s == "Neutral") return ToneMappingMode::Neutral;
    return ToneMappingMode::AgX;
}

const char* ShadowPresetToString(ShadowQualityPreset p) {
    switch (p) {
        case ShadowQualityPreset::Off: return "Off";
        case ShadowQualityPreset::Low: return "Low";
        case ShadowQualityPreset::Medium: return "Medium";
        case ShadowQualityPreset::High: return "High";
        case ShadowQualityPreset::Ultra: return "Ultra";
        case ShadowQualityPreset::Custom: return "Custom";
    }
    return "High";
}

ShadowQualityPreset StringToShadowPreset(const std::string& s) {
    if (s == "Off") return ShadowQualityPreset::Off;
    if (s == "Low") return ShadowQualityPreset::Low;
    if (s == "Medium") return ShadowQualityPreset::Medium;
    if (s == "Ultra") return ShadowQualityPreset::Ultra;
    if (s == "Custom") return ShadowQualityPreset::Custom;
    return ShadowQualityPreset::High;
}

const char* UIRenderModeToString(UICanvasRenderMode m) {
    return m == UICanvasRenderMode::WorldSpace ? "WorldSpace" : "ScreenSpaceOverlay";
}

UICanvasRenderMode StringToUIRenderMode(const std::string& s) {
    return s == "WorldSpace" ? UICanvasRenderMode::WorldSpace : UICanvasRenderMode::ScreenSpaceOverlay;
}

const char* UIKindToString(UIElementKind k) {
    switch (k) {
        case UIElementKind::Panel: return "Panel";
        case UIElementKind::Text: return "Text";
        case UIElementKind::Image: return "Image";
        case UIElementKind::Button: return "Button";
        case UIElementKind::ProgressBar: return "ProgressBar";
        case UIElementKind::RadialProgress: return "RadialProgress";
        case UIElementKind::DialogueBox: return "DialogueBox";
        case UIElementKind::FlexContainer: return "FlexContainer";
        case UIElementKind::GridContainer: return "GridContainer";
        case UIElementKind::NinePatch: return "NinePatch";
        case UIElementKind::Slider: return "Slider";
        case UIElementKind::Checkbox: return "Checkbox";
        case UIElementKind::TextInput: return "TextInput";
        case UIElementKind::RichText: return "RichText";
    }
    return "Text";
}

UIElementKind StringToUIKind(const std::string& s) {
    if (s == "Panel") return UIElementKind::Panel;
    if (s == "Image") return UIElementKind::Image;
    if (s == "Button") return UIElementKind::Button;
    if (s == "ProgressBar") return UIElementKind::ProgressBar;
    if (s == "RadialProgress") return UIElementKind::RadialProgress;
    if (s == "DialogueBox") return UIElementKind::DialogueBox;
    if (s == "FlexContainer") return UIElementKind::FlexContainer;
    if (s == "GridContainer") return UIElementKind::GridContainer;
    if (s == "NinePatch") return UIElementKind::NinePatch;
    if (s == "Slider") return UIElementKind::Slider;
    if (s == "Checkbox") return UIElementKind::Checkbox;
    if (s == "TextInput") return UIElementKind::TextInput;
    if (s == "RichText") return UIElementKind::RichText;
    return UIElementKind::Text;
}

const char* UIAnchorToString(UIAnchorPreset a) {
    switch (a) {
        case UIAnchorPreset::TopLeft: return "TopLeft";
        case UIAnchorPreset::TopCenter: return "TopCenter";
        case UIAnchorPreset::TopRight: return "TopRight";
        case UIAnchorPreset::Center: return "Center";
        case UIAnchorPreset::BottomLeft: return "BottomLeft";
        case UIAnchorPreset::BottomCenter: return "BottomCenter";
        case UIAnchorPreset::BottomRight: return "BottomRight";
    }
    return "TopLeft";
}

UIAnchorPreset StringToUIAnchor(const std::string& s) {
    if (s == "TopCenter") return UIAnchorPreset::TopCenter;
    if (s == "TopRight") return UIAnchorPreset::TopRight;
    if (s == "Center") return UIAnchorPreset::Center;
    if (s == "BottomLeft") return UIAnchorPreset::BottomLeft;
    if (s == "BottomCenter") return UIAnchorPreset::BottomCenter;
    if (s == "BottomRight") return UIAnchorPreset::BottomRight;
    return UIAnchorPreset::TopLeft;
}

json EntityDataToJson(const EntityData& entityData) {
    const EntityData* e = &entityData;
    json node;
    node["id"] = e->Id.ToString();
    node["name"] = e->Name;
    node["tag"] = e->Tag;
    node["active"] = e->Active;
    node["parentId"] = e->ParentId.IsValid() ? json(e->ParentId.ToString()) : json(nullptr);

    node["transform"] = {
        {"position", Vec3ToJson(e->Transform.Position)},
        {"rotation", Vec3ToJson(e->Transform.RotationEulerDeg)},
        {"scale", Vec3ToJson(e->Transform.Scale)}
    };

    if (e->PrefabRef) {
        json ovArr = json::array();
        for (const auto& ov : e->PrefabRef->Overrides) {
            json parsedVal = nullptr;
            try { parsedVal = json::parse(ov.ValueJson.empty() ? "null" : ov.ValueJson); } catch (...) { parsedVal = ov.ValueJson; }
            ovArr.push_back({
                {"targetSourceEntityId", ov.TargetSourceEntityId},
                {"path", ov.Path},
                {"value", parsedVal}
            });
        }
        node["prefabRef"] = {
            {"prefabAssetPath", e->PrefabRef->PrefabAssetPath},
            {"prefabGuid", e->PrefabRef->PrefabGuid},
            {"prefabName", e->PrefabRef->PrefabName},
            {"sourceEntityId", e->PrefabRef->SourceEntityId},
            {"variantOfGuid", e->PrefabRef->VariantOfGuid},
            {"overrides", ovArr}
        };
    }

    if (e->MeshRenderer) {
        const auto& m = *e->MeshRenderer;
        json mrJson = {
            {"enabled", m.Enabled},
            {"meshType", PrimitiveToString(m.MeshType)},
            {"meshAssetPath", m.MeshAssetPath},
            {"meshAssetGuid", m.MeshAssetGuid},
            {"materialAssetPath", m.MaterialAssetPath},
            {"materialAssetGuid", m.MaterialAssetGuid},
            {"albedoTexturePath", m.AlbedoTexturePath},
            {"albedoTextureGuid", m.AlbedoTextureGuid},
            {"normalMapPath", m.NormalMapPath},
            {"roughnessMapPath", m.RoughnessMapPath},
            {"metallicMapPath", m.MetallicMapPath},
            {"aoMapPath", m.AOMapPath},
            {"emissiveMapPath", m.EmissiveMapPath},
            {"videoTexturePath", m.VideoTexturePath},
            {"skeletonBoneCount", m.SkeletonBoneCount},
            {"albedoColor", Vec4ToJson(m.AlbedoColor)},
            {"metallic", m.Metallic},
            {"roughness", m.Roughness},
            {"clearcoat", m.Clearcoat},
            {"normalStrength", m.NormalStrength},
            {"textureTiling", Vec2ToJson(m.TextureTiling)},
            {"emissiveColor", Vec3ToJson(m.EmissiveColor)},
            {"emissiveStrength", m.EmissiveStrength},
            {"castShadows", m.CastShadows},
            {"receiveShadows", m.ReceiveShadows},
            {"doubleSided", m.DoubleSided}
        };
        if (!m.HeightmapData.empty()) {
            mrJson["heightmapData"] = m.HeightmapData;
            mrJson["heightmapWidth"] = m.HeightmapWidth;
            mrJson["heightmapDepth"] = m.HeightmapDepth;
        }
        if (!m.SplatmapWeights.empty()) {
            mrJson["splatmapWeights"] = m.SplatmapWeights;
        }
        if (!m.FoliageInstances.empty()) {
            json foliageArr = json::array();
            for (const auto& f : m.FoliageInstances) {
                foliageArr.push_back({
                    {"id", f.Id},
                    {"kind", f.Kind},
                    {"position", Vec3ToJson(f.Position)},
                    {"rotationYDeg", f.RotationYDeg},
                    {"scale", f.Scale},
                    {"tint", Vec3ToJson(f.Tint)}
                });
            }
            mrJson["foliageInstances"] = std::move(foliageArr);
        }
        node["meshRenderer"] = std::move(mrJson);
    }

    if (e->Camera) {
        const auto& c = *e->Camera;
        node["camera"] = {
            {"enabled", c.Enabled},
            {"primary", c.Primary},
            {"fov", c.FieldOfView},
            {"nearClip", c.NearClip},
            {"farClip", c.FarClip},
            {"clearColor", Vec4ToJson(c.ClearColor)},
            {"followTargetId", c.FollowTargetId.IsValid() ? json(c.FollowTargetId.ToString()) : json(nullptr)},
            {"followOffset", Vec3ToJson(c.FollowOffset)},
            {"followDamping", c.FollowDamping},
            {"lookAtTarget", c.LookAtTarget}
        };
    }

    if (e->DirectionalLight) {
        const auto& d = *e->DirectionalLight;
        node["directionalLight"] = {
            {"enabled", d.Enabled},
            {"color", Vec3ToJson(d.Color)},
            {"intensity", d.Intensity},
            {"castShadows", d.CastShadows},
            {"useKelvin", d.UseKelvin},
            {"kelvin", d.Kelvin},
            {"shadowSoftness", d.ShadowSoftness},
            {"shadowBias", d.ShadowBias}
        };
    }

    if (e->PointLight) {
        const auto& p = *e->PointLight;
        node["pointLight"] = {
            {"enabled", p.Enabled},
            {"color", Vec3ToJson(p.Color)},
            {"intensity", p.Intensity},
            {"range", p.Range},
            {"castShadows", p.CastShadows},
            {"useKelvin", p.UseKelvin},
            {"kelvin", p.Kelvin},
            {"shadowSoftness", p.ShadowSoftness},
            {"shadowBias", p.ShadowBias},
            {"staticShadow", p.StaticShadow}
        };
    }

    if (e->SpotLight) {
        const auto& s = *e->SpotLight;
        node["spotLight"] = {
            {"enabled", s.Enabled},
            {"color", Vec3ToJson(s.Color)},
            {"intensity", s.Intensity},
            {"range", s.Range},
            {"innerConeDeg", s.InnerConeDeg},
            {"outerConeDeg", s.OuterConeDeg},
            {"castShadows", s.CastShadows},
            {"useKelvin", s.UseKelvin},
            {"kelvin", s.Kelvin},
            {"shadowSoftness", s.ShadowSoftness},
            {"shadowBias", s.ShadowBias},
            {"staticShadow", s.StaticShadow}
        };
    }

    if (e->LightProbe) {
        const auto& lp = *e->LightProbe;
        node["lightProbe"] = {
            {"enabled", lp.Enabled},
            {"intensity", lp.Intensity},
            {"range", lp.Range},
            {"skyTint", Vec3ToJson(lp.SkyTint)},
            {"groundTint", Vec3ToJson(lp.GroundTint)},
            {"probeResolution", lp.ProbeResolution}
        };
    }

    if (e->Rigidbody) {
        const auto& rb = *e->Rigidbody;
        node["rigidbody"] = {
            {"enabled", rb.Enabled},
            {"bodyType", BodyTypeToString(rb.Type)},
            {"mass", rb.Mass},
            {"drag", rb.Drag},
            {"angularDrag", rb.AngularDrag},
            {"useGravity", rb.UseGravity},
            {"useBuoyancy", rb.UseBuoyancy},
            {"buoyancyDensity", rb.BuoyancyDensity},
            {"ccdEnabled", rb.CcdEnabled},
            {"freezeRotation", json::array({rb.FreezeRotation.x, rb.FreezeRotation.y, rb.FreezeRotation.z})},
            {"velocity", Vec3ToJson(rb.Velocity)},
            {"angularVelocity", Vec3ToJson(rb.AngularVelocity)}
        };
    }

    if (e->Collider) {
        const auto& col = *e->Collider;
        node["collider"] = {
            {"enabled", col.Enabled},
            {"shape", ColliderShapeToString(col.Shape)},
            {"size", Vec3ToJson(col.Size)},
            {"center", Vec3ToJson(col.Center)},
            {"radius", col.Radius},
            {"height", col.Height},
            {"isTrigger", col.IsTrigger},
            {"dynamicFriction", col.Material.DynamicFriction},
            {"staticFriction", col.Material.StaticFriction},
            {"restitution", col.Material.Restitution}
        };
    }

    if (e->Joint) {
        const auto& j = *e->Joint;
        node["joint"] = {
            {"enabled", j.Enabled},
            {"type", JointTypeToString(j.Type)},
            {"connectedEntityId", j.ConnectedEntityId.IsValid() ? json(j.ConnectedEntityId.ToString()) : json(nullptr)},
            {"restLength", j.RestLength},
            {"stiffness", j.Stiffness},
            {"damping", j.Damping},
            {"anchor", Vec3ToJson(j.Anchor)},
            {"axis", Vec3ToJson(j.Axis)},
            {"breakForce", j.BreakForce}
        };
    }

    if (e->Cloth) {
        const auto& cl = *e->Cloth;
        node["cloth"] = {
            {"enabled", cl.Enabled},
            {"gridWidth", cl.GridWidth},
            {"gridHeight", cl.GridHeight},
            {"spacing", cl.Spacing},
            {"stiffness", cl.Stiffness},
            {"damping", cl.Damping},
            {"windScale", cl.WindScale}
        };
    }

    if (e->ParticleEmitter) {
        const auto& pe = *e->ParticleEmitter;
        node["particleEmitter"] = {
            {"enabled", pe.Enabled},
            {"maxParticles", pe.MaxParticles},
            {"emissionRate", pe.EmissionRate},
            {"lifetime", pe.Lifetime},
            {"startSpeed", pe.StartSpeed},
            {"startSize", pe.StartSize},
            {"gravityScale", pe.GravityScale},
            {"startColor", Vec4ToJson(pe.StartColor)}
        };
    }

    if (e->Animator) {
        const auto& an = *e->Animator;
        json animJson = {
            {"enabled", an.Enabled},
            {"playing", an.Playing},
            {"controllerName", an.ControllerName},
            {"currentState", an.CurrentState},
            {"speed", an.Speed},
            {"blendWeight", an.BlendWeight},
            {"rootMotion", an.RootMotion},
            {"blendTreeMode", static_cast<int>(an.BlendMode)},
            {"blendParamX", an.BlendParamX},
            {"blendParamY", an.BlendParamY},
            {"additiveClipName", an.AdditiveClipName},
            {"additiveWeight", an.AdditiveWeight},
            {"ikEnabled", an.IKEnabled},
            {"lookAtTargetId", an.LookAtTargetId.IsValid() ? json(an.LookAtTargetId.ToString()) : json(nullptr)},
            {"lookAtWeight", an.LookAtWeight},
            {"leftFootIKWeight", an.LeftFootIKWeight},
            {"rightFootIKWeight", an.RightFootIKWeight},
            {"springStiffness", an.SpringStiffness},
            {"springDamping", an.SpringDamping},
            {"springGravityScale", an.SpringGravityScale},
            {"crossFadeDuration", an.CrossFadeDuration}
        };
        if (!an.States.empty()) {
            json statesArr = json::array();
            for (const auto& st : an.States) {
                statesArr.push_back({
                    {"name", st.Name},
                    {"clipName", st.ClipName},
                    {"speed", st.Speed},
                    {"loop", st.Loop}
                });
            }
            animJson["states"] = std::move(statesArr);
        }
        if (!an.Transitions.empty()) {
            json trArr = json::array();
            for (const auto& tr : an.Transitions) {
                trArr.push_back({
                    {"fromState", tr.FromState},
                    {"toState", tr.ToState},
                    {"conditionParam", tr.ConditionParam},
                    {"operator", tr.Operator},
                    {"threshold", tr.Threshold},
                    {"duration", tr.Duration}
                });
            }
            animJson["transitions"] = std::move(trArr);
        }
        node["animator"] = std::move(animJson);
    }

    if (e->CharacterController) {
        const auto& cc = *e->CharacterController;
        node["characterController"] = {
            {"enabled", cc.Enabled},
            {"moveSpeed", cc.MoveSpeed},
            {"sprintMultiplier", cc.SprintMultiplier},
            {"jumpForce", cc.JumpForce},
            {"slopeLimitDeg", cc.SlopeLimitDeg},
            {"stepOffset", cc.StepOffset},
            {"radius", cc.Radius},
            {"height", cc.Height}
        };
    }

    if (e->AudioSource) {
        const auto& a = *e->AudioSource;
        node["audioSource"] = {
            {"enabled", a.Enabled},
            {"clipPath", a.ClipPath},
            {"volume", a.Volume},
            {"pitch", a.Pitch},
            {"loop", a.Loop},
            {"playOnAwake", a.PlayOnAwake},
            {"spatial3D", a.Spatial3D},
            {"minDistance", a.MinDistance},
            {"maxDistance", a.MaxDistance},
            {"mixerGroup", a.MixerGroup},
            {"occlusionEnabled", a.OcclusionEnabled}
        };
    }

    if (e->VideoPlayer) {
        const auto& vp = *e->VideoPlayer;
        node["videoPlayer"] = {
            {"enabled", vp.Enabled},
            {"clipPath", vp.ClipPath},
            {"playing", vp.Playing},
            {"loop", vp.Loop},
            {"volume", vp.Volume},
            {"playbackSpeed", vp.PlaybackSpeed},
            {"currentTime", vp.CurrentTime},
            {"targetMaterialSlot", vp.TargetMaterialSlot}
        };
    }

    if (e->Script) {
        const auto& s = *e->Script;
        node["script"] = {
            {"enabled", s.Enabled},
            {"className", s.ClassName},
            {"scriptAssetPath", s.ScriptAssetPath},
            {"scriptAssetGuid", s.ScriptAssetGuid},
            {"speed", s.Speed},
            {"amplitude", s.Amplitude},
            {"phaseOffset", s.PhaseOffset}
        };
    }

    if (e->UICanvas) {
        const auto& uc = *e->UICanvas;
        node["uiCanvas"] = {
            {"enabled", uc.Enabled},
            {"renderMode", UIRenderModeToString(uc.RenderMode)},
            {"referenceResolution", Vec2ToJson(uc.ReferenceResolution)},
            {"sortOrder", uc.SortOrder}
        };
    }

    if (e->UIElement) {
        const auto& ue = *e->UIElement;
        node["uiElement"] = {
            {"enabled", ue.Enabled},
            {"kind", UIKindToString(ue.Kind)},
            {"anchor", UIAnchorToString(ue.Anchor)},
            {"offset", Vec2ToJson(ue.Offset)},
            {"size", Vec2ToJson(ue.Size)},
            {"text", ue.Text},
            {"fontSize", ue.FontSize},
            {"color", Vec4ToJson(ue.Color)},
            {"bgColor", Vec4ToJson(ue.BgColor)},
            {"progress", ue.Progress},
            {"imageAssetPath", ue.ImageAssetPath},
            {"onClickScriptMethod", ue.OnClickScriptMethod},
            {"interactive", ue.Interactive},
            {"layoutDirection", ue.LayoutDirection},
            {"layoutGap", ue.LayoutGap},
            {"gridColumns", ue.GridColumns},
            {"ninePatchMargins", Vec4ToJson(ue.NinePatchMargins)},
            {"sliderMin", ue.SliderMin},
            {"sliderMax", ue.SliderMax},
            {"sliderValue", ue.SliderValue},
            {"checked", ue.Checked},
            {"placeholder", ue.Placeholder},
            {"localizationKey", ue.LocalizationKey},
            {"focusable", ue.Focusable}
        };
    }

    if (e->NavMeshAgent) {
        const auto& na = *e->NavMeshAgent;
        json naJson = {
            {"enabled", na.Enabled},
            {"speed", na.Speed},
            {"angularSpeed", na.AngularSpeed},
            {"stoppingDistance", na.StoppingDistance},
            {"autoBraking", na.AutoBraking},
            {"destination", na.HasDestination ? Vec3ToJson(na.Destination) : json(nullptr)},
            {"remainingDistance", na.RemainingDistance},
            {"avoidanceEnabled", na.AvoidanceEnabled},
            {"avoidanceRadius", na.AvoidanceRadius},
            {"maxAvoidanceForce", na.MaxAvoidanceForce}
        };
        if (!na.CurrentPath.empty()) {
            json pathArr = json::array();
            for (const auto& pt : na.CurrentPath) {
                pathArr.push_back(Vec3ToJson(pt));
            }
            naJson["currentPath"] = std::move(pathArr);
        }
        node["navMeshAgent"] = std::move(naJson);
    }

    if (e->NavObstacle) {
        const auto& no = *e->NavObstacle;
        node["navObstacle"] = {
            {"enabled", no.Enabled},
            {"shape", ColliderShapeToString(no.Shape)},
            {"size", Vec3ToJson(no.Size)},
            {"radius", no.Radius}
        };
    }

    if (e->SoftBody) {
        const auto& sb = *e->SoftBody;
        node["softBody"] = {
            {"enabled", sb.Enabled},
            {"stiffness", sb.Stiffness},
            {"damping", sb.Damping},
            {"pressure", sb.Pressure},
            {"mass", sb.Mass},
            {"collideTerrain", sb.CollideTerrain}
        };
    }

    if (e->Vehicle) {
        const auto& v = *e->Vehicle;
        node["vehicle"] = {
            {"enabled", v.Enabled},
            {"engineTorque", v.EngineTorque},
            {"maxSpeed", v.MaxSpeed},
            {"steerAngleDeg", v.SteerAngleDeg},
            {"throttle", v.Throttle},
            {"brake", v.Brake},
            {"suspensionRestDist", v.SuspensionRestDist},
            {"suspensionStiffness", v.SuspensionStiffness},
            {"suspensionDamper", v.SuspensionDamper},
            {"wheelRadius", v.WheelRadius}
        };
    }

    if (e->Decal) {
        const auto& dc = *e->Decal;
        node["decal"] = {
            {"enabled", dc.Enabled},
            {"texturePath", dc.TexturePath},
            {"tint", Vec4ToJson(dc.Tint)},
            {"size", Vec3ToJson(dc.Size)},
            {"fadeDistance", dc.FadeDistance}
        };
    }

    if (e->LODGroup) {
        const auto& lg = *e->LODGroup;
        node["lodGroup"] = {
            {"enabled", lg.Enabled},
            {"lod1Distance", lg.Lod1Distance},
            {"lod2Distance", lg.Lod2Distance},
            {"cullDistance", lg.CullDistance},
            {"activeLevel", lg.ActiveLevel}
        };
    }

    if (e->NetReplication) {
        const auto& nr = *e->NetReplication;
        node["netReplication"] = {
            {"enabled", nr.Enabled},
            {"netId", nr.NetId},
            {"ownerPeerId", nr.OwnerPeerId},
            {"priority", nr.Priority},
            {"updateRateHz", nr.UpdateRateHz},
            {"relevancyRadius", nr.RelevancyRadius},
            {"interpolate", nr.Interpolate},
            {"clientPredicted", nr.ClientPredicted},
            {"syncTransform", nr.SyncTransform},
            {"syncPhysics", nr.SyncPhysics}
        };
    }

    SerializeGeneratedExtensionComponentsToJson(*e, node);
    return node;
}

void SerializeEntityNode(const Scene& scene, UUID id, json& outEntities) {
    const EntityData* e = scene.FindEntityData(id);
    if (!e) return;
    outEntities.push_back(EntityDataToJson(*e));
    for (UUID childId : e->Children) {
        SerializeEntityNode(scene, childId, outEntities);
    }
}

void CollectSubtreeEntities(const Scene& scene, UUID id, std::vector<EntityData>& outList) {
    const EntityData* e = scene.FindEntityData(id);
    if (!e) return;
    outList.push_back(*e);
    for (UUID childId : e->Children) {
        CollectSubtreeEntities(scene, childId, outList);
    }
}

void DeserializeEntityComponentsFromJson(const json& node, EntityData* data) {
    if (!data) return;

    if (node.contains("prefabRef") && node["prefabRef"].is_object()) {
        const auto& pr = node["prefabRef"];
        PrefabRefComponent comp;
        comp.PrefabAssetPath = pr.value("prefabAssetPath", "");
        comp.PrefabGuid = pr.value("prefabGuid", "");
        comp.PrefabName = pr.value("prefabName", "");
        comp.SourceEntityId = pr.value("sourceEntityId", "");
        comp.VariantOfGuid = pr.value("variantOfGuid", "");
        if (pr.contains("overrides") && pr["overrides"].is_array()) {
            for (const auto& ov : pr["overrides"]) {
                if (!ov.is_object()) continue;
                PrefabOverrideEntry entry;
                entry.TargetSourceEntityId = ov.value("targetSourceEntityId", "");
                entry.Path = ov.value("path", "");
                entry.ValueJson = ov.contains("value") ? ov["value"].dump() : "null";
                comp.Overrides.push_back(std::move(entry));
            }
        }
        data->PrefabRef = std::move(comp);
    }

    if (node.contains("meshRenderer") && node["meshRenderer"].is_object()) {
        const auto& m = node["meshRenderer"];
        MeshRendererComponent comp;
        comp.Enabled = m.value("enabled", true);
        comp.MeshType = StringToPrimitive(m.value("meshType", "Cube"));
        comp.MeshAssetPath = m.value("meshAssetPath", "");
        comp.MeshAssetGuid = m.value("meshAssetGuid", "");
        comp.MaterialAssetPath = m.value("materialAssetPath", "");
        comp.MaterialAssetGuid = m.value("materialAssetGuid", "");
        comp.AlbedoTexturePath = m.value("albedoTexturePath", "");
        comp.AlbedoTextureGuid = m.value("albedoTextureGuid", "");
        comp.NormalMapPath = m.value("normalMapPath", "");
        comp.RoughnessMapPath = m.value("roughnessMapPath", "");
        comp.MetallicMapPath = m.value("metallicMapPath", "");
        comp.AOMapPath = m.value("aoMapPath", "");
        comp.EmissiveMapPath = m.value("emissiveMapPath", "");
        comp.VideoTexturePath = m.value("videoTexturePath", "");
        comp.SkeletonBoneCount = m.value("skeletonBoneCount", 0);
        comp.AlbedoColor = JsonToVec4(m.value("albedoColor", json::array()), {0.82f, 0.84f, 0.88f, 1.0f});
        comp.Metallic = m.value("metallic", 0.15f);
        comp.Roughness = m.value("roughness", 0.45f);
        comp.Clearcoat = m.value("clearcoat", 0.0f);
        comp.NormalStrength = m.value("normalStrength", 1.0f);
        comp.TextureTiling = JsonToVec2(m.value("textureTiling", json::array()), {1.0f, 1.0f});
        comp.EmissiveColor = JsonToVec3(m.value("emissiveColor", json::array()), {0.0f, 0.0f, 0.0f});
        comp.EmissiveStrength = m.value("emissiveStrength", 0.0f);
        comp.CastShadows = m.value("castShadows", true);
        comp.ReceiveShadows = m.value("receiveShadows", true);
        comp.DoubleSided = m.value("doubleSided", false);
        if (m.contains("heightmapData") && m["heightmapData"].is_array()) {
            comp.HeightmapData = JsonToFloatVector(m["heightmapData"]);
            comp.HeightmapWidth = m.value("heightmapWidth", 0);
            comp.HeightmapDepth = m.value("heightmapDepth", 0);
        }
        if (m.contains("splatmapWeights") && m["splatmapWeights"].is_array()) {
            comp.SplatmapWeights = JsonToFloatVector(m["splatmapWeights"]);
        }
        if (m.contains("foliageInstances") && m["foliageInstances"].is_array()) {
            for (const auto& fj : m["foliageInstances"]) {
                if (!fj.is_object()) continue;
                TerrainFoliageInstance fi;
                fi.Id = fj.value("id", "");
                fi.Kind = fj.value("kind", "PineTree");
                fi.Position = JsonToVec3(fj.value("position", json::array()), {0.0f, 0.0f, 0.0f});
                fi.RotationYDeg = fj.value("rotationYDeg", 0.0f);
                fi.Scale = fj.value("scale", 1.0f);
                fi.Tint = JsonToVec3(fj.value("tint", json::array()), {0.25f, 0.55f, 0.28f});
                comp.FoliageInstances.push_back(std::move(fi));
            }
        }
        data->MeshRenderer = std::move(comp);
    }

    if (node.contains("camera") && node["camera"].is_object()) {
        const auto& c = node["camera"];
        CameraComponent comp;
        comp.Enabled = c.value("enabled", true);
        comp.Primary = c.value("primary", false);
        comp.FieldOfView = c.value("fov", 60.0f);
        comp.NearClip = c.value("nearClip", 0.1f);
        comp.FarClip = c.value("farClip", 500.0f);
        comp.ClearColor = JsonToVec4(c.value("clearColor", json::array()), {0.09f, 0.10f, 0.13f, 1.0f});
        if (c.contains("followTargetId") && c["followTargetId"].is_string()) {
            comp.FollowTargetId = UUID::FromString(c["followTargetId"].get<std::string>());
        }
        comp.FollowOffset = JsonToVec3(c.value("followOffset", json::array()), {0.0f, 2.8f, 6.2f});
        comp.FollowDamping = c.value("followDamping", 6.5f);
        comp.LookAtTarget = c.value("lookAtTarget", true);
        data->Camera = comp;
    }

    if (node.contains("directionalLight") && node["directionalLight"].is_object()) {
        const auto& d = node["directionalLight"];
        DirectionalLightComponent comp;
        comp.Enabled = d.value("enabled", true);
        comp.Color = JsonToVec3(d.value("color", json::array()), {1.0f, 0.96f, 0.90f});
        comp.Intensity = d.value("intensity", 1.6f);
        comp.CastShadows = d.value("castShadows", true);
        comp.UseKelvin = d.value("useKelvin", false);
        comp.Kelvin = d.value("kelvin", 5800.0f);
        comp.ShadowSoftness = d.value("shadowSoftness", 0.62f);
        comp.ShadowBias = d.value("shadowBias", 0.00045f);
        data->DirectionalLight = comp;
    }

    if (node.contains("pointLight") && node["pointLight"].is_object()) {
        const auto& p = node["pointLight"];
        PointLightComponent comp;
        comp.Enabled = p.value("enabled", true);
        comp.Color = JsonToVec3(p.value("color", json::array()), {0.4f, 0.72f, 1.0f});
        comp.Intensity = p.value("intensity", 3.0f);
        comp.Range = p.value("range", 12.0f);
        comp.CastShadows = p.value("castShadows", false);
        comp.UseKelvin = p.value("useKelvin", false);
        comp.Kelvin = p.value("kelvin", 4200.0f);
        comp.ShadowSoftness = p.value("shadowSoftness", 0.50f);
        comp.ShadowBias = p.value("shadowBias", 0.0005f);
        comp.StaticShadow = p.value("staticShadow", false);
        data->PointLight = comp;
    }

    if (node.contains("spotLight") && node["spotLight"].is_object()) {
        const auto& s = node["spotLight"];
        SpotLightComponent comp;
        comp.Enabled = s.value("enabled", true);
        comp.Color = JsonToVec3(s.value("color", json::array()), {1.0f, 0.88f, 0.72f});
        comp.Intensity = s.value("intensity", 5.5f);
        comp.Range = s.value("range", 18.0f);
        comp.InnerConeDeg = s.value("innerConeDeg", 18.0f);
        comp.OuterConeDeg = s.value("outerConeDeg", 38.0f);
        comp.CastShadows = s.value("castShadows", true);
        comp.UseKelvin = s.value("useKelvin", true);
        comp.Kelvin = s.value("kelvin", 4800.0f);
        comp.ShadowSoftness = s.value("shadowSoftness", 0.65f);
        comp.ShadowBias = s.value("shadowBias", 0.0005f);
        comp.StaticShadow = s.value("staticShadow", false);
        data->SpotLight = comp;
    }

    if (node.contains("lightProbe") && node["lightProbe"].is_object()) {
        const auto& lp = node["lightProbe"];
        LightProbeComponent comp;
        comp.Enabled = lp.value("enabled", true);
        comp.Intensity = lp.value("intensity", 1.0f);
        comp.Range = lp.value("range", 14.0f);
        comp.SkyTint = JsonToVec3(lp.value("skyTint", json::array()), {0.45f, 0.65f, 0.95f});
        comp.GroundTint = JsonToVec3(lp.value("groundTint", json::array()), {0.28f, 0.24f, 0.20f});
        comp.ProbeResolution = lp.value("probeResolution", 64);
        data->LightProbe = comp;
    }

    if (node.contains("rigidbody") && node["rigidbody"].is_object()) {
        const auto& rb = node["rigidbody"];
        RigidbodyComponent comp;
        comp.Enabled = rb.value("enabled", true);
        comp.Type = StringToBodyType(rb.value("bodyType", "Dynamic"));
        comp.Mass = rb.value("mass", 1.0f);
        comp.Drag = rb.value("drag", 0.05f);
        comp.AngularDrag = rb.value("angularDrag", 0.15f);
        comp.UseGravity = rb.value("useGravity", true);
        comp.UseBuoyancy = rb.value("useBuoyancy", false);
        comp.BuoyancyDensity = rb.value("buoyancyDensity", 0.55f);
        comp.CcdEnabled = rb.value("ccdEnabled", false);
        if (rb.contains("freezeRotation") && rb["freezeRotation"].is_array() && rb["freezeRotation"].size() >= 3) {
            comp.FreezeRotation = glm::bvec3(
                rb["freezeRotation"][0].is_boolean() ? rb["freezeRotation"][0].get<bool>() : false,
                rb["freezeRotation"][1].is_boolean() ? rb["freezeRotation"][1].get<bool>() : false,
                rb["freezeRotation"][2].is_boolean() ? rb["freezeRotation"][2].get<bool>() : false);
        }
        comp.Velocity = JsonToVec3(rb.value("velocity", json::array()), {0.0f, 0.0f, 0.0f});
        comp.AngularVelocity = JsonToVec3(rb.value("angularVelocity", json::array()), {0.0f, 0.0f, 0.0f});
        data->Rigidbody = comp;
    }

    if (node.contains("collider") && node["collider"].is_object()) {
        const auto& col = node["collider"];
        ColliderComponent comp;
        comp.Enabled = col.value("enabled", true);
        comp.Shape = StringToColliderShape(col.value("shape", "Box"));
        comp.Size = JsonToVec3(col.value("size", json::array()), {1.0f, 1.0f, 1.0f});
        comp.Center = JsonToVec3(col.value("center", json::array()), {0.0f, 0.0f, 0.0f});
        comp.Radius = col.value("radius", 0.5f);
        comp.Height = col.value("height", 2.0f);
        comp.IsTrigger = col.value("isTrigger", false);
        comp.Material.DynamicFriction = col.value("dynamicFriction", 0.45f);
        comp.Material.StaticFriction = col.value("staticFriction", 0.55f);
        comp.Material.Restitution = col.value("restitution", 0.35f);
        data->Collider = comp;
    }

    if (node.contains("joint") && node["joint"].is_object()) {
        const auto& j = node["joint"];
        JointComponent comp;
        comp.Enabled = j.value("enabled", true);
        if (j.contains("type")) comp.Type = ParseJointType(j["type"]);
        if (j.contains("connectedEntityId") && j["connectedEntityId"].is_string()) {
            comp.ConnectedEntityId = UUID::FromString(j["connectedEntityId"].get<std::string>());
        }
        comp.RestLength = j.value("restLength", 2.5f);
        comp.Stiffness = j.value("stiffness", 45.0f);
        comp.Damping = j.value("damping", 4.0f);
        comp.Anchor = JsonToVec3(j.value("anchor", json::array()), {0.0f, 0.0f, 0.0f});
        comp.Axis = JsonToVec3(j.value("axis", json::array()), {0.0f, 1.0f, 0.0f});
        comp.BreakForce = j.value("breakForce", 0.0f);
        data->Joint = comp;
    }

    if (node.contains("cloth") && node["cloth"].is_object()) {
        const auto& cl = node["cloth"];
        ClothComponent comp;
        comp.Enabled = cl.value("enabled", true);
        comp.GridWidth = cl.value("gridWidth", 8);
        comp.GridHeight = cl.value("gridHeight", 6);
        comp.Spacing = cl.value("spacing", 0.25f);
        comp.Stiffness = cl.value("stiffness", 0.88f);
        comp.Damping = cl.value("damping", 0.04f);
        comp.WindScale = cl.value("windScale", 1.0f);
        data->Cloth = comp;
    }

    if (node.contains("particleEmitter") && node["particleEmitter"].is_object()) {
        const auto& pe = node["particleEmitter"];
        ParticleEmitterComponent comp;
        comp.Enabled = pe.value("enabled", true);
        comp.MaxParticles = pe.value("maxParticles", 120);
        comp.EmissionRate = pe.value("emissionRate", 28.0f);
        comp.Lifetime = pe.value("lifetime", 1.8f);
        comp.StartSpeed = pe.value("startSpeed", 3.2f);
        comp.StartSize = pe.value("startSize", 0.12f);
        comp.GravityScale = pe.value("gravityScale", 0.45f);
        comp.StartColor = JsonToVec4(pe.value("startColor", json::array()), {1.0f, 0.62f, 0.22f, 1.0f});
        data->ParticleEmitter = comp;
    }

    if (node.contains("animator") && node["animator"].is_object()) {
        const auto& an = node["animator"];
        AnimatorComponent comp;
        comp.Enabled = an.value("enabled", true);
        comp.Playing = an.value("playing", true);
        comp.ControllerName = an.value("controllerName", "DefaultStateMachine");
        comp.CurrentState = an.value("currentState", "Idle");
        comp.Speed = an.value("speed", 1.0f);
        comp.BlendWeight = an.value("blendWeight", 0.0f);
        comp.RootMotion = an.value("rootMotion", false);
        const int rawBlendMode = an.contains("blendTreeMode") && an["blendTreeMode"].is_number_integer()
            ? an["blendTreeMode"].get<int>()
            : static_cast<int>(BlendTreeMode::Blend1D);
        if (rawBlendMode >= 0 && rawBlendMode <= static_cast<int>(BlendTreeMode::Blend2D)) {
            comp.BlendMode = static_cast<BlendTreeMode>(rawBlendMode);
        } else {
            comp.BlendMode = BlendTreeMode::Blend1D;
        }
        comp.BlendParamX = an.value("blendParamX", 0.0f);
        comp.BlendParamY = an.value("blendParamY", 0.0f);
        comp.AdditiveClipName = an.value("additiveClipName", "");
        comp.AdditiveWeight = an.value("additiveWeight", 0.0f);
        comp.IKEnabled = an.value("ikEnabled", true);
        if (an.contains("lookAtTargetId") && an["lookAtTargetId"].is_string()) {
            comp.LookAtTargetId = UUID::FromString(an["lookAtTargetId"].get<std::string>());
        }
        comp.LookAtWeight = an.value("lookAtWeight", 0.0f);
        comp.LeftFootIKWeight = an.value("leftFootIKWeight", 0.0f);
        comp.RightFootIKWeight = an.value("rightFootIKWeight", 0.0f);
        comp.SpringStiffness = an.value("springStiffness", 120.0f);
        comp.SpringDamping = an.value("springDamping", 14.0f);
        comp.SpringGravityScale = an.value("springGravityScale", 0.25f);
        comp.CrossFadeDuration = an.value("crossFadeDuration", 0.2f);
        if (an.contains("states") && an["states"].is_array()) {
            for (const auto& sj : an["states"]) {
                if (!sj.is_object()) continue;
                AnimatorStateNode st;
                st.Name = sj.value("name", "Idle");
                st.ClipName = sj.value("clipName", "Idle");
                st.Speed = sj.value("speed", 1.0f);
                st.Loop = sj.value("loop", true);
                comp.States.push_back(std::move(st));
            }
        }
        if (an.contains("transitions") && an["transitions"].is_array()) {
            for (const auto& tj : an["transitions"]) {
                if (!tj.is_object()) continue;
                AnimatorTransition tr;
                tr.FromState = tj.value("fromState", "Idle");
                tr.ToState = tj.value("toState", "Walk");
                tr.ConditionParam = tj.value("conditionParam", "speed");
                tr.Operator = tj.value("operator", ">");
                tr.Threshold = tj.value("threshold", 0.1f);
                tr.Duration = tj.value("duration", 0.2f);
                comp.Transitions.push_back(std::move(tr));
            }
        }
        data->Animator = std::move(comp);
    }

    if (node.contains("characterController") && node["characterController"].is_object()) {
        const auto& cc = node["characterController"];
        CharacterControllerComponent comp;
        comp.Enabled = cc.value("enabled", true);
        comp.MoveSpeed = cc.value("moveSpeed", 5.5f);
        comp.SprintMultiplier = cc.value("sprintMultiplier", 1.65f);
        comp.JumpForce = cc.value("jumpForce", 6.2f);
        comp.SlopeLimitDeg = cc.value("slopeLimitDeg", 45.0f);
        comp.StepOffset = cc.value("stepOffset", 0.35f);
        comp.Radius = cc.value("radius", 0.4f);
        comp.Height = cc.value("height", 1.8f);
        data->CharacterController = comp;
    }

    if (node.contains("audioSource") && node["audioSource"].is_object()) {
        const auto& a = node["audioSource"];
        AudioSourceComponent comp;
        comp.Enabled = a.value("enabled", true);
        comp.ClipPath = a.value("clipPath", "");
        comp.Volume = a.value("volume", 0.8f);
        comp.Pitch = a.value("pitch", 1.0f);
        comp.Loop = a.value("loop", false);
        comp.PlayOnAwake = a.value("playOnAwake", true);
        comp.Spatial3D = a.value("spatial3D", true);
        comp.MinDistance = a.value("minDistance", 1.0f);
        comp.MaxDistance = a.value("maxDistance", 24.0f);
        comp.MixerGroup = a.value("mixerGroup", "SFX");
        comp.OcclusionEnabled = a.value("occlusionEnabled", true);
        data->AudioSource = comp;
    }

    if (node.contains("videoPlayer") && node["videoPlayer"].is_object()) {
        const auto& vp = node["videoPlayer"];
        VideoPlayerComponent comp;
        comp.Enabled = vp.value("enabled", true);
        comp.ClipPath = vp.value("clipPath", "");
        comp.Playing = vp.value("playing", false);
        comp.Loop = vp.value("loop", true);
        comp.Volume = vp.value("volume", 0.8f);
        comp.PlaybackSpeed = vp.value("playbackSpeed", 1.0f);
        comp.CurrentTime = vp.value("currentTime", 0.0);
        comp.TargetMaterialSlot = vp.value("targetMaterialSlot", "Albedo");
        data->VideoPlayer = comp;
    }

    if (node.contains("script") && node["script"].is_object()) {
        const auto& s = node["script"];
        ScriptComponent comp;
        comp.Enabled = s.value("enabled", true);
        comp.ClassName = s.value("className", "SpinCube");
        comp.ScriptAssetPath = s.value("scriptAssetPath", "");
        comp.ScriptAssetGuid = s.value("scriptAssetGuid", "");
        comp.Speed = s.value("speed", 45.0f);
        comp.Amplitude = s.value("amplitude", 0.5f);
        comp.PhaseOffset = s.value("phaseOffset", 0.0f);
        data->Script = comp;
    }

    if (node.contains("uiCanvas") && node["uiCanvas"].is_object()) {
        const auto& uc = node["uiCanvas"];
        UICanvasComponent comp;
        comp.Enabled = uc.value("enabled", true);
        comp.RenderMode = StringToUIRenderMode(uc.value("renderMode", "ScreenSpaceOverlay"));
        comp.ReferenceResolution = JsonToVec2(uc.value("referenceResolution", json::array()), {1280.0f, 720.0f});
        comp.SortOrder = uc.value("sortOrder", 0);
        data->UICanvas = comp;
    }

    if (node.contains("uiElement") && node["uiElement"].is_object()) {
        const auto& ue = node["uiElement"];
        UIElementComponent comp;
        comp.Enabled = ue.value("enabled", true);
        comp.Kind = StringToUIKind(ue.value("kind", "Text"));
        comp.Anchor = StringToUIAnchor(ue.value("anchor", "TopLeft"));
        comp.Offset = JsonToVec2(ue.value("offset", json::array()), {24.0f, 24.0f});
        comp.Size = JsonToVec2(ue.value("size", json::array()), {220.0f, 44.0f});
        comp.Text = ue.value("text", "HUD Label");
        comp.FontSize = ue.value("fontSize", 16.0f);
        comp.Color = JsonToVec4(ue.value("color", json::array()), {0.94f, 0.96f, 0.99f, 1.0f});
        comp.BgColor = JsonToVec4(ue.value("bgColor", json::array()), {0.05f, 0.07f, 0.09f, 0.85f});
        comp.Progress = ue.value("progress", 1.0f);
        comp.ImageAssetPath = ue.value("imageAssetPath", "");
        comp.OnClickScriptMethod = ue.value("onClickScriptMethod", "");
        comp.Interactive = ue.value("interactive", false);
        comp.LayoutDirection = ue.value("layoutDirection", "Column");
        comp.LayoutGap = ue.value("layoutGap", 6.0f);
        comp.GridColumns = ue.value("gridColumns", 2);
        comp.NinePatchMargins = JsonToVec4(ue.value("ninePatchMargins", json::array()), {12.0f, 12.0f, 12.0f, 12.0f});
        comp.SliderMin = ue.value("sliderMin", 0.0f);
        comp.SliderMax = ue.value("sliderMax", 100.0f);
        comp.SliderValue = ue.value("sliderValue", 50.0f);
        comp.Checked = ue.value("checked", false);
        comp.Placeholder = ue.value("placeholder", "");
        comp.LocalizationKey = ue.value("localizationKey", "");
        comp.Focusable = ue.value("focusable", false);
        data->UIElement = std::move(comp);
    }

    if (node.contains("navMeshAgent") && node["navMeshAgent"].is_object()) {
        const auto& na = node["navMeshAgent"];
        NavMeshAgentComponent comp;
        comp.Enabled = na.value("enabled", true);
        comp.Speed = na.value("speed", 3.5f);
        comp.AngularSpeed = na.value("angularSpeed", 180.0f);
        comp.StoppingDistance = na.value("stoppingDistance", 0.6f);
        comp.AutoBraking = na.value("autoBraking", true);
        comp.AvoidanceEnabled = na.value("avoidanceEnabled", true);
        comp.AvoidanceRadius = na.value("avoidanceRadius", 0.65f);
        comp.MaxAvoidanceForce = na.value("maxAvoidanceForce", 2.5f);
        if (na.contains("destination") && na["destination"].is_array()) {
            comp.HasDestination = true;
            comp.Destination = JsonToVec3(na["destination"], {0.0f, 0.0f, 0.0f});
        }
        comp.RemainingDistance = na.value("remainingDistance", 0.0f);
        if (na.contains("currentPath") && na["currentPath"].is_array()) {
            for (const auto& pt : na["currentPath"]) {
                comp.CurrentPath.push_back(JsonToVec3(pt, {0.0f, 0.0f, 0.0f}));
            }
        }
        data->NavMeshAgent = std::move(comp);
    }

    if (node.contains("navObstacle") && node["navObstacle"].is_object()) {
        const auto& no = node["navObstacle"];
        NavObstacleComponent comp;
        comp.Enabled = no.value("enabled", true);
        comp.Shape = StringToColliderShape(no.value("shape", "Box"));
        comp.Size = JsonToVec3(no.value("size", json::array()), {1.5f, 2.0f, 1.5f});
        comp.Radius = no.value("radius", 0.8f);
        data->NavObstacle = comp;
    }

    if (node.contains("softBody") && node["softBody"].is_object()) {
        const auto& sb = node["softBody"];
        SoftBodyComponent comp;
        comp.Enabled = sb.value("enabled", true);
        comp.Stiffness = sb.value("stiffness", 0.72f);
        comp.Damping = sb.value("damping", 0.06f);
        comp.Pressure = sb.value("pressure", 1.15f);
        comp.Mass = sb.value("mass", 1.0f);
        comp.CollideTerrain = sb.value("collideTerrain", true);
        data->SoftBody = comp;
    }

    if (node.contains("vehicle") && node["vehicle"].is_object()) {
        const auto& v = node["vehicle"];
        VehicleComponent comp;
        comp.Enabled = v.value("enabled", true);
        comp.EngineTorque = v.value("engineTorque", 1400.0f);
        comp.MaxSpeed = v.value("maxSpeed", 32.0f);
        comp.SteerAngleDeg = v.value("steerAngleDeg", 0.0f);
        comp.Throttle = v.value("throttle", 0.0f);
        comp.Brake = v.value("brake", 0.0f);
        comp.SuspensionRestDist = v.value("suspensionRestDist", 0.45f);
        comp.SuspensionStiffness = v.value("suspensionStiffness", 38.0f);
        comp.SuspensionDamper = v.value("suspensionDamper", 4.2f);
        comp.WheelRadius = v.value("wheelRadius", 0.36f);
        data->Vehicle = comp;
    }

    if (node.contains("decal") && node["decal"].is_object()) {
        const auto& dc = node["decal"];
        DecalComponent comp;
        comp.Enabled = dc.value("enabled", true);
        comp.TexturePath = dc.value("texturePath", "");
        comp.Tint = JsonToVec4(dc.value("tint", json::array()), {1.0f, 1.0f, 1.0f, 0.92f});
        comp.Size = JsonToVec3(dc.value("size", json::array()), {1.2f, 1.2f, 0.4f});
        comp.FadeDistance = dc.value("fadeDistance", 35.0f);
        data->Decal = comp;
    }

    if (node.contains("lodGroup") && node["lodGroup"].is_object()) {
        const auto& lg = node["lodGroup"];
        LODGroupComponent comp;
        comp.Enabled = lg.value("enabled", true);
        comp.Lod1Distance = lg.value("lod1Distance", 18.0f);
        comp.Lod2Distance = lg.value("lod2Distance", 42.0f);
        comp.CullDistance = lg.value("cullDistance", 95.0f);
        comp.ActiveLevel = lg.value("activeLevel", 0);
        data->LODGroup = comp;
    }

    if (node.contains("netReplication") && node["netReplication"].is_object()) {
        const auto& nr = node["netReplication"];
        NetReplicationComponent comp;
        comp.Enabled = nr.value("enabled", true);
        comp.NetId = nr.value("netId", uint32_t{1001});
        comp.OwnerPeerId = nr.value("ownerPeerId", "server");
        comp.Priority = nr.value("priority", 2.0f);
        comp.UpdateRateHz = nr.value("updateRateHz", 20);
        comp.RelevancyRadius = nr.value("relevancyRadius", 32.0f);
        comp.Interpolate = nr.value("interpolate", true);
        comp.ClientPredicted = nr.value("clientPredicted", true);
        comp.SyncTransform = nr.value("syncTransform", true);
        comp.SyncPhysics = nr.value("syncPhysics", true);
        data->NetReplication = std::move(comp);
    }

    DeserializeGeneratedExtensionComponentsFromJson(node, data);
}

} // namespace

std::string SceneSerializer::SerializeToString(const Scene& scene) {
    json root;
    root["version"] = CURRENT_SCENE_SCHEMA_VERSION;
    root["sceneName"] = scene.GetName();

    const auto& env = scene.GetEnvironment();
    root["environment"] = {
        {"qualityPreset", QualityPresetToString(env.Quality)},
        {"mode", SkyModeToString(env.Mode)},
        {"autoAdvanceTime", env.AutoAdvanceTime},
        {"timeOfDayHours", env.TimeOfDayHours},
        {"dayLengthSeconds", env.DayLengthSeconds},
        {"timeScale", env.TimeScale},
        {"sunAzimuthDeg", env.SunAzimuthDeg},
        {"skyboxRotationDeg", env.SkyboxRotationDeg},
        {"skyboxIntensity", env.SkyboxIntensity},
        {"environmentHdriPath", env.EnvironmentHdriPath},
        {"useCustomAmbientColors", env.UseCustomAmbientColors},
        {"ambientSkyColor", Vec3ToJson(env.AmbientSkyColor)},
        {"ambientEquatorColor", Vec3ToJson(env.AmbientEquatorColor)},
        {"ambientGroundColor", Vec3ToJson(env.AmbientGroundColor)},
        {"fogEnabled", env.FogEnabled},
        {"fogDensity", env.FogDensity},
        {"fogHeightFalloff", env.FogHeightFalloff},
        {"volumetricFogStrength", env.VolumetricFogStrength},
        {"ambientIntensity", env.AmbientIntensity},
        {"sunIntensityMultiplier", env.SunIntensityMultiplier},
        {"exposure", env.Exposure},
        {"cloudCoverage", env.CloudCoverage},
        {"cloudDensity", env.CloudDensity},
        {"cloudSpeed", env.CloudSpeed},
        {"cloudAltitude", env.CloudAltitude},
        {"cloudTint", Vec3ToJson(env.CloudTint)},
        {"weather", WeatherToString(env.Weather)},
        {"weatherIntensity", env.WeatherIntensity},
        {"windDirection", Vec3ToJson(env.WindDirection)},
        {"windSpeed", env.WindSpeed},
        {"shadows", {
            {"enabled", env.Shadows.Enabled},
            {"preset", ShadowPresetToString(env.Shadows.Preset)},
            {"cascadeCount", env.Shadows.CascadeCount},
            {"resolution", env.Shadows.Resolution},
            {"maxDistance", env.Shadows.MaxDistance},
            {"fadeDistance", env.Shadows.FadeDistance},
            {"cascadeSplitLambda", env.Shadows.CascadeSplitLambda},
            {"softnessPCSS", env.Shadows.SoftnessPCSS},
            {"crispMode", env.Shadows.CrispMode},
            {"bias", env.Shadows.Bias},
            {"normalBias", env.Shadows.NormalBias},
            {"contactShadows", env.Shadows.ContactShadows},
            {"contactShadowLength", env.Shadows.ContactShadowLength},
            {"frustumCulling", env.Shadows.FrustumCulling},
            {"staticCacheEnabled", env.Shadows.StaticCacheEnabled},
            {"staticCacheIntervalFrames", env.Shadows.StaticCacheIntervalFrames},
            {"dynamicResolutionScale", env.Shadows.DynamicResolutionScale}
        }},
        {"postProcess", {
            {"hdrEnabled", env.PostProcess.HDREnabled},
            {"toneMappingMode", ToneMappingToString(env.PostProcess.ToneMapper)},
            {"bloomEnabled", env.PostProcess.BloomEnabled},
            {"bloomIntensity", env.PostProcess.BloomIntensity},
            {"bloomThreshold", env.PostProcess.BloomThreshold},
            {"bloomRadius", env.PostProcess.BloomRadius},
            {"bloomScatter", env.PostProcess.BloomScatter},
            {"ssaoEnabled", env.PostProcess.SSAOEnabled},
            {"ssaoIntensity", env.PostProcess.SSAOIntensity},
            {"ssaoRadius", env.PostProcess.SSAORadius},
            {"ssaoHalfRes", env.PostProcess.SSAOHalfRes},
            {"ssrEnabled", env.PostProcess.SSREnabled},
            {"ssrIntensity", env.PostProcess.SSRIntensity},
            {"giStrength", env.PostProcess.GIStrength},
            {"volumetricHalfRes", env.PostProcess.VolumetricHalfRes},
            {"lightShaftsIntensity", env.PostProcess.LightShaftsIntensity},
            {"colorSaturation", env.PostProcess.ColorSaturation},
            {"colorContrast", env.PostProcess.ColorContrast},
            {"colorGamma", env.PostProcess.ColorGamma},
            {"colorTemperature", env.PostProcess.ColorTemperature},
            {"dofEnabled", env.PostProcess.DoFEnabled},
            {"dofFocusDistance", env.PostProcess.DoFFocusDistance},
            {"dofAperture", env.PostProcess.DoFAperture},
            {"vignetteIntensity", env.PostProcess.VignetteIntensity},
            {"chromaticAberration", env.PostProcess.ChromaticAberration},
            {"filmGrain", env.PostProcess.FilmGrain},
            {"ssgiEnabled", env.PostProcess.SSGIEnabled},
            {"ssgiIntensity", env.PostProcess.SSGIIntensity},
            {"voxelGiEnabled", env.PostProcess.VoxelGIEnabled},
            {"taaEnabled", env.PostProcess.TaaEnabled},
            {"taaBlendFactor", env.PostProcess.TaaBlendFactor},
            {"taaJitterScale", env.PostProcess.TaaJitterScale},
            {"volumetricFogEnabled", env.PostProcess.VolumetricFogEnabled},
            {"volumetricFogSteps", env.PostProcess.VolumetricFogSteps},
            {"gpuOcclusionCulling", env.PostProcess.GpuOcclusionCulling},
            {"dynamicResolutionEnabled", env.PostProcess.DynamicResolutionEnabled},
            {"dynamicResolutionMin", env.PostProcess.DynamicResolutionMin},
            {"targetFrameMs", env.PostProcess.TargetFrameMs}
        }},
        {"water", {
            {"enabled", env.Water.Enabled},
            {"waterLevel", env.Water.WaterLevel},
            {"waveAmplitude", env.Water.WaveAmplitude},
            {"waveFrequency", env.Water.WaveFrequency},
            {"waveSpeed", env.Water.WaveSpeed},
            {"waterClarity", env.Water.WaterClarity},
            {"foamStrength", env.Water.FoamStrength},
            {"shallowColor", Vec3ToJson(env.Water.ShallowColor)},
            {"deepColor", Vec3ToJson(env.Water.DeepColor)}
        }}
    };

    if (const auto& navOpt = scene.GetNavMesh(); navOpt.has_value()) {
        const auto& nav = *navOpt;
        json linksArr = json::array();
        for (const auto& lnk : nav.OffMeshLinks) {
            linksArr.push_back({
                {"id", lnk.Id},
                {"start", Vec3ToJson(lnk.Start)},
                {"end", Vec3ToJson(lnk.End)},
                {"bidirectional", lnk.Bidirectional},
                {"costOverride", lnk.CostOverride}
            });
        }
        root["navMesh"] = {
            {"version", nav.Version},
            {"cellSize", nav.CellSize},
            {"gridWidth", nav.GridWidth},
            {"gridDepth", nav.GridDepth},
            {"originX", nav.OriginX},
            {"originZ", nav.OriginZ},
            {"walkable", nav.Walkable},
            {"heights", nav.Heights},
            {"walkableCount", nav.WalkableCount},
            {"offMeshLinks", std::move(linksArr)},
            {"bakedAt", nav.BakedAt}
        };
    }

    root["entities"] = json::array();
    for (UUID rootId : scene.GetRootEntities()) {
        SerializeEntityNode(scene, rootId, root["entities"]);
    }

    return root.dump(2);
}

bool SceneSerializer::DeserializeFromString(const std::string& jsonText, Scene& outScene) {
    json root;
    try {
        root = json::parse(jsonText);
    } catch (...) {
        return false;
    }

    if (!root.is_object() || !root.contains("entities") || !root["entities"].is_array()) {
        return false;
    }

    outScene.Clear();
    outScene.SetName(root.value("sceneName", "UntitledScene"));

    if (root.contains("environment") && root["environment"].is_object()) {
        const auto& ej = root["environment"];
        auto& env = outScene.GetEnvironmentMutable();
        env.Quality = StringToQualityPreset(ej.value("qualityPreset", "High"));
        env.Mode = StringToSkyMode(ej.value("mode", "DynamicDayNight"));
        env.AutoAdvanceTime = ej.value("autoAdvanceTime", true);
        env.TimeOfDayHours = ej.value("timeOfDayHours", 10.5f);
        env.DayLengthSeconds = ej.value("dayLengthSeconds", 120.0f);
        env.TimeScale = ej.value("timeScale", 1.0f);
        env.SunAzimuthDeg = ej.value("sunAzimuthDeg", 38.0f);
        env.SkyboxRotationDeg = ej.value("skyboxRotationDeg", 0.0f);
        env.SkyboxIntensity = ej.value("skyboxIntensity", 1.0f);
        env.EnvironmentHdriPath = ej.value("environmentHdriPath", "");
        env.UseCustomAmbientColors = ej.value("useCustomAmbientColors", false);
        if (ej.contains("ambientSkyColor")) env.AmbientSkyColor = JsonToVec3(ej["ambientSkyColor"], env.AmbientSkyColor);
        if (ej.contains("ambientEquatorColor")) env.AmbientEquatorColor = JsonToVec3(ej["ambientEquatorColor"], env.AmbientEquatorColor);
        if (ej.contains("ambientGroundColor")) env.AmbientGroundColor = JsonToVec3(ej["ambientGroundColor"], env.AmbientGroundColor);
        env.FogEnabled = ej.value("fogEnabled", true);
        env.FogDensity = ej.value("fogDensity", 0.012f);
        env.FogHeightFalloff = ej.value("fogHeightFalloff", 0.08f);
        env.VolumetricFogStrength = ej.value("volumetricFogStrength", 0.32f);
        env.AmbientIntensity = ej.value("ambientIntensity", 0.95f);
        env.SunIntensityMultiplier = ej.value("sunIntensityMultiplier", 1.0f);
        env.Exposure = ej.value("exposure", 1.0f);
        env.CloudCoverage = ej.value("cloudCoverage", 0.36f);
        env.CloudDensity = ej.value("cloudDensity", 0.72f);
        env.CloudSpeed = ej.value("cloudSpeed", 1.0f);
        env.CloudAltitude = ej.value("cloudAltitude", 1.0f);
        if (ej.contains("cloudTint")) env.CloudTint = JsonToVec3(ej["cloudTint"], env.CloudTint);
        env.Weather = StringToWeather(ej.value("weather", "Clear"));
        env.WeatherIntensity = ej.value("weatherIntensity", 0.0f);
        if (ej.contains("windDirection")) env.WindDirection = JsonToVec3(ej["windDirection"], env.WindDirection);
        env.WindSpeed = ej.value("windSpeed", 2.8f);

        if (ej.contains("shadows") && ej["shadows"].is_object()) {
            const auto& sj = ej["shadows"];
            env.Shadows.Enabled = sj.value("enabled", true);
            env.Shadows.Preset = StringToShadowPreset(sj.value("preset", "High"));
            env.Shadows.CascadeCount = sj.value("cascadeCount", 4);
            env.Shadows.Resolution = sj.value("resolution", 2048);
            env.Shadows.MaxDistance = sj.value("maxDistance", 90.0f);
            env.Shadows.FadeDistance = sj.value("fadeDistance", 78.0f);
            env.Shadows.CascadeSplitLambda = sj.value("cascadeSplitLambda", 0.72f);
            env.Shadows.SoftnessPCSS = sj.value("softnessPCSS", 0.28f);
            env.Shadows.CrispMode = sj.value("crispMode", true);
            env.Shadows.Bias = sj.value("bias", 0.00028f);
            env.Shadows.NormalBias = sj.value("normalBias", 0.012f);
            env.Shadows.ContactShadows = sj.value("contactShadows", true);
            env.Shadows.ContactShadowLength = sj.value("contactShadowLength", 0.35f);
            env.Shadows.FrustumCulling = sj.value("frustumCulling", true);
            env.Shadows.StaticCacheEnabled = sj.value("staticCacheEnabled", true);
            env.Shadows.StaticCacheIntervalFrames = sj.value("staticCacheIntervalFrames", 8);
            env.Shadows.DynamicResolutionScale = sj.value("dynamicResolutionScale", false);
        }
        if (ej.contains("postProcess") && ej["postProcess"].is_object()) {
            const auto& pj = ej["postProcess"];
            env.PostProcess.HDREnabled = pj.value("hdrEnabled", true);
            env.PostProcess.ToneMapper = StringToToneMapping(pj.value("toneMappingMode", "AgX"));
            env.PostProcess.BloomEnabled = pj.value("bloomEnabled", true);
            env.PostProcess.BloomIntensity = pj.value("bloomIntensity", 0.24f);
            env.PostProcess.BloomThreshold = pj.value("bloomThreshold", 1.18f);
            env.PostProcess.BloomRadius = pj.value("bloomRadius", 0.45f);
            env.PostProcess.BloomScatter = pj.value("bloomScatter", 0.52f);
            env.PostProcess.SSAOEnabled = pj.value("ssaoEnabled", true);
            env.PostProcess.SSAOIntensity = pj.value("ssaoIntensity", 0.42f);
            env.PostProcess.SSAORadius = pj.value("ssaoRadius", 0.65f);
            env.PostProcess.SSAOHalfRes = pj.value("ssaoHalfRes", true);
            env.PostProcess.SSREnabled = pj.value("ssrEnabled", true);
            env.PostProcess.SSRIntensity = pj.value("ssrIntensity", 0.30f);
            env.PostProcess.GIStrength = pj.value("giStrength", 0.46f);
            env.PostProcess.VolumetricHalfRes = pj.value("volumetricHalfRes", true);
            env.PostProcess.LightShaftsIntensity = pj.value("lightShaftsIntensity", 0.18f);
            env.PostProcess.ColorSaturation = pj.value("colorSaturation", 1.04f);
            env.PostProcess.ColorContrast = pj.value("colorContrast", 1.02f);
            env.PostProcess.ColorGamma = pj.value("colorGamma", 2.2f);
            env.PostProcess.ColorTemperature = pj.value("colorTemperature", 0.0f);
            env.PostProcess.DoFEnabled = pj.value("dofEnabled", false);
            env.PostProcess.DoFFocusDistance = pj.value("dofFocusDistance", 12.0f);
            env.PostProcess.DoFAperture = pj.value("dofAperture", 0.35f);
            env.PostProcess.VignetteIntensity = pj.value("vignetteIntensity", 0.14f);
            env.PostProcess.ChromaticAberration = pj.value("chromaticAberration", 0.06f);
            env.PostProcess.FilmGrain = pj.value("filmGrain", 0.04f);
            env.PostProcess.SSGIEnabled = pj.value("ssgiEnabled", false);
            env.PostProcess.SSGIIntensity = pj.value("ssgiIntensity", 0.45f);
            env.PostProcess.VoxelGIEnabled = pj.value("voxelGiEnabled", false);
            env.PostProcess.TaaEnabled = pj.value("taaEnabled", true);
            env.PostProcess.TaaBlendFactor = pj.value("taaBlendFactor", 0.88f);
            env.PostProcess.TaaJitterScale = pj.value("taaJitterScale", 0.75f);
            env.PostProcess.VolumetricFogEnabled = pj.value("volumetricFogEnabled", true);
            env.PostProcess.VolumetricFogSteps = pj.value("volumetricFogSteps", 16);
            env.PostProcess.GpuOcclusionCulling = pj.value("gpuOcclusionCulling", true);
            env.PostProcess.DynamicResolutionEnabled = pj.value("dynamicResolutionEnabled", false);
            env.PostProcess.DynamicResolutionMin = pj.value("dynamicResolutionMin", 0.55f);
            env.PostProcess.TargetFrameMs = pj.value("targetFrameMs", 16.6f);
        }
        if (ej.contains("water") && ej["water"].is_object()) {
            const auto& wj = ej["water"];
            env.Water.Enabled = wj.value("enabled", true);
            env.Water.WaterLevel = wj.value("waterLevel", -0.35f);
            env.Water.WaveAmplitude = wj.value("waveAmplitude", 0.14f);
            env.Water.WaveFrequency = wj.value("waveFrequency", 0.85f);
            env.Water.WaveSpeed = wj.value("waveSpeed", 1.15f);
            env.Water.WaterClarity = wj.value("waterClarity", 0.72f);
            env.Water.FoamStrength = wj.value("foamStrength", 0.45f);
            if (wj.contains("shallowColor")) env.Water.ShallowColor = JsonToVec3(wj["shallowColor"], env.Water.ShallowColor);
            if (wj.contains("deepColor")) env.Water.DeepColor = JsonToVec3(wj["deepColor"], env.Water.DeepColor);
        }
    }

    if (root.contains("navMesh") && root["navMesh"].is_object()) {
        const auto& nj = root["navMesh"];
        NavMeshBakeData nav;
        nav.Version = nj.value("version", 1);
        nav.CellSize = nj.value("cellSize", 0.75f);
        nav.GridWidth = nj.value("gridWidth", 0);
        nav.GridDepth = nj.value("gridDepth", 0);
        nav.OriginX = nj.value("originX", 0.0f);
        nav.OriginZ = nj.value("originZ", 0.0f);
        if (nj.contains("walkable") && nj["walkable"].is_array()) {
            nav.Walkable = JsonToByteVector(nj["walkable"]);
        }
        if (nj.contains("heights") && nj["heights"].is_array()) {
            nav.Heights = JsonToFloatVector(nj["heights"]);
        }
        if (nj.contains("offMeshLinks") && nj["offMeshLinks"].is_array()) {
            for (const auto& lj : nj["offMeshLinks"]) {
                if (!lj.is_object()) continue;
                NavMeshOffMeshLink lnk;
                lnk.Id = lj.value("id", "");
                lnk.Start = JsonToVec3(lj.value("start", json::array()), {0.0f, 0.0f, 0.0f});
                lnk.End = JsonToVec3(lj.value("end", json::array()), {0.0f, 0.0f, 0.0f});
                lnk.Bidirectional = lj.value("bidirectional", true);
                lnk.CostOverride = lj.value("costOverride", 1.5f);
                nav.OffMeshLinks.push_back(std::move(lnk));
            }
        }
        nav.WalkableCount = nj.value("walkableCount", 0);
        nav.BakedAt = nj.value("bakedAt", "");
        outScene.SetNavMesh(nav);
    }

    std::vector<std::pair<UUID, UUID>> pendingParents;

    for (const auto& node : root["entities"]) {
        if (!node.is_object()) continue;
        const UUID id = UUID::FromString(node.value("id", ""));
        const std::string name = node.value("name", "Entity");
        Entity entity = outScene.CreateEntityWithUUID(id, name);
        EntityData* data = entity.Data();
        if (!data) continue;

        data->Tag = node.value("tag", "Default");
        data->Active = node.value("active", true);

        if (node.contains("parentId") && node["parentId"].is_string()) {
            UUID parentId = UUID::FromString(node["parentId"].get<std::string>());
            if (parentId.IsValid()) {
                pendingParents.emplace_back(data->Id, parentId);
            }
        }

        if (node.contains("transform") && node["transform"].is_object()) {
            const auto& t = node["transform"];
            data->Transform.Position = JsonToVec3(t.value("position", json::array()), {0.0f, 0.0f, 0.0f});
            data->Transform.RotationEulerDeg = JsonToVec3(t.value("rotation", json::array()), {0.0f, 0.0f, 0.0f});
            data->Transform.Scale = JsonToVec3(t.value("scale", json::array()), {1.0f, 1.0f, 1.0f});
        }

        DeserializeEntityComponentsFromJson(node, data);
    }

    for (const auto& [childId, parentId] : pendingParents) {
        outScene.SetParent(childId, parentId);
    }

    return true;
}

std::string SceneSerializer::SerializePrefabToString(const Scene& scene, UUID rootEntityId, const std::string& prefabName) {
    std::vector<EntityData> subtree;
    CollectSubtreeEntities(scene, rootEntityId, subtree);
    if (subtree.empty()) return "{}";

    subtree[0].ParentId = UUID{0};
    const std::string resolvedName = prefabName.empty() ? subtree[0].Name : prefabName;

    json entitiesJson = json::array();
    for (const auto& e : subtree) {
        entitiesJson.push_back(EntityDataToJson(e));
    }

    json prefab{
        {"version", CURRENT_PREFAB_SCHEMA_VERSION},
        {"guid", UUID{}.ToString()},
        {"name", resolvedName},
        {"rootEntityId", subtree[0].Id.ToString()},
        {"entities", std::move(entitiesJson)},
        {"createdAt", "2026-12-04T00:00:00Z"}
    };
    return prefab.dump(2);
}

bool SceneSerializer::DeserializePrefabFromString(const std::string& jsonText, PrefabDocument& outPrefab) {
    json root;
    try {
        root = json::parse(jsonText);
    } catch (...) {
        return false;
    }
    if (!root.is_object() || !root.contains("entities") || !root["entities"].is_array()) {
        return false;
    }

    outPrefab = PrefabDocument{};
    outPrefab.Version = CURRENT_PREFAB_SCHEMA_VERSION;
    outPrefab.Guid = root.value("guid", UUID{}.ToString());
    outPrefab.Name = root.value("name", "Prefab");
    outPrefab.RootEntityId = UUID::FromString(root.value("rootEntityId", ""));
    outPrefab.BasePrefabGuid = root.value("basePrefabGuid", "");
    outPrefab.BasePrefabPath = root.value("basePrefabPath", "");
    if (root.contains("variantOverrides") && root["variantOverrides"].is_array()) {
        for (const auto& ov : root["variantOverrides"]) {
            if (!ov.is_object()) continue;
            PrefabOverrideEntry entry;
            entry.TargetSourceEntityId = ov.value("targetSourceEntityId", "");
            entry.Path = ov.value("path", "");
            entry.ValueJson = ov.contains("value") ? ov["value"].dump() : "null";
            outPrefab.VariantOverrides.push_back(std::move(entry));
        }
    }
    outPrefab.CreatedAt = root.value("createdAt", "");

    for (const auto& node : root["entities"]) {
        if (!node.is_object()) continue;
        EntityData data;
        data.Id = UUID::FromString(node.value("id", ""));
        if (!data.Id.IsValid()) data.Id = UUID{};
        data.Name = node.value("name", "Entity");
        data.Tag = node.value("tag", "Default");
        data.Active = node.value("active", true);
        if (node.contains("parentId") && node["parentId"].is_string()) {
            data.ParentId = UUID::FromString(node["parentId"].get<std::string>());
        }
        if (node.contains("transform") && node["transform"].is_object()) {
            const auto& t = node["transform"];
            data.Transform.Position = JsonToVec3(t.value("position", json::array()), {0.0f, 0.0f, 0.0f});
            data.Transform.RotationEulerDeg = JsonToVec3(t.value("rotation", json::array()), {0.0f, 0.0f, 0.0f});
            data.Transform.Scale = JsonToVec3(t.value("scale", json::array()), {1.0f, 1.0f, 1.0f});
        }
        DeserializeEntityComponentsFromJson(node, &data);
        outPrefab.Entities.push_back(std::move(data));
    }

    if (!outPrefab.RootEntityId.IsValid() && !outPrefab.Entities.empty()) {
        outPrefab.RootEntityId = outPrefab.Entities[0].Id;
    }
    return !outPrefab.Entities.empty() || !outPrefab.BasePrefabPath.empty() || !outPrefab.BasePrefabGuid.empty();
}

UUID SceneSerializer::InstantiatePrefabIntoScene(Scene& scene,
                                                 const PrefabDocument& prefab,
                                                 const std::string& prefabAssetPath,
                                                 const std::optional<glm::vec3>& worldPos,
                                                 UUID parentId) {
    if (prefab.Entities.empty()) return UUID{0};

    std::unordered_map<UUID, UUID> idMap;
    for (const auto& src : prefab.Entities) {
        idMap[src.Id] = UUID{};
    }

    const UUID resolvedRootSrc = idMap.contains(prefab.RootEntityId) ? prefab.RootEntityId : prefab.Entities[0].Id;
    const UUID newRootId = idMap[resolvedRootSrc];

    for (std::size_t i = 0; i < prefab.Entities.size(); ++i) {
        const auto& src = prefab.Entities[i];
        const bool isRoot = (src.Id == resolvedRootSrc || i == 0);
        const UUID newId = idMap[src.Id];

        UUID targetParent = parentId;
        if (!isRoot) {
            targetParent = (src.ParentId.IsValid() && idMap.contains(src.ParentId)) ? idMap[src.ParentId] : newRootId;
        }

        Entity created = scene.CreateEntityWithUUID(newId, src.Name, targetParent);
        EntityData* dst = created.Data();
        if (!dst) continue;

        const UUID savedParent = dst->ParentId;
        const std::vector<UUID> savedChildren = dst->Children;
        *dst = src;
        dst->Id = newId;
        dst->ParentId = savedParent;
        dst->Children = savedChildren;
        dst->PrefabRef = PrefabRefComponent{
            prefabAssetPath,
            prefab.Name,
            src.Id.ToString()
        };
        if (isRoot && worldPos.has_value()) {
            dst->Transform.Position = *worldPos;
        }
    }

    return newRootId;
}

bool SceneSerializer::SaveToFile(const Scene& scene, const std::filesystem::path& filepath) {
    if (filepath.has_parent_path()) {
        std::error_code ec;
        std::filesystem::create_directories(filepath.parent_path(), ec);
        if (ec) return false;
    }
    std::ofstream out(filepath);
    if (!out.is_open()) return false;
    out << SerializeToString(scene);
    return out.good();
}

bool SceneSerializer::LoadFromFile(Scene& outScene, const std::filesystem::path& filepath) {
    std::ifstream in(filepath);
    if (!in.is_open()) return false;
    std::ostringstream ss;
    ss << in.rdbuf();
    return DeserializeFromString(ss.str(), outScene);
}

} // namespace Orvex
