#pragma once

#include "Engine/Core/UUID.h"

#include <glm/glm.hpp>
#include <glm/gtc/matrix_transform.hpp>
#define GLM_ENABLE_EXPERIMENTAL
#include <glm/gtx/quaternion.hpp>

#include <array>
#include <cstdint>
#include <string>
#include <vector>

namespace Orvex {

struct TransformComponent {
    glm::vec3 Position{0.0f, 0.0f, 0.0f};
    glm::vec3 RotationEulerDeg{0.0f, 0.0f, 0.0f};
    glm::vec3 Scale{1.0f, 1.0f, 1.0f};

    [[nodiscard]] glm::mat4 LocalMatrix() const;
};

enum class PrimitiveMeshType {
    Cube = 0,
    Sphere,
    Plane,
    Cylinder,
    Capsule,
    Terrain,
    WaterPlane,
    ClothBanner
};

struct TerrainFoliageInstance {
    std::string Id;
    std::string Kind = "PineTree";
    glm::vec3 Position{0.0f, 0.0f, 0.0f};
    float RotationYDeg = 0.0f;
    float Scale = 1.0f;
    glm::vec3 Tint{0.25f, 0.55f, 0.28f};
};

struct MeshRendererComponent {
    bool Enabled = true;
    PrimitiveMeshType MeshType = PrimitiveMeshType::Cube;
    std::string MeshAssetPath;
    std::string MeshAssetGuid;
    std::string MaterialAssetPath;
    std::string MaterialAssetGuid;
    std::string AlbedoTexturePath;
    std::string AlbedoTextureGuid;
    std::string NormalMapPath;
    std::string RoughnessMapPath;
    std::string MetallicMapPath;
    std::string AOMapPath;
    std::string EmissiveMapPath;
    std::string VideoTexturePath;
    glm::vec4 AlbedoColor{0.82f, 0.84f, 0.88f, 1.0f};
    float Metallic = 0.15f;
    float Roughness = 0.45f;
    float Clearcoat = 0.0f;
    float NormalStrength = 1.0f;
    glm::vec2 TextureTiling{1.0f, 1.0f};
    glm::vec3 EmissiveColor{0.0f, 0.0f, 0.0f};
    float EmissiveStrength = 0.0f;
    bool CastShadows = true;
    bool ReceiveShadows = true;
    bool DoubleSided = false;
    int SkeletonBoneCount = 0;
    std::vector<float> HeightmapData;
    int HeightmapWidth = 0;
    int HeightmapDepth = 0;
    std::vector<float> SplatmapWeights;
    std::vector<TerrainFoliageInstance> FoliageInstances;
};

struct CameraComponent {
    bool Enabled = true;
    bool Primary = false;
    float FieldOfView = 60.0f;
    float NearClip = 0.1f;
    float FarClip = 500.0f;
    glm::vec4 ClearColor{0.09f, 0.10f, 0.13f, 1.0f};
    UUID FollowTargetId{0};
    glm::vec3 FollowOffset{0.0f, 2.8f, 6.2f};
    float FollowDamping = 6.5f;
    bool LookAtTarget = true;
};

struct DirectionalLightComponent {
    bool Enabled = true;
    glm::vec3 Color{1.0f, 0.96f, 0.90f};
    float Intensity = 1.6f;
    bool CastShadows = true;
    bool UseKelvin = false;
    float Kelvin = 5800.0f;
    float ShadowSoftness = 0.62f;
    float ShadowBias = 0.00045f;
};

struct PointLightComponent {
    bool Enabled = true;
    glm::vec3 Color{0.40f, 0.72f, 1.0f};
    float Intensity = 3.0f;
    float Range = 12.0f;
    bool CastShadows = false;
    bool UseKelvin = false;
    float Kelvin = 4200.0f;
    float ShadowSoftness = 0.50f;
    float ShadowBias = 0.0005f;
    bool StaticShadow = false;
};

struct SpotLightComponent {
    bool Enabled = true;
    glm::vec3 Color{1.0f, 0.88f, 0.72f};
    float Intensity = 5.5f;
    float Range = 18.0f;
    float InnerConeDeg = 18.0f;
    float OuterConeDeg = 38.0f;
    bool CastShadows = true;
    bool UseKelvin = true;
    float Kelvin = 4800.0f;
    float ShadowSoftness = 0.65f;
    float ShadowBias = 0.0005f;
    bool StaticShadow = false;
};

struct LightProbeComponent {
    bool Enabled = true;
    float Intensity = 1.0f;
    float Range = 14.0f;
    glm::vec3 SkyTint{0.45f, 0.65f, 0.95f};
    glm::vec3 GroundTint{0.28f, 0.24f, 0.20f};
    int ProbeResolution = 64;
};

enum class BodyType {
    Static = 0,
    Dynamic,
    Kinematic
};

struct PhysicalMaterial {
    float DynamicFriction = 0.45f;
    float StaticFriction = 0.55f;
    float Restitution = 0.35f; // Bounciness [0..1]
};

struct RigidbodyComponent {
    bool Enabled = true;
    BodyType Type = BodyType::Dynamic;
    float Mass = 1.0f;
    float Drag = 0.05f;
    float AngularDrag = 0.15f;
    bool UseGravity = true;
    bool UseBuoyancy = false;
    float BuoyancyDensity = 0.55f;
    bool CcdEnabled = false;
    glm::bvec3 FreezeRotation{false, false, false};
    glm::vec3 Velocity{0.0f, 0.0f, 0.0f};
    glm::vec3 AngularVelocity{0.0f, 0.0f, 0.0f};
    // Interpolation state (transient runtime)
    glm::vec3 PreviousPosition{0.0f, 0.0f, 0.0f};
    glm::vec3 PreviousRotationEulerDeg{0.0f, 0.0f, 0.0f};
};

enum class ColliderShape {
    Box = 0,
    Sphere,
    Capsule,
    Mesh
};

struct ColliderComponent {
    bool Enabled = true;
    ColliderShape Shape = ColliderShape::Box;
    glm::vec3 Size{1.0f, 1.0f, 1.0f};
    glm::vec3 Center{0.0f, 0.0f, 0.0f};
    float Radius = 0.5f;
    float Height = 2.0f;
    bool IsTrigger = false;
    PhysicalMaterial Material;
};

enum class JointType {
    Distance = 0,
    Spring,
    Hinge,
    Fixed,
    BallSocket
};

struct JointComponent {
    bool Enabled = true;
    JointType Type = JointType::Spring;
    UUID ConnectedEntityId{0};
    float RestLength = 2.5f;
    float Stiffness = 45.0f;
    float Damping = 4.0f;
    glm::vec3 Anchor{0.0f, 0.0f, 0.0f};
    glm::vec3 Axis{0.0f, 1.0f, 0.0f};
    float BreakForce = 0.0f;
};

struct ClothComponent {
    bool Enabled = true;
    int GridWidth = 8;
    int GridHeight = 6;
    float Spacing = 0.25f;
    float Stiffness = 0.88f;
    float Damping = 0.04f;
    float WindScale = 1.0f;
};

struct ParticleEmitterComponent {
    bool Enabled = true;
    int MaxParticles = 120;
    float EmissionRate = 28.0f;
    float Lifetime = 1.8f;
    float StartSpeed = 3.2f;
    float StartSize = 0.12f;
    float GravityScale = 0.45f;
    glm::vec4 StartColor{1.0f, 0.62f, 0.22f, 1.0f};
};

enum class BlendTreeMode {
    None = 0,
    Blend1D,
    Blend2D
};

struct AnimatorStateNode {
    std::string Name = "Idle";
    std::string ClipName = "Idle";
    float Speed = 1.0f;
    bool Loop = true;
};

struct AnimatorTransition {
    std::string FromState = "Idle";
    std::string ToState = "Walk";
    std::string ConditionParam = "speed";
    std::string Operator = ">";
    float Threshold = 0.1f;
    float Duration = 0.2f;
};

struct AnimatorComponent {
    bool Enabled = true;
    bool Playing = true;
    std::string ControllerName = "DefaultStateMachine";
    std::string CurrentState = "Idle";
    float Speed = 1.0f;
    float BlendWeight = 0.0f; // 0 = Idle/Walk, 1 = Run/Action
    BlendTreeMode BlendMode = BlendTreeMode::Blend1D;
    float BlendParamX = 0.0f;
    float BlendParamY = 0.0f;
    std::string AdditiveClipName;
    float AdditiveWeight = 0.0f;
    bool IKEnabled = true;
    UUID LookAtTargetId{0};
    float LookAtWeight = 0.0f;
    float LeftFootIKWeight = 0.0f;
    float RightFootIKWeight = 0.0f;
    float SpringStiffness = 120.0f;
    float SpringDamping = 14.0f;
    float SpringGravityScale = 0.25f;
    bool RootMotion = false;
    float NormalizedTime = 0.0f;
    float CrossFadeDuration = 0.2f;
    std::vector<AnimatorStateNode> States;
    std::vector<AnimatorTransition> Transitions;
};

struct CharacterControllerComponent {
    bool Enabled = true;
    float MoveSpeed = 5.5f;
    float SprintMultiplier = 1.65f;
    float JumpForce = 6.2f;
    float SlopeLimitDeg = 45.0f;
    float StepOffset = 0.35f;
    float Radius = 0.4f;
    float Height = 1.8f;
    bool Grounded = false;
    glm::vec3 MoveVelocity{0.0f, 0.0f, 0.0f};
};

struct AudioSourceComponent {
    bool Enabled = true;
    std::string ClipPath;
    float Volume = 0.8f;
    float Pitch = 1.0f;
    bool Loop = false;
    bool PlayOnAwake = true;
    bool Spatial3D = true;
    float MinDistance = 1.0f;
    float MaxDistance = 24.0f;
    bool IsPlaying = false;
    std::string MixerGroup = "SFX";
    bool OcclusionEnabled = true;
};

struct VideoPlayerComponent {
    bool Enabled = true;
    std::string ClipPath;
    bool Playing = false;
    bool Loop = true;
    float Volume = 0.8f;
    float PlaybackSpeed = 1.0f;
    double CurrentTime = 0.0;
    std::string TargetMaterialSlot = "Albedo";
};

struct ScriptComponent {
    bool Enabled = true;
    std::string ClassName = "SpinCube";
    std::string ScriptAssetPath; // Optional path to .cs script
    std::string ScriptAssetGuid;
    float Speed = 45.0f;
    float Amplitude = 0.5f;
    float PhaseOffset = 0.0f;
};

struct PrefabOverrideEntry {
    std::string TargetSourceEntityId;
    std::string Path;
    std::string ValueJson;
};

struct PrefabRefComponent {
    std::string PrefabAssetPath;
    std::string PrefabGuid;
    std::string PrefabName;
    std::string SourceEntityId;
    std::string VariantOfGuid;
    std::vector<PrefabOverrideEntry> Overrides;
};

enum class UICanvasRenderMode {
    ScreenSpaceOverlay = 0,
    WorldSpace
};

struct UICanvasComponent {
    bool Enabled = true;
    UICanvasRenderMode RenderMode = UICanvasRenderMode::ScreenSpaceOverlay;
    glm::vec2 ReferenceResolution{1280.0f, 720.0f};
    int SortOrder = 0;
};

enum class UIElementKind {
    Panel = 0,
    Text,
    Image,
    Button,
    ProgressBar,
    RadialProgress,
    DialogueBox,
    FlexContainer,
    GridContainer,
    NinePatch,
    Slider,
    Checkbox,
    TextInput,
    RichText
};

enum class UIAnchorPreset {
    TopLeft = 0,
    TopCenter,
    TopRight,
    Center,
    BottomLeft,
    BottomCenter,
    BottomRight
};

struct UIElementComponent {
    bool Enabled = true;
    UIElementKind Kind = UIElementKind::Text;
    UIAnchorPreset Anchor = UIAnchorPreset::TopLeft;
    glm::vec2 Offset{24.0f, 24.0f};
    glm::vec2 Size{220.0f, 44.0f};
    std::string Text = "HUD Label";
    float FontSize = 16.0f;
    glm::vec4 Color{0.94f, 0.96f, 0.99f, 1.0f};
    glm::vec4 BgColor{0.05f, 0.07f, 0.09f, 0.85f};
    float Progress = 1.0f;
    std::string ImageAssetPath;
    std::string OnClickScriptMethod;
    bool Interactive = false;
    std::string LayoutDirection = "Column";
    float LayoutGap = 6.0f;
    int GridColumns = 2;
    glm::vec4 NinePatchMargins{12.0f, 12.0f, 12.0f, 12.0f};
    float SliderMin = 0.0f;
    float SliderMax = 100.0f;
    float SliderValue = 50.0f;
    bool Checked = false;
    std::string Placeholder;
    std::string LocalizationKey;
    bool Focusable = false;
};

struct NavMeshAgentComponent {
    bool Enabled = true;
    float Speed = 3.5f;
    float AngularSpeed = 180.0f;
    float StoppingDistance = 0.6f;
    bool AutoBraking = true;
    bool HasDestination = false;
    glm::vec3 Destination{0.0f, 0.0f, 0.0f};
    std::vector<glm::vec3> CurrentPath;
    float RemainingDistance = 0.0f;
    bool AvoidanceEnabled = true;
    float AvoidanceRadius = 0.65f;
    float MaxAvoidanceForce = 2.5f;
};

struct NavMeshOffMeshLink {
    std::string Id;
    glm::vec3 Start{0.0f, 0.0f, 0.0f};
    glm::vec3 End{0.0f, 0.0f, 0.0f};
    bool Bidirectional = true;
    float CostOverride = 1.5f;
};

struct NavMeshBakeData {
    int Version = 1;
    float CellSize = 0.75f;
    int GridWidth = 0;
    int GridDepth = 0;
    float OriginX = 0.0f;
    float OriginZ = 0.0f;
    std::vector<uint8_t> Walkable;
    std::vector<float> Heights;
    int WalkableCount = 0;
    std::vector<NavMeshOffMeshLink> OffMeshLinks;
    std::string BakedAt;
};

struct NavObstacleComponent {
    bool Enabled = true;
    ColliderShape Shape = ColliderShape::Box;
    glm::vec3 Size{1.5f, 2.0f, 1.5f};
    float Radius = 0.8f;
};

struct SoftBodyComponent {
    bool Enabled = true;
    float Stiffness = 0.72f;
    float Damping = 0.06f;
    float Pressure = 1.15f;
    float Mass = 1.0f;
    bool CollideTerrain = true;
};

struct VehicleComponent {
    bool Enabled = true;
    float EngineTorque = 1400.0f;
    float MaxSpeed = 32.0f;
    float SteerAngleDeg = 0.0f;
    float Throttle = 0.0f;
    float Brake = 0.0f;
    float SuspensionRestDist = 0.45f;
    float SuspensionStiffness = 38.0f;
    float SuspensionDamper = 4.2f;
    float WheelRadius = 0.36f;
    std::array<float, 4> WheelCompressions{{0.0f, 0.0f, 0.0f, 0.0f}};
    int GroundedWheelCount = 0;
};

struct DecalComponent {
    bool Enabled = true;
    std::string TexturePath;
    glm::vec4 Tint{1.0f, 1.0f, 1.0f, 0.92f};
    glm::vec3 Size{1.2f, 1.2f, 0.4f};
    float FadeDistance = 35.0f;
};

struct LODGroupComponent {
    bool Enabled = true;
    float Lod1Distance = 18.0f;
    float Lod2Distance = 42.0f;
    float CullDistance = 95.0f;
    int ActiveLevel = 0;
};

struct NetReplicationComponent {
    bool Enabled = true;
    uint32_t NetId = 1001;
    std::string OwnerPeerId = "server";
    float Priority = 2.0f;
    int UpdateRateHz = 20;
    float RelevancyRadius = 32.0f;
    bool Interpolate = true;
    bool ClientPredicted = true;
    bool SyncTransform = true;
    bool SyncPhysics = true;
};

} // namespace Orvex

#include "Engine/Scene/GeneratedComponents.h"

