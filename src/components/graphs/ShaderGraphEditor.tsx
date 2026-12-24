import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Check, Code2, Pause, Play, Plus, Redo2, RotateCcw, Sparkles, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import {
  ShaderDiagnostic,
  ShaderGraphDocument,
  ShaderGraphDomain,
  ShaderGraphNode,
  ShaderGraphPresetId,
  ShaderNodeKind,
  compileShaderGraph,
  createDefaultShaderGraph,
  createDefaultSubGraphDocument,
  createPresetShaderGraph,
  evaluateNodeSwatchRgba,
  getNodePorts,
  hashShaderProgramKey,
  verifyCompiledShaderOnWebGl,
} from '../../engine/graphics/shaderGraph';
import { EntityData, Vec3, Vec4 } from '../../engine/core/types';
import { CanvasEdge, CanvasNode, NodeGraphCanvas } from './NodeGraphCanvas';
import { useGraphHistory } from './useGraphHistory';

function wouldCreateShaderCycle(
  edges: ShaderGraphDocument['edges'],
  fromNodeId: string,
  toNodeId: string,
): boolean {
  if (fromNodeId === toNodeId) return true;
  const stack = [toNodeId];
  const visited = new Set<string>();
  while (stack.length > 0) {
    const curr = stack.pop()!;
    if (curr === fromNodeId) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const e of edges) {
      if (e.fromNodeId === curr) stack.push(e.toNodeId);
    }
  }
  return false;
}

function makeEdgeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

interface ShaderGraphEditorProps {
  selectedEntity: EntityData | null;
  externalGraph?: ShaderGraphDocument | null;
  onApplyToEntity: (patch: {
    albedoColor: Vec4;
    metallic: number;
    roughness: number;
    clearcoat: number;
    emissiveColor: Vec3;
    emissiveStrength: number;
    shaderGraphName: string;
    shaderGraph: ShaderGraphDocument;
  }) => void;
}

const NODE_CATEGORIES: Array<{ label: string; kinds: ShaderNodeKind[] }> = [
  {
    label: 'Inputs',
    kinds: ['Color', 'Float', 'Time', 'Fresnel', 'UV', 'UVTransform', 'ParallaxOcclusion', 'Texture2D', 'TriplanarMapping', 'NormalMap', 'NormalBlend'],
  },
  {
    label: 'Noise & Wave',
    kinds: ['Noise', 'SimplexNoise', 'VoronoiNoise', 'WorleyFBM', 'CosWave'],
  },
  {
    label: 'Advanced PBR',
    kinds: ['Subsurface', 'VertexDisplacement', 'Iridescence', 'ColorRamp', 'MetallicRoughness', 'CustomFunction', 'SubGraph'],
  },
  {
    label: 'Math',
    kinds: ['MathAdd', 'MathMul', 'Mix', 'Lerp', 'Clamp', 'Power', 'Abs', 'OneMinus', 'Dot', 'Cross', 'Remap', 'Step', 'Smoothstep'],
  },
];

function renderNodeSwatchDataUrl(node: ShaderGraphNode): string | undefined {
  if (typeof document === 'undefined') return undefined;
  try {
    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const [r, g, b, a] = evaluateNodeSwatchRgba(node, x / (size - 1), y / (size - 1), 0.6);
        const idx = (y * size + x) * 4;
        img.data[idx] = r;
        img.data[idx + 1] = g;
        img.data[idx + 2] = b;
        img.data[idx + 3] = a;
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL();
  } catch {
    return undefined;
  }
}

