/**
 * .NET WebAssembly (Mono WASM) & Roslyn Language Host Bridge.
 *
 * When a published `_framework/dotnet.js` bundle (built via .NET 10 WebAssembly SDK)
 * is present at runtime, DotNetWasmBridge dynamically boots the Mono WASM CLR,
 * loads compiled game assemblies, and invokes exported C# lifecycle hooks.
 * When no precompiled Mono WASM bundle is mounted, it reports capability state
 * and falls back transparently to ORVEX's C# AST VM + JS transpiler.
 */

export type DotNetExecutionMode = 'MonoWasm' | 'AstVmFallback';

export interface DotNetWasmConfig {
  monoWasmBaseUrl?: string;
  assemblyName?: string;
}

export interface DotNetWasmStatus {
  mode: DotNetExecutionMode;
  webAssemblySupported: boolean;
  runtimeLoaded: boolean;
  dotnetVersion: string;
  assemblyName: string;
  exportedClassCount: number;
  detail: string;
}

interface MonoWasmExports {
  invokeMethod?: (className: string, methodName: string, ...args: unknown[]) => unknown;
  getAssemblyExports?: (assemblyName: string) => Promise<Record<string, unknown>>;
  runMain?: () => Promise<number>;
}

export class DotNetWasmBridge {
  private mode: DotNetExecutionMode = 'AstVmFallback';
  private runtimeLoaded = false;
  private assemblyName = 'OrvexGameScripts.dll';
  private monoBaseUrl = '/_framework/dotnet.js';
  private detail = 'WebAssembly ready; awaiting _framework/dotnet.js bundle (OrvexAstVM active).';
  private exportsMap = new Map<string, Record<string, (...args: unknown[]) => unknown>>();

  public isWebAssemblySupported(): boolean {
    return typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function';
  }

  public async initialize(config: DotNetWasmConfig = {}): Promise<DotNetWasmStatus> {
    if (config.monoWasmBaseUrl) {
      this.monoBaseUrl = config.monoWasmBaseUrl;
    }
    if (config.assemblyName) {
      this.assemblyName = config.assemblyName;
    }

    if (!this.isWebAssemblySupported()) {
      this.mode = 'AstVmFallback';
      this.runtimeLoaded = false;
      this.detail = 'WebAssembly unavailable in host environment; using OrvexAstVM.';
      return this.getStatus();
    }

    if (typeof window === 'undefined' || typeof fetch !== 'function') {
      this.mode = 'AstVmFallback';
      this.runtimeLoaded = false;
      this.detail = 'Server/test context detected; using OrvexAstVM.';
      return this.getStatus();
    }

    try {
      const probe = await fetch(this.monoBaseUrl, { method: 'HEAD' });
      if (!probe.ok) {
        this.mode = 'AstVmFallback';
        this.runtimeLoaded = false;
        this.detail = `No Mono WASM bundle at ${this.monoBaseUrl} (HTTP ${probe.status}); OrvexAstVM active.`;
        return this.getStatus();
      }

      const mod = (await import(/* @vite-ignore */ this.monoBaseUrl)) as {
        dotnet?: {
          create?: () => Promise<MonoWasmExports>;
        };
      };

      if (!mod?.dotnet?.create) {
        this.mode = 'AstVmFallback';
        this.runtimeLoaded = false;
        this.detail = `${this.monoBaseUrl} did not expose dotnet.create(); OrvexAstVM active.`;
        return this.getStatus();
      }

      const runtime = await mod.dotnet.create();
      if (runtime.getAssemblyExports) {
        const asmExports = await runtime.getAssemblyExports(this.assemblyName);
        for (const [cls, members] of Object.entries(asmExports ?? {})) {
          if (members && typeof members === 'object') {
            this.exportsMap.set(
              cls,
              members as Record<string, (...args: unknown[]) => unknown>,
            );
          }
        }
      }

      this.mode = 'MonoWasm';
      this.runtimeLoaded = true;
      this.detail = `.NET 10 Mono WASM initialized (${this.assemblyName}, ${this.exportsMap.size} exported class(es)).`;
    } catch (err) {
      this.mode = 'AstVmFallback';
      this.runtimeLoaded = false;
      this.detail = `Mono WASM probe fell back to OrvexAstVM: ${(err as Error).message}`;
    }

    return this.getStatus();
  }

  public hasExportedMethod(className: string, methodName: string): boolean {
    const cls = this.exportsMap.get(className);
    return typeof cls?.[methodName] === 'function';
  }

  public invokeExportedMethod(
    className: string,
    methodName: string,
    ...args: unknown[]
  ): { handled: boolean; result?: unknown } {
    if (this.mode !== 'MonoWasm' || !this.runtimeLoaded) {
      return { handled: false };
    }
    const fn = this.exportsMap.get(className)?.[methodName];
    if (typeof fn !== 'function') {
      return { handled: false };
    }
    return { handled: true, result: fn(...args) };
  }

  public getStatus(): DotNetWasmStatus {
    return {
      mode: this.mode,
      webAssemblySupported: this.isWebAssemblySupported(),
      runtimeLoaded: this.runtimeLoaded,
      dotnetVersion: 'net10.0',
      assemblyName: this.assemblyName,
      exportedClassCount: this.exportsMap.size,
      detail: this.detail,
    };
  }
}

export const sharedDotNetWasmBridge = new DotNetWasmBridge();
