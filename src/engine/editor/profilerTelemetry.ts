import * as THREE from 'three';
import { SceneDocument, ViewportTelemetry } from '../core/types';

export interface GpuTimerStats {
  gpuTimerActive: boolean;
  gpuTotalMs: number;
  gpuShadowMs: number;
  gpuMainPassMs: number;
  gpuPostProcessMs: number;
}

interface ExtDisjointTimerQueryWebGL2 {
  QUERY_COUNTER_BITS_EXT: number;
  TIME_ELAPSED_EXT: number;
  TIMESTAMP_EXT: number;
  GPU_DISJOINT_EXT: number;
}

/**
 * Non-blocking WebGL2 hardware GPU timer query ring buffer using EXT_disjoint_timer_query_webgl2.
 * Safely turns into a zero-overhead no-op on Software GL (SwiftShader) or WebGPU backends.
 */
export class GpuTimerProfiler {
  private readonly gl: WebGL2RenderingContext | null;
  private readonly ext: ExtDisjointTimerQueryWebGL2 | null;
  private readonly pendingQueries: Array<{
    query: WebGLQuery;
    shadowShare: number;
    mainShare: number;
    postShare: number;
  }> = [];
  private activeQuery: {
    query: WebGLQuery;
    shadowShare: number;
    mainShare: number;
    postShare: number;
  } | null = null;
  private lastStats: GpuTimerStats = {
    gpuTimerActive: false,
    gpuTotalMs: 0,
    gpuShadowMs: 0,
    gpuMainPassMs: 0,
    gpuPostProcessMs: 0,
  };

  constructor(gl: WebGL2RenderingContext | null | undefined, isSoftwareGl: boolean) {
    if (!gl || isSoftwareGl) {
      this.gl = null;
      this.ext = null;
      return;
    }
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as ExtDisjointTimerQueryWebGL2 | null;
    if (this.ext) {
      this.lastStats.gpuTimerActive = true;
    }
  }

  public isSupported(): boolean {
    return Boolean(this.gl && this.ext);
  }

  public beginFrame(shadowShare = 0.25, mainShare = 0.5, postShare = 0.25): void {
    if (!this.gl || !this.ext || this.activeQuery || this.pendingQueries.length >= 6) return;
    const query = this.gl.createQuery();
    if (!query) return;
    try {
      this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
      this.activeQuery = { query, shadowShare, mainShare, postShare };
    } catch {
      this.gl.deleteQuery(query);
      this.activeQuery = null;
    }
  }

  public endFrame(shadowShare?: number, mainShare?: number, postShare?: number): void {
    if (!this.gl || !this.ext || !this.activeQuery) return;
    try {
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      if (shadowShare !== undefined) this.activeQuery.shadowShare = shadowShare;
      if (mainShare !== undefined) this.activeQuery.mainShare = mainShare;
      if (postShare !== undefined) this.activeQuery.postShare = postShare;
      this.pendingQueries.push(this.activeQuery);
    } catch {
      this.gl.deleteQuery(this.activeQuery.query);
    } finally {
      this.activeQuery = null;
    }
  }

  public poll(): void {
    if (!this.gl || !this.ext || this.pendingQueries.length === 0) return;
    const disjoint = this.gl.getParameter(this.ext.GPU_DISJOINT_EXT);
    if (disjoint) {
      while (this.pendingQueries.length > 0) {
        const q = this.pendingQueries.shift()!;
        this.gl.deleteQuery(q.query);
      }
      return;
    }

    while (this.pendingQueries.length > 0) {
      const head = this.pendingQueries[0];
      const available = this.gl.getQueryParameter(head.query, this.gl.QUERY_RESULT_AVAILABLE);
      if (!available) break;
      const elapsedNs = Number(this.gl.getQueryParameter(head.query, this.gl.QUERY_RESULT) || 0);
      this.gl.deleteQuery(head.query);
      this.pendingQueries.shift();
      const totalMs = Math.max(0.01, elapsedNs / 1_000_000);
      const sumShare = Math.max(0.001, head.shadowShare + head.mainShare + head.postShare);
      this.lastStats = {
        gpuTimerActive: true,
        gpuTotalMs: Number(totalMs.toFixed(2)),
        gpuShadowMs: Number(((totalMs * head.shadowShare) / sumShare).toFixed(2)),
        gpuMainPassMs: Number(((totalMs * head.mainShare) / sumShare).toFixed(2)),
        gpuPostProcessMs: Number(((totalMs * head.postShare) / sumShare).toFixed(2)),
      };
    }
  }

