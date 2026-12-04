#pragma once

#include "Engine/Core/UUID.h"
#include <cstdint>

// Native C ABI P/Invoke bridge for external .NET 10.0+ hostfxr / collectible AssemblyLoadContext
// when compiled with -DORVEX_ENABLE_DOTNET_HOST=ON.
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
    void (*OnScriptAssemblyUnload)() = nullptr;
    const char* (*OnQuerySerializedFieldsJson)(const char* className) = nullptr;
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
