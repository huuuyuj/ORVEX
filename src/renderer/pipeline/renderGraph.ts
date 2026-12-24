export type RenderPassId =
  | 'ShadowPass'
  | 'VSMShadowCachePass'
  | 'ForwardPlusPass'
  | 'DecalProjectionPass'
  | 'ClusteredLightPass'
  | 'SsaoSsrPass'
  | 'VolumetricFogPass'
  | 'TAAVelocityUpscalePass'
  | 'AnamorphicMotionBlurPass'
  | 'BloomToneMapPass'
  | 'OutlineGizmoPass';

export const DEFAULT_RENDER_PASS_ORDER: readonly RenderPassId[] = [
  'ShadowPass',
  'ForwardPlusPass',
  'ClusteredLightPass',
  'SsaoSsrPass',
  'VolumetricFogPass',
  'BloomToneMapPass',
  'OutlineGizmoPass',
];

export const NEXTGEN_RENDER_PASS_ORDER: readonly RenderPassId[] = [
  'VSMShadowCachePass',
  'ShadowPass',
  'ForwardPlusPass',
  'DecalProjectionPass',
  'ClusteredLightPass',
  'SsaoSsrPass',
  'VolumetricFogPass',
  'TAAVelocityUpscalePass',
  'AnamorphicMotionBlurPass',
  'BloomToneMapPass',
  'OutlineGizmoPass',
];

export type RenderTargetResourceId =
  | 'ShadowMapArray'
  | 'VSMPageAtlas'
  | 'ClusteredLightBuffer'
  | 'DepthBuffer'
  | 'MotionVelocityBuffer'
  | 'SceneColorHDR'
  | 'SsaoSsrBuffer'
  | 'VolumetricBuffer'
  | 'PostResolvedLDR'
  | 'ViewportFinal';

export interface RenderGraphContext {
  frameIndex: number;
  width: number;
  height: number;
  isSoftwareGl: boolean;
  hdrEnabled: boolean;
  shadowsEnabled: boolean;
  ssaoEnabled: boolean;
  ssrEnabled: boolean;
  volumetricFogEnabled: boolean;
  bloomEnabled: boolean;
  outlineEnabled: boolean;
  data: Record<string, unknown>;
}

export interface RenderGraphPassDefinition {
  id: RenderPassId;
  reads: RenderTargetResourceId[];
  writes: RenderTargetResourceId[];
  enabledWhen?: (ctx: RenderGraphContext) => boolean;
  execute: (ctx: RenderGraphContext) => void;
}

export interface RenderGraphPassReport {
  id: RenderPassId;
  executed: boolean;
  durationMs: number;
  reads: RenderTargetResourceId[];
  writes: RenderTargetResourceId[];
}

export interface RenderGraphExecutionSummary {
  frameIndex: number;
  executedOrder: RenderPassId[];
  passReports: RenderGraphPassReport[];
  totalGraphMs: number;
}

/**
 * Explicit Render Graph orchestrator defining clear barriers and deterministic pass order:
 * ShadowPass -> ForwardPlusPass -> ClusteredLightPass -> SsaoSsrPass -> VolumetricFogPass -> BloomToneMapPass -> OutlineGizmoPass
 */
export class RenderGraph {
  private passes = new Map<RenderPassId, RenderGraphPassDefinition>();
  private orderedIds: RenderPassId[] = [...DEFAULT_RENDER_PASS_ORDER];
  private lastSummary: RenderGraphExecutionSummary = {
    frameIndex: 0,
    executedOrder: [],
    passReports: [],
    totalGraphMs: 0,
  };

  public registerPass(pass: RenderGraphPassDefinition): this {
    this.passes.set(pass.id, pass);
    if (!this.orderedIds.includes(pass.id)) {
      this.orderedIds.push(pass.id);
    }
    return this;
  }

  public setPassOrder(order: readonly RenderPassId[]): void {
    this.orderedIds = [...order];
  }

  public getRegisteredPassIds(): RenderPassId[] {
    return this.orderedIds.filter((id) => this.passes.has(id));
  }

  public getLastSummary(): RenderGraphExecutionSummary {
    return this.lastSummary;
  }