function vec3ToHex(rgb: Vec3): string {
  const c = (n: number) =>
    Math.round(Math.max(0, Math.min(1, n)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${c(rgb[0])}${c(rgb[1])}${c(rgb[2])}`;
}

function hexToVec3(hex: string): Vec3 {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0.8, 0.8, 0.8];
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

export const ShaderGraphEditor: React.FC<ShaderGraphEditorProps> = ({
  selectedEntity,
  externalGraph,
  onApplyToEntity,
}) => {
  const [presetId, setPresetId] = useState<ShaderGraphPresetId>('StandardRim');
  const [activeCategory, setActiveCategory] = useState<string>('Inputs');
  const [previewShape, setPreviewShape] = useState<'sphere' | 'cube' | 'torusKnot' | 'plane'>('sphere');
  const [previewPlaying, setPreviewPlaying] = useState(true);
  const previewPlayingRef = useRef(previewPlaying);
  previewPlayingRef.current = previewPlaying;
  const orbitRef = useRef({ yaw: 0.45, pitch: 0.22, dragging: false, lastX: 0, lastY: 0 });
  const history = useGraphHistory<ShaderGraphDocument>(() =>
    selectedEntity?.meshRenderer?.shaderGraph
      ? structuredClone(selectedEntity.meshRenderer.shaderGraph)
      : createDefaultShaderGraph(),
  );
  const graph = history.value;
  const [zoom, setZoom] = useState(0.95);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    () => history.value.nodes[0]?.id ?? null,
  );
  const [codeViewMode, setCodeViewMode] = useState<'none' | 'glsl' | 'wgsl' | 'tsl'>('none');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [hwDiagnostics, setHwDiagnostics] = useState<ShaderDiagnostic[]>([]);
  const [editingSubGraphId, setEditingSubGraphId] = useState<string | null>(null);
  const parentGraphRef = useRef<ShaderGraphDocument | null>(null);
  const previewMountRef = useRef<HTMLDivElement | null>(null);
  const swatchCacheRef = useRef<Map<string, { sig: string; url: string | undefined }>>(new Map());
  const nextNodeSeqRef = useRef<number>(1);
  const [contextLost, setContextLost] = useState(false);

  const applyGraphEdit = (
    updater: ShaderGraphDocument | ((prev: ShaderGraphDocument) => ShaderGraphDocument),
    recordHistory = true,
  ) => {
    if (recordHistory) history.commit(updater);
    else history.setLive(updater);
  };

  const handleUndoGraph = () => {
    const prevSnapshot = history.undo();
    if (!prevSnapshot) return;
    setStatusMsg('Undid Shader Graph edit');
  };

  const handleRedoGraph = () => {
    const nextSnapshot = history.redo();
    if (!nextSnapshot) return;
    setStatusMsg('Redid Shader Graph edit');
  };

  useEffect(() => {
    if (externalGraph) {
      parentGraphRef.current = null;
      setEditingSubGraphId(null);
      history.reset(structuredClone(externalGraph));
      setSelectedNodeId(externalGraph.nodes[0]?.id ?? null);
      setStatusMsg(`Loaded generated shader "${externalGraph.name}"`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalGraph]);

  useEffect(() => {
    parentGraphRef.current = null;
    setEditingSubGraphId(null);
    const entityGraph = selectedEntity?.meshRenderer?.shaderGraph;
    if (entityGraph) {
      history.reset(structuredClone(entityGraph));
      setSelectedNodeId(entityGraph.nodes[0]?.id ?? null);
    } else {
      const def = createDefaultShaderGraph();
      history.reset(def);
      setSelectedNodeId(def.nodes[0]?.id ?? null);
    }
    setStatusMsg(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEntity?.id]);

  const compiled = useMemo(() => compileShaderGraph(graph), [graph]);

  const hasIridescence = useMemo(
    () => graph.nodes.some((n) => n.kind === 'Iridescence'),
    [graph.nodes],
  );
  const hasAnimatedNode = useMemo(
    () => graph.nodes.some((n) => n.kind === 'Time' || n.kind === 'CosWave'),
    [graph.nodes],
  );
  const shaderProgramKey = useMemo(
    () => hashShaderProgramKey(`${compiled.semanticHash}|${hasIridescence ? 'iri' : 'noiri'}`),
    [compiled.semanticHash, hasIridescence],
  );

  // Persistent single-context WebGL2 preview refs so dragging nodes never destroys the renderer
  const previewCtxRef = useRef<{
    mode: 'webgl' | 'cpu';
    renderer: THREE.WebGLRenderer | null;
    scene: THREE.Scene | null;
    cam: THREE.PerspectiveCamera | null;
    mesh: THREE.Mesh | null;
    timeUniform: { value: number };
    cpuCanvas: HTMLCanvasElement | null;
    domain: ShaderGraphDomain;
    previewShape: 'sphere' | 'cube' | 'torusKnot' | 'plane';
    pbr: typeof compiled.pbrPreview;
    hasAnimatedNode: boolean;
  } | null>(null);
  const latestCompiledRef = useRef(compiled);
  latestCompiledRef.current = compiled;
  const latestIridescenceRef = useRef(hasIridescence);
  latestIridescenceRef.current = hasIridescence;
  const latestAnimatedRef = useRef(hasAnimatedNode);
  latestAnimatedRef.current = hasAnimatedNode;
  const latestShapeRef = useRef(previewShape);
  latestShapeRef.current = previewShape;

  // Effect 1: Initialize renderer/scene/lights/loop ONCE on mount
  useEffect(() => {
    const host = previewMountRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: false });
    } catch {
      const cpuCanvas = document.createElement('canvas');
      cpuCanvas.width = 160;
      cpuCanvas.height = 120;
      cpuCanvas.style.width = '100%';
      cpuCanvas.style.height = '100%';
      cpuCanvas.style.display = 'block';
      host.innerHTML = '';
      host.appendChild(cpuCanvas);
      setHwDiagnostics([]);

      const state = {
        mode: 'cpu' as const,
        renderer: null,
        scene: null,
        cam: null,
        mesh: null,
        timeUniform: { value: 0 },
        cpuCanvas,
        domain: latestCompiledRef.current.domain,
        previewShape: latestShapeRef.current,
        pbr: latestCompiledRef.current.pbrPreview,
        hasAnimatedNode: latestAnimatedRef.current,
      };
      previewCtxRef.current = state;

      const drawCpuPreview = (elapsed: number) => {
        const ctx = cpuCanvas.getContext('2d');
        if (!ctx) return;
        const pbr = state.pbr;
        const ar = Math.round(Math.min(1, Math.max(0, pbr.albedoColor[0])) * 255);
        const ag = Math.round(Math.min(1, Math.max(0, pbr.albedoColor[1])) * 255);
        const ab = Math.round(Math.min(1, Math.max(0, pbr.albedoColor[2])) * 255);
        const er = Math.min(1, Math.max(0, pbr.emissiveColor[0] * pbr.emissiveStrength));
        const eg = Math.min(1, Math.max(0, pbr.emissiveColor[1] * pbr.emissiveStrength));
        const eb = Math.min(1, Math.max(0, pbr.emissiveColor[2] * pbr.emissiveStrength));

        ctx.fillStyle = '#080a0f';
        ctx.fillRect(0, 0, 160, 120);

        if (state.domain === 'PostProcess') {
          const skyGrad = ctx.createLinearGradient(0, 0, 0, 120);
          skyGrad.addColorStop(0, `rgb(${Math.round(ar * 0.45)}, ${Math.round(ag * 0.72)}, ${Math.round(ab * 0.94)})`);
          skyGrad.addColorStop(1, `rgb(${Math.round(ar * 0.16)}, ${Math.round(ag * 0.25)}, ${Math.round(ab * 0.44)})`);
          ctx.fillStyle = skyGrad;
          ctx.fillRect(0, 0, 160, 120);
          ctx.strokeStyle = 'rgba(235, 110, 60, 0.8)';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(80, 62, 22, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = 'rgba(0,0,0,0.18)';
          const offset = Math.round((elapsed * 16) % 4);
          for (let y = offset; y < 120; y += 4) ctx.fillRect(0, y, 160, 1);
          return;
        }

        const lx = Math.cos(elapsed * 0.65) * 26;
        const specRadius = Math.max(6, (1 - pbr.roughness) * 34);
        const cx = 80;
        const cy = 60;
        const grad = ctx.createRadialGradient(cx - 14 + lx * 0.35, cy - 16, 4, cx, cy, 46);
        const hiR = Math.min(255, Math.round(ar * 0.95 + (0.35 + pbr.metallic * 0.65) * 180 + er * 120));
        const hiG = Math.min(255, Math.round(ag * 0.95 + (0.35 + pbr.metallic * 0.65) * 180 + eg * 120));
        const hiB = Math.min(255, Math.round(ab * 0.95 + (0.35 + pbr.metallic * 0.65) * 180 + eb * 120));
        const midR = Math.min(255, Math.round(ar * 0.78 + er * 160));
        const midG = Math.min(255, Math.round(ag * 0.78 + eg * 160));
        const midB = Math.min(255, Math.round(ab * 0.78 + eb * 160));
        const darkR = Math.min(255, Math.round(ar * 0.24 + er * 110));
        const darkG = Math.min(255, Math.round(ag * 0.24 + eg * 110));
        const darkB = Math.min(255, Math.round(ab * 0.24 + eb * 110));
        grad.addColorStop(0, `rgb(${hiR},${hiG},${hiB})`);
        grad.addColorStop(0.55, `rgb(${midR},${midG},${midB})`);
        grad.addColorStop(1, `rgb(${darkR},${darkG},${darkB})`);
        ctx.fillStyle = grad;

        if (state.previewShape === 'cube') {
          ctx.fillRect(cx - 32, cy - 32, 64, 64);
          ctx.strokeStyle = 'rgba(255,255,255,0.22)';
          ctx.strokeRect(cx - 32, cy - 32, 64, 64);
        } else if (state.previewShape === 'plane') {
          ctx.beginPath();
          ctx.moveTo(cx - 46, cy + 28);
          ctx.lineTo(cx - 26, cy - 28);
          ctx.lineTo(cx + 46, cy - 28);
          ctx.lineTo(cx + 26, cy + 28);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(cx, cy, 38, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(255,255,255,${(0.18 + (1 - pbr.roughness) * 0.35).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(cx - 12 + lx * 0.25, cy - 13, specRadius * 0.3, 0, Math.PI * 2);
          ctx.fill();
        }
      };

      drawCpuPreview(0);
      const startCpu = performance.now();
      const intervalId = window.setInterval(() => {
        if (previewPlayingRef.current || !state.hasAnimatedNode) {
          drawCpuPreview((performance.now() - startCpu) / 1000);
        }
      }, 120);

      return () => {
        window.clearInterval(intervalId);
        previewCtxRef.current = null;
        if (host.contains(cpuCanvas)) host.removeChild(cpuCanvas);
      };
    }

    const PREVIEW_W = 256;
    const PREVIEW_H = 168;
    renderer.setSize(PREVIEW_W, PREVIEW_H);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x111113);

    let pmrem: THREE.PMREMGenerator | null = null;
    let envRT: THREE.WebGLRenderTarget | null = null;
    try {
      pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envRT = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envRT.texture;
      roomEnv.dispose();
    } catch {
      // Fallback to direct lights only if PMREM fails in restricted context
    }

    const cam = new THREE.PerspectiveCamera(36, PREVIEW_W / PREVIEW_H, 0.1, 25);
    const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.2);
    keyLight.position.set(2.5, 3.0, 2.4);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.9);
    rimLight.position.set(-2.4, 1.4, -2.2);
    scene.add(rimLight);
    scene.add(new THREE.AmbientLight(0x5b6478, 0.45));

    const timeUniform = { value: 0 };
    const ctxState = {
      mode: 'webgl' as const,
      renderer,
      scene,
      cam,
      mesh: null as THREE.Mesh | null,
      timeUniform,
      cpuCanvas: null,
      domain: latestCompiledRef.current.domain,
      previewShape: latestShapeRef.current,
      pbr: latestCompiledRef.current.pbrPreview,
      hasAnimatedNode: latestAnimatedRef.current,
    };
    previewCtxRef.current = ctxState;

    const updateCam = () => {
      const { yaw, pitch } = orbitRef.current;
      const dist = ctxState.previewShape === 'torusKnot' ? 2.65 : 2.3;
      const clampedPitch = Math.max(-1.1, Math.min(1.1, pitch));
      cam.position.set(
        Math.sin(yaw) * Math.cos(clampedPitch) * dist,
        Math.sin(clampedPitch) * dist,
        Math.cos(yaw) * Math.cos(clampedPitch) * dist,
      );
      cam.lookAt(0, 0, 0);
    };
    updateCam();

    let raf = 0;
    let lastNow = performance.now();
    let elapsed = 0;
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      if (previewPlayingRef.current) {
        elapsed += dt;
        if (ctxState.domain !== 'PostProcess' && !orbitRef.current.dragging) {
          orbitRef.current.yaw += dt * 0.36;
        }
      }
      timeUniform.value = elapsed;
      if (ctxState.domain !== 'PostProcess') {
        updateCam();
      }
      renderer?.render(scene, cam);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      renderer?.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer?.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      if (ctxState.mesh) {
        ctxState.mesh.geometry.dispose();
        const disposePreviewMat = (m: THREE.Material) => {
          const tDiff = (m as THREE.ShaderMaterial).uniforms?.tDiffuse?.value;
          if (tDiff && typeof tDiff.dispose === 'function') tDiff.dispose();
          m.dispose();
        };
        if (Array.isArray(ctxState.mesh.material)) ctxState.mesh.material.forEach(disposePreviewMat);
        else disposePreviewMat(ctxState.mesh.material);
        scene.remove(ctxState.mesh);
      }
      envRT?.dispose();
      pmrem?.dispose();
      renderer?.dispose();
      previewCtxRef.current = null;
      if (renderer && host.contains(renderer.domElement)) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Effect 2: Hot-swap ONLY geometry/material when compiled shader key or preview shape changes
  useEffect(() => {
    const ctxState = previewCtxRef.current;
    if (!ctxState) return;
    const c = latestCompiledRef.current;
    ctxState.domain = c.domain;
    ctxState.previewShape = previewShape;
    ctxState.pbr = c.pbrPreview;
    ctxState.hasAnimatedNode = latestAnimatedRef.current;

    if (ctxState.mode !== 'webgl' || !ctxState.renderer || !ctxState.scene) return;

    try {
      setHwDiagnostics(verifyCompiledShaderOnWebGl(c, ctxState.renderer.getContext()));
    } catch {
      setHwDiagnostics([]);
    }

    if (ctxState.mesh) {
      ctxState.mesh.geometry.dispose();
      const disposePreviewMat = (m: THREE.Material) => {
        const tDiff = (m as THREE.ShaderMaterial).uniforms?.tDiffuse?.value;
        if (tDiff && typeof tDiff.dispose === 'function') tDiff.dispose();
        m.dispose();
      };
      if (Array.isArray(ctxState.mesh.material)) ctxState.mesh.material.forEach(disposePreviewMat);
      else disposePreviewMat(ctxState.mesh.material);
      ctxState.scene.remove(ctxState.mesh);
      ctxState.mesh = null;
    }

    let previewGeo: THREE.BufferGeometry;
    let mat: THREE.Material;

    if (c.valid && c.domain === 'PostProcess') {
      previewGeo = new THREE.PlaneGeometry(2.0, 2.0, 1, 1);
      // Create a 64x64 procedural DataTexture so orvexPostProcess receives a valid sampler2D
      const texW = 64;
      const texH = 64;
      const pixels = new Uint8Array(texW * texH * 4);
      for (let y = 0; y < texH; y++) {
        for (let x = 0; x < texW; x++) {
          const u = x / (texW - 1);
          const v = y / (texH - 1);
          const sun = Math.max(0, 1 - Math.hypot(u - 0.55, v - 0.62) / 0.28);
          const ringDist = Math.abs(Math.hypot(u - 0.5, v - 0.45) - 0.16);
          const ring = ringDist < 0.035 ? 1 - ringDist / 0.035 : 0;
          const skyR = 0.14 + (0.45 - 0.14) * v + sun * 0.95;
          const skyG = 0.24 + (0.72 - 0.24) * v + sun * 0.72;
          const skyB = 0.42 + (0.94 - 0.42) * v + sun * 0.42;
          const r = skyR * (1 - ring * 0.8) + 0.92 * ring * 0.8;
          const g = skyG * (1 - ring * 0.8) + 0.42 * ring * 0.8;
          const b = skyB * (1 - ring * 0.8) + 0.22 * ring * 0.8;
          const idx = (y * texW + x) * 4;
          pixels[idx] = Math.max(0, Math.min(255, Math.round(r * 255)));
          pixels[idx + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
          pixels[idx + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
          pixels[idx + 3] = 255;
        }
      }
      const dummyTex = new THREE.DataTexture(pixels, texW, texH, THREE.RGBAFormat);
      dummyTex.needsUpdate = true;
      dummyTex.minFilter = THREE.LinearFilter;
      dummyTex.magFilter = THREE.LinearFilter;
      dummyTex.colorSpace = THREE.SRGBColorSpace;
      mat = new THREE.ShaderMaterial({
        uniforms: { uTime: ctxState.timeUniform, tDiffuse: { value: dummyTex } },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vViewDirW;
          varying vec3 vWorldPosW;
          void main() {
            vUv = uv;
            vNormalW = vec3(0.0, 0.0, 1.0);
            vViewDirW = vec3(0.0, 0.0, 1.0);
            vWorldPosW = position;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
        fragmentShader: `
          precision highp float;
          uniform float uTime;
          uniform sampler2D tDiffuse;
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vViewDirW;
          varying vec3 vWorldPosW;
          ${c.surfaceBodyGlsl}
          ${c.postProcessGlsl}
          void main() {
            vec4 ppCol;
            orvexPostProcess(tDiffuse, vUv, ppCol);
            gl_FragColor = vec4(clamp(ppCol.rgb, 0.0, 1.0), 1.0);
          }
        `,
      });
    } else if (c.valid && c.surfaceBodyGlsl) {
      previewGeo =
        previewShape === 'cube'
          ? new THREE.BoxGeometry(1.02, 1.02, 1.02, 24, 24, 24)
          : previewShape === 'torusKnot'
          ? new THREE.TorusKnotGeometry(0.46, 0.16, 128, 24)
          : previewShape === 'plane'
          ? new THREE.PlaneGeometry(1.45, 1.45, 32, 32)
          : new THREE.SphereGeometry(0.68, 48, 36);
      const pbr = c.pbrPreview;
      const bodyGlsl = c.surfaceBodyGlsl;
      const vertDispGlsl = c.vertexDisplacementGlsl;
      const hasVertDisp = c.usesVertexDisplacement;
      const hasAlphaClip = c.hasAlphaClip;
      const hasNormalOverride = c.hasNormalOverride;
      const alphaClip = c.alphaClipThreshold ?? 0.25;
      const physMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(pbr.albedoColor[0], pbr.albedoColor[1], pbr.albedoColor[2]),
        metalness: pbr.metallic,
        roughness: Math.max(0.08, pbr.roughness),
        clearcoat: pbr.clearcoat ?? 0,
        side: THREE.DoubleSide,
      });
      if (latestIridescenceRef.current) {
        physMat.iridescence = 0.9;
        physMat.iridescenceIOR = 1.38;
      }
      physMat.customProgramCacheKey = () => `orvex_prev_${c.semanticHash}`;
      physMat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = ctxState.timeUniform;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>\nuniform float uTime;\nvarying vec2 vOrvexUv;\nvarying vec3 vOrvexNormalW;\nvarying vec3 vOrvexViewDirW;\nvarying vec3 vOrvexWorldPosW;\n${vertDispGlsl}`,
          )
          .replace(
            '#include <begin_vertex>',
            hasVertDisp
              ? `#include <begin_vertex>\ntransformed += orvexVertexOffset(position, normal);`
              : '#include <begin_vertex>',
          )
          .replace(
            '#include <worldpos_vertex>',
            `#include <worldpos_vertex>\n#ifdef USE_UV\n  vOrvexUv = uv;\n#else\n  vOrvexUv = position.xy * 0.5 + 0.5;\n#endif\nvOrvexNormalW = normalize(mat3(modelMatrix) * normalize(objectNormal / max(vec3(1e-4), vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)))));\nvec4 orvexWp = modelMatrix * vec4(transformed, 1.0);\nvOrvexWorldPosW = orvexWp.xyz;\nvOrvexViewDirW = normalize(cameraPosition - orvexWp.xyz);`,
          );
        const alphaSnippet = hasAlphaClip ? `if (orvexAlpha < ${alphaClip.toFixed(3)}) discard;\n` : '';
        const normSnippet = hasNormalOverride
          ? `#include <normal_fragment_maps>\nvec3 orvexNW = orvexNormalW();\nnormal = normalize((viewMatrix * vec4(orvexNW, 0.0)).xyz);`
          : '#include <normal_fragment_maps>';
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <uv_pars_fragment>',
            `#include <uv_pars_fragment>\nuniform float uTime;\nvarying vec2 vOrvexUv;\nvarying vec3 vOrvexNormalW;\nvarying vec3 vOrvexViewDirW;\nvarying vec3 vOrvexWorldPosW;\n#define vUv vOrvexUv\n#define vNormalW vOrvexNormalW\n#define vViewDirW vOrvexViewDirW\n#define vWorldPosW vOrvexWorldPosW\n${bodyGlsl}\n#undef vUv\n#undef vNormalW\n#undef vViewDirW\n#undef vWorldPosW`,
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>\nvec3 orvexAlb;\nfloat orvexMet;\nfloat orvexRgh;\nvec3 orvexEm;\nfloat orvexAlpha;\norvexSurface(orvexAlb, orvexMet, orvexRgh, orvexEm, orvexAlpha);\n${alphaSnippet}diffuseColor.rgb = mix(orvexAlb / 12.92, pow((orvexAlb + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), max(orvexAlb, vec3(0.0))));`,
          )
          .replace('#include <normal_fragment_maps>', normSnippet)
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>\nroughnessFactor = clamp(orvexRgh, 0.08, 1.0);`,
          )
          .replace(
            '#include <metalnessmap_fragment>',
            `#include <metalnessmap_fragment>\nmetalnessFactor = clamp(orvexMet, 0.0, 1.0);`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>\ntotalEmissiveRadiance += mix(orvexEm / 12.92, pow((orvexEm + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), max(orvexEm, vec3(0.0))));`,
          );
      };
      physMat.needsUpdate = true;
      mat = physMat;
    } else {
      previewGeo =
        previewShape === 'cube'
          ? new THREE.BoxGeometry(1.02, 1.02, 1.02, 16, 16, 16)
          : previewShape === 'torusKnot'
          ? new THREE.TorusKnotGeometry(0.46, 0.16, 96, 16)
          : previewShape === 'plane'
          ? new THREE.PlaneGeometry(1.45, 1.45, 16, 16)
          : new THREE.SphereGeometry(0.68, 32, 24);
      mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(...c.pbrPreview.albedoColor.slice(0, 3)),
        roughness: Math.max(0.08, c.pbrPreview.roughness),
        metalness: c.pbrPreview.metallic,
      });
    }

    const mesh = new THREE.Mesh(previewGeo, mat);
    ctxState.mesh = mesh;
    ctxState.scene.add(mesh);
  }, [shaderProgramKey, previewShape, contextLost]);

  const errorNodeIds = useMemo(() => {
    const ids = new Set<string>();
    for (const d of [...compiled.diagnostics, ...hwDiagnostics]) {
      if (d.nodeId) ids.add(d.nodeId);
    }
    return ids;
  }, [compiled.diagnostics, hwDiagnostics]);

  const canvasNodes: CanvasNode[] = useMemo(
    () =>
      graph.nodes.map((node) => {
        const ports = getNodePorts(node.kind);
        let previewImageDataUrl: string | undefined;
        if (node.kind !== 'SurfaceOutput' && node.kind !== 'PostProcessOutput') {
          const sig = `${node.kind}:${JSON.stringify(node.params ?? {})}`;
          const cached = swatchCacheRef.current.get(node.id);
          if (cached && cached.sig === sig) {
            previewImageDataUrl = cached.url;
          } else {
            previewImageDataUrl = renderNodeSwatchDataUrl(node);
            swatchCacheRef.current.set(node.id, { sig, url: previewImageDataUrl });
          }
        }
        const hasErr = errorNodeIds.has(node.id);
        return {
          id: node.id,
          title: hasErr ? `${node.title} (!)` : node.title,
          x: node.x,
          y: node.y,
          lockedDelete: node.kind === 'SurfaceOutput' || node.kind === 'PostProcessOutput',
          previewImageDataUrl,
          accent: hasErr
            ? '#EF4444'
            : node.kind === 'SurfaceOutput' || node.kind === 'PostProcessOutput'
            ? '#38BDF8'
            : node.kind === 'VertexDisplacement' || node.kind === 'Subsurface' || node.kind === 'Iridescence'
            ? '#10B981'
            : node.kind === 'CustomFunction' || node.kind === 'SubGraph'
            ? '#A78BFA'
            : '#3b82f6',
          inputs: ports.inputs.map((p) => ({
            id: p.id,
            label: p.label,
            color: p.type === 'vec3' ? '#eab308' : p.type === 'vec2' ? '#22c55e' : '#38bdf8',
          })),
          outputs: ports.outputs.map((p) => ({
            id: p.id,
            label: p.label,
            color: p.type === 'vec3' ? '#eab308' : p.type === 'vec2' ? '#22c55e' : '#38bdf8',
          })),
        };
      }),
    [graph.nodes, errorNodeIds],
  );

  const canvasEdges: CanvasEdge[] = useMemo(
    () =>
      graph.edges.map((e) => {
        const src = graph.nodes.find((n) => n.id === e.fromNodeId);
        const port = src ? getNodePorts(src.kind).outputs.find((p) => p.id === e.fromPort) : undefined;
        const edgeColor = port?.type === 'vec3' ? '#eab308' : port?.type === 'vec2' ? '#22c55e' : '#0e76d8';
        return {
          id: e.id,
          fromNodeId: e.fromNodeId,
          fromPort: e.fromPort,
          toNodeId: e.toNodeId,
          toPort: e.toPort,
          color: edgeColor,
        };
      }),
    [graph.edges, graph.nodes],
  );

  const addNode = (kind: ShaderNodeKind) => {
    const seq = nextNodeSeqRef.current++;
    const id = `n_${Date.now().toString(36)}_${seq}`;
    const newNode: ShaderGraphNode = {
      id,
      kind,
      title: kind,
      x: 180 + (graph.nodes.length % 4) * 45,
      y: 60 + (graph.nodes.length % 3) * 70,
      params:
        kind === 'Color'
          ? { color: [0.35, 0.72, 0.92] }
          : kind === 'Float'
            ? { value: 0.45 }
            : kind === 'Fresnel'
              ? { power: 3.0 }
              : kind === 'Mix' || kind === 'Lerp' || kind === 'NormalBlend'
                ? { blend: 0.5 }
                : kind === 'Time' || kind === 'CosWave'
                  ? { speed: 1.5 }
                  : kind === 'Noise' || kind === 'SimplexNoise'
                    ? { scale: 6.0 }
                    : kind === 'VoronoiNoise'
                      ? { scale: 5.0, voronoiMetric: 'euclidean' }
                      : kind === 'WorleyFBM'
                        ? { scale: 4.5, octaves: 3 }
                        : kind === 'TriplanarMapping'
                          ? { scale: 2.5, color: [0.55, 0.58, 0.62] }
                          : kind === 'ParallaxOcclusion'
                            ? { pomDepth: 0.06, value: 0.5 }
                            : kind === 'Subsurface'
                              ? { sssTint: [0.35, 0.95, 0.65], sssTranslucency: 0.7 }
                              : kind === 'VertexDisplacement'
                                ? { displacementAmp: 0.14, speed: 2.2 }
                                : kind === 'Iridescence'
                                  ? { iridescenceStrength: 0.85 }
                                  : kind === 'ColorRamp'
                                    ? { rampColorA: [0.1, 0.12, 0.2], rampColorB: [0.95, 0.48, 0.14], blend: 0.5 }
                                    : kind === 'Power'
                                      ? { power: 2.0 }
                                      : kind === 'Clamp'
                                        ? { minVal: 0.0, maxVal: 1.0 }
                                        : kind === 'CustomFunction'
                                          ? { customCode: 'sin(a * 3.14 + uTime) * 0.5 + 0.5' }
                                          : kind === 'UVTransform'
                                            ? { tilingX: 2.0, tilingY: 2.0, panX: 0.0, panY: 0.0 }
                                            : kind === 'Remap'
                                              ? { value: 0.5, inMin: 0.0, inMax: 1.0, outMin: 0.0, outMax: 1.0 }
                                              : kind === 'Step'
                                                ? { edge0: 0.5 }
                                                : kind === 'Smoothstep'
                                                  ? { edge0: 0.25, edge1: 0.75 }
                                                  : kind === 'SubGraph'
                                                    ? { subGraphId: 'RimGlowSubGraph', blend: 0.65 }
                                                    : { value: 0.5 },
    };
    applyGraphEdit((prev) => ({
      ...prev,
      subGraphs:
        kind === 'SubGraph'
          ? { RimGlowSubGraph: createDefaultSubGraphDocument('RimGlowSubGraph'), ...(prev.subGraphs ?? {}) }
          : prev.subGraphs,
      nodes: [...prev.nodes, newNode],
    }));
    setSelectedNodeId(id);
  };

  const deleteNode = (nodeId: string) => {
    const node = graph.nodes.find((n) => n.id === nodeId);
    if (!node || node.kind === 'SurfaceOutput' || node.kind === 'PostProcessOutput') return;
    applyGraphEdit((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => n.id !== nodeId),
      edges: prev.edges.filter((e) => e.fromNodeId !== nodeId && e.toNodeId !== nodeId),
    }));
    if (selectedNodeId === nodeId) setSelectedNodeId(null);
  };

  const switchShaderDomain = (nextDomain: ShaderGraphDomain) => {
    if (nextDomain === 'PostProcess') {
      const next = createPresetShaderGraph('SciFiScanlinesPost');
      setPresetId('SciFiScanlinesPost');
      applyGraphEdit(next);
      setSelectedNodeId(next.nodes[0]?.id ?? null);
      setStatusMsg('Switched Shader Graph domain to PostProcess');
    } else {
      const next = createDefaultShaderGraph();
      setPresetId('StandardRim');
      applyGraphEdit(next);
      setSelectedNodeId(next.nodes[0]?.id ?? null);
      setStatusMsg('Switched Shader Graph domain to Surface');
    }
  };

  const selectedNode = graph.nodes.find((n) => n.id === selectedNodeId) ?? null;

  const updateNodeParam = (patch: Partial<ShaderGraphNode['params']>) => {
    if (!selectedNode) return;
    applyGraphEdit((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.id === selectedNode.id ? { ...n, params: { ...n.params, ...patch } } : n,
      ),
    }));
  };

  const handleApplyToSelection = () => {
    if (!compiled.valid) {
      setStatusMsg(compiled.errors[0] || 'Shader graph has errors');
      return;
    }
    if (!selectedEntity?.meshRenderer) {
      setStatusMsg('Select a MeshRenderer entity to apply compiled live shader.');
      return;
    }
    onApplyToEntity({
      ...compiled.pbrPreview,
      shaderGraphName: graph.name,
      shaderGraph: structuredClone(graph),
    });
    setStatusMsg(`Live shader "${graph.name}" applied to ${selectedEntity.name}`);
  };

  const activeCategoryKinds =
    NODE_CATEGORIES.find((c) => c.label === activeCategory)?.kinds ?? NODE_CATEGORIES[0].kinds;

  return (
    <div
      className="h-full flex bg-[#09090b] text-xs select-none overflow-hidden"
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          e.stopPropagation();
          if (e.shiftKey) handleRedoGraph();
          else handleUndoGraph();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
          e.preventDefault();
          e.stopPropagation();
          handleRedoGraph();
        }
      }}
    >
      {/* Node canvas */}
      <div className="flex-1 flex flex-col min-w-0">
        <div className="h-9 px-2.5 border-b border-white/[0.08] bg-[#26262b] flex items-center justify-between gap-2 shrink-0">
          <div className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar pr-2">
            {editingSubGraphId && parentGraphRef.current && (
              <button
                type="button"
                data-testid="shader-exit-subgraph-btn"
                onClick={() => {
                  const parent = parentGraphRef.current;
                  if (!parent) return;
                  const updatedParent: ShaderGraphDocument = {
                    ...parent,
                    subGraphs: {
                      ...(parent.subGraphs ?? {}),
                      [editingSubGraphId]: structuredClone(graph),
                    },
                  };
                  parentGraphRef.current = null;
                  setEditingSubGraphId(null);
                  history.commit(updatedParent);
                  setSelectedNodeId(updatedParent.nodes[0]?.id ?? null);
                  setStatusMsg(`Saved Sub-Graph "${editingSubGraphId}" to parent shader`);
                }}
                className="px-2 py-0.5 rounded-[3px] bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-[10px] font-semibold text-violet-200 whitespace-nowrap shrink-0"
              >
                ← Parent ({editingSubGraphId})
              </button>
            )}
            <select
              aria-label="Shader Graph Preset"
              data-testid="shader-preset-select"
              value={presetId}
              onChange={(e) => {
                const next = e.target.value as ShaderGraphPresetId;
                setPresetId(next);
                const nextGraph = createPresetShaderGraph(next);
                applyGraphEdit(nextGraph);
                setSelectedNodeId(nextGraph.nodes[0]?.id ?? null);
                setStatusMsg(`Loaded ${nextGraph.name} preset`);
              }}
              className="px-2 py-1 rounded-[3px] bg-[#141417] border border-white/[0.1] text-[10px] font-semibold text-[#ececf0] shrink-0"
            >
              <option value="StandardRim">Standard Rim</option>
              <option value="PulseCore">Pulse Core (Animated)</option>
              <option value="HoloNoise">Holo Noise</option>
              <option value="AnodizedDual">Anodized Dual</option>
              <option value="PlasmaCore">Plasma Core (Simplex)</option>
              <option value="IridescentGlass">Iridescent Glass</option>
              <option value="SubsurfaceJade">Subsurface Jade (SSS)</option>
              <option value="TriplanarCliff">Triplanar Cliff Rock</option>
              <option value="OceanWaveDisplacement">Ocean Wave Vertex</option>
              <option value="VoronoiMagma">Voronoi Magma Crust</option>
              <option value="SciFiScanlinesPost">Sci-Fi Scanlines (Post)</option>
            </select>
            <select
              aria-label="Shader Domain"
              data-testid="shader-domain-select"
              value={graph.domain ?? compiled.domain}
              onChange={(e) => switchShaderDomain(e.target.value as ShaderGraphDomain)}
              className="px-1.5 py-1 rounded-[3px] bg-[#141417] border border-white/[0.1] text-[10px] text-[#38BDF8] shrink-0"
            >
              <option value="Surface">Surface</option>
              <option value="PostProcess">PostProcess</option>
            </select>
            <div className="flex items-center gap-0.5 bg-[#141417] p-0.5 rounded-[3px] border border-white/[0.08] shrink-0">
              {NODE_CATEGORIES.map((cat) => (
                <button
                  key={cat.label}
                  type="button"
                  onClick={() => setActiveCategory(cat.label)}
                  className={`px-2 py-0.5 rounded-[2px] text-[10px] font-medium whitespace-nowrap transition-colors ${
                    activeCategory === cat.label
                      ? 'bg-[#323239] text-[#ececf0]'
                      : 'text-[#8a8a93] hover:text-[#ececf0]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            {activeCategoryKinds.map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => addNode(kind)}
                className="px-1.5 py-0.5 rounded-[3px] bg-[#28282e] hover:bg-[#323239] border border-white/[0.08] text-[10px] text-[#d4d4d8] flex items-center gap-0.5 shrink-0 whitespace-nowrap transition-colors"
                title={`Add ${kind} node`}
              >
                <Plus className="w-2.5 h-2.5 text-[#0e76d8]" aria-hidden="true" />
                {kind}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 border-l border-white/[0.08] pl-2">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.1).toFixed(2))))}
              className="p-1 rounded-sm bg-[#28282e] hover:bg-[#323239] text-[#9AA3B5]"
              title="Zoom Out"
            >
              <ZoomOut className="w-3 h-3" aria-hidden="true" />
            </button>
            <span className="text-[10px] font-mono tabular-nums text-[#8B93A5] w-9 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}
              className="p-1 rounded-sm bg-[#28282e] hover:bg-[#323239] text-[#9AA3B5]"
              title="Zoom In"
            >
              <ZoomIn className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="shader-undo-btn"
              onClick={handleUndoGraph}
              disabled={!history.canUndo}
              className="p-1 rounded-sm bg-[#28282e] hover:bg-[#323239] disabled:opacity-35 text-[#9AA3B5]"
              title="Undo Shader Edit (Ctrl+Z)"
            >
              <Undo2 className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="shader-redo-btn"
              onClick={handleRedoGraph}
              disabled={!history.canRedo}
              className="p-1 rounded-sm bg-[#28282e] hover:bg-[#323239] disabled:opacity-35 text-[#9AA3B5]"
              title="Redo Shader Edit (Ctrl+Y)"
            >
              <Redo2 className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="shader-glsl-toggle"
              onClick={() => setCodeViewMode((m) => (m === 'glsl' ? 'none' : 'glsl'))}
              className={`px-2 py-0.5 rounded-sm border text-[10px] flex items-center gap-1 whitespace-nowrap shrink-0 ${
                codeViewMode === 'glsl'
                  ? 'bg-[#3b82f6]/20 border-[#3b82f6]/40 text-white'
                  : 'bg-[#27272a] border-white/[0.08] text-[#CFD5E0]'
              }`}
            >
              <Code2 className="w-3 h-3" aria-hidden="true" />
              GLSL
            </button>
            <button
              type="button"
              data-testid="shader-wgsl-toggle"
              onClick={() => setCodeViewMode((m) => (m === 'wgsl' ? 'none' : 'wgsl'))}
              className={`px-2 py-0.5 rounded-sm border text-[10px] flex items-center gap-1 whitespace-nowrap shrink-0 ${
                codeViewMode === 'wgsl'
                  ? 'bg-[#10B981]/20 border-[#10B981]/40 text-white'
                  : 'bg-[#27272a] border-white/[0.08] text-[#CFD5E0]'
              }`}
            >
              <Code2 className="w-3 h-3" aria-hidden="true" />
              WGSL
            </button>
            <button
              type="button"
              data-testid="shader-tsl-toggle"
              onClick={() => setCodeViewMode((m) => (m === 'tsl' ? 'none' : 'tsl'))}
              className={`px-2 py-0.5 rounded-sm border text-[10px] flex items-center gap-1 whitespace-nowrap shrink-0 ${
                codeViewMode === 'tsl'
                  ? 'bg-[#A78BFA]/20 border-[#A78BFA]/40 text-white'
                  : 'bg-[#27272a] border-white/[0.08] text-[#CFD5E0]'
              }`}
            >
              <Code2 className="w-3 h-3" aria-hidden="true" />
              TSL
            </button>
            <button
              type="button"
              onClick={() => {
                applyGraphEdit(createDefaultShaderGraph());
                setStatusMsg('Reset graph to StandardRimShader');
              }}
              className="p-1 rounded-sm bg-[#28282e] hover:bg-[#323239] text-[#9AA3B5]"
              title="Reset Graph"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="shader-apply-btn"
              onClick={handleApplyToSelection}
              disabled={!compiled.valid}
              className="px-2.5 py-1 rounded-[3px] bg-[var(--orvex-accent,#0e76d8)] hover:brightness-110 disabled:opacity-40 text-white text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition"
            >
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              Apply to Mesh
            </button>
          </div>
        </div>

        {codeViewMode !== 'none' ? (
          <pre
            data-testid="shader-code-preview"
            className="flex-1 overflow-auto bg-[#141417] p-3 text-[11px] font-mono text-[#d4d4d8] whitespace-pre-wrap select-text"
          >
            {codeViewMode === 'tsl'
              ? compiled.tslCode
              : codeViewMode === 'wgsl'
              ? compiled.wgslFragment
              : `${compiled.vertexDisplacementGlsl}\n\n${compiled.glslFragment}`}
          </pre>
        ) : (
          <NodeGraphCanvas
            nodes={canvasNodes}
            edges={canvasEdges}
            selectedNodeId={selectedNodeId}
            zoom={zoom}
            onZoomChange={setZoom}
            onSelectNode={setSelectedNodeId}
            onDragStart={() => history.beginDrag()}
            onDragEnd={() => history.endDrag()}
            onMoveNode={(id, x, y) =>
              history.setLive((prev) => ({
                ...prev,
                nodes: prev.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
              }))
            }
            onDeleteNode={deleteNode}
            onConnectPorts={(fromNodeId, fromPort, toNodeId, toPort) => {
              if (wouldCreateShaderCycle(graph.edges, fromNodeId, toNodeId)) {
                setStatusMsg('Cannot connect: would create a cycle in Shader Graph');
                return;
              }
              applyGraphEdit((prev) => ({
                ...prev,
                edges: [
                  ...prev.edges.filter((e) => !(e.toNodeId === toNodeId && e.toPort === toPort)),
                  {
                    id: makeEdgeId('e'),
                    fromNodeId,
                    fromPort,
                    toNodeId,
                    toPort,
                  },
                ],
              }));
            }}
            onDisconnectInput={(toNodeId, toPort) =>
              applyGraphEdit((prev) => ({
                ...prev,
                edges: prev.edges.filter((e) => !(e.toNodeId === toNodeId && e.toPort === toPort)),
              }))
            }
            onDisconnectEdge={(edgeId) =>
              applyGraphEdit((prev) => ({
                ...prev,
                edges: prev.edges.filter((e) => e.id !== edgeId),
              }))
            }
          />
        )}
      </div>

      {/* Node Inspector & Live WebGL2 PBR/IBL 3D Preview */}
      <aside className="w-72 border-l border-white/[0.08] bg-[#1e1e22] p-2.5 flex flex-col justify-between shrink-0 overflow-y-auto">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#ececf0]">Material Preview</span>
            <span
              className={`text-[9.5px] font-mono font-medium ${
                compiled.valid && hwDiagnostics.length === 0 ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {contextLost
                ? 'Context Lost'
                : !compiled.valid || hwDiagnostics.length > 0
                ? 'Compile Error'
                : compiled.usesVertexDisplacement
                ? 'PBR + VERT OK'
                : 'PBR IBL OK'}
            </span>
          </div>

          <div className="rounded-[4px] bg-[#141417] border border-white/[0.08] p-1.5 space-y-1.5">
            <div
              ref={previewMountRef}
              onPointerDown={(e) => {
                orbitRef.current.dragging = true;
                orbitRef.current.lastX = e.clientX;
                orbitRef.current.lastY = e.clientY;
                (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!orbitRef.current.dragging) return;
                const dx = e.clientX - orbitRef.current.lastX;
                const dy = e.clientY - orbitRef.current.lastY;
                orbitRef.current.lastX = e.clientX;
                orbitRef.current.lastY = e.clientY;
                orbitRef.current.yaw -= dx * 0.012;
                orbitRef.current.pitch = Math.max(-1.1, Math.min(1.1, orbitRef.current.pitch + dy * 0.012));
              }}
              onPointerUp={(e) => {
                orbitRef.current.dragging = false;
                if ((e.currentTarget as HTMLDivElement).hasPointerCapture(e.pointerId)) {
                  (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
                }
              }}
              title="Drag to orbit preview camera"
              className="w-full h-[168px] flex items-center justify-center overflow-hidden rounded-[3px] bg-[#111113] cursor-grab active:cursor-grabbing"
            />
            <div className="flex items-center justify-between gap-1 text-[10px]">
              <div className="flex items-center gap-0.5">
                {([
                  ['sphere', 'Sphere'],
                  ['torusKnot', 'Knot'],
                  ['cube', 'Cube'],
                  ['plane', 'Plane'],
                ] as const).map(([shape, label]) => (
                  <button
                    key={shape}
                    type="button"
                    onClick={() => setPreviewShape(shape)}
                    className={`px-1.5 py-0.5 rounded-[2px] transition-colors ${
                      previewShape === shape
                        ? 'bg-[#323239] text-[#ececf0]'
                        : 'text-[#8a8a93] hover:text-[#ececf0]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-label={previewPlaying ? 'Pause shader preview' : 'Play shader preview'}
                onClick={() => setPreviewPlaying((p) => !p)}
                className="p-1 rounded-[2px] bg-[#28282e] hover:bg-[#323239] text-[#d4d4d8]"
              >
                {previewPlaying ? <Pause className="w-2.5 h-2.5" aria-hidden="true" /> : <Play className="w-2.5 h-2.5" aria-hidden="true" />}
              </button>
            </div>
            <div className="flex items-center justify-between text-[9.5px] font-mono tabular-nums text-[#8a8a93] px-0.5">
              <span>Rough {compiled.pbrPreview.roughness.toFixed(2)}</span>
              <span>Metal {compiled.pbrPreview.metallic.toFixed(2)}</span>
              <span>Coat {(compiled.pbrPreview.clearcoat ?? 0).toFixed(2)}</span>
            </div>
          </div>

          {(!compiled.valid || hwDiagnostics.length > 0) && (
            <div data-testid="shader-diagnostics-list" className="space-y-1">
              {[...compiled.diagnostics, ...hwDiagnostics].map((d, idx) => (
                <button
                  key={`${d.nodeId ?? 'g'}-${idx}`}
                  type="button"
                  onClick={() => {
                    if (d.nodeId) setSelectedNodeId(d.nodeId);
                  }}
                  className="w-full text-left p-2 rounded-sm bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-[10px] text-red-200"
                >
                  <div className="font-mono text-red-300">
                    {d.nodeTitle ? `[${d.nodeTitle}] ` : ''}
                    {d.line ? `L${d.line}: ` : ''}
                  </div>
                  <div>{d.message}</div>
                </button>
              ))}
            </div>
          )}

          {selectedNode && (
            <div className="pt-2 border-t border-white/[0.08] space-y-2">
              <div className="text-[11px] font-semibold text-white">
                Node: {selectedNode.title}
              </div>
              {selectedNode.kind === 'Color' && (
                <label className="flex items-center justify-between text-[11px] text-[#9AA3B5]">
                  <span>Color</span>
                  <input
                    type="color"
                    value={vec3ToHex(selectedNode.params.color ?? [0.8, 0.8, 0.8])}
                    onChange={(e) => updateNodeParam({ color: hexToVec3(e.target.value) })}
                    className="w-10 h-6 bg-transparent border border-white/10 rounded-sm"
                  />
                </label>
              )}
              {(selectedNode.kind === 'Float' ||
                selectedNode.kind === 'SurfaceOutput' ||
                selectedNode.kind === 'MathAdd' ||
                selectedNode.kind === 'MathMul') && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#9AA3B5]">
                    <span>{selectedNode.kind === 'SurfaceOutput' ? 'Emissive Glow' : 'Value'}</span>
                    <span className="font-mono tabular-nums">
                      {(selectedNode.params.value ?? 0.5).toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={selectedNode.kind === 'Float' || selectedNode.kind === 'MathAdd' ? -10 : 0}
                    max={selectedNode.kind === 'SurfaceOutput' ? 3 : selectedNode.kind === 'Float' || selectedNode.kind === 'MathAdd' || selectedNode.kind === 'MathMul' ? 10 : 1}
                    step={0.02}
                    value={selectedNode.params.value ?? 0.5}
                    onChange={(e) => updateNodeParam({ value: parseFloat(e.target.value) })}
                    className="w-full"
                  />
                </label>
              )}
              {(selectedNode.kind === 'Fresnel' || selectedNode.kind === 'Power') && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#9AA3B5]">
                    <span>{selectedNode.kind === 'Power' ? 'Exponent' : 'Rim Power'}</span>
                    <span className="font-mono tabular-nums">
                      {(selectedNode.params.power ?? 3).toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={8}
                    step={0.1}
                    value={selectedNode.params.power ?? 3}
                    onChange={(e) => updateNodeParam({ power: parseFloat(e.target.value) })}
                    className="w-full"
                  />
                </label>
              )}
              {(selectedNode.kind === 'Time' || selectedNode.kind === 'CosWave') && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#9AA3B5]">
                    <span>Wave Speed</span>
                    <span className="font-mono tabular-nums">
                      {(selectedNode.params.speed ?? 1).toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={6}
                    step={0.1}
                    value={selectedNode.params.speed ?? 1}
                    onChange={(e) => updateNodeParam({ speed: parseFloat(e.target.value) })}
                    className="w-full"
                  />
                </label>
              )}
              {(selectedNode.kind === 'Noise' ||
                selectedNode.kind === 'SimplexNoise' ||
                selectedNode.kind === 'VoronoiNoise' ||
                selectedNode.kind === 'WorleyFBM' ||
                selectedNode.kind === 'TriplanarMapping') && (
                <div className="space-y-1.5">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] text-[#9AA3B5]">
                      <span>Pattern Scale</span>
                      <span className="font-mono tabular-nums">
                        {(selectedNode.params.scale ?? 6).toFixed(1)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={24}
                      step={0.5}
                      value={selectedNode.params.scale ?? 6}
                      onChange={(e) => updateNodeParam({ scale: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  {selectedNode.kind === 'VoronoiNoise' && (
                    <label className="flex items-center justify-between text-[10px] text-[#9AA3B5]">
                      <span>Distance Metric</span>
                      <select
                        value={selectedNode.params.voronoiMetric ?? 'euclidean'}
                        onChange={(e) =>
                          updateNodeParam({
                            voronoiMetric: e.target.value as 'euclidean' | 'manhattan' | 'chebychev',
                          })
                        }
                        className="bg-[#141417] border border-white/[0.1] rounded-sm px-1.5 py-0.5 text-white"
                      >
                        <option value="euclidean">Euclidean</option>
                        <option value="manhattan">Manhattan</option>
                        <option value="chebychev">Chebychev</option>
                      </select>
                    </label>
                  )}
                  {selectedNode.kind === 'WorleyFBM' && (
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                        <span>Octaves</span>
                        <span className="font-mono">{selectedNode.params.octaves ?? 3}</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={4}
                        step={1}
                        value={selectedNode.params.octaves ?? 3}
                        onChange={(e) => updateNodeParam({ octaves: parseInt(e.target.value, 10) })}
                        className="w-full"
                      />
                    </label>
                  )}
                </div>
              )}
              {selectedNode.kind === 'Subsurface' && (
                <div className="space-y-1.5">
                  <label className="flex items-center justify-between text-[11px] text-[#9AA3B5]">
                    <span>SSS Tint</span>
                    <input
                      type="color"
                      value={vec3ToHex(selectedNode.params.sssTint ?? [0.35, 0.95, 0.65])}
                      onChange={(e) => updateNodeParam({ sssTint: hexToVec3(e.target.value) })}
                      className="w-10 h-6 bg-transparent border border-white/10 rounded-sm"
                    />
                  </label>
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                      <span>Translucency</span>
                      <span className="font-mono">{(selectedNode.params.sssTranslucency ?? 0.7).toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={selectedNode.params.sssTranslucency ?? 0.7}
                      onChange={(e) => updateNodeParam({ sssTranslucency: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                </div>
              )}
              {selectedNode.kind === 'VertexDisplacement' && (
                <div className="space-y-1.5">
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                      <span>Amplitude</span>
                      <span className="font-mono">{(selectedNode.params.displacementAmp ?? 0.14).toFixed(2)}m</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.45}
                      step={0.02}
                      value={selectedNode.params.displacementAmp ?? 0.14}
                      onChange={(e) => updateNodeParam({ displacementAmp: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                      <span>Wave Speed</span>
                      <span className="font-mono">{(selectedNode.params.speed ?? 2.2).toFixed(1)}x</span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={8}
                      step={0.2}
                      value={selectedNode.params.speed ?? 2.2}
                      onChange={(e) => updateNodeParam({ speed: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                </div>
              )}
              {selectedNode.kind === 'Iridescence' && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#9AA3B5]">
                    <span>Thin-Film Strength</span>
                    <span className="font-mono tabular-nums">
                      {(selectedNode.params.iridescenceStrength ?? 0.85).toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={selectedNode.params.iridescenceStrength ?? 0.85}
                    onChange={(e) => updateNodeParam({ iridescenceStrength: parseFloat(e.target.value) })}
                    className="w-full"
                  />
                </label>
              )}
              {selectedNode.kind === 'ColorRamp' && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between text-[10px] text-[#9AA3B5]">
                    <span>Stop A</span>
                    <input
                      type="color"
                      value={vec3ToHex(selectedNode.params.rampColorA ?? [0.1, 0.12, 0.2])}
                      onChange={(e) => updateNodeParam({ rampColorA: hexToVec3(e.target.value) })}
                      className="w-8 h-5 bg-transparent border border-white/10 rounded-sm"
                    />
                  </label>
                  <label className="flex items-center justify-between text-[10px] text-[#9AA3B5]">
                    <span>Stop B</span>
                    <input
                      type="color"
                      value={vec3ToHex(selectedNode.params.rampColorB ?? [0.95, 0.48, 0.14])}
                      onChange={(e) => updateNodeParam({ rampColorB: hexToVec3(e.target.value) })}
                      className="w-8 h-5 bg-transparent border border-white/10 rounded-sm"
                    />
                  </label>
                </div>
              )}
              {selectedNode.kind === 'ParallaxOcclusion' && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#9AA3B5]">
                    <span>POM Depth</span>
                    <span className="font-mono tabular-nums">
                      {(selectedNode.params.pomDepth ?? 0.06).toFixed(3)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.01}
                    max={0.2}
                    step={0.01}
                    value={selectedNode.params.pomDepth ?? 0.06}
                    onChange={(e) => updateNodeParam({ pomDepth: parseFloat(e.target.value) })}
                    className="w-full"
                  />
                </label>
              )}
              {(selectedNode.kind === 'Mix' || selectedNode.kind === 'Lerp' || selectedNode.kind === 'NormalBlend') && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#9AA3B5]">
                    <span>Blend Factor</span>
                    <span className="font-mono tabular-nums">
                      {(selectedNode.params.blend ?? 0.5).toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={selectedNode.params.blend ?? 0.5}
                    onChange={(e) => updateNodeParam({ blend: parseFloat(e.target.value) })}
                    className="w-full"
                  />
                </label>
              )}
              {selectedNode.kind === 'CustomFunction' && (
                <label className="block space-y-1">
                  <span className="text-[10px] text-[#9AA3B5]">GLSL/WGSL Expr (vars: a, b, uv, uTime)</span>
                  <textarea
                    rows={3}
                    spellCheck={false}
                    value={selectedNode.params.customCode ?? 'sin(a * 6.2831 + uTime) * 0.5 + 0.5'}
                    onChange={(e) => updateNodeParam({ customCode: e.target.value })}
                    className="w-full bg-[#141417] border border-white/[0.1] rounded-sm p-1.5 text-[10px] font-mono text-[#E6EBF5] focus:outline-none focus:border-[#3b82f6]"
                  />
                </label>
              )}
              {selectedNode.kind === 'SubGraph' && (
                <div className="space-y-1.5">
                  <label className="block space-y-0.5">
                    <span className="text-[10px] text-[#9AA3B5]">Sub-Graph Asset</span>
                    <select
                      value={selectedNode.params.subGraphId ?? ''}
                      onChange={(e) => updateNodeParam({ subGraphId: e.target.value })}
                      className="w-full bg-[#141417] border border-white/[0.1] rounded-sm px-1.5 py-1 text-[10px] text-white"
                    >
                      <option value="">-- Choose Sub-Graph --</option>
                      {Object.keys(graph.subGraphs ?? {}).map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selectedNode.params.subGraphId && graph.subGraphs?.[selectedNode.params.subGraphId] && !editingSubGraphId && (
                    <button
                      type="button"
                      data-testid="shader-edit-subgraph-btn"
                      onClick={() => {
                        const sgId = selectedNode.params.subGraphId!;
                        const subDoc = graph.subGraphs?.[sgId];
                        if (!subDoc) return;
                        parentGraphRef.current = structuredClone(graph);
                        setEditingSubGraphId(sgId);
                        history.reset(structuredClone(subDoc));
                        setSelectedNodeId(subDoc.nodes[0]?.id ?? null);
                        setStatusMsg(`Editing Sub-Graph "${sgId}"`);
                      }}
                      className="w-full py-1 rounded-sm bg-violet-500/20 hover:bg-violet-500/30 text-[10px] text-violet-200 border border-violet-400/40"
                    >
                      Open & Edit "{selectedNode.params.subGraphId}"
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const sgName = 'RimGlowSubGraph';
                      applyGraphEdit((prev) => ({
                        ...prev,
                        subGraphs: {
                          ...(prev.subGraphs ?? {}),
                          [sgName]: createDefaultSubGraphDocument(sgName),
                        },
                        nodes: prev.nodes.map((n) =>
                          n.id === selectedNode.id
                            ? { ...n, params: { ...n.params, subGraphId: sgName } }
                            : n,
                        ),
                      }));
                    }}
                    className="w-full py-1 rounded-sm bg-[#28282e] hover:bg-[#323239] text-[10px] text-[#38BDF8] border border-white/10"
                  >
                    + Create RimGlow Sub-Graph
                  </button>
                </div>
              )}
              {selectedNode.kind === 'UVTransform' && (
                <div className="space-y-1.5">
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                      <span>Tiling X</span>
                      <span className="font-mono tabular-nums">
                        {(selectedNode.params.tilingX ?? 1).toFixed(1)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={10}
                      step={0.2}
                      value={selectedNode.params.tilingX ?? 1}
                      onChange={(e) => updateNodeParam({ tilingX: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                      <span>Tiling Y</span>
                      <span className="font-mono tabular-nums">
                        {(selectedNode.params.tilingY ?? 1).toFixed(1)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={10}
                      step={0.2}
                      value={selectedNode.params.tilingY ?? 1}
                      onChange={(e) => updateNodeParam({ tilingY: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                      <span>Pan X</span>
                      <span className="font-mono tabular-nums">
                        {(selectedNode.params.panX ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-2}
                      max={2}
                      step={0.05}
                      value={selectedNode.params.panX ?? 0}
                      onChange={(e) => updateNodeParam({ panX: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                      <span>Pan Y</span>
                      <span className="font-mono tabular-nums">
                        {(selectedNode.params.panY ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-2}
                      max={2}
                      step={0.05}
                      value={selectedNode.params.panY ?? 0}
                      onChange={(e) => updateNodeParam({ panY: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                </div>
              )}
              {selectedNode.kind === 'Clamp' && (
                <div className="space-y-1.5">
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                      <span>Min</span>
                      <span className="font-mono tabular-nums">
                        {(selectedNode.params.minVal ?? selectedNode.params.inMin ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-2}
                      max={2}
                      step={0.05}
                      value={selectedNode.params.minVal ?? selectedNode.params.inMin ?? 0}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        updateNodeParam({ minVal: v, inMin: v });
                      }}
                      className="w-full"
                    />
                  </label>
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                      <span>Max</span>
                      <span className="font-mono tabular-nums">
                        {(selectedNode.params.maxVal ?? selectedNode.params.inMax ?? 1).toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-2}
                      max={4}
                      step={0.05}
                      value={selectedNode.params.maxVal ?? selectedNode.params.inMax ?? 1}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        updateNodeParam({ maxVal: v, inMax: v });
                      }}
                      className="w-full"
                    />
                  </label>
                </div>
              )}
              {selectedNode.kind === 'Remap' && (
                <div className="space-y-1.5">
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                      <span>In Min</span>
                      <span className="font-mono tabular-nums">
                        {(selectedNode.params.inMin ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-2}
                      max={2}
                      step={0.05}
                      value={selectedNode.params.inMin ?? 0}
                      onChange={(e) => updateNodeParam({ inMin: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                      <span>In Max</span>
                      <span className="font-mono tabular-nums">
                        {(selectedNode.params.inMax ?? 1).toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-2}
                      max={4}
                      step={0.05}
                      value={selectedNode.params.inMax ?? 1}
                      onChange={(e) => updateNodeParam({ inMax: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                      <span>Out Min</span>
                      <span className="font-mono tabular-nums">
                        {(selectedNode.params.outMin ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-2}
                      max={2}
                      step={0.05}
                      value={selectedNode.params.outMin ?? 0}
                      onChange={(e) => updateNodeParam({ outMin: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                      <span>Out Max</span>
                      <span className="font-mono tabular-nums">
                        {(selectedNode.params.outMax ?? 1).toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-2}
                      max={4}
                      step={0.05}
                      value={selectedNode.params.outMax ?? 1}
                      onChange={(e) => updateNodeParam({ outMax: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                </div>
              )}
              {selectedNode.kind === 'Step' && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-[#9AA3B5]">
                    <span>Step Edge</span>
                    <span className="font-mono tabular-nums">
                      {(selectedNode.params.edge0 ?? 0.5).toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={selectedNode.params.edge0 ?? 0.5}
                    onChange={(e) => updateNodeParam({ edge0: parseFloat(e.target.value) })}
                    className="w-full"
                  />
                </label>
              )}
              {selectedNode.kind === 'Smoothstep' && (
                <div className="space-y-1.5">
                  <label className="block space-y-0.5">
                    <span className="text-[10px] text-[#9AA3B5]">
                      Edge 0 ({(selectedNode.params.edge0 ?? 0.2).toFixed(2)})
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={selectedNode.params.edge0 ?? 0.2}
                      onChange={(e) => updateNodeParam({ edge0: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                  <label className="block space-y-0.5">
                    <span className="text-[10px] text-[#9AA3B5]">
                      Edge 1 ({(selectedNode.params.edge1 ?? 0.8).toFixed(2)})
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={selectedNode.params.edge1 ?? 0.8}
                      onChange={(e) => updateNodeParam({ edge1: parseFloat(e.target.value) })}
                      className="w-full"
                    />
                  </label>
                </div>
              )}
            </div>
          )}
        </div>

        {statusMsg && (
          <div className="mt-2 px-2 py-1.5 rounded-[3px] bg-white/[0.04] border border-white/[0.08] text-[10px] text-[#d4d4d8] flex items-center gap-1.5">
            <Check className="w-3 h-3 text-[#0e76d8] shrink-0" aria-hidden="true" />
            <span className="truncate">{statusMsg}</span>
          </div>
        )}
      </aside>
    </div>
  );
};
