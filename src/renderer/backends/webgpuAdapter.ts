import * as THREE from 'three';
import { CpuSoftwareRenderer } from './cpuSoftwareRenderer';

export type RenderBackendKind = 'WebGPU' | 'WebGL2' | 'CPU';

export interface RenderBackendCapabilities {
  webgpuApiAvailable: boolean;
  webgpuAdapterAvailable: boolean;
  adapterName: string;
  supportsHalfFloat: boolean;
  supportsComputeShaders: boolean;
}

export interface RenderBackendPlan {
  selectedBackend: RenderBackendKind;
  requestedBackend: RenderBackendKind | 'Auto';
  fallbackReason: string | null;
}

export interface UnifiedRendererInitOptions {
  preferredBackend?: RenderBackendKind | 'Auto';
  antialias?: boolean;
  powerPreference?: 'high-performance' | 'low-power' | 'default';
  toneMapping?: THREE.ToneMapping;
  toneMappingExposure?: number;
  width?: number;
  height?: number;
  pixelRatio?: number;
  isSoftwareGl?: boolean;
}

export interface UnifiedRendererHandle {
  backend: RenderBackendKind;
  renderer: THREE.WebGLRenderer;
  webgpuRenderer: unknown | null;
  fallbackReason: string | null;
  capabilities: RenderBackendCapabilities;
  renderFrame: (scene: THREE.Scene, camera: THREE.Camera) => void;
  setSize: (width: number, height: number) => void;
  dispose: () => void;
}

/**
 * Pure backend selection policy used by both browser initialization and unit tests.
 */
export function selectRenderBackendPlan(
  requested: RenderBackendKind | 'Auto',
  webgpuAdapterAvailable: boolean,
  isSoftwareGl = false,
): RenderBackendPlan {
  if (isSoftwareGl) {
    return {
      selectedBackend: 'WebGL2',
      requestedBackend: requested,
      fallbackReason:
        requested === 'WebGPU' ? 'Software GL environment enforces WebGL2 compatibility path' : null,
    };
  }
  if (requested === 'WebGPU' && webgpuAdapterAvailable) {
    return {
      selectedBackend: 'WebGPU',
      requestedBackend: requested,
      fallbackReason: null,
    };
  }
  if (requested === 'Auto' && webgpuAdapterAvailable) {
    return {
      selectedBackend: 'WebGPU',
      requestedBackend: requested,
      fallbackReason: null,
    };
  }
  if (requested === 'WebGPU' && !webgpuAdapterAvailable) {
    return {
      selectedBackend: 'WebGL2',
      requestedBackend: requested,
      fallbackReason: 'WebGPU adapter unavailable in current runtime; fell back to WebGL2',
    };
  }
  return {
    selectedBackend: 'WebGL2',
    requestedBackend: requested,
    fallbackReason: null,
  };
}

export async function probeWebGpuCapabilities(): Promise<{
  webgpuApiAvailable: boolean;
  webgpuAdapterAvailable: boolean;
  adapterName: string;
}> {
  if (typeof navigator === 'undefined') {
    return { webgpuApiAvailable: false, webgpuAdapterAvailable: false, adapterName: 'NodeHeadless' };
  }
  const navWithGpu = navigator as unknown as {
    gpu?: { requestAdapter?: (opts?: { powerPreference?: string }) => Promise<{ info?: { description?: string; device?: string; vendor?: string } } | null> };
  };
  if (!navWithGpu.gpu || typeof navWithGpu.gpu.requestAdapter !== 'function') {
    return { webgpuApiAvailable: false, webgpuAdapterAvailable: false, adapterName: 'Unavailable' };
  }
  try {
    const adapter = await navWithGpu.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      return { webgpuApiAvailable: true, webgpuAdapterAvailable: false, adapterName: 'NoAdapter' };
    }
    const info = adapter.info;
    const name =
      [info?.vendor, info?.device, info?.description].filter(Boolean).join(' ') || 'WebGPU Adapter';
    return { webgpuApiAvailable: true, webgpuAdapterAvailable: true, adapterName: name };
  } catch {
    return { webgpuApiAvailable: true, webgpuAdapterAvailable: false, adapterName: 'AdapterError' };
  }
}

