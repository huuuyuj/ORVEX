import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Check, Code2, Plus, RotateCcw, Sparkles, ZoomIn, ZoomOut } from 'lucide-react';
import {
  ShaderGraphDocument,
  ShaderGraphNode,
  ShaderGraphPresetId,
  ShaderNodeKind,
  compileShaderGraph,
  createDefaultShaderGraph,
  createPresetShaderGraph,
  evaluateNodeSwatchRgba,
  getNodePorts,
} from '../engine/shaderGraph';
import { EntityData, Vec3, Vec4 } from '../engine/types';
import { CanvasEdge, CanvasNode, NodeGraphCanvas } from './NodeGraphCanvas';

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
    kinds: ['Subsurface', 'VertexDisplacement', 'Iridescence', 'ColorRamp', 'MetallicRoughness', 'CustomFunction'],
  },
  {
    label: 'Math',
    kinds: ['MathAdd', 'MathMul', 'Mix', 'Lerp', 'Clamp', 'Power', 'Abs', 'OneMinus', 'Dot', 'Cross', 'Remap', 'Step', 'Smoothstep'],
  },
];

function renderNodeSwatchDataUrl(node: ShaderGraphNode): string | undefined {
  if (typeof document === 'undefined') return undefined;
  try {
    const size = 24;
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
  const [previewShape, setPreviewShape] = useState<'sphere' | 'cube' | 'plane'>('sphere');
  const [graph, setGraph] = useState<ShaderGraphDocument>(() =>
    selectedEntity?.meshRenderer?.shaderGraph
      ? structuredClone(selectedEntity.meshRenderer.shaderGraph)
      : createDefaultShaderGraph(),
  );
  const [zoom, setZoom] = useState(0.95);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>('n_mix');
  const [showGlsl, setShowGlsl] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const previewMountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (externalGraph) {
      setGraph(structuredClone(externalGraph));
      setSelectedNodeId(externalGraph.nodes[0]?.id ?? null);
      setStatusMsg(`Loaded generated shader "${externalGraph.name}"`);
    }
  }, [externalGraph]);

  useEffect(() => {
    const entityGraph = selectedEntity?.meshRenderer?.shaderGraph;
    if (entityGraph) {
      setGraph(structuredClone(entityGraph));
      setSelectedNodeId(entityGraph.nodes[0]?.id ?? null);
    } else {
      const def = createDefaultShaderGraph();
      setGraph(def);
      setSelectedNodeId(def.nodes[0]?.id ?? null);
    }
    setStatusMsg(null);
  }, [selectedEntity?.id]);

  const compiled = useMemo(() => compileShaderGraph(graph), [graph]);

  // Real WebGL2 Live Shader Preview Mesh (supports Vertex Displacement & Subsurface!)
  useEffect(() => {
    const host = previewMountRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: false });
    } catch {
      return;
    }
    renderer.setSize(160, 120);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080a0f);
    const cam = new THREE.PerspectiveCamera(40, 160 / 120, 0.1, 20);
    cam.position.set(0, 0.35, 2.35);
    cam.lookAt(0, 0, 0);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.4);
    keyLight.position.set(2.2, 2.5, 2.2);
    scene.add(keyLight);
    scene.add(new THREE.AmbientLight(0x6b88b8, 0.85));

    const timeUniform = { value: 0 };
    const geo =
      previewShape === 'cube'
        ? new THREE.BoxGeometry(1.05, 1.05, 1.05, 16, 16, 16)
        : previewShape === 'plane'
        ? new THREE.PlaneGeometry(1.45, 1.45, 24, 24)
        : new THREE.SphereGeometry(0.68, 36, 28);

    let mat: THREE.Material;
    if (compiled.valid && compiled.surfaceBodyGlsl) {
      mat = new THREE.ShaderMaterial({
        uniforms: { uTime: timeUniform },
        side: THREE.DoubleSide,
        vertexShader: `
          uniform float uTime;
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vViewDirW;
          ${compiled.vertexDisplacementGlsl}
          void main() {
            vUv = uv;
            vec3 displaced = position + orvexVertexOffset(position, normal);
            vNormalW = normalize(mat3(modelMatrix) * normal);
            vec4 wp = modelMatrix * vec4(displaced, 1.0);
            vViewDirW = normalize(cameraPosition - wp.xyz);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          precision highp float;
          uniform float uTime;
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vViewDirW;
          ${compiled.surfaceBodyGlsl}
          void main() {
            vec3 alb;
            float met;
            float rgh;
            vec3 em;
            float alp;
            orvexSurface(alb, met, rgh, em, alp);
            if (alp < 0.1) discard;
            vec3 N = normalize(vNormalW);
            vec3 L = normalize(vec3(0.6, 0.8, 0.6));
            vec3 H = normalize(L + normalize(vViewDirW));
            float ndl = max(dot(N, L), 0.12);
            float spec = pow(max(dot(N, H), 0.0), mix(8.0, 64.0, 1.0 - rgh)) * (0.25 + met * 0.75);
            vec3 lit = alb * ndl + vec3(spec) + em;
            gl_FragColor = vec4(lit, 1.0);
          }
        `,
      });
    } else {
      mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(...compiled.pbrPreview.albedoColor.slice(0, 3)),
        roughness: compiled.pbrPreview.roughness,
        metalness: compiled.pbrPreview.metallic,
      });
    }

    const mesh = new THREE.Mesh(geo, mat);
    scene.add(mesh);

    let raf = 0;
    const start = performance.now();
    const tick = () => {
      const elapsed = (performance.now() - start) / 1000;
      timeUniform.value = elapsed;
      mesh.rotation.y = elapsed * 0.45;
      renderer?.render(scene, cam);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      geo.dispose();
      mat.dispose();
      renderer?.dispose();
      if (host.contains(renderer?.domElement ?? null)) {
        host.removeChild(renderer!.domElement);
      }
    };
  }, [compiled, previewShape]);

  const canvasNodes: CanvasNode[] = useMemo(
    () =>
      graph.nodes.map((node) => {
        const ports = getNodePorts(node.kind);
        return {
          id: node.id,
          title: node.title,
          x: node.x,
          y: node.y,
          lockedDelete: node.kind === 'SurfaceOutput',
          previewImageDataUrl:
            node.kind === 'SurfaceOutput' ? undefined : renderNodeSwatchDataUrl(node),
          accent:
            node.kind === 'SurfaceOutput'
              ? '#38BDF8'
              : node.kind === 'VertexDisplacement' || node.kind === 'Subsurface' || node.kind === 'Iridescence'
              ? '#10B981'
              : node.kind === 'CustomFunction'
              ? '#A78BFA'
              : '#3b82f6',
          inputs: ports.inputs.map((p) => ({ id: p.id, label: p.label })),
          outputs: ports.outputs.map((p) => ({ id: p.id, label: p.label })),
        };
      }),
    [graph.nodes],
  );

  const canvasEdges: CanvasEdge[] = useMemo(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        fromNodeId: e.fromNodeId,
        fromPort: e.fromPort,
        toNodeId: e.toNodeId,
        toPort: e.toPort,
        color: '#3b82f6',
      })),
    [graph.edges],
  );

  const addNode = (kind: ShaderNodeKind) => {
    const id = `n_${Date.now().toString(36)}_${Math.floor(Math.random() * 100)}`;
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
                                                  : { value: 0.5 },
    };
    setGraph((prev) => ({ ...prev, nodes: [...prev.nodes, newNode] }));
    setSelectedNodeId(id);
  };

  const deleteNode = (nodeId: string) => {
    const node = graph.nodes.find((n) => n.id === nodeId);
    if (!node || node.kind === 'SurfaceOutput') return;
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => n.id !== nodeId),
      edges: prev.edges.filter((e) => e.fromNodeId !== nodeId && e.toNodeId !== nodeId),
    }));
    if (selectedNodeId === nodeId) setSelectedNodeId(null);
  };

  const selectedNode = graph.nodes.find((n) => n.id === selectedNodeId) ?? null;

  const updateNodeParam = (patch: Partial<ShaderGraphNode['params']>) => {
    if (!selectedNode) return;
    setGraph((prev) => ({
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
    <div className="h-full flex bg-[#09090b] text-xs select-none overflow-hidden">
      {/* Node canvas */}
      <div className="flex-1 flex flex-col min-w-0">
        <div className="h-8 px-2.5 border-b border-white/[0.08] bg-[#18181b] flex items-center justify-between gap-2 shrink-0">
          <div className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar pr-2">
            <select
              aria-label="Shader Graph Preset"
              data-testid="shader-preset-select"
              value={presetId}
              onChange={(e) => {
                const next = e.target.value as ShaderGraphPresetId;
                setPresetId(next);
                const nextGraph = createPresetShaderGraph(next);
                setGraph(nextGraph);
                setSelectedNodeId(nextGraph.nodes[0]?.id ?? null);
                setStatusMsg(`Loaded ${nextGraph.name} preset`);
              }}
              className="px-1.5 py-0.5 rounded-sm bg-[#09090b] border border-white/15 text-[10px] font-semibold text-white shrink-0"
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
            </select>
            <div className="flex items-center gap-0.5 bg-[#09090b] p-0.5 rounded-sm border border-white/[0.06] shrink-0">
              {NODE_CATEGORIES.map((cat) => (
                <button
                  key={cat.label}
                  type="button"
                  onClick={() => setActiveCategory(cat.label)}
                  className={`px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium whitespace-nowrap ${
                    activeCategory === cat.label
                      ? 'bg-[#27272a] text-white'
                      : 'text-[#8B93A5] hover:text-white'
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
                className="px-1.5 py-0.5 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] border border-white/[0.08] text-[10px] text-[#CFD5E0] flex items-center gap-0.5 shrink-0 whitespace-nowrap"
                title={`Add ${kind} node`}
              >
                <Plus className="w-2.5 h-2.5 text-[#3b82f6]" aria-hidden="true" />
                {kind}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 border-l border-white/[0.08] pl-2">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.1).toFixed(2))))}
              className="p-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] text-[#9AA3B5]"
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
              className="p-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] text-[#9AA3B5]"
              title="Zoom In"
            >
              <ZoomIn className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setShowGlsl((v) => !v)}
              className={`px-2 py-0.5 rounded-sm border text-[10px] flex items-center gap-1 whitespace-nowrap shrink-0 ${
                showGlsl
                  ? 'bg-[#3b82f6]/20 border-[#3b82f6]/40 text-white'
                  : 'bg-[#27272a] border-white/[0.08] text-[#CFD5E0]'
              }`}
            >
              <Code2 className="w-3 h-3" aria-hidden="true" />
              GLSL
            </button>
            <button
              type="button"
              onClick={() => {
                setGraph(createDefaultShaderGraph());
                setStatusMsg('Reset graph to StandardRimShader');
              }}
              className="p-1 rounded-sm bg-[#27272a] hover:bg-[#3f3f46] text-[#9AA3B5]"
              title="Reset Graph"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="shader-apply-btn"
              onClick={handleApplyToSelection}
              disabled={!compiled.valid}
              className="px-2.5 py-0.5 rounded-sm bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-40 text-white text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              Apply to Mesh
            </button>
          </div>
        </div>

        {showGlsl ? (
          <pre className="flex-1 overflow-auto bg-[#09090b] p-3 text-[11px] font-mono text-[#CFD5E0] whitespace-pre-wrap select-text">
            {`${compiled.vertexDisplacementGlsl}\n\n${compiled.glslFragment}`}
          </pre>
        ) : (
          <NodeGraphCanvas
            nodes={canvasNodes}
            edges={canvasEdges}
            selectedNodeId={selectedNodeId}
            zoom={zoom}
            onSelectNode={setSelectedNodeId}
            onMoveNode={(id, x, y) =>
              setGraph((prev) => ({
                ...prev,
                nodes: prev.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
              }))
            }
            onDeleteNode={deleteNode}
            onConnectPorts={(fromNodeId, fromPort, toNodeId, toPort) =>
              setGraph((prev) => ({
                ...prev,
                edges: [
                  ...prev.edges.filter((e) => !(e.toNodeId === toNodeId && e.toPort === toPort)),
                  {
                    id: `e_${Date.now().toString(36)}`,
                    fromNodeId,
                    fromPort,
                    toNodeId,
                    toPort,
                  },
                ],
              }))
            }
            onDisconnectInput={(toNodeId, toPort) =>
              setGraph((prev) => ({
                ...prev,
                edges: prev.edges.filter((e) => !(e.toNodeId === toNodeId && e.toPort === toPort)),
              }))
            }
          />
        )}
      </div>

      {/* Node Inspector & Live WebGL2 3D Preview */}
      <aside className="w-64 border-l border-white/[0.08] bg-[#18181b] p-2.5 flex flex-col justify-between shrink-0 overflow-y-auto">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-white">Live 3D Preview</span>
            <span
              className={`text-[10px] font-mono font-medium ${
                compiled.valid ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {compiled.valid ? (compiled.usesVertexDisplacement ? 'PBR + VERT OK' : 'GLSL OK') : 'Error'}
            </span>
          </div>

          <div className="rounded-sm bg-[#09090b] border border-white/[0.08] p-1.5 space-y-1.5">
            <div ref={previewMountRef} className="w-full h-[120px] flex items-center justify-center overflow-hidden rounded-sm bg-[#09090b]" />
            <div className="flex items-center justify-between gap-1 text-[10px]">
              <div className="flex gap-0.5">
                {(['sphere', 'cube', 'plane'] as const).map((shape) => (
                  <button
                    key={shape}
                    type="button"
                    onClick={() => setPreviewShape(shape)}
                    className={`px-1.5 py-0.5 rounded-[2px] capitalize ${
                      previewShape === shape
                        ? 'bg-[#27272a] text-white'
                        : 'text-[#8B93A5] hover:text-white'
                    }`}
                  >
                    {shape}
                  </button>
                ))}
              </div>
              <span className="font-mono tabular-nums text-[#8B93A5]">
                R {compiled.pbrPreview.roughness.toFixed(2)} · M {compiled.pbrPreview.metallic.toFixed(2)}
              </span>
            </div>
          </div>

          {!compiled.valid && (
            <div className="p-2 rounded-sm bg-red-500/10 border border-red-500/30 text-[10px] text-red-200">
              {compiled.errors[0]}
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
                    min={0}
                    max={selectedNode.kind === 'SurfaceOutput' ? 3 : 1}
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
                        className="bg-[#09090b] border border-white/10 rounded-sm px-1.5 py-0.5 text-white"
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
                  <span className="text-[10px] text-[#9AA3B5]">GLSL Expression (vars: a, b, uv, uTime)</span>
                  <textarea
                    rows={3}
                    spellCheck={false}
                    value={selectedNode.params.customCode ?? 'sin(a * 6.2831 + uTime) * 0.5 + 0.5'}
                    onChange={(e) => updateNodeParam({ customCode: e.target.value })}
                    className="w-full bg-[#09090b] border border-white/10 rounded-sm p-1.5 text-[10px] font-mono text-[#E6EBF5] focus:outline-none focus:border-[#3b82f6]"
                  />
                </label>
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
              {(selectedNode.kind === 'Remap' || selectedNode.kind === 'Clamp') && (
                <div className="space-y-1.5">
                  <label className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9AA3B5]">
                      <span>{selectedNode.kind === 'Clamp' ? 'Min' : 'In Min'}</span>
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
                      <span>{selectedNode.kind === 'Clamp' ? 'Max' : 'In Max'}</span>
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
          <div className="mt-2 px-2 py-1.5 rounded-sm bg-white/[0.04] border border-white/10 text-[10px] text-[#CFD5E0] flex items-center gap-1.5">
            <Check className="w-3 h-3 text-[#3b82f6] shrink-0" aria-hidden="true" />
            <span className="truncate">{statusMsg}</span>
          </div>
        )}
      </aside>
    </div>
  );
};
