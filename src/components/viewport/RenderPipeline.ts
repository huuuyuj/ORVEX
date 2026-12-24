import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { float, mrt, normalView, output, pass, vec4 } from 'three/tsl';
import type { PMREMGenerator as WebGPUPmrem, RenderPipeline as ThreeRenderPipeline, WebGPURenderer } from 'three/webgpu';
import { EnvironmentState, PostProcessSettings, ViewportDebugMode } from '../../engine/core/types';
import { LightingPostShader, resolveThreeToneMapping, TAAPostShader } from '../../renderer/features/lightingOverlays';
import { CpuSoftwareRenderer } from '../../renderer/backends/cpuSoftwareRenderer';
import {
  createUnifiedWebGpuOrWebGl2Renderer,
  RenderBackendCapabilities,
  RenderBackendKind,
} from '../../renderer/backends/webgpuAdapter';

function haltonSequence(index: number, base: number): number {
  let result = 0;
  let f = 1 / base;
  let i = index;
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

class TAAComposerPass extends Pass {
  readonly material: THREE.ShaderMaterial;
  private readonly copyMaterial: THREE.ShaderMaterial;
  private readonly fsQuad: FullScreenQuad;
  private readonly copyQuad: FullScreenQuad;
  private historyA: THREE.WebGLRenderTarget;
  private historyB: THREE.WebGLRenderTarget;
  private firstFrame = true;

  constructor(width: number, height: number, useHalfFloat: boolean) {
    super();
    this.needsSwap = true;
    const rtOpts: THREE.RenderTargetOptions = {
      type: useHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    };
    this.historyA = new THREE.WebGLRenderTarget(Math.max(1, width), Math.max(1, height), rtOpts);
    this.historyB = new THREE.WebGLRenderTarget(Math.max(1, width), Math.max(1, height), rtOpts);
    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(TAAPostShader.uniforms),
      vertexShader: TAAPostShader.vertexShader,
      fragmentShader: TAAPostShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.copyMaterial = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms),
      vertexShader: CopyShader.vertexShader,
      fragmentShader: CopyShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.material);
    this.copyQuad = new FullScreenQuad(this.copyMaterial);
  }

  resetHistory(): void {
    this.firstFrame = true;
  }

  override setSize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.historyA.setSize(w, h);
    this.historyB.setSize(w, h);
    this.firstFrame = true;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    this.material.uniforms.tHistory.value = this.historyA.texture;
    this.material.uniforms.uFirstFrame.value = this.firstFrame ? 1.0 : 0.0;

    // 1. Resolve current + history into historyB
    renderer.setRenderTarget(this.historyB);
    this.fsQuad.render(renderer);

    // 2. Copy resolved frame into composer's writeBuffer (or screen)
    this.copyMaterial.uniforms.tDiffuse.value = this.historyB.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.copyQuad.render(renderer);

    // 3. Ping-pong history buffers
    const tmp = this.historyA;
    this.historyA = this.historyB;
    this.historyB = tmp;
    this.firstFrame = false;
  }

  override dispose(): void {
    this.historyA.dispose();
    this.historyB.dispose();
    this.material.dispose();
    this.copyMaterial.dispose();
    this.fsQuad.dispose();
    this.copyQuad.dispose();
  }
}

class SceneDepthHookPass extends Pass {
  private readonly onDepthReady: (
    renderer: THREE.WebGLRenderer,
    sceneRt: THREE.WebGLRenderTarget,
  ) => void;

  constructor(
    onDepthReady: (renderer: THREE.WebGLRenderer, sceneRt: THREE.WebGLRenderTarget) => void,
  ) {
    super();
    this.needsSwap = false;
    this.onDepthReady = onDepthReady;
  }

  override setSize(): void {}

  override render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.onDepthReady(renderer, readBuffer);
  }

  override dispose(): void {}
}

export interface PostProcessSyncParams {
  activeCam: THREE.Camera;
  isAdvancedHdr: boolean;
  pp: PostProcessSettings;
  envState: EnvironmentState;
  debugMode: ViewportDebugMode;
  adaptiveExposureEv: number;
  sampledVoxelGi: [number, number, number];
  sunColor: THREE.Color;
  sunDir: THREE.Vector3;
  camForward: THREE.Vector3;
  clockTime: number;
}

export interface ViewportRenderPipelineOptions {
  width: number;
  height: number;
  isSoftwareGl: boolean;
  scene: THREE.Scene;
  initialCamera: THREE.PerspectiveCamera;
  onWebGlContextLost?: (e: Event) => void;
  onWebGlContextRestored?: () => void;
}

export interface UnifiedPmremAdapter {
  fromScene: (scene: THREE.Scene, sigma?: number) => THREE.WebGLRenderTarget;
  fromEquirectangular: (texture: THREE.Texture) => THREE.WebGLRenderTarget;
  compileEquirectangularShader: () => void;
  dispose: () => void;
}