/**
 * Attempts to bootstrap Three.js WebGPU renderer (`three/webgpu`) when WebGPU is supported and requested,
 * with zero-crash automatic fallback to `THREE.WebGLRenderer` (WebGL2).
 */
export async function createUnifiedWebGpuOrWebGl2Renderer(
  options: UnifiedRendererInitOptions = {},
): Promise<{
  backend: RenderBackendKind;
  webgpuInstance: unknown | null;
  webglRenderer: THREE.WebGLRenderer | null;
  cpuRenderer: CpuSoftwareRenderer | null;
  fallbackReason: string | null;
  capabilities: RenderBackendCapabilities;
}> {
  const requested = options.preferredBackend ?? 'WebGL2';
  const gpuProbe = await probeWebGpuCapabilities();
  const plan = selectRenderBackendPlan(
    requested,
    gpuProbe.webgpuAdapterAvailable,
    Boolean(options.isSoftwareGl),
  );

  if (plan.selectedBackend === 'WebGPU') {
    try {
      const mod = (await import('three/webgpu')) as unknown as {
        WebGPURenderer?: new (params: { antialias?: boolean; powerPreference?: string }) => {
          init: () => Promise<void>;
          setSize: (w: number, h: number) => void;
          setPixelRatio: (r: number) => void;
          render: (s: THREE.Scene, c: THREE.Camera) => void;
          dispose: () => void;
          domElement: HTMLCanvasElement;
          toneMapping: THREE.ToneMapping;
          toneMappingExposure: number;
        };
      };
      if (mod?.WebGPURenderer) {
        const wgpu = new mod.WebGPURenderer({
          antialias: options.antialias ?? true,
          powerPreference: options.powerPreference ?? 'high-performance',
        });
        await wgpu.init();
        if (options.width && options.height) {
          wgpu.setSize(options.width, options.height);
        }
        if (options.pixelRatio) {
          wgpu.setPixelRatio(options.pixelRatio);
        }
        if (options.toneMapping !== undefined) wgpu.toneMapping = options.toneMapping;
        if (options.toneMappingExposure !== undefined) {
          wgpu.toneMappingExposure = options.toneMappingExposure;
        }
        return {
          backend: 'WebGPU',
          webgpuInstance: wgpu,
          webglRenderer: null,
          cpuRenderer: null,
          fallbackReason: null,
          capabilities: {
            webgpuApiAvailable: gpuProbe.webgpuApiAvailable,
            webgpuAdapterAvailable: true,
            adapterName: gpuProbe.adapterName,
            supportsHalfFloat: true,
            supportsComputeShaders: true,
          },
        };
      }
    } catch (err) {
      const fallbackGl = tryCreateFallbackWebGlRenderer(options);
      if (fallbackGl.renderer) {
        return {
          backend: 'WebGL2',
          webgpuInstance: null,
          webglRenderer: fallbackGl.renderer,
          cpuRenderer: null,
          fallbackReason: `WebGPU init failed (${(err as Error).message}); fell back to WebGL2`,
          capabilities: {
            webgpuApiAvailable: gpuProbe.webgpuApiAvailable,
            webgpuAdapterAvailable: gpuProbe.webgpuAdapterAvailable,
            adapterName: gpuProbe.adapterName,
            supportsHalfFloat: true,
            supportsComputeShaders: false,
          },
        };
      }
      const cpuRenderer = new CpuSoftwareRenderer(options.width, options.height, options.pixelRatio);
      return {
        backend: 'CPU',
        webgpuInstance: null,
        webglRenderer: null,
        cpuRenderer,
        fallbackReason: `GPU/WebGL2 unavailable (${fallbackGl.error}); switched automatically to CPU Software Renderer`,
        capabilities: {
          webgpuApiAvailable: gpuProbe.webgpuApiAvailable,
          webgpuAdapterAvailable: false,
          adapterName: 'CPU Software',
          supportsHalfFloat: false,
          supportsComputeShaders: false,
        },
      };
    }
  }

  const webglAttempt = tryCreateFallbackWebGlRenderer(options);
  if (!webglAttempt.renderer) {
    const cpuRenderer = new CpuSoftwareRenderer(options.width, options.height, options.pixelRatio);
    return {
      backend: 'CPU',
      webgpuInstance: null,
      webglRenderer: null,
      cpuRenderer,
      fallbackReason: `GPU/WebGL2 unavailable (${webglAttempt.error}); switched automatically to CPU Software Renderer`,
      capabilities: {
        webgpuApiAvailable: gpuProbe.webgpuApiAvailable,
        webgpuAdapterAvailable: false,
        adapterName: 'CPU Software',
        supportsHalfFloat: false,
        supportsComputeShaders: false,
      },
    };
  }

  const webglRenderer = webglAttempt.renderer;
  const gl = webglRenderer.getContext() as WebGL2RenderingContext | null;
  const supportsHalfFloat = Boolean(
    gl &&
      (gl.getExtension('EXT_color_buffer_half_float') ||
        gl.getExtension('EXT_color_buffer_float')),
  );

  return {
    backend: 'WebGL2',
    webgpuInstance: null,
    webglRenderer,
    cpuRenderer: null,
    fallbackReason: plan.fallbackReason,
    capabilities: {
      webgpuApiAvailable: gpuProbe.webgpuApiAvailable,
      webgpuAdapterAvailable: gpuProbe.webgpuAdapterAvailable,
      adapterName: gpuProbe.adapterName,
      supportsHalfFloat,
      supportsComputeShaders: false,
    },
  };
}