  public getStats(): GpuTimerStats {
    return this.lastStats;
  }

  public dispose(): void {
    if (!this.gl) return;
    if (this.activeQuery) {
      try {
        if (this.ext) this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      } catch {
        // ignore
      }
      this.gl.deleteQuery(this.activeQuery.query);
      this.activeQuery = null;
    }
    while (this.pendingQueries.length > 0) {
      const q = this.pendingQueries.shift()!;
      this.gl.deleteQuery(q.query);
    }
  }
}

export interface MemoryTelemetrySample {
  vramEstimateMb: number;
  textureVramMb: number;
  geometryVramMb: number;
  renderTargetVramMb: number;
  jsHeapUsedMb: number;
  jsHeapTotalMb: number;
  allocRateMbPerMin: number;
}

interface PerfMemoryApi {
  usedJSHeapSize?: number;
  totalJSHeapSize?: number;
}

export class MemoryLeakTracker {
  private readonly samples: Array<{ tMs: number; totalMb: number }> = [];
  private readonly maxSamples = 45;

  public sample(
    renderer: THREE.WebGLRenderer | { info?: THREE.WebGLRenderer['info'] },
    viewportW: number,
    viewportH: number,
    isHdr: boolean,
  ): MemoryTelemetrySample {
    const infoMem = (renderer as THREE.WebGLRenderer).info?.memory;
    const textures = infoMem?.textures ?? 0;
    const geometries = infoMem?.geometries ?? 0;
    const programs = (renderer as THREE.WebGLRenderer).info?.programs?.length ?? 0;

    // Estimated GPU allocation breakdown
    const px = Math.max(1, viewportW) * Math.max(1, viewportH);
    const bytesPerPixel = isHdr ? 8 : 4;
    // Main HDR + PingPong + Depth + Bloom mip chain (~3.2x viewport) + shadow cascades (~12MB)
    const renderTargetVramMb = Number(((px * bytesPerPixel * 3.2) / (1024 * 1024) + 12).toFixed(2));
    const textureVramMb = Number((textures * 2.1).toFixed(2));
    const geometryVramMb = Number((geometries * 0.42 + programs * 0.08).toFixed(2));
    const vramEstimateMb = Number((renderTargetVramMb + textureVramMb + geometryVramMb).toFixed(1));

    const perfMem = (performance as unknown as { memory?: PerfMemoryApi }).memory;
    const jsHeapUsedMb = perfMem?.usedJSHeapSize
      ? Number((perfMem.usedJSHeapSize / (1024 * 1024)).toFixed(1))
      : Number((42 + geometries * 0.22 + textures * 0.35).toFixed(1));
    const jsHeapTotalMb = perfMem?.totalJSHeapSize
      ? Number((perfMem.totalJSHeapSize / (1024 * 1024)).toFixed(1))
      : Number((jsHeapUsedMb * 1.45 + 32).toFixed(1));

    const now = performance.now();
    this.samples.push({ tMs: now, totalMb: jsHeapUsedMb + vramEstimateMb });
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }

    let allocRateMbPerMin = 0;
    if (this.samples.length >= 6) {
      const t0 = this.samples[0].tMs;
      const dtMin = (now - t0) / 60000;
      if (dtMin > 0.02) {
        // Simple linear regression slope in MB/min
        let sumX = 0;
        let sumY = 0;
        let sumXY = 0;
        let sumXX = 0;
        const n = this.samples.length;
        for (const s of this.samples) {
          const x = (s.tMs - t0) / 60000;
          const y = s.totalMb;
          sumX += x;
          sumY += y;
          sumXY += x * y;
          sumXX += x * x;
        }
        const denom = n * sumXX - sumX * sumX;
        if (Math.abs(denom) > 1e-6) {
          allocRateMbPerMin = Number(((n * sumXY - sumX * sumY) / denom).toFixed(2));
        }
      }
    }