export class ViewportRenderPipeline {
  readonly backend: RenderBackendKind;
  readonly capabilities: RenderBackendCapabilities;
  readonly fallbackReason: string | null;
  readonly isSoftwareGl: boolean;
  readonly supportsHalfFloat: boolean;
  readonly backendLabel: string;

  readonly webgpuRenderer: WebGPURenderer | null;
  readonly webglRenderer: THREE.WebGLRenderer | null;
  readonly cpuRenderer: CpuSoftwareRenderer | null;
  readonly renderer: THREE.WebGLRenderer; // Unified structural surface for common Three.js APIs
  readonly domElement: HTMLCanvasElement;

  private readonly scene: THREE.Scene;
  private pmremGl: THREE.PMREMGenerator | null = null;
  private pmremGpu: WebGPUPmrem | null = null;

  // WebGPU TSL RenderPipeline + GPU SSGI
  private gpuPipeline: ThreeRenderPipeline | null = null;
  private gpuScenePass: ReturnType<typeof pass> | null = null;
  private gpuSsgiNode: ReturnType<typeof ssgi> | null = null;
  private gpuBloomNode: ReturnType<typeof bloom> | null = null;
  private gpuCameraRef: THREE.Camera | null = null;

  // WebGL2 EffectComposer fallback
  private composer: EffectComposer | null = null;
  private hdrDepthTex: THREE.DepthTexture | null = null;
  private renderPass: RenderPass | null = null;
  private depthHookPass: SceneDepthHookPass | null = null;
  private occlusionQueryHook: (() => void) | null = null;
  ssaoPass: SSAOPass | null = null;
  bloomPass: UnrealBloomPass | null = null;
  private taaPass: TAAComposerPass | null = null;
  private colorGradingPass: ShaderPass | null = null;
  private smaaPass: SMAAPass | null = null;
  private outputPass: OutputPass | null = null;
  private fxaaPass: FXAAPass | null = null;

  private taaEnabledActive = false;
  private taaJitterScale = 0.85;
  private taaFrameIndex = 0;
  private readonly currViewProjMat = new THREE.Matrix4();
  private readonly invCurrViewProjMat = new THREE.Matrix4();
  private readonly prevViewProjMat = new THREE.Matrix4();
  private readonly tmpSunView = new THREE.Vector3();
  private readonly tmpSunProj = new THREE.Vector3();
  private lastFxaaW = 0;
  private lastFxaaH = 0;
  private hasPrevViewProj = false;

  private onLost?: (e: Event) => void;
  private onRestored?: () => void;
  private disposed = false;

  private constructor(params: {
    backend: RenderBackendKind;
    capabilities: RenderBackendCapabilities;
    fallbackReason: string | null;
    isSoftwareGl: boolean;
    scene: THREE.Scene;
    initialCamera: THREE.PerspectiveCamera;
    webgpuRenderer: WebGPURenderer | null;
    webglRenderer: THREE.WebGLRenderer | null;
    cpuRenderer: CpuSoftwareRenderer | null;
    pmremGpu: WebGPUPmrem | null;
    width: number;
    height: number;
    onLost?: (e: Event) => void;
    onRestored?: () => void;
  }) {
    this.backend = params.backend;
    this.capabilities = params.capabilities;
    this.fallbackReason = params.fallbackReason;
    this.isSoftwareGl = params.isSoftwareGl || params.backend === 'CPU';
    this.supportsHalfFloat = params.capabilities.supportsHalfFloat;
    this.scene = params.scene;
    this.webgpuRenderer = params.webgpuRenderer;
    this.webglRenderer = params.webglRenderer;
    this.cpuRenderer = params.cpuRenderer;
    this.renderer = (params.webgpuRenderer ??
      params.webglRenderer ??
      params.cpuRenderer) as unknown as THREE.WebGLRenderer;
    this.domElement = this.renderer.domElement;
    this.pmremGpu = params.pmremGpu;
    this.onLost = params.onLost;
    this.onRestored = params.onRestored;

    this.backendLabel =
      this.backend === 'WebGPU'
        ? `WebGPU · ${this.capabilities.adapterName}`.slice(0, 48)
        : this.backend === 'CPU'
        ? 'CPU Software 2D'
        : this.resolveWebGlLabel();

    if (this.webglRenderer) {
      try {
        this.pmremGl = new THREE.PMREMGenerator(this.webglRenderer);
        this.pmremGl.compileEquirectangularShader();
      } catch {
        this.pmremGl?.dispose();
        this.pmremGl = null;
      }
      if (this.onLost) this.domElement.addEventListener('webglcontextlost', this.onLost);
      if (this.onRestored) this.domElement.addEventListener('webglcontextrestored', this.onRestored);
      if (!this.isSoftwareGl) {
        try {
          this.initWebGlComposer(params.initialCamera, params.width, params.height);
        } catch {
          this.composer?.dispose();
          this.composer = null;
        }
      }
    } else if (this.webgpuRenderer) {
      this.initWebGpuPipeline(params.initialCamera);
    }
  }