  /**
   * Validates read-before-write resource dependencies along the ordered pass list.
   */
  public validateResourceBarriers(): { valid: boolean; missingProducers: string[] } {
    const produced = new Set<RenderTargetResourceId>();
    const missingProducers: string[] = [];
    for (const id of this.orderedIds) {
      const pass = this.passes.get(id);
      if (!pass) continue;
      for (const req of pass.reads) {
        if (!produced.has(req)) {
          missingProducers.push(`${id} reads "${req}" before any pass writes it`);
        }
      }
      for (const out of pass.writes) {
        produced.add(out);
      }
    }
    return { valid: missingProducers.length === 0, missingProducers };
  }

  public execute(ctx: RenderGraphContext): RenderGraphExecutionSummary {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const passReports: RenderGraphPassReport[] = [];
    const executedOrder: RenderPassId[] = [];

    for (const id of this.orderedIds) {
      const pass = this.passes.get(id);
      if (!pass) continue;
      const shouldRun = pass.enabledWhen ? pass.enabledWhen(ctx) : true;
      if (!shouldRun) {
        passReports.push({
          id: pass.id,
          executed: false,
          durationMs: 0,
          reads: pass.reads,
          writes: pass.writes,
        });
        continue;
      }

      const pStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
      pass.execute(ctx);
      const pEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();
      executedOrder.push(pass.id);
      passReports.push({
        id: pass.id,
        executed: true,
        durationMs: Math.max(0, Number((pEnd - pStart).toFixed(3))),
        reads: pass.reads,
        writes: pass.writes,
      });
    }

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.lastSummary = {
      frameIndex: ctx.frameIndex,
      executedOrder,
      passReports,
      totalGraphMs: Math.max(0, Number((t1 - t0).toFixed(3))),
    };
    return this.lastSummary;
  }
}

export function createStandardRenderGraph(handlers: {
  onShadowPass?: (ctx: RenderGraphContext) => void;
  onClusteredLightPass?: (ctx: RenderGraphContext) => void;
  onForwardPlusPass?: (ctx: RenderGraphContext) => void;
  onSsaoSsrPass?: (ctx: RenderGraphContext) => void;
  onVolumetricFogPass?: (ctx: RenderGraphContext) => void;
  onBloomToneMapPass?: (ctx: RenderGraphContext) => void;
  onOutlineGizmoPass?: (ctx: RenderGraphContext) => void;
}): RenderGraph {
  const graph = new RenderGraph();

  graph.registerPass({
    id: 'ShadowPass',
    reads: [],
    writes: ['ShadowMapArray'],
    enabledWhen: (ctx) => ctx.shadowsEnabled,
    execute: (ctx) => handlers.onShadowPass?.(ctx),
  });

  graph.registerPass({
    id: 'ForwardPlusPass',
    reads: ['ShadowMapArray'],
    writes: ['SceneColorHDR', 'DepthBuffer'],
    execute: (ctx) => handlers.onForwardPlusPass?.(ctx),
  });

  graph.registerPass({
    id: 'ClusteredLightPass',
    reads: ['DepthBuffer'],
    writes: ['ClusteredLightBuffer'],
    execute: (ctx) => handlers.onClusteredLightPass?.(ctx),
  });

  graph.registerPass({
    id: 'SsaoSsrPass',
    reads: ['DepthBuffer', 'SceneColorHDR'],
    writes: ['SsaoSsrBuffer'],
    enabledWhen: (ctx) => !ctx.isSoftwareGl && ctx.hdrEnabled && (ctx.ssaoEnabled || ctx.ssrEnabled),
    execute: (ctx) => handlers.onSsaoSsrPass?.(ctx),
  });

  graph.registerPass({
    id: 'VolumetricFogPass',
    reads: ['DepthBuffer', 'ClusteredLightBuffer'],
    writes: ['VolumetricBuffer'],
    enabledWhen: (ctx) => ctx.volumetricFogEnabled,
    execute: (ctx) => handlers.onVolumetricFogPass?.(ctx),
  });

  graph.registerPass({
    id: 'BloomToneMapPass',
    reads: ['SceneColorHDR', 'VolumetricBuffer'],
    writes: ['PostResolvedLDR'],
    execute: (ctx) => handlers.onBloomToneMapPass?.(ctx),
  });

  graph.registerPass({
    id: 'OutlineGizmoPass',
    reads: ['PostResolvedLDR', 'DepthBuffer'],
    writes: ['ViewportFinal'],
    enabledWhen: (ctx) => ctx.outlineEnabled,
    execute: (ctx) => handlers.onOutlineGizmoPass?.(ctx),
  });

  return graph;
}

