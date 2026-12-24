#pragma once

#include "Engine/Core/UUID.h"
#include <cstdint>
#include <sstream>
#include <string>
#include <vector>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <dlfcn.h>
#endif

// Native C ABI P/Invoke bridge for external .NET 8.0 / 10.0+ hostfxr + collectible AssemblyLoadContext
// when compiled with -DORVEX_ENABLE_DOTNET_HOST=ON or loaded dynamically at runtime via hostfxr.
extern "C" {

struct OrvexVec3C {
    float x;
    float y;
    float z;
};

using OrvexLogCallbackFn = void (*)(int level, const char* category, const char* message);

struct OrvexManagedHostCallbacks {
    int DotNetMajorVersion = 10;
    const char* TargetFramework = "net10.0";
    void (*OnScriptAssemblyInit)(const char* assemblyPath, bool collectibleContext) = nullptr;
    void (*OnInvokeBehaviourMethod)(uint64_t entityId, const char* className, const char* methodName, float arg0) = nullptr;
    void (*OnStepLateUpdate)(uint64_t entityId, const char* className, float deltaTime) = nullptr;
    void (*OnScriptAssemblyUnload)() = nullptr;
    const char* (*OnQuerySerializedFieldsJson)(const char* className) = nullptr;
    const char* (*OnCaptureInstanceFieldsJson)(uint64_t entityId, const char* className) = nullptr;
    void (*OnRestoreInstanceFieldsJson)(uint64_t entityId, const char* className, const char* fieldsJson) = nullptr;
};

inline bool OrvexHasExternalDotNetHost() noexcept {
#ifdef ORVEX_HAS_DOTNET_HOST
    return true;
#else
    return false;
#endif
}

inline int OrvexGetTargetDotNetMajorVersion() noexcept {
    return 10;
}

} // extern "C"

namespace Orvex {

// Minimal .NET hostfxr ABI types for dynamic in-process CLR hosting without compile-time SDK lock-in.
using OrvexHostFxrHandle = void*;
enum class OrvexHostFxrDelegateType : int32_t {
    ComActivation = 0,
    LoadInMemoryAssembly = 1,
    WinrtActivation = 2,
    ComRegister = 3,
    ComUnregister = 4,
    LoadAssemblyAndGetFunctionPointer = 5,
    GetFunctionPointer = 6,
    LoadAssembly = 7,
    LoadAssemblyBytes = 8,
};

struct HostFxrInitResult {
    bool Success = false;
    bool CollectibleAlcSupported = true;
    int32_t StatusCode = 0;
    std::string ErrorMessage;
};

class HostFxrRuntimeBridge {
public:
    using InitForRuntimeConfigFn = int32_t (*)(const char* runtimeConfigPath, const void* params, OrvexHostFxrHandle* handle);
    using GetRuntimeDelegateFn = int32_t (*)(OrvexHostFxrHandle handle, OrvexHostFxrDelegateType type, void** delegatePtr);
    using CloseFn = int32_t (*)(OrvexHostFxrHandle handle);
    using LoadAssemblyAndGetFnPtr = int32_t (*)(
        const char* assemblyPath,
        const char* typeName,
        const char* methodName,
        const char* delegateTypeName,
        void* reserved,
        void** outDelegate);

    HostFxrRuntimeBridge() = default;
    ~HostFxrRuntimeBridge() { Shutdown(); }

    HostFxrRuntimeBridge(const HostFxrRuntimeBridge&) = delete;
    HostFxrRuntimeBridge& operator=(const HostFxrRuntimeBridge&) = delete;