  static async create(options: ViewportRenderPipelineOptions): Promise<ViewportRenderPipeline> {
    const pixelRatio = options.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const unified = await createUnifiedWebGpuOrWebGl2Renderer({
      preferredBackend: 'Auto',
      antialias: !options.isSoftwareGl,
      powerPreference: 'high-performance',
      toneMapping: THREE.ACESFilmicToneMapping,
      toneMappingExposure: 1.12,
      width: options.width,
      height: options.height,
      pixelRatio,
      isSoftwareGl: options.isSoftwareGl,
    });

    let pmremGpu: WebGPUPmrem | null = null;
    if (unified.backend === 'WebGPU' && unified.webgpuInstance) {
      try {
        const wgpuMod = await import('three/webgpu');
        pmremGpu = new wgpuMod.PMREMGenerator(unified.webgpuInstance as WebGPURenderer);
      } catch {
        pmremGpu = null;
      }
    }

    const activeRenderer = (unified.webgpuInstance ??
      unified.webglRenderer ??
      unified.cpuRenderer) as unknown as THREE.WebGLRenderer;
    if (activeRenderer.shadowMap) {
      activeRenderer.shadowMap.enabled = !options.isSoftwareGl && unified.backend !== 'CPU';
      activeRenderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    return new ViewportRenderPipeline({
      backend: unified.backend,
      capabilities: unified.capabilities,
      fallbackReason: unified.fallbackReason,
      isSoftwareGl: options.isSoftwareGl || unified.backend === 'CPU',
      scene: options.scene,
      initialCamera: options.initialCamera,
      webgpuRenderer: unified.webgpuInstance as WebGPURenderer | null,
      webglRenderer: unified.webglRenderer,
      cpuRenderer: unified.cpuRenderer,
      pmremGpu,
      width: options.width,
      height: options.height,
      onLost: options.onWebGlContextLost,
      onRestored: options.onWebGlContextRestored,
    });
  }

  private resolveWebGlLabel(): string {
    if (!this.webglRenderer) return 'WebGPU';
    try {
      const gl = this.webglRenderer.getContext() as WebGL2RenderingContext;
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const raw = dbg
        ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
        : String(gl.getParameter(gl.RENDERER));
      return raw.slice(0, 48);
    } catch {
      return this.isSoftwareGl ? 'Software WebGL2' : 'WebGL2 Hardware';
    }
  }

  private initWebGpuPipeline(camera: THREE.Camera): void {
    if (!this.webgpuRenderer) return;
    const backendObj = (this.webgpuRenderer as unknown as { backend?: { device?: GPUDevice } }).backend;
    if (backendObj?.device?.lost) {
      void backendObj.device.lost.then(() => {
        if (this.disposed) return;
        this.gpuPipeline?.dispose();
        this.gpuPipeline = null;
        this.onLost?.(new Event('webglcontextlost'));
      });
    }
    void this.rebuildWebGpuGraph(camera);
  }

  private async rebuildWebGpuGraph(camera: THREE.Camera): Promise<void> {
    if (!this.webgpuRenderer || this.disposed) return;
    try {
      const wgpuMod = await import('three/webgpu');
      if (this.disposed || !this.webgpuRenderer) return;
      if (this.gpuPipeline) {
        this.gpuPipeline.dispose();
        this.gpuPipeline = null;
      }
      const scenePass = pass(this.scene, camera);
      scenePass.setMRT(mrt({ output, normal: normalView }));
      const beauty = scenePass.getTextureNode('output');
      const depth = scenePass.getTextureNode('depth');
      const normal = scenePass.getTextureNode('normal');

      const perspCam = camera as THREE.PerspectiveCamera;
      const ssgiPass = ssgi(beauty, depth, normal, perspCam);
      ssgiPass.sliceCount.value = 2;
      ssgiPass.stepCount.value = 8;
      ssgiPass.giIntensity.value = 1.15;
      ssgiPass.aoIntensity.value = 1.0;

      const denoisedGi = denoise(
        ssgiPass,
        depth,
        normal,
        camera,
      ) as unknown as ReturnType<typeof vec4>;
      const giComposed = vec4(
        beauty.rgb.mul(denoisedGi.a).add(denoisedGi.rgb.mul(float(0.65))),
        beauty.a,
      );
      const bloomed = bloom(giComposed, 0.14, 0.35, 1.35);
      const finalOut = fxaa(giComposed.add(bloomed));

      const pipeline = new wgpuMod.RenderPipeline(this.webgpuRenderer, finalOut);
      if (this.disposed) {
        pipeline.dispose();
        return;
      }
      this.gpuScenePass = scenePass;
      this.gpuSsgiNode = ssgiPass;
      this.gpuBloomNode = bloomed;
      this.gpuPipeline = pipeline;
      this.gpuCameraRef = camera;
    } catch {
      this.gpuPipeline = null;
    }
  }

  private initWebGlComposer(camera: THREE.PerspectiveCamera, width: number, height: number): void {
    if (!this.webglRenderer) return;
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const hdrDepthTex = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    hdrDepthTex.minFilter = THREE.NearestFilter;
    hdrDepthTex.magFilter = THREE.NearestFilter;

    const hdrRenderTarget = new THREE.WebGLRenderTarget(w, h, {
      type: this.supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      depthTexture: hdrDepthTex,
    });
    const composer = new EffectComposer(this.webglRenderer, hdrRenderTarget);
    const renderPass = new RenderPass(this.scene, camera);
    const ssaoPass = new SSAOPass(this.scene, camera, w, h, 24);
    ssaoPass.minDistance = 0.001;
    ssaoPass.maxDistance = 0.07;
    ssaoPass.kernelRadius = 6;
    ssaoPass.ssaoMaterial.uniforms.uAoIntensity = { value: 0.52 };
    ssaoPass.ssaoMaterial.fragmentShader = ssaoPass.ssaoMaterial.fragmentShader
      .replace('uniform float maxDistance;', 'uniform float maxDistance;\nuniform float uAoIntensity;')
      .replace(
        'occlusion = clamp( occlusion / float( KERNEL_SIZE ), 0.0, 1.0 );',
        'occlusion = clamp( ( occlusion / float( KERNEL_SIZE ) ) * uAoIntensity, 0.0, 1.0 );',
      );
    ssaoPass.ssaoMaterial.needsUpdate = true;

    const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.07, 0.36, 1.58);
    const taaPass = new TAAComposerPass(w, h, this.supportsHalfFloat);
    taaPass.enabled = false;
    const colorGradingPass = new ShaderPass(LightingPostShader);
    const smaaPass = new SMAAPass();
    const outputPass = new OutputPass();
    const fxaaPass = new FXAAPass();

    const depthHookPass = new SceneDepthHookPass((renderer, sceneRt) => {
      const depthTex = sceneRt.depthTexture ?? hdrDepthTex;
      if (taaPass.material.uniforms.tDepth) {
        taaPass.material.uniforms.tDepth.value = depthTex;
        taaPass.material.uniforms.uHasDepth.value = depthTex ? 1.0 : 0.0;
      }
      if (colorGradingPass.uniforms.tDepth) {
        colorGradingPass.uniforms.tDepth.value = depthTex;
        colorGradingPass.uniforms.uHasDepth.value = depthTex ? 1.0 : 0.0;
      }
      if (this.occlusionQueryHook && !this.isSoftwareGl) {
        renderer.setRenderTarget(sceneRt);
        this.occlusionQueryHook();
      }
    });

    composer.addPass(renderPass);
    composer.addPass(depthHookPass);
    composer.addPass(ssaoPass);
    composer.addPass(taaPass);
    composer.addPass(bloomPass);
    composer.addPass(colorGradingPass);
    composer.addPass(outputPass);
    composer.addPass(smaaPass);
    composer.addPass(fxaaPass);

    this.composer = composer;
    this.hdrDepthTex = hdrDepthTex;
    this.renderPass = renderPass;
    this.depthHookPass = depthHookPass;
    this.ssaoPass = ssaoPass;
    this.taaPass = taaPass;
    this.bloomPass = bloomPass;
    this.colorGradingPass = colorGradingPass;
    this.smaaPass = smaaPass;
    this.outputPass = outputPass;
    this.fxaaPass = fxaaPass;
  }