export function createNextGenRenderGraph(handlers: {
  onVsmPageCachePass?: (ctx: RenderGraphContext) => void;
  onShadowPass?: (ctx: RenderGraphContext) => void;
  onForwardPlusPass?: (ctx: RenderGraphContext) => void;
  onDecalPass?: (ctx: RenderGraphContext) => void;
  onClusteredLightPass?: (ctx: RenderGraphContext) => void;
  onSsaoSsrPass?: (ctx: RenderGraphContext) => void;
  onVolumetricFogPass?: (ctx: RenderGraphContext) => void;
  onTaaUpscalePass?: (ctx: RenderGraphContext) => void;
  onMotionBlurAnamorphicPass?: (ctx: RenderGraphContext) => void;
  onBloomToneMapPass?: (ctx: RenderGraphContext) => void;
  onOutlineGizmoPass?: (ctx: RenderGraphContext) => void;
}): RenderGraph {
  const graph = new RenderGraph();
  graph.setPassOrder(NEXTGEN_RENDER_PASS_ORDER);

  graph.registerPass({
    id: 'VSMShadowCachePass',
    reads: [],
    writes: ['VSMPageAtlas'],
    enabledWhen: (ctx) => ctx.shadowsEnabled,
    execute: (ctx) => handlers.onVsmPageCachePass?.(ctx),
  });
  graph.registerPass({
    id: 'ShadowPass',
    reads: ['VSMPageAtlas'],
    writes: ['ShadowMapArray'],
    enabledWhen: (ctx) => ctx.shadowsEnabled,
    execute: (ctx) => handlers.onShadowPass?.(ctx),
  });
  graph.registerPass({
    id: 'ForwardPlusPass',
    reads: ['ShadowMapArray'],
    writes: ['SceneColorHDR', 'DepthBuffer', 'MotionVelocityBuffer'],
    execute: (ctx) => handlers.onForwardPlusPass?.(ctx),
  });
  graph.registerPass({
    id: 'DecalProjectionPass',
    reads: ['DepthBuffer'],
    writes: ['SceneColorHDR'],
    execute: (ctx) => handlers.onDecalPass?.(ctx),
  });
  graph.registerPass({
    id: 'ClusteredLightPass',
    reads: ['DepthBuffer'],
    writes: ['ClusteredLightBuffer'],
    execute: (ctx) => handlers.onClusteredLightPass?.(ctx),
  });
  graph.registerPass({
    id: 'SsaoSsrPass',
    reads: ['DepthBuffer', 'SceneColorHDR'],
    writes: ['SsaoSsrBuffer'],
    enabledWhen: (ctx) => !ctx.isSoftwareGl && ctx.hdrEnabled && (ctx.ssaoEnabled || ctx.ssrEnabled),
    execute: (ctx) => handlers.onSsaoSsrPass?.(ctx),
  });
  graph.registerPass({
    id: 'VolumetricFogPass',
    reads: ['DepthBuffer', 'ClusteredLightBuffer'],
    writes: ['VolumetricBuffer'],
    enabledWhen: (ctx) => ctx.volumetricFogEnabled,
    execute: (ctx) => handlers.onVolumetricFogPass?.(ctx),
  });
  graph.registerPass({
    id: 'TAAVelocityUpscalePass',
    reads: ['SceneColorHDR', 'MotionVelocityBuffer'],
    writes: ['SceneColorHDR'],
    enabledWhen: (ctx) => !ctx.isSoftwareGl,
    execute: (ctx) => handlers.onTaaUpscalePass?.(ctx),
  });
  graph.registerPass({
    id: 'AnamorphicMotionBlurPass',
    reads: ['SceneColorHDR', 'MotionVelocityBuffer'],
    writes: ['SceneColorHDR'],
    enabledWhen: (ctx) => !ctx.isSoftwareGl && ctx.hdrEnabled,
    execute: (ctx) => handlers.onMotionBlurAnamorphicPass?.(ctx),
  });
  graph.registerPass({
    id: 'BloomToneMapPass',
    reads: ['SceneColorHDR', 'VolumetricBuffer'],
    writes: ['PostResolvedLDR'],
    execute: (ctx) => handlers.onBloomToneMapPass?.(ctx),
  });
  graph.registerPass({
    id: 'OutlineGizmoPass',
    reads: ['PostResolvedLDR', 'DepthBuffer'],
    writes: ['ViewportFinal'],
    enabledWhen: (ctx) => ctx.outlineEnabled,
    execute: (ctx) => handlers.onOutlineGizmoPass?.(ctx),
  });

  return graph;
}