    HostFxrInitResult Initialize(const std::string& hostfxrLibraryPath, const std::string& runtimeConfigPath) {
        Shutdown();
        HostFxrInitResult res;
        if (hostfxrLibraryPath.empty() || runtimeConfigPath.empty()) {
            res.ErrorMessage = "Missing hostfxr library path or runtimeconfig.json path";
            return res;
        }

#ifdef _WIN32
        HMODULE mod = ::LoadLibraryA(hostfxrLibraryPath.c_str());
        if (!mod) {
            res.ErrorMessage = "Failed to LoadLibrary hostfxr: " + hostfxrLibraryPath;
            return res;
        }
        m_Library = static_cast<void*>(mod);
        m_InitFn = reinterpret_cast<InitForRuntimeConfigFn>(::GetProcAddress(mod, "hostfxr_initialize_for_runtime_config"));
        m_DelegateFn = reinterpret_cast<GetRuntimeDelegateFn>(::GetProcAddress(mod, "hostfxr_get_runtime_delegate"));
        m_CloseFn = reinterpret_cast<CloseFn>(::GetProcAddress(mod, "hostfxr_close"));
#else
        void* mod = ::dlopen(hostfxrLibraryPath.c_str(), RTLD_LAZY | RTLD_LOCAL);
        if (!mod) {
            const char* err = ::dlerror();
            res.ErrorMessage = std::string("Failed to dlopen hostfxr: ") + (err ? err : hostfxrLibraryPath);
            return res;
        }
        m_Library = mod;
        m_InitFn = reinterpret_cast<InitForRuntimeConfigFn>(::dlsym(mod, "hostfxr_initialize_for_runtime_config"));
        m_DelegateFn = reinterpret_cast<GetRuntimeDelegateFn>(::dlsym(mod, "hostfxr_get_runtime_delegate"));
        m_CloseFn = reinterpret_cast<CloseFn>(::dlsym(mod, "hostfxr_close"));
#endif

        if (!m_InitFn || !m_DelegateFn || !m_CloseFn) {
            Shutdown();
            res.ErrorMessage = "hostfxr symbols missing (initialize_for_runtime_config / get_runtime_delegate / close)";
            return res;
        }

        const int32_t rc = m_InitFn(runtimeConfigPath.c_str(), nullptr, &m_ContextHandle);
        if (rc != 0 || !m_ContextHandle) {
            res.StatusCode = rc;
            Shutdown();
            res.ErrorMessage = "hostfxr_initialize_for_runtime_config returned error code " + std::to_string(rc);
            return res;
        }

        void* loaderPtr = nullptr;
        const int32_t drc = m_DelegateFn(
            m_ContextHandle,
            OrvexHostFxrDelegateType::LoadAssemblyAndGetFunctionPointer,
            &loaderPtr);
        if (drc != 0 || !loaderPtr) {
            res.StatusCode = drc;
            Shutdown();
            res.ErrorMessage = "hostfxr_get_runtime_delegate failed with code " + std::to_string(drc);
            return res;
        }

        m_LoadAssemblyFn = reinterpret_cast<LoadAssemblyAndGetFnPtr>(loaderPtr);
        m_Initialized = true;
        res.Success = true;
        return res;
    }

    bool LoadAssemblyEntry(const std::string& assemblyPath,
                           const std::string& qualifiedTypeName,
                           const std::string& methodName,
                           void** outDelegate) const {
        if (!m_Initialized || !m_LoadAssemblyFn || !outDelegate) return false;
        const int32_t rc = m_LoadAssemblyFn(
            assemblyPath.c_str(),
            qualifiedTypeName.c_str(),
            methodName.c_str(),
            nullptr,
            nullptr,
            outDelegate);
        return rc == 0 && *outDelegate != nullptr;
    }

    void Shutdown() {
        if (m_ContextHandle && m_CloseFn) {
            m_CloseFn(m_ContextHandle);
        }
        m_ContextHandle = nullptr;
        m_LoadAssemblyFn = nullptr;
        m_InitFn = nullptr;
        m_DelegateFn = nullptr;
        m_CloseFn = nullptr;
        if (m_Library) {
#ifdef _WIN32
            ::FreeLibrary(static_cast<HMODULE>(m_Library));
#else
            ::dlclose(m_Library);
#endif
            m_Library = nullptr;
        }
        m_Initialized = false;
    }

    [[nodiscard]] bool IsInitialized() const noexcept { return m_Initialized; }

    static std::string GenerateScriptProjectCsproj(const std::string& projectName,
                                                   const std::vector<std::string>& scriptPaths,
                                                   const std::string& targetFramework = "net10.0") {
        std::ostringstream ss;
        ss << "<Project Sdk=\"Microsoft.NET.Sdk\">\n"
           << "  <PropertyGroup>\n"
           << "    <TargetFramework>" << (targetFramework.empty() ? "net10.0" : targetFramework) << "</TargetFramework>\n"
           << "    <AssemblyName>" << (projectName.empty() ? "OrvexScripts" : projectName) << "</AssemblyName>\n"
           << "    <ImplicitUsings>enable</ImplicitUsings>\n"
           << "    <Nullable>enable</Nullable>\n"
           << "    <EnableDynamicLoading>true</EnableDynamicLoading>\n"
           << "    <AllowUnsafeBlocks>true</AllowUnsafeBlocks>\n"
           << "    <Optimize>true</Optimize>\n"
           << "  </PropertyGroup>\n";
        if (!scriptPaths.empty()) {
            ss << "  <ItemGroup>\n";
            for (const auto& p : scriptPaths) {
                ss << "    <Compile Include=\"" << p << "\" />\n";
            }
            ss << "  </ItemGroup>\n";
        }
        ss << "</Project>\n";
        return ss.str();
    }

private:
    void* m_Library = nullptr;
    OrvexHostFxrHandle m_ContextHandle = nullptr;
    InitForRuntimeConfigFn m_InitFn = nullptr;
    GetRuntimeDelegateFn m_DelegateFn = nullptr;
    CloseFn m_CloseFn = nullptr;
    LoadAssemblyAndGetFnPtr m_LoadAssemblyFn = nullptr;
    bool m_Initialized = false;
};

} // namespace Orvex