  setOcclusionQueryHook(hook: (() => void) | null): void {
    this.occlusionQueryHook = hook;
  }

  getPmremAdapter(): UnifiedPmremAdapter {
    const glPmrem = this.pmremGl;
    const gpuPmrem = this.pmremGpu;
    return {
      fromScene: (scene, sigma = 0.03) => {
        if (glPmrem) return glPmrem.fromScene(scene, sigma);
        if (gpuPmrem) return gpuPmrem.fromScene(scene, sigma) as unknown as THREE.WebGLRenderTarget;
        return new THREE.WebGLRenderTarget(1, 1);
      },
      fromEquirectangular: (texture) => {
        if (glPmrem) return glPmrem.fromEquirectangular(texture);
        if (gpuPmrem) return gpuPmrem.fromEquirectangular(texture) as unknown as THREE.WebGLRenderTarget;
        return new THREE.WebGLRenderTarget(1, 1);
      },
      compileEquirectangularShader: () => {
        glPmrem?.compileEquirectangularShader();
      },
      dispose: () => {
        // Owned and disposed by ViewportRenderPipeline.dispose() to prevent double-disposal.
      },
    };
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.renderer.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
    if (this.bloomPass) this.bloomPass.resolution.set(w, h);
    if (this.taaPass) {
      const pr = this.renderer.getPixelRatio();
      this.taaPass.setSize(Math.round(w * pr), Math.round(h * pr));
    }
    this.hasPrevViewProj = false;
  }

