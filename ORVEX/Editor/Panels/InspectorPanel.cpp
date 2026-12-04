#include "Editor/Panels/InspectorPanel.h"
#include "Engine/Scene/Environment.h"

#include <imgui.h>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>

namespace Orvex {

void InspectorPanel::Render(Scene& scene, UUID selectedEntityId, bool readOnly) {
    ImGui::Begin("Inspector");

    if (ImGui::BeginTabBar("InspectorTabs")) {
        if (ImGui::BeginTabItem("Entity")) {
            EntityData* entity = selectedEntityId.IsValid() ? scene.FindEntityData(selectedEntityId) : nullptr;
            if (!entity) {
                ImGui::TextDisabled("Select an entity in Scene Hierarchy or 3D Viewport.");
            } else {
                if (readOnly) ImGui::BeginDisabled();

                char nameBuf[128]{};
                std::strncpy(nameBuf, entity->Name.c_str(), sizeof(nameBuf) - 1);
                if (ImGui::InputText("Name", nameBuf, sizeof(nameBuf))) {
                    entity->Name = nameBuf;
                }
                ImGui::Checkbox("Active", &entity->Active);
                ImGui::TextDisabled("UUID: %s", entity->Id.ToString().c_str());

                ImGui::Separator();

                if (ImGui::CollapsingHeader("Transform", ImGuiTreeNodeFlags_DefaultOpen)) {
                    ImGui::DragFloat3("Position", &entity->Transform.Position.x, 0.05f);
                    ImGui::DragFloat3("Rotation", &entity->Transform.RotationEulerDeg.x, 0.5f);
                    if (ImGui::DragFloat3("Scale", &entity->Transform.Scale.x, 0.05f, 0.01f, 100.0f)) {
                        entity->Transform.Scale.x = std::max(0.01f, entity->Transform.Scale.x);
                        entity->Transform.Scale.y = std::max(0.01f, entity->Transform.Scale.y);
                        entity->Transform.Scale.z = std::max(0.01f, entity->Transform.Scale.z);
                    }
                    if (ImGui::SmallButton("Reset Transform")) {
                        entity->Transform = TransformComponent{};
                    }
                }

                if (entity->MeshRenderer && ImGui::CollapsingHeader("MeshRenderer", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& mr = *entity->MeshRenderer;
                    ImGui::Checkbox("Enabled##Mesh", &mr.Enabled);
                    const char* shapes[] = {
                        "Cube", "Sphere", "Plane", "Cylinder", "Capsule", "Terrain", "WaterPlane", "ClothBanner"
                    };
                    int current = static_cast<int>(mr.MeshType);
                    if (ImGui::Combo("Mesh Type", &current, shapes, 8)) {
                        mr.MeshType = static_cast<PrimitiveMeshType>(current);
                    }
                    ImGui::ColorEdit4("Albedo Color", &mr.AlbedoColor.x);
                    ImGui::SliderFloat("Metallic", &mr.Metallic, 0.0f, 1.0f);
                    ImGui::SliderFloat("Roughness", &mr.Roughness, 0.045f, 1.0f);
                    ImGui::SliderFloat("Clearcoat", &mr.Clearcoat, 0.0f, 1.0f);
                    ImGui::SliderFloat("Normal Strength", &mr.NormalStrength, 0.0f, 2.0f);
                    ImGui::DragFloat2("Texture Tiling", &mr.TextureTiling.x, 0.1f, 0.1f, 64.0f);
                    ImGui::ColorEdit3("Emissive", &mr.EmissiveColor.x);
                    ImGui::DragFloat("Emissive Strength", &mr.EmissiveStrength, 0.05f, 0.0f, 20.0f);
                    ImGui::Checkbox("Cast Shadows", &mr.CastShadows);
                    ImGui::Checkbox("Receive Shadows", &mr.ReceiveShadows);
                    ImGui::Checkbox("Double Sided", &mr.DoubleSided);
                    if (ImGui::SmallButton("Reset##Mesh")) mr = MeshRendererComponent{};
                    ImGui::SameLine();
                    if (ImGui::SmallButton("Remove MeshRenderer")) entity->MeshRenderer.reset();
                }

                if (entity->Camera && ImGui::CollapsingHeader("Camera", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& cam = *entity->Camera;
                    ImGui::Checkbox("Enabled##Cam", &cam.Enabled);
                    ImGui::Checkbox("Primary Camera", &cam.Primary);
                    ImGui::SliderFloat("FOV", &cam.FieldOfView, 20.0f, 120.0f);
                    if (ImGui::DragFloat("Near Clip", &cam.NearClip, 0.01f, 0.01f, 10.0f)) {
                        cam.NearClip = std::clamp(cam.NearClip, 0.01f, std::max(0.02f, cam.FarClip - 0.5f));
                    }
                    if (ImGui::DragFloat("Far Clip", &cam.FarClip, 1.0f, 10.0f, 5000.0f)) {
                        cam.FarClip = std::max(cam.NearClip + 0.5f, cam.FarClip);
                    }
                    ImGui::ColorEdit4("Clear Color", &cam.ClearColor.x);
                    ImGui::DragFloat3("Follow Offset", &cam.FollowOffset.x, 0.1f);
                    ImGui::SliderFloat("Follow Damping", &cam.FollowDamping, 0.5f, 20.0f);
                    ImGui::Checkbox("Look At Target", &cam.LookAtTarget);
                    if (ImGui::SmallButton("Reset##Cam")) cam = CameraComponent{};
                    ImGui::SameLine();
                    if (ImGui::SmallButton("Remove Camera")) entity->Camera.reset();
                }

                if (entity->DirectionalLight && ImGui::CollapsingHeader("DirectionalLight", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& dl = *entity->DirectionalLight;
                    ImGui::Checkbox("Enabled##DirLight", &dl.Enabled);
                    ImGui::Checkbox("Use Kelvin (K)##DirLight", &dl.UseKelvin);
                    if (dl.UseKelvin) {
                        if (ImGui::SliderFloat("Color Temp (K)##DirLight", &dl.Kelvin, 1800.0f, 12000.0f, "%.0f K")) {
                            dl.Color = EnvironmentSystem::KelvinToRGB(dl.Kelvin);
                        }
                    }
                    ImGui::ColorEdit3("Color##DirLight", &dl.Color.x);
                    ImGui::DragFloat("Intensity##DirLight", &dl.Intensity, 0.05f, 0.0f, 10.0f);
                    ImGui::Checkbox("Cast Shadows##DirLight", &dl.CastShadows);
                    ImGui::SliderFloat("Shadow Softness##DirLight", &dl.ShadowSoftness, 0.0f, 1.0f);
                    ImGui::SliderFloat("Shadow Bias##DirLight", &dl.ShadowBias, 0.00005f, 0.005f, "%.5f");
                    if (ImGui::SmallButton("Reset##DirLight")) dl = DirectionalLightComponent{};
                    ImGui::SameLine();
                    if (ImGui::SmallButton("Remove DirectionalLight")) entity->DirectionalLight.reset();
                }

                if (entity->PointLight && ImGui::CollapsingHeader("PointLight", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& pl = *entity->PointLight;
                    ImGui::Checkbox("Enabled##PointLight", &pl.Enabled);
                    ImGui::Checkbox("Use Kelvin (K)##PointLight", &pl.UseKelvin);
                    if (pl.UseKelvin) {
                        if (ImGui::SliderFloat("Color Temp (K)##PointLight", &pl.Kelvin, 1800.0f, 12000.0f, "%.0f K")) {
                            pl.Color = EnvironmentSystem::KelvinToRGB(pl.Kelvin);
                        }
                    }
                    ImGui::ColorEdit3("Color##PointLight", &pl.Color.x);
                    ImGui::DragFloat("Intensity##PointLight", &pl.Intensity, 0.05f, 0.0f, 40.0f);
                    ImGui::DragFloat("Range##PointLight", &pl.Range, 0.25f, 0.5f, 100.0f);
                    ImGui::Checkbox("Cast Shadows##PointLight", &pl.CastShadows);
                    ImGui::Checkbox("Static Shadow Cache##PointLight", &pl.StaticShadow);
                    ImGui::SliderFloat("Shadow Softness##PointLight", &pl.ShadowSoftness, 0.0f, 1.0f);
                    ImGui::SliderFloat("Shadow Bias##PointLight", &pl.ShadowBias, 0.00005f, 0.005f, "%.5f");
                    if (ImGui::SmallButton("Reset##PointLight")) pl = PointLightComponent{};
                    ImGui::SameLine();
                    if (ImGui::SmallButton("Remove PointLight")) entity->PointLight.reset();
                }

                if (entity->SpotLight && ImGui::CollapsingHeader("SpotLight", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& sl = *entity->SpotLight;
                    ImGui::Checkbox("Enabled##SpotLight", &sl.Enabled);
                    ImGui::Checkbox("Use Kelvin (K)##SpotLight", &sl.UseKelvin);
                    if (sl.UseKelvin) {
                        if (ImGui::SliderFloat("Color Temp (K)##SpotLight", &sl.Kelvin, 1800.0f, 12000.0f, "%.0f K")) {
                            sl.Color = EnvironmentSystem::KelvinToRGB(sl.Kelvin);
                        }
                    }
                    ImGui::ColorEdit3("Color##SpotLight", &sl.Color.x);
                    ImGui::DragFloat("Intensity##SpotLight", &sl.Intensity, 0.1f, 0.0f, 60.0f);
                    ImGui::DragFloat("Range##SpotLight", &sl.Range, 0.25f, 0.5f, 120.0f);
                    if (ImGui::SliderFloat("Inner Cone (deg)", &sl.InnerConeDeg, 1.0f, 80.0f)) {
                        sl.OuterConeDeg = std::max(sl.OuterConeDeg, sl.InnerConeDeg + 1.0f);
                    }
                    if (ImGui::SliderFloat("Outer Cone (deg)", &sl.OuterConeDeg, 2.0f, 88.0f)) {
                        sl.InnerConeDeg = std::min(sl.InnerConeDeg, sl.OuterConeDeg - 1.0f);
                    }
                    ImGui::Checkbox("Cast Shadows##SpotLight", &sl.CastShadows);
                    ImGui::Checkbox("Static Shadow Cache##SpotLight", &sl.StaticShadow);
                    ImGui::SliderFloat("Shadow Softness##SpotLight", &sl.ShadowSoftness, 0.0f, 1.0f);
                    ImGui::SliderFloat("Shadow Bias##SpotLight", &sl.ShadowBias, 0.00005f, 0.005f, "%.5f");
                    if (ImGui::SmallButton("Reset##SpotLight")) sl = SpotLightComponent{};
                    ImGui::SameLine();
                    if (ImGui::SmallButton("Remove SpotLight")) entity->SpotLight.reset();
                }

                if (entity->LightProbe && ImGui::CollapsingHeader("LightProbe (GI)", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& lp = *entity->LightProbe;
                    ImGui::Checkbox("Enabled##LightProbe", &lp.Enabled);
                    ImGui::SliderFloat("GI Intensity##LightProbe", &lp.Intensity, 0.0f, 5.0f);
                    ImGui::DragFloat("Influence Range##LightProbe", &lp.Range, 0.5f, 1.0f, 120.0f);
                    ImGui::ColorEdit3("Sky Tint##LightProbe", &lp.SkyTint.x);
                    ImGui::ColorEdit3("Ground Bounce##LightProbe", &lp.GroundTint.x);
                    ImGui::SliderInt("Bake Resolution", &lp.ProbeResolution, 16, 256);
                    if (ImGui::SmallButton("Reset##LightProbe")) lp = LightProbeComponent{};
                    ImGui::SameLine();
                    if (ImGui::SmallButton("Remove LightProbe")) entity->LightProbe.reset();
                }

                if (entity->Rigidbody && ImGui::CollapsingHeader("Rigidbody", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& rb = *entity->Rigidbody;
                    ImGui::Checkbox("Enabled##RB", &rb.Enabled);
                    const char* types[] = {"Static", "Dynamic", "Kinematic"};
                    int bodyIdx = static_cast<int>(rb.Type);
                    if (ImGui::Combo("Body Type", &bodyIdx, types, 3)) {
                        rb.Type = static_cast<BodyType>(bodyIdx);
                    }
                    if (ImGui::DragFloat("Mass", &rb.Mass, 0.1f, 0.01f, 1000.0f)) {
                        rb.Mass = std::max(0.01f, rb.Mass);
                    }
                    ImGui::SliderFloat("Drag", &rb.Drag, 0.0f, 5.0f);
                    ImGui::SliderFloat("Angular Drag", &rb.AngularDrag, 0.0f, 5.0f);
                    ImGui::Checkbox("Use Gravity", &rb.UseGravity);
                    ImGui::Checkbox("Use Buoyancy", &rb.UseBuoyancy);
                    ImGui::SliderFloat("Buoyancy Density", &rb.BuoyancyDensity, 0.1f, 3.0f);
                    if (ImGui::SmallButton("Remove Rigidbody")) entity->Rigidbody.reset();
                }

                if (entity->Collider && ImGui::CollapsingHeader("Collider", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& col = *entity->Collider;
                    ImGui::Checkbox("Enabled##Col", &col.Enabled);
                    const char* shapes[] = {"Box", "Sphere", "Capsule", "Mesh"};
                    int shapeIdx = static_cast<int>(col.Shape);
                    if (ImGui::Combo("Shape", &shapeIdx, shapes, 4)) {
                        col.Shape = static_cast<ColliderShape>(shapeIdx);
                    }
                    ImGui::DragFloat3("Center", &col.Center.x, 0.05f);
                    ImGui::DragFloat3("Size", &col.Size.x, 0.05f, 0.05f, 100.0f);
                    ImGui::DragFloat("Radius", &col.Radius, 0.05f, 0.05f, 50.0f);
                    ImGui::DragFloat("Height", &col.Height, 0.05f, 0.1f, 50.0f);
                    ImGui::Checkbox("Is Trigger", &col.IsTrigger);
                    ImGui::SliderFloat("Friction", &col.Material.DynamicFriction, 0.0f, 1.0f);
                    ImGui::SliderFloat("Restitution", &col.Material.Restitution, 0.0f, 1.0f);
                    if (ImGui::SmallButton("Remove Collider")) entity->Collider.reset();
                }

                if (entity->Joint && ImGui::CollapsingHeader("Joint", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& j = *entity->Joint;
                    ImGui::Checkbox("Enabled##Joint", &j.Enabled);
                    const char* jointTypes[] = {"Distance", "Spring", "Hinge"};
                    int jIdx = static_cast<int>(j.Type);
                    if (ImGui::Combo("Joint Type", &jIdx, jointTypes, 3)) {
                        j.Type = static_cast<JointType>(jIdx);
                    }
                    ImGui::DragFloat("Rest Length", &j.RestLength, 0.05f, 0.05f, 50.0f);
                    ImGui::DragFloat("Stiffness", &j.Stiffness, 1.0f, 0.0f, 500.0f);
                    ImGui::DragFloat("Damping", &j.Damping, 0.1f, 0.0f, 50.0f);
                    if (ImGui::SmallButton("Remove Joint")) entity->Joint.reset();
                }

                if (entity->Cloth && ImGui::CollapsingHeader("Cloth", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& c = *entity->Cloth;
                    ImGui::Checkbox("Enabled##Cloth", &c.Enabled);
                    ImGui::SliderInt("Grid Width", &c.GridWidth, 3, 24);
                    ImGui::SliderInt("Grid Height", &c.GridHeight, 3, 24);
                    ImGui::SliderFloat("Spacing", &c.Spacing, 0.05f, 1.0f);
                    ImGui::SliderFloat("Stiffness", &c.Stiffness, 0.1f, 1.0f);
                    ImGui::SliderFloat("Wind Scale", &c.WindScale, 0.0f, 3.0f);
                    if (ImGui::SmallButton("Remove Cloth")) entity->Cloth.reset();
                }

                if (entity->ParticleEmitter && ImGui::CollapsingHeader("ParticleEmitter", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& pe = *entity->ParticleEmitter;
                    ImGui::Checkbox("Enabled##Particles", &pe.Enabled);
                    ImGui::SliderFloat("Emission Rate", &pe.EmissionRate, 1.0f, 150.0f);
                    ImGui::SliderFloat("Lifetime", &pe.Lifetime, 0.2f, 10.0f);
                    ImGui::SliderFloat("Start Speed", &pe.StartSpeed, 0.0f, 20.0f);
                    ImGui::ColorEdit4("Start Color", &pe.StartColor.x);
                    if (ImGui::SmallButton("Remove ParticleEmitter")) entity->ParticleEmitter.reset();
                }

                if (entity->Animator && ImGui::CollapsingHeader("Animator", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& anim = *entity->Animator;
                    ImGui::Checkbox("Enabled##Anim", &anim.Enabled);
                    ImGui::Checkbox("Playing##Anim", &anim.Playing);
                    ImGui::SliderFloat("Speed##Anim", &anim.Speed, 0.0f, 4.0f);
                    const char* blendModes[] = {"Clip", "1D BlendTree", "2D Freeform"};
                    int bIdx = static_cast<int>(anim.BlendMode);
                    if (ImGui::Combo("Blend Mode", &bIdx, blendModes, 3)) {
                        anim.BlendMode = static_cast<BlendTreeMode>(bIdx);
                    }
                    ImGui::SliderFloat("Blend Weight", &anim.BlendWeight, 0.0f, 1.0f);
                    if (anim.BlendMode == BlendTreeMode::Blend2D) {
                        ImGui::SliderFloat("Blend Param X", &anim.BlendParamX, -1.0f, 1.0f);
                        ImGui::SliderFloat("Blend Param Y", &anim.BlendParamY, -1.0f, 1.0f);
                    }
                    ImGui::SliderFloat("Additive Weight", &anim.AdditiveWeight, 0.0f, 1.0f);
                    ImGui::Checkbox("Enable IK & Spring Motion", &anim.IKEnabled);
                    if (anim.IKEnabled) {
                        ImGui::SliderFloat("Look-At Weight", &anim.LookAtWeight, 0.0f, 1.0f);
                        ImGui::SliderFloat("Spring Stiffness", &anim.SpringStiffness, 10.0f, 400.0f);
                        ImGui::SliderFloat("Spring Damping", &anim.SpringDamping, 1.0f, 50.0f);
                    }
                    ImGui::Checkbox("Root Motion", &anim.RootMotion);
                    ImGui::Text("State: %s", anim.CurrentState.c_str());
                    if (ImGui::SmallButton("Remove Animator")) entity->Animator.reset();
                }

                if (entity->CharacterController && ImGui::CollapsingHeader("CharacterController", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& cc = *entity->CharacterController;
                    ImGui::Checkbox("Enabled##Char", &cc.Enabled);
                    ImGui::DragFloat("Move Speed", &cc.MoveSpeed, 0.25f, 0.5f, 30.0f);
                    ImGui::DragFloat("Jump Force", &cc.JumpForce, 0.25f, 0.5f, 30.0f);
                    ImGui::Text("Grounded: %s", cc.Grounded ? "Yes" : "No");
                    if (ImGui::SmallButton("Remove CharacterController")) entity->CharacterController.reset();
                }

                if (entity->AudioSource && ImGui::CollapsingHeader("AudioSource", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& au = *entity->AudioSource;
                    ImGui::Checkbox("Enabled##Audio", &au.Enabled);
                    char clipBuf[256]{};
                    std::strncpy(clipBuf, au.ClipPath.c_str(), sizeof(clipBuf) - 1);
                    if (ImGui::InputText("Clip Path", clipBuf, sizeof(clipBuf))) au.ClipPath = clipBuf;
                    ImGui::SliderFloat("Volume", &au.Volume, 0.0f, 1.0f);
                    ImGui::SliderFloat("Pitch", &au.Pitch, 0.25f, 3.0f);
                    ImGui::Checkbox("Loop", &au.Loop);
                    ImGui::Checkbox("Play On Awake", &au.PlayOnAwake);
                    ImGui::Checkbox("Spatial 3D Audio", &au.Spatial3D);
                    if (ImGui::SmallButton("Remove AudioSource")) entity->AudioSource.reset();
                }

                if (entity->VideoPlayer && ImGui::CollapsingHeader("VideoPlayer", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& vp = *entity->VideoPlayer;
                    ImGui::Checkbox("Enabled##Video", &vp.Enabled);
                    char vidBuf[256]{};
                    std::strncpy(vidBuf, vp.ClipPath.c_str(), sizeof(vidBuf) - 1);
                    if (ImGui::InputText("MP4 Clip Path", vidBuf, sizeof(vidBuf))) vp.ClipPath = vidBuf;
                    ImGui::Checkbox("Playing##Video", &vp.Playing);
                    ImGui::Checkbox("Loop##Video", &vp.Loop);
                    ImGui::SliderFloat("Volume##Video", &vp.Volume, 0.0f, 1.0f);
                    ImGui::SliderFloat("Playback Speed", &vp.PlaybackSpeed, 0.25f, 2.5f);
                    if (ImGui::SmallButton("Remove VideoPlayer")) entity->VideoPlayer.reset();
                }

                if (entity->Script && ImGui::CollapsingHeader("Script", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& sc = *entity->Script;
                    ImGui::Checkbox("Enabled##Script", &sc.Enabled);
                    char classBuf[128]{};
                    std::strncpy(classBuf, sc.ClassName.c_str(), sizeof(classBuf) - 1);
                    if (ImGui::InputText("Class Name", classBuf, sizeof(classBuf))) sc.ClassName = classBuf;
                    char pathBuf[256]{};
                    std::strncpy(pathBuf, sc.ScriptAssetPath.c_str(), sizeof(pathBuf) - 1);
                    if (ImGui::InputText("C# Asset Path", pathBuf, sizeof(pathBuf))) sc.ScriptAssetPath = pathBuf;
                    ImGui::DragFloat("Speed", &sc.Speed, 1.0f, -500.0f, 500.0f);
                    ImGui::DragFloat("Amplitude", &sc.Amplitude, 0.05f, 0.0f, 10.0f);
                    ImGui::DragFloat("Phase Offset", &sc.PhaseOffset, 0.05f, -6.283f, 6.283f);
                    if (ImGui::SmallButton("Remove Script")) entity->Script.reset();
                }

                if (entity->UICanvas && ImGui::CollapsingHeader("UICanvas", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& uc = *entity->UICanvas;
                    ImGui::Checkbox("Enabled##UICanvas", &uc.Enabled);
                    const char* rModes[] = {"ScreenSpaceOverlay", "WorldSpace"};
                    int rm = static_cast<int>(uc.RenderMode);
                    if (ImGui::Combo("Render Mode", &rm, rModes, 2)) uc.RenderMode = static_cast<UICanvasRenderMode>(rm);
                    ImGui::DragFloat2("Reference Resolution", &uc.ReferenceResolution.x, 8.0f, 320.0f, 3840.0f);
                    ImGui::InputInt("Sort Order", &uc.SortOrder);
                    if (ImGui::SmallButton("Remove UICanvas")) entity->UICanvas.reset();
                }

                if (entity->UIElement && ImGui::CollapsingHeader("UIElement", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& ue = *entity->UIElement;
                    ImGui::Checkbox("Enabled##UIEl", &ue.Enabled);
                    const char* kinds[] = {"Panel", "Text", "Image", "Button", "ProgressBar"};
                    int kIdx = static_cast<int>(ue.Kind);
                    if (ImGui::Combo("Element Kind", &kIdx, kinds, 5)) ue.Kind = static_cast<UIElementKind>(kIdx);
                    char txtBuf[256]{};
                    std::strncpy(txtBuf, ue.Text.c_str(), sizeof(txtBuf) - 1);
                    if (ImGui::InputText("Text", txtBuf, sizeof(txtBuf))) ue.Text = txtBuf;
                    ImGui::DragFloat2("Offset", &ue.Offset.x, 1.0f);
                    ImGui::DragFloat2("Size", &ue.Size.x, 1.0f, 8.0f, 2000.0f);
                    ImGui::SliderFloat("Progress", &ue.Progress, 0.0f, 1.0f);
                    ImGui::ColorEdit4("Tint Color", &ue.Color.x);
                    if (ImGui::SmallButton("Remove UIElement")) entity->UIElement.reset();
                }

                if (entity->NavMeshAgent && ImGui::CollapsingHeader("NavMeshAgent", ImGuiTreeNodeFlags_DefaultOpen)) {
                    auto& na = *entity->NavMeshAgent;
                    ImGui::Checkbox("Enabled##Nav", &na.Enabled);
                    ImGui::DragFloat("Speed##Nav", &na.Speed, 0.1f, 0.1f, 30.0f);
                    ImGui::DragFloat("Angular Speed", &na.AngularSpeed, 5.0f, 30.0f, 720.0f);
                    ImGui::DragFloat("Stopping Distance", &na.StoppingDistance, 0.05f, 0.1f, 10.0f);
                    if (ImGui::SmallButton("Remove NavMeshAgent")) entity->NavMeshAgent.reset();
                }

                ImGui::Separator();
                if (ImGui::Button("+ Add Component")) {
                    ImGui::OpenPopup("AddComponentPopup");
                }

                if (ImGui::BeginPopup("AddComponentPopup")) {
                    if (!entity->MeshRenderer && ImGui::MenuItem("MeshRenderer")) entity->MeshRenderer = MeshRendererComponent{};
                    if (!entity->Camera && ImGui::MenuItem("Camera")) entity->Camera = CameraComponent{};
                    if (!entity->DirectionalLight && ImGui::MenuItem("DirectionalLight")) entity->DirectionalLight = DirectionalLightComponent{};
                    if (!entity->PointLight && ImGui::MenuItem("PointLight")) entity->PointLight = PointLightComponent{};
                    if (!entity->SpotLight && ImGui::MenuItem("SpotLight")) entity->SpotLight = SpotLightComponent{};
                    if (!entity->LightProbe && ImGui::MenuItem("LightProbe")) entity->LightProbe = LightProbeComponent{};
                    if (!entity->Rigidbody && ImGui::MenuItem("Rigidbody")) entity->Rigidbody = RigidbodyComponent{};
                    if (!entity->Collider && ImGui::MenuItem("Collider")) entity->Collider = ColliderComponent{};
                    if (!entity->Joint && ImGui::MenuItem("Joint")) entity->Joint = JointComponent{};
                    if (!entity->Cloth && ImGui::MenuItem("Cloth")) entity->Cloth = ClothComponent{};
                    if (!entity->ParticleEmitter && ImGui::MenuItem("ParticleEmitter")) entity->ParticleEmitter = ParticleEmitterComponent{};
                    if (!entity->Animator && ImGui::MenuItem("Animator")) entity->Animator = AnimatorComponent{};
                    if (!entity->CharacterController && ImGui::MenuItem("CharacterController")) entity->CharacterController = CharacterControllerComponent{};
                    if (!entity->AudioSource && ImGui::MenuItem("AudioSource")) entity->AudioSource = AudioSourceComponent{};
                    if (!entity->VideoPlayer && ImGui::MenuItem("VideoPlayer")) entity->VideoPlayer = VideoPlayerComponent{};
                    if (!entity->Script && ImGui::MenuItem("Script")) entity->Script = ScriptComponent{};
                    if (!entity->UICanvas && ImGui::MenuItem("UICanvas")) entity->UICanvas = UICanvasComponent{};
                    if (!entity->UIElement && ImGui::MenuItem("UIElement")) entity->UIElement = UIElementComponent{};
                    if (!entity->NavMeshAgent && ImGui::MenuItem("NavMeshAgent")) entity->NavMeshAgent = NavMeshAgentComponent{};
                    ImGui::EndPopup();
                }

                if (readOnly) ImGui::EndDisabled();
            }
            ImGui::EndTabItem();
        }

        if (ImGui::BeginTabItem("Environment")) {
            EnvironmentSettings& env = scene.GetEnvironmentMutable();
            const EnvironmentState eval = EnvironmentSystem::Evaluate(env);

            float wrappedHours = std::fmod(env.TimeOfDayHours, 24.0f);
            if (wrappedHours < 0.0f) wrappedHours += 24.0f;
            const int h = static_cast<int>(std::floor(wrappedHours));
            const int m = static_cast<int>(std::floor((wrappedHours - static_cast<float>(h)) * 60.0f));
            char phaseBuf[64]{};
            std::snprintf(phaseBuf, sizeof(phaseBuf), "Phase: %s (%02d:%02d)", eval.PhaseName.c_str(), h, m);
            ImGui::Text("%s", phaseBuf);
            ImGui::SameLine();
            if (!readOnly && ImGui::SmallButton("Reset All Env")) {
                env = EnvironmentSettings{};
            }
            ImGui::Separator();

            if (readOnly) ImGui::BeginDisabled();

            // Quality Preset Selector
            {
                const char* qualityNames[] = {"Low", "Medium", "High", "Ultra", "Custom"};
                int qIdx = static_cast<int>(env.Quality);
                if (ImGui::Combo("Lighting Quality Preset", &qIdx, qualityNames, 5)) {
                    EnvironmentSystem::ApplyQualityPreset(env, static_cast<QualityPreset>(qIdx));
                }
            }

            if (ImGui::CollapsingHeader("Day / Night & Skybox", ImGuiTreeNodeFlags_DefaultOpen)) {
                const char* skyModes[] = {"Dynamic Day/Night", "Studio Overcast", "Night Clear"};
                int modeIdx = static_cast<int>(env.Mode);
                if (ImGui::Combo("Sky Mode", &modeIdx, skyModes, 3)) {
                    env.Mode = static_cast<SkyMode>(modeIdx);
                }

                ImGui::Checkbox("Auto Day/Night Cycle", &env.AutoAdvanceTime);
                ImGui::SliderFloat("Time Of Day (h)", &env.TimeOfDayHours, 0.0f, 24.0f, "%.2f h");

                if (ImGui::Button("Dawn")) env.TimeOfDayHours = 6.0f;
                ImGui::SameLine();
                if (ImGui::Button("Noon")) env.TimeOfDayHours = 12.0f;
                ImGui::SameLine();
                if (ImGui::Button("Sunset")) env.TimeOfDayHours = 18.25f;
                ImGui::SameLine();
                if (ImGui::Button("Night")) env.TimeOfDayHours = 23.0f;

                ImGui::DragFloat("Day Length (s)", &env.DayLengthSeconds, 1.0f, 5.0f, 3600.0f);
                ImGui::SliderFloat("Time Scale", &env.TimeScale, 0.0f, 10.0f, "%.2fx");
                ImGui::SliderFloat("Sun Azimuth (deg)", &env.SunAzimuthDeg, -180.0f, 180.0f);
                ImGui::SliderFloat("Skybox Rotation (deg)", &env.SkyboxRotationDeg, -180.0f, 180.0f);
                ImGui::SliderFloat("Skybox Intensity", &env.SkyboxIntensity, 0.1f, 3.0f);
                ImGui::SliderFloat("Cloud Coverage", &env.CloudCoverage, 0.0f, 1.0f);
                ImGui::SliderFloat("Cloud Density", &env.CloudDensity, 0.0f, 2.0f);
                ImGui::SliderFloat("Cloud Speed", &env.CloudSpeed, 0.0f, 4.0f);
                ImGui::SliderFloat("Cloud Altitude", &env.CloudAltitude, 0.3f, 2.5f);
                ImGui::ColorEdit3("Cloud Tint", &env.CloudTint.x);

                ImGui::Checkbox("Custom Ambient Gradient", &env.UseCustomAmbientColors);
                if (env.UseCustomAmbientColors) {
                    ImGui::ColorEdit3("Sky Ambient", &env.AmbientSkyColor.x);
                    ImGui::ColorEdit3("Equator Ambient", &env.AmbientEquatorColor.x);
                    ImGui::ColorEdit3("Ground Bounce", &env.AmbientGroundColor.x);
                }
                if (ImGui::SmallButton("Reset Sky")) {
                    EnvironmentSettings def{};
                    env.Mode = def.Mode;
                    env.TimeOfDayHours = def.TimeOfDayHours;
                    env.SunAzimuthDeg = def.SunAzimuthDeg;
                    env.SkyboxRotationDeg = def.SkyboxRotationDeg;
                    env.SkyboxIntensity = def.SkyboxIntensity;
                    env.CloudCoverage = def.CloudCoverage;
                    env.CloudDensity = def.CloudDensity;
                    env.CloudSpeed = def.CloudSpeed;
                    env.CloudAltitude = def.CloudAltitude;
                    env.CloudTint = def.CloudTint;
                    env.UseCustomAmbientColors = def.UseCustomAmbientColors;
                    env.AmbientSkyColor = def.AmbientSkyColor;
                    env.AmbientEquatorColor = def.AmbientEquatorColor;
                    env.AmbientGroundColor = def.AmbientGroundColor;
                }
            }

            if (ImGui::CollapsingHeader("Real-Time Shadows (CSM, PCSS & Presets)", ImGuiTreeNodeFlags_DefaultOpen)) {
                ImGui::Checkbox("Shadows Enabled", &env.Shadows.Enabled);
                const char* shadowPresets[] = {"Off", "Low", "Medium", "High", "Ultra", "Custom"};
                int spIdx = static_cast<int>(env.Shadows.Preset);
                if (ImGui::Combo("Shadow Quality", &spIdx, shadowPresets, 6)) {
                    EnvironmentSystem::ApplyShadowPreset(env.Shadows, static_cast<ShadowQualityPreset>(spIdx));
                }
                if (ImGui::SliderInt("Cascades", &env.Shadows.CascadeCount, 1, 4)) env.Shadows.Preset = ShadowQualityPreset::Custom;
                if (ImGui::SliderInt("Shadow Resolution", &env.Shadows.Resolution, 512, 4096)) env.Shadows.Preset = ShadowQualityPreset::Custom;
                if (ImGui::SliderFloat("Max Shadow Distance", &env.Shadows.MaxDistance, 15.0f, 250.0f)) {
                    env.Shadows.FadeDistance = std::min(env.Shadows.FadeDistance, env.Shadows.MaxDistance);
                    env.Shadows.Preset = ShadowQualityPreset::Custom;
                }
                ImGui::SliderFloat("Fade Distance", &env.Shadows.FadeDistance, 5.0f, env.Shadows.MaxDistance);
                ImGui::SliderFloat("Split Lambda", &env.Shadows.CascadeSplitLambda, 0.1f, 0.95f);
                ImGui::SliderFloat("PCSS Softness", &env.Shadows.SoftnessPCSS, 0.0f, 1.0f);
                ImGui::Checkbox("Crisp Shadow Mode", &env.Shadows.CrispMode);
                ImGui::SliderFloat("Shadow Bias", &env.Shadows.Bias, 0.00005f, 0.004f, "%.5f");
                ImGui::SliderFloat("Normal Bias", &env.Shadows.NormalBias, 0.0f, 0.1f, "%.3f");
                ImGui::Checkbox("Contact Shadows", &env.Shadows.ContactShadows);
                ImGui::Checkbox("Frustum Shadow Culling", &env.Shadows.FrustumCulling);
                ImGui::Checkbox("Static Shadow Caching", &env.Shadows.StaticCacheEnabled);
                if (env.Shadows.StaticCacheEnabled) {
                    ImGui::SliderInt("Cache Interval (Frames)", &env.Shadows.StaticCacheIntervalFrames, 1, 60);
                }
                ImGui::Checkbox("Dynamic Resolution Scaling", &env.Shadows.DynamicResolutionScale);
                if (ImGui::SmallButton("Reset Shadows")) {
                    env.Shadows = ShadowSettings{};
                    env.Quality = QualityPreset::Custom;
                }
            }

            if (ImGui::CollapsingHeader("HDR, Tone Mapping, GI & Post-Processing", ImGuiTreeNodeFlags_DefaultOpen)) {
                ImGui::Checkbox("HDR Pipeline", &env.PostProcess.HDREnabled);
                const char* toneMappers[] = {"ACES Filmic", "AgX", "Neutral"};
                int tmIdx = static_cast<int>(env.PostProcess.ToneMapper);
                if (ImGui::Combo("Tone Mapping", &tmIdx, toneMappers, 3)) {
                    env.PostProcess.ToneMapper = static_cast<ToneMappingMode>(tmIdx);
                }
                ImGui::SliderFloat("Exposure", &env.Exposure, 0.4f, 2.5f);
                ImGui::Checkbox("Bloom Enabled", &env.PostProcess.BloomEnabled);
                ImGui::SliderFloat("Bloom Intensity", &env.PostProcess.BloomIntensity, 0.0f, 1.5f);
                ImGui::SliderFloat("Bloom Threshold", &env.PostProcess.BloomThreshold, 0.5f, 2.5f);
                ImGui::SliderFloat("Bloom Scatter", &env.PostProcess.BloomScatter, 0.0f, 1.0f);
                ImGui::Checkbox("SSAO Enabled", &env.PostProcess.SSAOEnabled);
                ImGui::SliderFloat("SSAO Intensity", &env.PostProcess.SSAOIntensity, 0.0f, 1.5f);
                ImGui::Checkbox("SSR Enabled", &env.PostProcess.SSREnabled);
                ImGui::SliderFloat("SSR Intensity", &env.PostProcess.SSRIntensity, 0.0f, 1.0f);
                ImGui::SliderFloat("Real-Time GI", &env.PostProcess.GIStrength, 0.0f, 1.5f);
                ImGui::SliderFloat("Light Shafts", &env.PostProcess.LightShaftsIntensity, 0.0f, 1.2f);
                ImGui::SliderFloat("Saturation", &env.PostProcess.ColorSaturation, 0.4f, 1.8f);
                ImGui::SliderFloat("Contrast", &env.PostProcess.ColorContrast, 0.6f, 1.6f);
                ImGui::SliderFloat("Gamma", &env.PostProcess.ColorGamma, 1.6f, 2.6f);
                ImGui::SliderFloat("Temperature", &env.PostProcess.ColorTemperature, -1.0f, 1.0f);
                ImGui::SliderFloat("Ambient Intensity", &env.AmbientIntensity, 0.05f, 3.0f);
                ImGui::SliderFloat("Sun Multiplier", &env.SunIntensityMultiplier, 0.1f, 3.0f);
                if (ImGui::SmallButton("Reset Post-Process")) {
                    env.PostProcess = PostProcessSettings{};
                    env.Exposure = 1.0f;
                    env.AmbientIntensity = 0.95f;
                    env.SunIntensityMultiplier = 1.0f;
                    env.Quality = QualityPreset::Custom;
                }
            }

            if (ImGui::CollapsingHeader("Atmosphere, Weather & Ocean Water", ImGuiTreeNodeFlags_DefaultOpen)) {
                ImGui::Checkbox("Fog Enabled", &env.FogEnabled);
                ImGui::SliderFloat("Fog Density", &env.FogDensity, 0.0f, 0.06f, "%.4f");
                ImGui::SliderFloat("Volumetric Fog", &env.VolumetricFogStrength, 0.0f, 1.0f);

                const char* weatherTypes[] = {"Clear", "Rain", "Snow", "Storm"};
                int wIdx = static_cast<int>(env.Weather);
                if (ImGui::Combo("Weather", &wIdx, weatherTypes, 4)) {
                    env.Weather = static_cast<WeatherType>(wIdx);
                }
                ImGui::SliderFloat("Weather Intensity", &env.WeatherIntensity, 0.0f, 1.0f);
                ImGui::SliderFloat("Wind Speed", &env.WindSpeed, 0.0f, 18.0f);

                ImGui::Separator();
                ImGui::Checkbox("Ocean Water Enabled", &env.Water.Enabled);
                ImGui::SliderFloat("Water Level", &env.Water.WaterLevel, -5.0f, 5.0f);
                ImGui::SliderFloat("Wave Amplitude", &env.Water.WaveAmplitude, 0.0f, 0.8f);
                ImGui::SliderFloat("Wave Speed", &env.Water.WaveSpeed, 0.0f, 4.0f);
                if (ImGui::SmallButton("Reset Atmosphere & Water")) {
                    EnvironmentSettings def{};
                    env.FogEnabled = def.FogEnabled;
                    env.FogDensity = def.FogDensity;
                    env.VolumetricFogStrength = def.VolumetricFogStrength;
                    env.Weather = def.Weather;
                    env.WeatherIntensity = def.WeatherIntensity;
                    env.WindSpeed = def.WindSpeed;
                    env.Water = WaterSettings{};
                }
            }

            if (readOnly) ImGui::EndDisabled();
            ImGui::EndTabItem();
        }

        ImGui::EndTabBar();
    }

    ImGui::End();
}

} // namespace Orvex