    return {
      vramEstimateMb,
      textureVramMb,
      geometryVramMb,
      renderTargetVramMb,
      jsHeapUsedMb,
      jsHeapTotalMb,
      allocRateMbPerMin,
    };
  }
}

export interface ProfilerRemediationAction {
  label: string;
  kind: 'applyPreset' | 'enableDynamicRes' | 'enableGpuOcclusion' | 'disableExpensivePass';
  value?: string;
}

export interface PerformanceBottleneck {
  id: string;
  severity: 'critical' | 'warn' | 'ok';
  category: 'CPU' | 'GPU' | 'Memory' | 'Physics' | 'Batching';
  title: string;
  detail: string;
  action?: ProfilerRemediationAction;
}

export function analyzePerformanceBottlenecks(
  telemetry: ViewportTelemetry,
  scene: SceneDocument,
): PerformanceBottleneck[] {
  const results: PerformanceBottleneck[] = [];
  const env = scene.environment;
  const pp = env?.postProcess;

  if (telemetry.frameMs > 28 || telemetry.fps < 36) {
    results.push({
      id: 'frame-budget-critical',
      severity: 'critical',
      category: 'GPU',
      title: `Frame Budget Exceeded (${telemetry.frameMs.toFixed(1)} ms · ${telemetry.fps} FPS)`,
      detail: pp?.dynamicResolutionEnabled
        ? 'Frame time remains high even with Dynamic Resolution active; lower shadow resolution or disable SSR/SSGI.'
        : 'Enable closed-loop Dynamic Resolution to maintain 60 FPS under heavy fillrate load.',
      action: !pp?.dynamicResolutionEnabled
        ? { label: 'Enable Dynamic Res', kind: 'enableDynamicRes' }
        : { label: 'Switch to High', kind: 'applyPreset', value: 'High' },
    });
  }

  if (telemetry.drawCalls > 120) {
    results.push({
      id: 'draw-calls-high',
      severity: telemetry.drawCalls > 220 ? 'critical' : 'warn',
      category: 'Batching',
      title: `High Draw Call Count (${telemetry.drawCalls} calls)`,
      detail: pp?.gpuOcclusionCulling
        ? `Instancing saved ${telemetry.savedDrawCalls ?? 0} calls; consider merging distant static props.`
        : 'Enable GPU Occlusion Culling and Hardware Instancing to cull occluded draws early.',
      action: !pp?.gpuOcclusionCulling
        ? { label: 'Enable GPU Occlusion', kind: 'enableGpuOcclusion' }
        : undefined,
    });
  }

  if (telemetry.triangles > 250_000) {
    results.push({
      id: 'triangles-high',
      severity: 'warn',
      category: 'GPU',
      title: `Dense Geometry (${(telemetry.triangles / 1000).toFixed(1)}k triangles)`,
      detail: 'Enable Auto LOD generation in Asset .meta or reduce Terrain/Foliage density.',
      action: env?.qualityPreset === 'Ultra' ? { label: 'Switch to High', kind: 'applyPreset', value: 'High' } : undefined,
    });
  }

  const physMs = telemetry.physicsStats?.stepTimeMs ?? telemetry.physicsMs ?? 0;
  const contactPairs = telemetry.physicsStats?.contactPairs ?? 0;
  if (physMs > 4.5 || contactPairs > 75) {
    results.push({
      id: 'physics-contention',
      severity: physMs > 8 ? 'critical' : 'warn',
      category: 'Physics',
      title: `Physics Solver Contention (${physMs.toFixed(2)} ms · ${contactPairs} contacts)`,
      detail: `${telemetry.physicsStats?.activeBodies ?? 0} active dynamic bodies causing narrowphase overhead. Increase sleep threshold or use primitive colliders.`,
    });
  }

  if ((telemetry.cpuUpdateMs ?? 0) > 6.5) {
    results.push({
      id: 'cpu-update-heavy',
      severity: 'warn',
      category: 'CPU',
      title: `CPU Script & Animation Overhead (${(telemetry.cpuUpdateMs ?? 0).toFixed(2)} ms)`,
      detail: 'C# runtime / skeletal evaluation is consuming >40% of a 16.67ms frame budget.',
    });
  }

  if ((telemetry.allocRateMbPerMin ?? 0) > 12) {
    results.push({
      id: 'memory-growth',
      severity: 'warn',
      category: 'Memory',
      title: `Memory Allocation Growth (${telemetry.allocRateMbPerMin?.toFixed(1)} MB/min)`,
      detail: `VRAM ${(telemetry.vramEstimateMb ?? 0).toFixed(1)} MB · JS Heap ${(telemetry.jsHeapUsedMb ?? 0).toFixed(1)} MB. Check runtime asset spawning or unpooled particles.`,
    });
  }

  if (env?.qualityPreset === 'Ultra' && !pp?.dynamicResolutionEnabled && telemetry.frameMs > 18) {
    results.push({
      id: 'ultra-post-heavy',
      severity: 'warn',
      category: 'GPU',
      title: 'Heavy Next-Gen Post-Process Stack',
      detail: 'SSR + SSGI + Volumetric Fog active at native resolution.',
      action: { label: 'Simplify SSR/SSGI', kind: 'disableExpensivePass' },
    });
  }

  if (results.length === 0) {
    results.push({
      id: 'nominal',
      severity: 'ok',
      category: 'GPU',
      title: 'Frame Budget & Subsystem Health Nominal',
      detail: `${telemetry.drawCalls} draws · ${(telemetry.triangles / 1000).toFixed(1)}k tris · ${(telemetry.vramEstimateMb ?? 0).toFixed(1)} MB VRAM · ${telemetry.physicsBackend ?? 'DeterministicFallback'}.`,
    });
  }

  return results;
}