  setPixelRatio(ratio: number): void {
    this.renderer.setPixelRatio(ratio);
    if (this.composer) this.composer.setPixelRatio(ratio);
    if (this.taaPass) {
      this.taaPass.setSize(
        Math.max(1, this.domElement.width),
        Math.max(1, this.domElement.height),
      );
    }
    this.hasPrevViewProj = false;
  }

  applyToneMapping(isAdvancedHdr: boolean, mode: PostProcessSettings['toneMappingMode'], exposure: number): void {
    this.renderer.toneMapping = isAdvancedHdr ? resolveThreeToneMapping(mode) : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = exposure;
  }

  syncPostProcess(params: PostProcessSyncParams): { ssaoActive: boolean } {
    const {
      activeCam,
      isAdvancedHdr,
      pp,
      envState,
      debugMode,
      adaptiveExposureEv,
      sampledVoxelGi,
      sunColor,
      sunDir,
      camForward,
      clockTime,
    } = params;

    if (this.backend === 'WebGPU' && this.gpuSsgiNode) {
      this.gpuSsgiNode.giIntensity.value = isAdvancedHdr && pp.ssgiEnabled ? (pp.ssgiIntensity ?? 0.85) : 0;
      this.gpuSsgiNode.aoIntensity.value = isAdvancedHdr && pp.ssaoEnabled ? pp.ssaoIntensity : 0;
      if (this.gpuBloomNode) {
        this.gpuBloomNode.strength.value = isAdvancedHdr && pp.bloomEnabled && debugMode === 'Lit' ? pp.bloomIntensity : 0;
        this.gpuBloomNode.threshold.value = pp.bloomThreshold;
        this.gpuBloomNode.radius.value = pp.bloomRadius;
      }
      return { ssaoActive: Boolean(isAdvancedHdr && (pp.ssaoEnabled || pp.ssgiEnabled)) };
    }

    const aaMode = pp.antiAliasing ?? 'FXAA';
    if (this.colorGradingPass && this.composer) {
      if (this.ssaoPass) {
        this.ssaoPass.camera = activeCam;
        this.ssaoPass.enabled =
          isAdvancedHdr &&
          pp.ssaoEnabled &&
          pp.ssaoIntensity > 0.02 &&
          (debugMode === 'Lit' || debugMode === 'AO' || debugMode === 'PassPostOnly');
        this.ssaoPass.kernelRadius = Math.max(2, (pp.ssaoRadius ?? 0.62) * 10);
        this.ssaoPass.minDistance = 0.001;
        this.ssaoPass.maxDistance = Math.max(0.03, 0.095 - pp.ssaoIntensity * 0.015);
        if (this.ssaoPass.ssaoMaterial.uniforms.uAoIntensity) {
          this.ssaoPass.ssaoMaterial.uniforms.uAoIntensity.value = pp.ssaoIntensity;
        }
        this.ssaoPass.output = debugMode === 'AO' ? SSAOPass.OUTPUT.SSAO : SSAOPass.OUTPUT.Default;
      }
      if (this.bloomPass) {
        this.bloomPass.enabled =
          isAdvancedHdr && pp.bloomEnabled && (debugMode === 'Lit' || debugMode === 'PassPostOnly');
        this.bloomPass.strength = pp.bloomIntensity;
        this.bloomPass.threshold = pp.bloomThreshold;
        this.bloomPass.radius = Math.min(
          1.5,
          Math.max(0.05, pp.bloomRadius * (0.65 + (pp.bloomScatter ?? 0.38) * 0.85)),
        );
      }
      const wantsTaa =
        !this.isSoftwareGl &&
        debugMode === 'Lit' &&
        (Boolean(pp.taaEnabled) || aaMode === 'TAA');
      this.taaEnabledActive = wantsTaa;
      this.taaJitterScale = pp.taaJitterScale ?? 0.85;

      if (this.taaPass) {
        if (wantsTaa && !this.taaPass.enabled) {
          this.taaPass.resetHistory();
          this.hasPrevViewProj = false;
        }
        this.taaPass.enabled = wantsTaa;
        const tu = this.taaPass.material.uniforms;
        tu.tDepth.value = this.hdrDepthTex;
        tu.uHasDepth.value = this.hdrDepthTex ? 1.0 : 0.0;
        tu.uTexelSize.value.set(1 / Math.max(1, this.domElement.width), 1 / Math.max(1, this.domElement.height));
        tu.uTaaBlend.value = pp.taaBlendFactor ?? 0.88;
      }

      if (this.outputPass) this.outputPass.enabled = debugMode !== 'HDR';
      if (this.smaaPass) {
        this.smaaPass.enabled =
          aaMode === 'SMAA' && !wantsTaa && debugMode !== 'Wireframe' && debugMode !== 'Depth' && debugMode !== 'HDR';
      }
      if (this.fxaaPass) {
        this.fxaaPass.enabled =
          aaMode === 'FXAA' && !wantsTaa && debugMode !== 'Wireframe' && debugMode !== 'Depth' && debugMode !== 'HDR';
        const curW = Math.max(1, this.domElement.width);
        const curH = Math.max(1, this.domElement.height);
        if (curW !== this.lastFxaaW || curH !== this.lastFxaaH) {
          this.lastFxaaW = curW;
          this.lastFxaaH = curH;
          this.fxaaPass.setSize(curW, curH);
        }
      }

      const u = this.colorGradingPass.uniforms;
      u.tDepth.value = this.hdrDepthTex;
      u.uHasDepth.value = this.hdrDepthTex ? 1.0 : 0.0;
      const persp = activeCam as THREE.PerspectiveCamera;
      u.uCamNear.value = persp.near ?? 0.1;
      u.uCamFar.value = persp.far ?? 500.0;
      u.uProjMat.value.copy(activeCam.projectionMatrix);
      u.uInvProj.value.copy(activeCam.projectionMatrixInverse);
      this.tmpSunView.copy(sunDir).transformDirection(activeCam.matrixWorldInverse).normalize();
      u.uSunDirView.value.copy(this.tmpSunView);

      u.uTexelSize.value.set(1 / Math.max(1, this.domElement.width), 1 / Math.max(1, this.domElement.height));
      u.uSharpness.value = isAdvancedHdr ? (pp.sharpness ?? 0.24) : Math.min(0.16, pp.sharpness ?? 0.14);
      u.uExposureGain.value = isAdvancedHdr ? adaptiveExposureEv / Math.max(0.1, envState.exposure) : 1.0;
      u.uDebugMode.value =
        debugMode === 'HDR'
          ? 1
          : debugMode === 'AlbedoBuffer'
          ? 2
          : debugMode === 'BloomMip'
          ? 3
          : debugMode === 'SSRBuffer'
          ? 4
          : debugMode === 'FroxelFogBuffer'
          ? 5
          : debugMode === 'StencilMask'
          ? 6
          : 0;
      const lutMap: Record<string, number> = {
        None: 0,
        CinematicTealOrange: 1,
        NoirMonochrome: 2,
        WarmKodak: 3,
        SciFiCool: 4,
        CyberAmber: 5,
      };
      if (u.uLutPreset) u.uLutPreset.value = lutMap[pp.lutPreset ?? 'None'] ?? 0;
      if (u.uLutIntensity) u.uLutIntensity.value = pp.lutIntensity ?? 1.0;
      u.uSaturation.value = pp.colorSaturation;
      u.uContrast.value = pp.colorContrast;
      u.uGamma.value = Math.max(0.4, pp.colorGamma);
      u.uApplyGamma.value = this.outputPass?.enabled ? 0.0 : 1.0;
      u.uTemperature.value = pp.colorTemperature;
      u.uGiTint.value.setRGB(
        envState.skyHorizonColor[0] * 0.65 + sampledVoxelGi[0] * 0.55,
        envState.skyHorizonColor[1] * 0.65 + sampledVoxelGi[1] * 0.55,
        envState.skyHorizonColor[2] * 0.65 + sampledVoxelGi[2] * 0.55,
      );
      u.uGiStrength.value = pp.giStrength * (pp.ssaoEnabled ? 1.0 : 0.65);
      u.uLightShaftsIntensity.value = isAdvancedHdr ? pp.lightShaftsIntensity : 0.0;
      u.uSunColor.value.copy(sunColor);
      u.uVignette.value = pp.vignetteEnabled ? (pp.vignetteIntensity ?? 0.2) : 0.0;
      u.uChromaticAberration.value = pp.chromaticAberrationEnabled ? (pp.chromaticAberration ?? 0.15) : 0.0;
      u.uFilmGrain.value = pp.filmGrainEnabled ? (pp.filmGrainIntensity ?? 0.06) : 0.0;
      u.uSsgiIntensity.value = isAdvancedHdr && pp.ssgiEnabled ? (pp.ssgiIntensity ?? 0.24) : 0.0;
      u.uVoxelGi.value = isAdvancedHdr && pp.voxelGiEnabled ? 1.0 : 0.0;
      u.uDofAmount.value =
        isAdvancedHdr && pp.dofEnabled
          ? Math.max(0.08, Math.min(1.0, 1.4 / Math.max(0.6, pp.dofAperture ?? 2.8)))
          : 0.0;
      u.uDofBokehStrength.value = pp.dofBokehStrength ?? 0.35;
      u.uSsrIntensity.value = isAdvancedHdr && pp.ssrEnabled ? (pp.ssrIntensity ?? 0.35) : 0.0;
      u.uSsrRoughnessCutoff.value = pp.ssrRoughnessCutoff ?? 0.45;
      u.uFogAnisotropy.value = envState.fogAnisotropy ?? 0.55;
      u.uVolumetricFogEnabled.value =
        isAdvancedHdr && envState.fogEnabled && (pp.volumetricFogEnabled ?? true) && envState.volumetricFogStrength > 0.005
          ? 1.0
          : 0.0;
      u.uVolumetricFogSteps.value = Math.round(pp.volumetricFogSteps ?? 14);
      u.uVolumetricFogStrength.value = envState.volumetricFogStrength;
      u.uVolumetricFogDensity.value = envState.fogDensity;
      u.uFogColor.value.setRGB(envState.fogColor[0], envState.fogColor[1], envState.fogColor[2]);
      u.uContactShadowsEnabled.value =
        isAdvancedHdr && (pp.contactShadowsEnabled ?? true) ? 1.0 : 0.0;
      u.uContactShadowLength.value = pp.contactShadowLength ?? 0.35;
      u.uMotionBlur.value = isAdvancedHdr && pp.motionBlurEnabled ? (pp.motionBlurStrength ?? 0.35) : 0.0;
      u.uTime.value = clockTime;

      this.tmpSunProj.copy(activeCam.position).addScaledVector(sunDir, 100);
      const sunFacing = sunDir.dot(camForward);
      this.tmpSunProj.project(activeCam);
      u.uSunScreenPos.value.set(this.tmpSunProj.x * 0.5 + 0.5, this.tmpSunProj.y * 0.5 + 0.5);
      u.uSunScreenVisible.value = sunFacing > 0.05 ? Math.min(1, sunFacing * 2.2) : 0;
    }

    return { ssaoActive: Boolean(this.ssaoPass?.enabled || (isAdvancedHdr && pp.ssaoEnabled)) };
  }