function tryCreateFallbackWebGlRenderer(options: UnifiedRendererInitOptions): {
  renderer: THREE.WebGLRenderer | null;
  error: string;
} {
  const attempts: THREE.WebGLRendererParameters[] = [
    {
      antialias: options.antialias ?? !options.isSoftwareGl,
      powerPreference: options.powerPreference ?? 'high-performance',
      failIfMajorPerformanceCaveat: false,
    },
    {
      antialias: false,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: false,
    },
    {
      antialias: false,
      powerPreference: 'low-power',
      stencil: false,
      failIfMajorPerformanceCaveat: false,
    },
  ];

  let lastErr: unknown = null;
  let renderer: THREE.WebGLRenderer | null = null;
  for (const params of attempts) {
    try {
      renderer = new THREE.WebGLRenderer(params);
      break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (!renderer && typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      const gl2 =
        (canvas.getContext('webgl2', {
          antialias: false,
          depth: true,
          stencil: false,
          failIfMajorPerformanceCaveat: false,
        }) as WebGL2RenderingContext | null) ??
        (canvas.getContext('experimental-webgl2', {
          antialias: false,
          failIfMajorPerformanceCaveat: false,
        }) as WebGL2RenderingContext | null);
      if (gl2) {
        renderer = new THREE.WebGLRenderer({
          canvas,
          context: gl2,
          antialias: false,
          failIfMajorPerformanceCaveat: false,
        });
      }
    } catch (err) {
      lastErr = err;
    }
  }

  if (!renderer) {
    const detail = lastErr instanceof Error ? lastErr.message : String(lastErr ?? 'Error creating WebGL2 context');
    return { renderer: null, error: detail };
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = options.toneMapping ?? THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = options.toneMappingExposure ?? 1.12;
  if (options.pixelRatio !== undefined) {
    renderer.setPixelRatio(options.pixelRatio);
  }
  if (options.width !== undefined && options.height !== undefined) {
    renderer.setSize(options.width, options.height);
  }
  return { renderer, error: '' };
}