export interface RenderingStatsSummary {
  sampleCount: number;
  avgFps: number;
  onePercentLowFps: number;
  avgFrameMs: number;
  p50Ms: number;
  p95Ms: number;
  minMs: number;
  maxMs: number;
}

export function computeRenderingStatsSummary(
  samples: Array<{ fps: number; frameMs: number }>,
): RenderingStatsSummary {
  if (!samples || samples.length === 0) {
    return {
      sampleCount: 0,
      avgFps: 60,
      onePercentLowFps: 60,
      avgFrameMs: 16.6,
      p50Ms: 16.6,
      p95Ms: 16.6,
      minMs: 16.6,
      maxMs: 16.6,
    };
  }
  const sortedMs = samples.map((s) => Math.max(0.1, s.frameMs)).sort((a, b) => a - b);
  const sumMs = sortedMs.reduce((acc, v) => acc + v, 0);
  const avgFrameMs = sumMs / sortedMs.length;
  const p50Ms = sortedMs[Math.min(sortedMs.length - 1, Math.floor(sortedMs.length * 0.5))];
  const p95Ms = sortedMs[Math.min(sortedMs.length - 1, Math.floor(sortedMs.length * 0.95))];
  const p99Ms = sortedMs[Math.min(sortedMs.length - 1, Math.floor(sortedMs.length * 0.99))];
  const avgFps = Math.round(1000 / Math.max(1, avgFrameMs));
  const onePercentLowFps = Math.max(1, Math.round(1000 / Math.max(1, p99Ms)));
  return {
    sampleCount: samples.length,
    avgFps,
    onePercentLowFps,
    avgFrameMs: Number(avgFrameMs.toFixed(2)),
    p50Ms: Number(p50Ms.toFixed(2)),
    p95Ms: Number(p95Ms.toFixed(2)),
    minMs: Number(sortedMs[0].toFixed(2)),
    maxMs: Number(sortedMs[sortedMs.length - 1].toFixed(2)),
  };
}