  renderFrame(camera: THREE.Camera, debugMode: ViewportDebugMode): void {
    if (this.backend === 'WebGPU' && this.webgpuRenderer) {
      if (this.gpuPipeline && debugMode === 'Lit') {
        if (this.gpuCameraRef !== camera && this.gpuScenePass) {
          this.gpuCameraRef = camera;
          void this.rebuildWebGpuGraph(camera);
        }
        this.gpuPipeline.render();
      } else {
        this.webgpuRenderer.render(this.scene, camera);
      }
      return;
    }

    if (this.backend === 'CPU' && this.cpuRenderer) {
      this.cpuRenderer.render(this.scene, camera, debugMode);
      return;
    }

    if (this.composer && this.renderPass) {
      this.renderPass.camera = camera;
      const useTaa = Boolean(this.taaPass && this.taaEnabledActive && debugMode === 'Lit' && !this.isSoftwareGl);
      const perspCam = camera as THREE.PerspectiveCamera;
      const savedProjM8 = camera.projectionMatrix.elements[8];
      const savedProjM9 = camera.projectionMatrix.elements[9];

      camera.updateMatrixWorld();
      this.currViewProjMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.invCurrViewProjMat.copy(this.currViewProjMat).invert();

      if (useTaa && this.taaPass && perspCam.isPerspectiveCamera) {
        const idx = (this.taaFrameIndex % 16) + 1;
        this.taaFrameIndex++;
        const jx = (haltonSequence(idx, 2) - 0.5) * 2.0 * this.taaJitterScale;
        const jy = (haltonSequence(idx, 3) - 0.5) * 2.0 * this.taaJitterScale;
        const w = Math.max(1, this.domElement.width);
        const h = Math.max(1, this.domElement.height);
        camera.projectionMatrix.elements[8] = savedProjM8 + jx / w;
        camera.projectionMatrix.elements[9] = savedProjM9 + jy / h;
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

        const tu = this.taaPass.material.uniforms;
        tu.uInvCurrViewProj.value
          .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
          .invert();
        tu.uPrevViewProj.value.copy(this.hasPrevViewProj ? this.prevViewProjMat : this.currViewProjMat);
        if (this.colorGradingPass) {
          this.colorGradingPass.uniforms.uProjMat.value.copy(camera.projectionMatrix);
          this.colorGradingPass.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
        }
      }

      try {
        this.composer.render();
      } finally {
        if (useTaa) {
          camera.projectionMatrix.elements[8] = savedProjM8;
          camera.projectionMatrix.elements[9] = savedProjM9;
          camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
          if (this.colorGradingPass) {
            this.colorGradingPass.uniforms.uProjMat.value.copy(camera.projectionMatrix);
            this.colorGradingPass.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
          }
        }
      }

      this.prevViewProjMat.copy(this.currViewProjMat);
      this.hasPrevViewProj = true;
    } else if (this.webglRenderer) {
      this.webglRenderer.render(this.scene, camera);
    }
  }

