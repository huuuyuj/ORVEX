#pragma once

#include "Engine/Core/Input.h"
#include "Engine/Core/UUID.h"
#include "Engine/Scripting/DotNetHostBridge.h"

#include <glm/glm.hpp>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <unordered_map>
#include <variant>
#include <vector>

namespace Orvex {

class Scene;
class PhysicsWorld;
class Logger;

struct CSharpDiagnostic {
    int Line = 1;
    int Column = 1;
    std::string FileName;
    std::string Severity = "Error";
    std::string Message;
};

struct CSharpCompileResult {
    bool Success = false;
    std::string ClassName;
    std::string TargetFramework = "net10.0";
    std::vector<CSharpDiagnostic> Diagnostics;
};

struct CSharpValue {
    enum class Kind { Null, Bool, Number, String, Vec3 };
    Kind Type = Kind::Null;
    double Num = 0.0;
    bool Flag = false;
    std::string Str;
    glm::vec3 Vec{0.0f};

    static CSharpValue FromNumber(double v) { CSharpValue r; r.Type = Kind::Number; r.Num = v; return r; }
    static CSharpValue FromBool(bool b) { CSharpValue r; r.Type = Kind::Bool; r.Flag = b; r.Num = b ? 1.0 : 0.0; return r; }
    static CSharpValue FromString(std::string s) { CSharpValue r; r.Type = Kind::String; r.Str = std::move(s); return r; }
    static CSharpValue FromVec3(glm::vec3 v) { CSharpValue r; r.Type = Kind::Vec3; r.Vec = v; return r; }
};

struct CSharpFieldDecl {
    std::string TypeName;
    std::string Name;
    CSharpValue DefaultValue;
    bool SerializedField = false;
};

struct CSharpCollisionInfo {
    UUID OtherEntityId{0};
    std::string OtherEntityName;
    glm::vec3 Normal{0.0f, 1.0f, 0.0f};
    glm::vec3 ContactPoint{0.0f};
    bool IsTrigger = false;
};

using CSharpLogHandler = std::function<void(const std::string& level, const std::string& category, const std::string& message)>;
using CSharpRaycastFn = std::function<bool(const glm::vec3& origin, const glm::vec3& dir, float maxDist, UUID ignoreId, float& outDist, UUID& outHitId)>;

class CSharpRuntime {
public:
    CSharpRuntime() = default;
    ~CSharpRuntime();

    CSharpRuntime(const CSharpRuntime&) = delete;
    CSharpRuntime& operator=(const CSharpRuntime&) = delete;

    void SetLogHandler(CSharpLogHandler handler) { m_LogHandler = std::move(handler); }
    void SetRaycastHandler(CSharpRaycastFn raycastFn) { m_RaycastFn = std::move(raycastFn); }

    void AttachManagedCallbacks(const OrvexManagedHostCallbacks& callbacks);
    void DetachManagedCallbacks() noexcept { m_HasManagedCallbacks = false; }
    [[nodiscard]] bool HasManagedHostAttached() const noexcept { return m_HasManagedCallbacks || m_HostFxr.IsInitialized(); }
    HostFxrInitResult InitializeDotNetHost(const std::string& hostfxrLibraryPath, const std::string& runtimeConfigPath);
    bool HotReloadManagedAssembly(const std::string& assemblyPath, Scene& scene);
    [[nodiscard]] int GetHotReloadGeneration() const noexcept { return m_HotReloadGeneration; }

    CSharpCompileResult CompileScriptSource(const std::string& sourceCode);
    CSharpCompileResult CompileScriptSource(const std::string& filename, const std::string& sourceCode);
    CSharpCompileResult HotReloadScriptSource(const std::string& filename, const std::string& sourceCode);
    void UnloadClass(const std::string& className);
    void ResetInstances();

    [[nodiscard]] std::string CaptureSerializedFieldsSnapshotJson(UUID entityId, const std::string& className) const;
    bool RestoreSerializedFieldsSnapshotJson(UUID entityId, const std::string& className, const std::string& snapshotJson);

    void SetBreakpoint(const std::string& className, int line);
    void ClearBreakpoints();
    [[nodiscard]] bool IsHitBreakpoint() const noexcept { return m_LastHitBreakpointLine > 0; }
    [[nodiscard]] int GetLastHitBreakpointLine() const noexcept { return m_LastHitBreakpointLine; }
    [[nodiscard]] std::unordered_map<std::string, CSharpValue> InspectInstanceFields(UUID entityId, const std::string& className) const;

    [[nodiscard]] bool HasCompiledClass(const std::string& className) const;
    [[nodiscard]] std::vector<std::string> GetCompiledClasses() const;
    [[nodiscard]] std::vector<CSharpFieldDecl> GetSerializedFields(const std::string& className) const;

    void InvokeLifecycle(Scene& scene,
                         UUID entityId,
                         const std::string& className,
                         const std::string& methodName,
                         const Input* input,
                         float deltaTime,
                         double elapsedTime,
                         const CSharpCollisionInfo* collision = nullptr);

    void StepFixedUpdate(Scene& scene,
                         const Input& input,
                         PhysicsWorld& physics,
                         Logger& logger,
                         float fixedDeltaTime,
                         double elapsedTime);

    void StepUpdate(Scene& scene,
                    const Input& input,
                    PhysicsWorld& physics,
                    Logger& logger,
                    float deltaTime,
                    double elapsedTime);

    void StepLateUpdate(Scene& scene,
                        const Input& input,
                        PhysicsWorld& physics,
                        Logger& logger,
                        float deltaTime,
                        double elapsedTime);

    void NotifyDestroy(Scene& scene, Logger& logger);

    void EmitEvent(const std::string& eventName, const CSharpValue& payload);
    [[nodiscard]] std::size_t GetEmittedEventCount(const std::string& eventName) const;
    [[nodiscard]] const std::vector<std::string>& GetEventLog() const noexcept { return m_EventLog; }

    struct AstNode;

private:
    struct CompiledClass {
        std::string ClassName;
        std::vector<CSharpFieldDecl> Fields;
        std::unordered_map<std::string, std::shared_ptr<AstNode>> Methods;
    };

    struct InstanceState {
        bool Awoken = false;
        bool Started = false;
        std::unordered_map<std::string, CSharpValue> Fields;
    };

    std::unordered_map<std::string, CompiledClass> m_Classes;
    std::unordered_map<uint64_t, std::unordered_map<std::string, InstanceState>> m_Instances;
    std::unordered_map<std::string, std::vector<int>> m_Breakpoints;
    int m_LastHitBreakpointLine = 0;
    int m_HotReloadGeneration = 0;
    std::string m_LoadedAssemblyPath;
    bool m_HasManagedCallbacks = false;
    OrvexManagedHostCallbacks m_ManagedCallbacks{};
    HostFxrRuntimeBridge m_HostFxr;
    std::unordered_map<std::string, std::vector<CSharpValue>> m_EventHistory;
    std::vector<std::string> m_EventLog;
    CSharpLogHandler m_LogHandler;
    CSharpRaycastFn m_RaycastFn;
};

} // namespace Orvex