  renderQuadSplit(
    perspCam: THREE.Camera,
    orthoCameras: { top: THREE.OrthographicCamera; front: THREE.OrthographicCamera; right: THREE.OrthographicCamera },
    focusTarget: THREE.Vector3,
    viewDistance: number,
  ): void {
    const r = this.webglRenderer;
    if (!r) {
      this.renderFrame(perspCam, 'Lit');
      return;
    }
    const w = this.domElement.clientWidth || this.domElement.width;
    const h = this.domElement.clientHeight || this.domElement.height;
    const hw = Math.max(1, Math.floor(w * 0.5));
    const hh = Math.max(1, Math.floor(h * 0.5));
    const rw = Math.max(1, w - hw);
    const th = Math.max(1, h - hh);
    const halfSpan = Math.max(3, viewDistance * 0.55);

    const setupOrtho = (
      cam: THREE.OrthographicCamera,
      pos: [number, number, number],
      up: [number, number, number],
      vw: number,
      vh: number,
    ) => {
      const aspect = vw / Math.max(1, vh);
      cam.left = -halfSpan * aspect;
      cam.right = halfSpan * aspect;
      cam.top = halfSpan;
      cam.bottom = -halfSpan;
      cam.near = 0.1;
      cam.far = 400;
      cam.position.set(focusTarget.x + pos[0], focusTarget.y + pos[1], focusTarget.z + pos[2]);
      cam.up.set(up[0], up[1], up[2]);
      cam.lookAt(focusTarget);
      cam.updateProjectionMatrix();
    };

    setupOrtho(orthoCameras.top, [0, 60, 0], [0, 0, -1], rw, th);
    setupOrtho(orthoCameras.front, [0, 0, 60], [0, 1, 0], hw, hh);
    setupOrtho(orthoCameras.right, [60, 0, 0], [0, 1, 0], rw, hh);

    r.setScissorTest(true);
    try {
      // Top-Left: Perspective
      r.setViewport(0, hh, hw, th);
      r.setScissor(0, hh, hw, th);
      r.render(this.scene, perspCam);
      // Top-Right: Top Ortho
      r.setViewport(hw, hh, rw, th);
      r.setScissor(hw, hh, rw, th);
      r.render(this.scene, orthoCameras.top);
      // Bottom-Left: Front Ortho
      r.setViewport(0, 0, hw, hh);
      r.setScissor(0, 0, hw, hh);
      r.render(this.scene, orthoCameras.front);
      // Bottom-Right: Right Ortho
      r.setViewport(hw, 0, rw, hh);
      r.setScissor(hw, 0, rw, hh);
      r.render(this.scene, orthoCameras.right);
    } finally {
      r.setScissorTest(false);
      r.setViewport(0, 0, w, h);
    }
  }

  compileScene(camera: THREE.Camera): void {
    if (this.isSoftwareGl || this.disposed) return;
    if (this.webgpuRenderer) {
      void this.webgpuRenderer.compileAsync(this.scene, camera);
    } else if (this.webglRenderer) {
      this.webglRenderer.compile(this.scene, camera);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.onLost) this.domElement.removeEventListener('webglcontextlost', this.onLost);
    if (this.onRestored) this.domElement.removeEventListener('webglcontextrestored', this.onRestored);
    this.gpuPipeline?.dispose();
    this.gpuPipeline = null;
    this.renderPass?.dispose?.();
    this.renderPass = null;
    this.depthHookPass?.dispose();
    this.depthHookPass = null;
    this.ssaoPass?.dispose?.();
    this.ssaoPass = null;
    this.taaPass?.dispose();
    this.taaPass = null;
    this.bloomPass?.dispose?.();
    this.bloomPass = null;
    this.colorGradingPass?.dispose?.();
    this.colorGradingPass = null;
    this.smaaPass?.dispose?.();
    this.smaaPass = null;
    this.outputPass?.dispose?.();
    this.outputPass = null;
    this.fxaaPass?.dispose?.();
    this.fxaaPass = null;
    this.hdrDepthTex?.dispose();
    this.hdrDepthTex = null;
    this.composer?.dispose();
    this.composer = null;
    this.pmremGl?.dispose();
    this.pmremGl = null;
    this.pmremGpu?.dispose();
    this.pmremGpu = null;
    if (this.webgpuRenderer) {
      this.webgpuRenderer.dispose();
    } else if (this.webglRenderer) {
      this.webglRenderer.dispose();
    } else {
      this.cpuRenderer?.dispose();
    }
  }
}
