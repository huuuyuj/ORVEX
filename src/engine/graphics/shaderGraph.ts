import * as THREE from 'three';
import {
  abs as tslAbs,
  add as tslAdd,
  clamp as tslClamp,
  color as tslColor,
  cos as tslCos,
  cross as tslCross,
  div as tslDiv,
  dot as tslDot,
  float as tslFloat,
  max as tslMax,
  mix as tslMix,
  mul as tslMul,
  mx_noise_float as tslNoiseFloat,
  mx_worley_noise_float as tslWorleyNoiseFloat,
  normalLocal as tslNormalLocal,
  normalWorld as tslNormalWorld,
  normalize as tslNormalize,
  oneMinus as tslOneMinus,
  positionLocal as tslPositionLocal,
  positionViewDirection as tslViewDir,
  pow as tslPow,
  sin as tslSin,
  smoothstep as tslSmoothstep,
  step as tslStep,
  sub as tslSub,
  time as tslTime,
  uv as tslUv,
  vec2 as tslVec2,
  vec3 as tslVec3,
} from 'three/tsl';
import { MeshPhysicalNodeMaterial } from 'three/webgpu';
import type { Vec3, Vec4 } from '../core/types';

export type ShaderGraphDomain = 'Surface' | 'PostProcess';

export type ShaderNodeKind =
  | 'Color'
  | 'Float'
  | 'Time'
  | 'UV'
  | 'UVTransform'
  | 'Texture2D'
  | 'NormalMap'
  | 'NormalBlend'
  | 'MetallicRoughness'
  | 'Fresnel'
  | 'Noise'
  | 'SimplexNoise'
  | 'VoronoiNoise'
  | 'WorleyFBM'
  | 'TriplanarMapping'
  | 'ParallaxOcclusion'
  | 'Subsurface'
  | 'VertexDisplacement'
  | 'Iridescence'
  | 'ColorRamp'
  | 'Step'
  | 'Smoothstep'
  | 'Remap'
  | 'MathAdd'
  | 'MathMul'
  | 'Dot'
  | 'Cross'
  | 'Clamp'
  | 'Lerp'
  | 'Power'
  | 'Abs'
  | 'OneMinus'
  | 'CosWave'
  | 'CustomFunction'
  | 'Mix'
  | 'SubGraph'
  | 'SurfaceOutput'
  | 'PostProcessOutput';

export type ShaderValueType = 'float' | 'vec2' | 'vec3';

export interface ShaderPortDef {
  id: string;
  label: string;
  type: ShaderValueType;
}

export interface ShaderDiagnostic {
  nodeId?: string;
  nodeTitle?: string;
  line?: number;
  message: string;
  severity: 'error' | 'warning';
}

export interface ShaderGraphNode {
  id: string;
  kind: ShaderNodeKind;
  title: string;
  x: number;
  y: number;
  params: {
    color?: Vec3;
    value?: number;
    power?: number;
    scale?: number;
    speed?: number;
    blend?: number;
    edge0?: number;
    edge1?: number;
    inMin?: number;
    inMax?: number;
    outMin?: number;
    outMax?: number;
    tilingX?: number;
    tilingY?: number;
    panX?: number;
    panY?: number;
    texturePath?: string;
    customCode?: string;
    subGraphId?: string;
    minVal?: number;
    maxVal?: number;
    voronoiMetric?: 'euclidean' | 'manhattan' | 'chebychev';
    octaves?: number;
    pomDepth?: number;
    sssTint?: Vec3;
    sssTranslucency?: number;
    displacementAmp?: number;
    rampColorA?: Vec3;
    rampColorB?: Vec3;
    iridescenceStrength?: number;
  };
}

export interface ShaderGraphEdge {
  id: string;
  fromNodeId: string;
  fromPort: string;
  toNodeId: string;
  toPort: string;
}

export interface ShaderGraphDocument {
  name: string;
  domain?: ShaderGraphDomain;
  subGraphs?: Record<string, ShaderGraphDocument>;
  nodes: ShaderGraphNode[];
  edges: ShaderGraphEdge[];
}

export interface CompiledShaderResult {
  valid: boolean;
  domain: ShaderGraphDomain;
  errors: string[];
  diagnostics: ShaderDiagnostic[];
  glslFragment: string;
  wgslFragment: string;
  tslCode: string;
  postProcessGlsl: string;
  surfaceBodyGlsl: string;
  vertexDisplacementGlsl: string;
  subsurfaceGlsl: string;
  usesTime: boolean;
  usesVertexDisplacement: boolean;
  hasAlphaClip: boolean;
  hasNormalOverride: boolean;
  alphaClipThreshold?: number;
  semanticHash: string;
  texturePaths?: string[];
  pbrPreview: {
    albedoColor: Vec4;
    metallic: number;
    roughness: number;
    clearcoat: number;
    emissiveColor: Vec3;
    emissiveStrength: number;
  };
}

export type ShaderGraphPresetId =
  | 'StandardRim'
  | 'PulseCore'
  | 'HoloNoise'
  | 'AnodizedDual'
  | 'PlasmaCore'
  | 'IridescentGlass'
  | 'SubsurfaceJade'
  | 'TriplanarCliff'
  | 'OceanWaveDisplacement'
  | 'VoronoiMagma'
  | 'SciFiScanlinesPost';

export function getNodePorts(kind: ShaderNodeKind): {
  inputs: ShaderPortDef[];
  outputs: ShaderPortDef[];
} {
  switch (kind) {
    case 'Color':
      return { inputs: [], outputs: [{ id: 'rgb', label: 'RGB', type: 'vec3' }] };
    case 'Float':
      return { inputs: [], outputs: [{ id: 'val', label: 'Value', type: 'float' }] };
    case 'Time':
      return { inputs: [], outputs: [{ id: 'sin', label: 'Sin(t)', type: 'float' }] };
    case 'UV':
      return { inputs: [], outputs: [{ id: 'uv', label: 'UV', type: 'vec2' }] };
    case 'UVTransform':
      return {
        inputs: [{ id: 'uv', label: 'UV', type: 'vec2' }],
        outputs: [{ id: 'uv', label: 'Transformed UV', type: 'vec2' }],
      };
    case 'ParallaxOcclusion':
      return {
        inputs: [
          { id: 'uv', label: 'UV', type: 'vec2' },
          { id: 'height', label: 'Height', type: 'float' },
        ],
        outputs: [{ id: 'uv', label: 'POM UV', type: 'vec2' }],
      };
    case 'Texture2D':
      return {
        inputs: [{ id: 'uv', label: 'UV', type: 'vec2' }],
        outputs: [
          { id: 'rgb', label: 'RGB', type: 'vec3' },
          { id: 'alpha', label: 'Alpha', type: 'float' },
        ],
      };
    case 'TriplanarMapping':
      return {
        inputs: [{ id: 'scale', label: 'Scale', type: 'float' }],
        outputs: [
          { id: 'rgb', label: 'Projected RGB', type: 'vec3' },
          { id: 'mask', label: 'Slope Mask', type: 'float' },
        ],
      };
    case 'NormalMap':
      return {
        inputs: [
          { id: 'uv', label: 'UV', type: 'vec2' },
          { id: 'strength', label: 'Strength', type: 'float' },
        ],
        outputs: [{ id: 'normal', label: 'Normal', type: 'vec3' }],
      };
    case 'NormalBlend':
      return {
        inputs: [
          { id: 'a', label: 'Normal A', type: 'vec3' },
          { id: 'b', label: 'Normal B', type: 'vec3' },
          { id: 't', label: 'Blend', type: 'float' },
        ],
        outputs: [{ id: 'normal', label: 'Blended', type: 'vec3' }],
      };
    case 'MetallicRoughness':
      return {
        inputs: [
          { id: 'metallic', label: 'Metal', type: 'float' },
          { id: 'roughness', label: 'Rough', type: 'float' },
        ],
        outputs: [
          { id: 'metOut', label: 'Metal Out', type: 'float' },
          { id: 'rghOut', label: 'Rough Out', type: 'float' },
        ],
      };
    case 'Fresnel':
      return {
        inputs: [{ id: 'power', label: 'Power', type: 'float' }],
        outputs: [{ id: 'out', label: 'Rim', type: 'float' }],
      };
    case 'Iridescence':
      return {
        inputs: [{ id: 'strength', label: 'Strength', type: 'float' }],
        outputs: [{ id: 'rgb', label: 'ThinFilm RGB', type: 'vec3' }],
      };
    case 'Subsurface':
      return {
        inputs: [
          { id: 'base', label: 'Core Color', type: 'vec3' },
          { id: 'thickness', label: 'Thickness', type: 'float' },
        ],
        outputs: [{ id: 'rgb', label: 'SSS Scatter', type: 'vec3' }],
      };
    case 'VertexDisplacement':
      return {
        inputs: [
          { id: 'amp', label: 'Amplitude', type: 'float' },
          { id: 'speed', label: 'Speed', type: 'float' },
        ],
        outputs: [{ id: 'offset', label: 'Vert Offset', type: 'vec3' }],
      };
    case 'ColorRamp':
      return {
        inputs: [{ id: 't', label: 'Factor', type: 'float' }],
        outputs: [{ id: 'rgb', label: 'Ramp RGB', type: 'vec3' }],
      };
    case 'Noise':
    case 'SimplexNoise':
    case 'VoronoiNoise':
    case 'WorleyFBM':
      return {
        inputs: [{ id: 'uv', label: 'UV', type: 'vec2' }],
        outputs: [{ id: 'val', label: 'Pattern', type: 'float' }],
      };
    case 'Step':
    case 'Smoothstep':
      return {
        inputs: [
          { id: 'edge', label: 'Edge', type: 'float' },
          { id: 'x', label: 'Input', type: 'float' },
        ],
        outputs: [{ id: 'out', label: 'Mask', type: 'float' }],
      };
    case 'Remap':
      return {
        inputs: [{ id: 'in', label: 'Value', type: 'float' }],
        outputs: [{ id: 'out', label: 'Remapped', type: 'float' }],
      };
    case 'MathAdd':
    case 'MathMul':
    case 'Power':
      return {
        inputs: [
          { id: 'a', label: 'A', type: 'float' },
          { id: 'b', label: 'B', type: 'float' },
        ],
        outputs: [{ id: 'out', label: 'Out', type: 'float' }],
      };
    case 'Dot':
    case 'Cross':
      return {
        inputs: [
          { id: 'a', label: 'Vec A', type: 'vec3' },
          { id: 'b', label: 'Vec B', type: 'vec3' },
        ],
        outputs:
          kind === 'Dot'
            ? [{ id: 'out', label: 'Dot', type: 'float' }]
            : [{ id: 'rgb', label: 'Cross', type: 'vec3' }],
      };
    case 'Clamp':
    case 'Abs':
    case 'OneMinus':
    case 'CosWave':
      return {
        inputs: [{ id: 'in', label: 'In', type: 'float' }],
        outputs: [{ id: 'out', label: 'Out', type: 'float' }],
      };
    case 'Lerp':
      return {
        inputs: [
          { id: 'a', label: 'A', type: 'float' },
          { id: 'b', label: 'B', type: 'float' },
          { id: 't', label: 'T', type: 'float' },
        ],
        outputs: [{ id: 'out', label: 'Lerp', type: 'float' }],
      };
    case 'CustomFunction':
      return {
        inputs: [
          { id: 'a', label: 'In A', type: 'float' },
          { id: 'b', label: 'In B', type: 'float' },
          { id: 'uv', label: 'UV', type: 'vec2' },
        ],
        outputs: [
          { id: 'out', label: 'Scalar', type: 'float' },
          { id: 'rgb', label: 'Vec3', type: 'vec3' },
        ],
      };
    case 'Mix':
      return {
        inputs: [
          { id: 'a', label: 'Color A', type: 'vec3' },
          { id: 'b', label: 'Color B', type: 'vec3' },
          { id: 't', label: 'Factor', type: 'float' },
        ],
        outputs: [{ id: 'rgb', label: 'Mix', type: 'vec3' }],
      };
    case 'SubGraph':
      return {
        inputs: [
          { id: 'a', label: 'In Color', type: 'vec3' },
          { id: 't', label: 'In Factor', type: 'float' },
        ],
        outputs: [
          { id: 'rgb', label: 'RGB Out', type: 'vec3' },
          { id: 'val', label: 'Mask Out', type: 'float' },
        ],
      };
    case 'SurfaceOutput':
      return {
        inputs: [
          { id: 'albedo', label: 'Base Color', type: 'vec3' },
          { id: 'metallic', label: 'Metallic', type: 'float' },
          { id: 'roughness', label: 'Roughness', type: 'float' },
          { id: 'normal', label: 'Normal', type: 'vec3' },
          { id: 'emissive', label: 'Emissive', type: 'vec3' },
          { id: 'emissiveStrength', label: 'Glow Strength', type: 'float' },
          { id: 'alphaClip', label: 'Alpha Mask', type: 'float' },
          { id: 'subsurface', label: 'Subsurface', type: 'vec3' },
          { id: 'vertexOffset', label: 'Vertex Offset', type: 'vec3' },
        ],
        outputs: [],
      };
    case 'PostProcessOutput':
      return {
        inputs: [
          { id: 'color', label: 'Tint Grade', type: 'vec3' },
          { id: 'vignette', label: 'Vignette', type: 'float' },
          { id: 'chromatic', label: 'Chromatic', type: 'float' },
          { id: 'distortion', label: 'Scanlines', type: 'float' },
        ],
        outputs: [],
      };
  }
}

export function createDefaultShaderGraph(name = 'StandardRimShader'): ShaderGraphDocument {
  return {
    name,
    nodes: [
      {
        id: 'n_base',
        kind: 'Color',
        title: 'Base Albedo',
        x: 40,
        y: 36,
        params: { color: [0.82, 0.84, 0.88] },
      },
      {
        id: 'n_accent',
        kind: 'Color',
        title: 'Rim Tint',
        x: 40,
        y: 164,
        params: { color: [0.94, 0.42, 0.21] },
      },
      {
        id: 'n_fresnel',
        kind: 'Fresnel',
        title: 'Fresnel Rim',
        x: 245,
        y: 170,
        params: { power: 3.2 },
      },
      {
        id: 'n_mix',
        kind: 'Mix',
        title: 'Mix Color',
        x: 450,
        y: 70,
        params: { blend: 0.35 },
      },
      {
        id: 'n_rough',
        kind: 'Float',
        title: 'Roughness',
        x: 450,
        y: 230,
        params: { value: 0.34 },
      },
      {
        id: 'n_out',
        kind: 'SurfaceOutput',
        title: 'PBR Output',
        x: 690,
        y: 90,
        params: { value: 0.15 },
      },
    ],
    edges: [
      { id: 'e1', fromNodeId: 'n_base', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'a' },
      { id: 'e2', fromNodeId: 'n_accent', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'b' },
      { id: 'e3', fromNodeId: 'n_fresnel', fromPort: 'out', toNodeId: 'n_mix', toPort: 't' },
      { id: 'e4', fromNodeId: 'n_mix', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'albedo' },
      { id: 'e5', fromNodeId: 'n_rough', fromPort: 'val', toNodeId: 'n_out', toPort: 'roughness' },
      { id: 'e6', fromNodeId: 'n_accent', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'emissive' },
    ],
  };
}

export function createPresetShaderGraph(preset: ShaderGraphPresetId): ShaderGraphDocument {
  if (preset === 'PulseCore') {
    return {
      name: 'PulseCoreShader',
      nodes: [
        { id: 'n_base', kind: 'Color', title: 'Slate Body', x: 35, y: 30, params: { color: [0.18, 0.22, 0.29] } },
        { id: 'n_glow', kind: 'Color', title: 'Core Pulse', x: 35, y: 150, params: { color: [0.12, 0.72, 0.88] } },
        { id: 'n_time', kind: 'Time', title: 'Pulse Clock', x: 230, y: 185, params: { speed: 2.2 } },
        { id: 'n_mix', kind: 'Mix', title: 'Animated Mix', x: 430, y: 55, params: { blend: 0.45 } },
        { id: 'n_rough', kind: 'Float', title: 'Satin Rough', x: 430, y: 210, params: { value: 0.36 } },
        { id: 'n_out', kind: 'SurfaceOutput', title: 'PBR Output', x: 670, y: 80, params: { value: 0.55 } },
      ],
      edges: [
        { id: 'e1', fromNodeId: 'n_base', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'a' },
        { id: 'e2', fromNodeId: 'n_glow', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'b' },
        { id: 'e3', fromNodeId: 'n_time', fromPort: 'sin', toNodeId: 'n_mix', toPort: 't' },
        { id: 'e4', fromNodeId: 'n_mix', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'albedo' },
        { id: 'e5', fromNodeId: 'n_rough', fromPort: 'val', toNodeId: 'n_out', toPort: 'roughness' },
        { id: 'e6', fromNodeId: 'n_glow', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'emissive' },
        { id: 'e7', fromNodeId: 'n_time', fromPort: 'sin', toNodeId: 'n_out', toPort: 'emissiveStrength' },
      ],
    };
  }
  if (preset === 'HoloNoise') {
    return {
      name: 'HoloNoiseShader',
      nodes: [
        { id: 'n_a', kind: 'Color', title: 'Deep Indigo', x: 35, y: 30, params: { color: [0.16, 0.2, 0.34] } },
        { id: 'n_b', kind: 'Color', title: 'Cyan Edge', x: 35, y: 150, params: { color: [0.24, 0.78, 0.76] } },
        { id: 'n_noise', kind: 'Noise', title: 'Surface Grain', x: 230, y: 185, params: { scale: 9.0 } },
        { id: 'n_mix', kind: 'Mix', title: 'Pattern Mix', x: 430, y: 60, params: { blend: 0.5 } },
        { id: 'n_fres', kind: 'Fresnel', title: 'Rim Glow', x: 430, y: 210, params: { power: 2.8 } },
        { id: 'n_out', kind: 'SurfaceOutput', title: 'PBR Output', x: 675, y: 80, params: { value: 0.35 } },
      ],
      edges: [
        { id: 'e1', fromNodeId: 'n_a', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'a' },
        { id: 'e2', fromNodeId: 'n_b', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'b' },
        { id: 'e3', fromNodeId: 'n_noise', fromPort: 'val', toNodeId: 'n_mix', toPort: 't' },
        { id: 'e4', fromNodeId: 'n_mix', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'albedo' },
        { id: 'e5', fromNodeId: 'n_b', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'emissive' },
        { id: 'e6', fromNodeId: 'n_fres', fromPort: 'out', toNodeId: 'n_out', toPort: 'emissiveStrength' },
      ],
    };
  }
  if (preset === 'AnodizedDual') {
    return {
      name: 'AnodizedDualTone',
      nodes: [
        { id: 'n_a', kind: 'Color', title: 'Bronze Alloy', x: 35, y: 30, params: { color: [0.48, 0.36, 0.28] } },
        { id: 'n_b', kind: 'Color', title: 'Cobalt Edge', x: 35, y: 150, params: { color: [0.28, 0.48, 0.72] } },
        { id: 'n_fres', kind: 'Fresnel', title: 'Edge Shift', x: 235, y: 170, params: { power: 2.4 } },
        { id: 'n_mix', kind: 'Mix', title: 'Angle Blend', x: 435, y: 55, params: { blend: 0.45 } },
        { id: 'n_met', kind: 'Float', title: 'Metalness', x: 235, y: 265, params: { value: 0.85 } },
        { id: 'n_rough', kind: 'Float', title: 'Satin Finish', x: 435, y: 225, params: { value: 0.32 } },
        { id: 'n_out', kind: 'SurfaceOutput', title: 'PBR Output', x: 675, y: 80, params: { value: 0.0 } },
      ],
      edges: [
        { id: 'e1', fromNodeId: 'n_a', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'a' },
        { id: 'e2', fromNodeId: 'n_b', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'b' },
        { id: 'e3', fromNodeId: 'n_fres', fromPort: 'out', toNodeId: 'n_mix', toPort: 't' },
        { id: 'e4', fromNodeId: 'n_mix', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'albedo' },
        { id: 'e5', fromNodeId: 'n_met', fromPort: 'val', toNodeId: 'n_out', toPort: 'metallic' },
        { id: 'e6', fromNodeId: 'n_rough', fromPort: 'val', toNodeId: 'n_out', toPort: 'roughness' },
      ],
    };
  }
  if (preset === 'PlasmaCore') {
    return {
      name: 'PlasmaCoreShader',
      nodes: [
        { id: 'n_a', kind: 'Color', title: 'Void Core', x: 30, y: 28, params: { color: [0.08, 0.1, 0.16] } },
        { id: 'n_b', kind: 'Color', title: 'Plasma Arc', x: 30, y: 148, params: { color: [0.96, 0.42, 0.16] } },
        { id: 'n_uv', kind: 'UVTransform', title: 'Scroll UV', x: 180, y: 220, params: { tilingX: 2, tilingY: 2, panX: 0.25, panY: 0.18 } },
        { id: 'n_noise', kind: 'SimplexNoise', title: 'Simplex Arc', x: 350, y: 205, params: { scale: 6.5 } },
        { id: 'n_pow', kind: 'Power', title: 'Sharpen', x: 520, y: 205, params: { value: 2.2 } },
        { id: 'n_mix', kind: 'Mix', title: 'Core Mix', x: 520, y: 60, params: { blend: 0.5 } },
        { id: 'n_out', kind: 'SurfaceOutput', title: 'PBR Output', x: 740, y: 80, params: { value: 1.65 } },
      ],
      edges: [
        { id: 'e1', fromNodeId: 'n_uv', fromPort: 'uv', toNodeId: 'n_noise', toPort: 'uv' },
        { id: 'e2', fromNodeId: 'n_noise', fromPort: 'val', toNodeId: 'n_pow', toPort: 'a' },
        { id: 'e3', fromNodeId: 'n_a', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'a' },
        { id: 'e4', fromNodeId: 'n_b', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'b' },
        { id: 'e5', fromNodeId: 'n_pow', fromPort: 'out', toNodeId: 'n_mix', toPort: 't' },
        { id: 'e6', fromNodeId: 'n_mix', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'albedo' },
        { id: 'e7', fromNodeId: 'n_b', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'emissive' },
        { id: 'e8', fromNodeId: 'n_pow', fromPort: 'out', toNodeId: 'n_out', toPort: 'emissiveStrength' },
      ],
    };
  }
  if (preset === 'IridescentGlass') {
    return {
      name: 'IridescentGlassShader',
      nodes: [
        { id: 'n_a', kind: 'Color', title: 'Crystal Base', x: 30, y: 30, params: { color: [0.16, 0.34, 0.52] } },
        { id: 'n_irid', kind: 'Iridescence', title: 'Thin Film', x: 220, y: 120, params: { iridescenceStrength: 0.9 } },
        { id: 'n_fres', kind: 'Fresnel', title: 'Fresnel Shift', x: 220, y: 215, params: { power: 2.1 } },
        { id: 'n_mix', kind: 'Mix', title: 'Iridescent Mix', x: 430, y: 65, params: { blend: 0.55 } },
        { id: 'n_pbr', kind: 'MetallicRoughness', title: 'Gloss Optics', x: 430, y: 215, params: { value: 0.14, blend: 0.12 } },
        { id: 'n_out', kind: 'SurfaceOutput', title: 'PBR Output', x: 690, y: 80, params: { value: 0.45 } },
      ],
      edges: [
        { id: 'e1', fromNodeId: 'n_a', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'a' },
        { id: 'e2', fromNodeId: 'n_irid', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'b' },
        { id: 'e3', fromNodeId: 'n_fres', fromPort: 'out', toNodeId: 'n_mix', toPort: 't' },
        { id: 'e4', fromNodeId: 'n_mix', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'albedo' },
        { id: 'e5', fromNodeId: 'n_pbr', fromPort: 'metOut', toNodeId: 'n_out', toPort: 'metallic' },
        { id: 'e6', fromNodeId: 'n_pbr', fromPort: 'rghOut', toNodeId: 'n_out', toPort: 'roughness' },
        { id: 'e7', fromNodeId: 'n_irid', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'emissive' },
      ],
    };
  }
  if (preset === 'SubsurfaceJade') {
    return {
      name: 'SubsurfaceJadeShader',
      nodes: [
        { id: 'n_jade', kind: 'Color', title: 'Imperial Jade', x: 24, y: 30, params: { color: [0.14, 0.56, 0.44] } },
        { id: 'n_sss', kind: 'Subsurface', title: 'Jade Scatter', x: 230, y: 120, params: { sssTint: [0.35, 0.92, 0.65], sssTranslucency: 0.72 } },
        { id: 'n_vor', kind: 'VoronoiNoise', title: 'Mineral Veins', x: 24, y: 180, params: { scale: 5.5, voronoiMetric: 'manhattan' } },
        { id: 'n_rough', kind: 'Float', title: 'Wax Polish', x: 440, y: 225, params: { value: 0.22 } },
        { id: 'n_out', kind: 'SurfaceOutput', title: 'PBR Output', x: 690, y: 80, params: { value: 0.35 } },
      ],
      edges: [
        { id: 'e1', fromNodeId: 'n_jade', fromPort: 'rgb', toNodeId: 'n_sss', toPort: 'base' },
        { id: 'e2', fromNodeId: 'n_vor', fromPort: 'val', toNodeId: 'n_sss', toPort: 'thickness' },
        { id: 'e3', fromNodeId: 'n_jade', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'albedo' },
        { id: 'e4', fromNodeId: 'n_sss', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'subsurface' },
        { id: 'e5', fromNodeId: 'n_rough', fromPort: 'val', toNodeId: 'n_out', toPort: 'roughness' },
      ],
    };
  }
  if (preset === 'TriplanarCliff') {
    return {
      name: 'TriplanarCliffShader',
      nodes: [
        { id: 'n_tri', kind: 'TriplanarMapping', title: 'World Triplanar', x: 28, y: 40, params: { scale: 2.4, color: [0.46, 0.48, 0.52] } },
        { id: 'n_moss', kind: 'Color', title: 'Alpine Moss', x: 28, y: 175, params: { color: [0.22, 0.45, 0.26] } },
        { id: 'n_mix', kind: 'Mix', title: 'Slope Blend', x: 300, y: 75, params: { blend: 0.5 } },
        { id: 'n_fbm', kind: 'WorleyFBM', title: 'Stone Rough FBM', x: 300, y: 215, params: { scale: 4.5, octaves: 3 } },
        { id: 'n_out', kind: 'SurfaceOutput', title: 'PBR Output', x: 680, y: 85, params: { value: 0.0 } },
      ],
      edges: [
        { id: 'e1', fromNodeId: 'n_tri', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'a' },
        { id: 'e2', fromNodeId: 'n_moss', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'b' },
        { id: 'e3', fromNodeId: 'n_tri', fromPort: 'mask', toNodeId: 'n_mix', toPort: 't' },
        { id: 'e4', fromNodeId: 'n_mix', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'albedo' },
        { id: 'e5', fromNodeId: 'n_fbm', fromPort: 'val', toNodeId: 'n_out', toPort: 'roughness' },
      ],
    };
  }
  if (preset === 'OceanWaveDisplacement') {
    return {
      name: 'OceanWaveDisplacementShader',
      nodes: [
        { id: 'n_deep', kind: 'Color', title: 'Deep Trench', x: 24, y: 30, params: { color: [0.05, 0.22, 0.42] } },
        { id: 'n_crest', kind: 'Color', title: 'Seafoam Crest', x: 24, y: 150, params: { color: [0.32, 0.82, 0.88] } },
        { id: 'n_fres', kind: 'Fresnel', title: 'Wave Grazing', x: 225, y: 165, params: { power: 2.6 } },
        { id: 'n_mix', kind: 'Mix', title: 'Water Blend', x: 430, y: 55, params: { blend: 0.45 } },
        { id: 'n_disp', kind: 'VertexDisplacement', title: 'Wave Crest Disp', x: 430, y: 210, params: { displacementAmp: 0.16, speed: 2.4 } },
        { id: 'n_rough', kind: 'Float', title: 'Water Gloss', x: 225, y: 270, params: { value: 0.12 } },
        { id: 'n_out', kind: 'SurfaceOutput', title: 'PBR Output', x: 690, y: 85, params: { value: 0.2 } },
      ],
      edges: [
        { id: 'e1', fromNodeId: 'n_deep', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'a' },
        { id: 'e2', fromNodeId: 'n_crest', fromPort: 'rgb', toNodeId: 'n_mix', toPort: 'b' },
        { id: 'e3', fromNodeId: 'n_fres', fromPort: 'out', toNodeId: 'n_mix', toPort: 't' },
        { id: 'e4', fromNodeId: 'n_mix', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'albedo' },
        { id: 'e5', fromNodeId: 'n_rough', fromPort: 'val', toNodeId: 'n_out', toPort: 'roughness' },
        { id: 'e6', fromNodeId: 'n_disp', fromPort: 'offset', toNodeId: 'n_out', toPort: 'vertexOffset' },
      ],
    };
  }
  if (preset === 'VoronoiMagma') {
    return {
      name: 'VoronoiMagmaShader',
      nodes: [
        { id: 'n_uv', kind: 'UVTransform', title: 'Scroll Crust', x: 24, y: 120, params: { tilingX: 2.5, tilingY: 2.5, panX: 0.08, panY: 0.04 } },
        { id: 'n_vor', kind: 'VoronoiNoise', title: 'Lava Cells', x: 210, y: 120, params: { scale: 4.5, voronoiMetric: 'euclidean' } },
        { id: 'n_ramp', kind: 'ColorRamp', title: 'Magma Ramp', x: 410, y: 55, params: { rampColorA: [0.08, 0.05, 0.06], rampColorB: [1.0, 0.42, 0.08] } },
        { id: 'n_disp', kind: 'VertexDisplacement', title: 'Thermal Pulse', x: 410, y: 205, params: { displacementAmp: 0.06, speed: 1.6 } },
        { id: 'n_out', kind: 'SurfaceOutput', title: 'PBR Output', x: 690, y: 80, params: { value: 1.8 } },
      ],
      edges: [
        { id: 'e1', fromNodeId: 'n_uv', fromPort: 'uv', toNodeId: 'n_vor', toPort: 'uv' },
        { id: 'e2', fromNodeId: 'n_vor', fromPort: 'val', toNodeId: 'n_ramp', toPort: 't' },
        { id: 'e3', fromNodeId: 'n_ramp', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'albedo' },
        { id: 'e4', fromNodeId: 'n_ramp', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'emissive' },
        { id: 'e5', fromNodeId: 'n_vor', fromPort: 'val', toNodeId: 'n_out', toPort: 'emissiveStrength' },
        { id: 'e6', fromNodeId: 'n_disp', fromPort: 'offset', toNodeId: 'n_out', toPort: 'vertexOffset' },
      ],
    };
  }
  if (preset === 'SciFiScanlinesPost') {
    return {
      name: 'SciFiScanlinesPost',
      domain: 'PostProcess',
      nodes: [
        { id: 'n_tint', kind: 'Color', title: 'Holo Grade', x: 40, y: 40, params: { color: [0.84, 0.96, 1.0] } },
        { id: 'n_uv', kind: 'UVTransform', title: 'Scan UV', x: 40, y: 165, params: { tilingX: 1, tilingY: 18, panX: 0, panY: 0.4 } },
        { id: 'n_noise', kind: 'SimplexNoise', title: 'Signal Grain', x: 245, y: 165, params: { scale: 12.0 } },
        { id: 'n_vig', kind: 'Float', title: 'Vignette', x: 245, y: 55, params: { value: 0.32 } },
        { id: 'n_ca', kind: 'Float', title: 'Chromatic', x: 440, y: 165, params: { value: 0.22 } },
        { id: 'n_out', kind: 'PostProcessOutput', title: 'Post Output', x: 670, y: 80, params: { value: 0.15 } },
      ],
      edges: [
        { id: 'e1', fromNodeId: 'n_uv', fromPort: 'uv', toNodeId: 'n_noise', toPort: 'uv' },
        { id: 'e2', fromNodeId: 'n_tint', fromPort: 'rgb', toNodeId: 'n_out', toPort: 'color' },
        { id: 'e3', fromNodeId: 'n_vig', fromPort: 'val', toNodeId: 'n_out', toPort: 'vignette' },
        { id: 'e4', fromNodeId: 'n_ca', fromPort: 'val', toNodeId: 'n_out', toPort: 'chromatic' },
        { id: 'e5', fromNodeId: 'n_noise', fromPort: 'val', toNodeId: 'n_out', toPort: 'distortion' },
      ],
    };
  }
  return createDefaultShaderGraph('StandardRimShader');
}

export function createDefaultSubGraphDocument(name = 'RimGlowSubGraph'): ShaderGraphDocument {
  return {
    name,
    domain: 'Surface',
    nodes: [
      { id: 'sg_base', kind: 'Color', title: 'Core Tint', x: 40, y: 40, params: { color: [0.22, 0.72, 0.98] } },
      { id: 'sg_fres', kind: 'Fresnel', title: 'Rim Curve', x: 220, y: 140, params: { power: 2.8 } },
      { id: 'sg_out', kind: 'SurfaceOutput', title: 'SubGraph Output', x: 460, y: 70, params: { value: 0.85 } },
    ],
    edges: [
      { id: 'sge1', fromNodeId: 'sg_base', fromPort: 'rgb', toNodeId: 'sg_out', toPort: 'albedo' },
      { id: 'sge2', fromNodeId: 'sg_base', fromPort: 'rgb', toNodeId: 'sg_out', toPort: 'emissive' },
      { id: 'sge3', fromNodeId: 'sg_fres', fromPort: 'out', toNodeId: 'sg_out', toPort: 'emissiveStrength' },
    ],
  };
}

export function detectShaderGraphCycle(doc: ShaderGraphDocument): string | null {
  const adj = new Map<string, string[]>();
  for (const n of doc.nodes) adj.set(n.id, []);
  for (const e of doc.edges) {
    if (e.fromNodeId === e.toNodeId) return `Self-loop detected on node ${e.fromNodeId}`;
    const list = adj.get(e.fromNodeId);
    if (list) list.push(e.toNodeId);
  }
  const state = new Map<string, number>();
  const dfs = (id: string): boolean => {
    state.set(id, 1);
    for (const next of adj.get(id) ?? []) {
      const s = state.get(next) ?? 0;
      if (s === 1) return true;
      if (s === 0 && dfs(next)) return true;
    }
    state.set(id, 2);
    return false;
  };
  for (const n of doc.nodes) {
    if ((state.get(n.id) ?? 0) === 0 && dfs(n.id)) {
      return `Circular dependency detected starting at "${n.title}"`;
    }
  }
  return null;
}

function validateCustomCodeExpression(
  node: ShaderGraphNode,
): { expr: string; error?: string } {
  const raw = (node.params.customCode ?? 'sin(a * 6.2831 + uTime) * 0.5 + 0.5').trim();
  if (!raw) {
    return { expr: '0.5', error: `CustomFunction "${node.title}" is empty.` };
  }
  if (/[;{}]/.test(raw)) {
    return {
      expr: '0.5',
      error: `CustomFunction "${node.title}" must be a pure single expression without ';', '{', or '}'.`,
    };
  }
  let depth = 0;
  for (const ch of raw) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (depth < 0) {
      return { expr: '0.5', error: `CustomFunction "${node.title}" has unmatched ')'.` };
    }
  }
  if (depth !== 0) {
    return { expr: '0.5', error: `CustomFunction "${node.title}" has unclosed '('.` };
  }
  if (/\b(while|for|discard|return|uniform|void)\b/.test(raw)) {
    return {
      expr: '0.5',
      error: `CustomFunction "${node.title}" contains unsupported statement keyword.`,
    };
  }
  return { expr: sanitizeCustomGlslExpr(raw) };
}

export function compileShaderGraph(
  doc: ShaderGraphDocument,
  options?: { subGraphStack?: string[] },
): CompiledShaderResult {
  const errors: string[] = [];
  const diagnostics: ShaderDiagnostic[] = [];
  const pushDiagnostic = (
    message: string,
    node?: ShaderGraphNode,
    severity: 'error' | 'warning' = 'error',
  ) => {
    if (severity === 'error') errors.push(message);
    diagnostics.push({
      nodeId: node?.id,
      nodeTitle: node?.title,
      message,
      severity,
    });
  };

  const domain: ShaderGraphDomain =
    doc.domain ?? (doc.nodes.some((n) => n.kind === 'PostProcessOutput') ? 'PostProcess' : 'Surface');
  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const surfaceOutNode = doc.nodes.find((n) => n.kind === 'SurfaceOutput');
  const postOutNode = doc.nodes.find((n) => n.kind === 'PostProcessOutput');
  if (domain === 'PostProcess') {
    if (!postOutNode) {
      pushDiagnostic('Missing PostProcessOutput node in PostProcess shader graph.');
    }
  } else if (!surfaceOutNode) {
    pushDiagnostic('Missing SurfaceOutput node in Surface shader graph.');
  }
  const cycleErr = detectShaderGraphCycle(doc);
  if (cycleErr) pushDiagnostic(cycleErr);

  for (const n of doc.nodes) {
    if (n.kind === 'CustomFunction') {
      const check = validateCustomCodeExpression(n);
      if (check.error) pushDiagnostic(check.error, n, 'error');
    }
  }

  for (const e of doc.edges) {
    const src = nodeMap.get(e.fromNodeId);
    const dst = nodeMap.get(e.toNodeId);
    if (!src || !dst) {
      pushDiagnostic(`Broken edge "${e.id}" references missing node.`, src ?? dst);
      continue;
    }
    const outPort = getNodePorts(src.kind).outputs.find((p) => p.id === e.fromPort);
    const inPort = getNodePorts(dst.kind).inputs.find((p) => p.id === e.toPort);
    if (!outPort || !inPort) {
      pushDiagnostic(`Invalid port connection between "${src.title}" and "${dst.title}".`, dst);
    }
  }

  const subGraphStack = options?.subGraphStack ?? [];
  const compiledSubGraphs = new Map<string, CompiledShaderResult>();
  const resolveSubGraph = (node: ShaderGraphNode): CompiledShaderResult | null => {
    const sgId = node.params.subGraphId?.trim();
    if (!sgId) {
      pushDiagnostic(`SubGraph node "${node.title}" has no subGraphId assigned.`, node, 'error');
      return null;
    }
    if (subGraphStack.includes(sgId)) {
      pushDiagnostic(`Recursive SubGraph cycle detected referencing "${sgId}".`, node, 'error');
      return null;
    }
    const cached = compiledSubGraphs.get(sgId);
    if (cached) return cached;
    const subDoc = doc.subGraphs?.[sgId];
    if (!subDoc) {
      pushDiagnostic(`SubGraph "${sgId}" not found in graph library.`, node, 'error');
      return null;
    }
    const compiledSub = compileShaderGraph(
      { ...subDoc, subGraphs: { ...(doc.subGraphs ?? {}), ...(subDoc.subGraphs ?? {}) } },
      { subGraphStack: [...subGraphStack, sgId] },
    );
    if (!compiledSub.valid) {
      for (const err of compiledSub.errors) {
        pushDiagnostic(`SubGraph "${sgId}": ${err}`, node, 'error');
      }
    }
    compiledSubGraphs.set(sgId, compiledSub);
    return compiledSub;
  };

  const findEdge = (toNodeId: string, toPort: string) =>
    doc.edges.find((e) => e.toNodeId === toNodeId && e.toPort === toPort);

  const visited = new Set<string>();

  const evalVec2 = (nodeId: string, port: string): string => {
    const key = `v2:${nodeId}:${port}`;
    if (visited.has(key)) return 'vUv';
    visited.add(key);
    const n = nodeMap.get(nodeId);
    if (!n) {
      visited.delete(key);
      return 'vUv';
    }
    let expr = 'vUv';
    if (n.kind === 'UV') {
      expr = 'vUv';
    } else if (n.kind === 'UVTransform') {
      const eUv = findEdge(n.id, 'uv');
      const baseUv = eUv ? evalVec2(eUv.fromNodeId, eUv.fromPort) : 'vUv';
      const tx = f32(n.params.tilingX ?? 1.0);
      const ty = f32(n.params.tilingY ?? 1.0);
      const px = f32(n.params.panX ?? 0.0);
      const py = f32(n.params.panY ?? 0.0);
      expr = `(${baseUv} * vec2(${tx}, ${ty}) + vec2(${px}, ${py}) * uTime)`;
    } else if (n.kind === 'ParallaxOcclusion') {
      const eUv = findEdge(n.id, 'uv');
      const eH = findEdge(n.id, 'height');
      const baseUv = eUv ? evalVec2(eUv.fromNodeId, eUv.fromPort) : 'vUv';
      const h = eH ? evalScalar(eH.fromNodeId, eH.fromPort).glsl : f32(n.params.value ?? 0.5);
      const depth = f32(n.params.pomDepth ?? 0.06);
      expr = `orvexParallaxUV(${baseUv}, orvexWorldToTangentView(normalize(vNormalW), normalize(vViewDirW)), ${depth}, ${h})`;
    }
    visited.delete(key);
    return expr;
  };

  const evalScalar = (nodeId: string, port: string): { glsl: string; val: number } => {
    const key = `${nodeId}:${port}`;
    if (visited.has(key)) return { glsl: '0.5', val: 0.5 };
    visited.add(key);
    const n = nodeMap.get(nodeId);
    if (!n) {
      visited.delete(key);
      return { glsl: '0.5', val: 0.5 };
    }
    let res: { glsl: string; val: number };
    switch (n.kind) {
      case 'Float': {
        const v = clamp01OrNum(n.params.value, 0.5);
        res = { glsl: f32(v), val: v };
        break;
      }
      case 'Time': {
        const spd = n.params.speed ?? 1.0;
        const v = 0.5 + 0.5 * Math.sin(0.8 * spd);
        res = { glsl: `(0.5 + 0.5 * sin(uTime * ${f32(spd)}))`, val: v };
        break;
      }
      case 'Fresnel': {
        const pEdge = findEdge(n.id, 'power');
        const pw = pEdge ? evalScalar(pEdge.fromNodeId, pEdge.fromPort) : { glsl: f32(n.params.power ?? 3.0), val: n.params.power ?? 3.0 };
        res = {
          glsl: `pow(1.0 - max(dot(normalize(vNormalW), normalize(vViewDirW)), 0.0) * 0.9999, max(0.01, ${pw.glsl}))`,
          val: 0.25,
        };
        break;
      }
      case 'Noise': {
        const sc = n.params.scale ?? 6.0;
        const eUv = findEdge(n.id, 'uv');
        const uvExpr = eUv ? evalVec2(eUv.fromNodeId, eUv.fromPort) : 'vUv';
        res = { glsl: `orvexHashNoise(${uvExpr} * ${f32(sc)})`, val: 0.5 };
        break;
      }
      case 'SimplexNoise': {
        const sc = n.params.scale ?? 6.0;
        const eUv = findEdge(n.id, 'uv');
        const uvExpr = eUv ? evalVec2(eUv.fromNodeId, eUv.fromPort) : 'vUv';
        res = { glsl: `orvexSimplex2D(${uvExpr} * ${f32(sc)})`, val: 0.5 };
        break;
      }
      case 'VoronoiNoise': {
        const sc = n.params.scale ?? 5.0;
        const eUv = findEdge(n.id, 'uv');
        const uvExpr = eUv ? evalVec2(eUv.fromNodeId, eUv.fromPort) : 'vUv';
        const metricId =
          n.params.voronoiMetric === 'manhattan'
            ? '1.0'
            : n.params.voronoiMetric === 'chebychev'
            ? '2.0'
            : '0.0';
        res = { glsl: `orvexVoronoi(${uvExpr} * ${f32(sc)}, ${metricId})`, val: 0.45 };
        break;
      }
      case 'WorleyFBM': {
        const sc = n.params.scale ?? 4.0;
        const oct = Math.max(1, Math.min(4, Math.round(n.params.octaves ?? 3)));
        const eUv = findEdge(n.id, 'uv');
        const uvExpr = eUv ? evalVec2(eUv.fromNodeId, eUv.fromPort) : 'vUv';
        res = { glsl: `orvexWorleyFBM(${uvExpr} * ${f32(sc)}, ${oct})`, val: 0.52 };
        break;
      }
      case 'TriplanarMapping': {
        const es = findEdge(n.id, 'scale');
        const sc = es ? evalScalar(es.fromNodeId, es.fromPort) : { glsl: f32(n.params.scale ?? 2.2), val: n.params.scale ?? 2.2 };
        res = {
          glsl: `clamp(dot(orvexTriplanar(vWorldPosW, normalize(vNormalW), ${sc.glsl}), vec3(0.299, 0.587, 0.114)), 0.0, 1.0)`,
          val: 0.5,
        };
        break;
      }
      case 'Texture2D': {
        const eUv = findEdge(n.id, 'uv');
        const uvExpr = eUv ? evalVec2(eUv.fromNodeId, eUv.fromPort) : 'vUv';
        res = { glsl: `orvexProceduralTex(${uvExpr}, ${f32(n.params.scale ?? 4.0)}).a`, val: 0.85 };
        break;
      }
      case 'Step': {
        const ee = findEdge(n.id, 'edge');
        const ex = findEdge(n.id, 'x');
        const edge = ee ? evalScalar(ee.fromNodeId, ee.fromPort) : { glsl: f32(n.params.edge0 ?? 0.5), val: n.params.edge0 ?? 0.5 };
        const x = ex ? evalScalar(ex.fromNodeId, ex.fromPort) : { glsl: '0.5', val: 0.5 };
        res = { glsl: `step(${edge.glsl}, ${x.glsl})`, val: x.val >= edge.val ? 1 : 0 };
        break;
      }
      case 'Smoothstep': {
        const ee = findEdge(n.id, 'edge');
        const ex = findEdge(n.id, 'x');
        const e0 = ee ? evalScalar(ee.fromNodeId, ee.fromPort) : { glsl: f32(n.params.edge0 ?? 0.2), val: n.params.edge0 ?? 0.2 };
        const e1 = f32(n.params.edge1 ?? 0.8);
        const x = ex ? evalScalar(ex.fromNodeId, ex.fromPort) : { glsl: '0.5', val: 0.5 };
        res = { glsl: `smoothstep(${e0.glsl}, ${e1}, ${x.glsl})`, val: Math.max(0, Math.min(1, x.val)) };
        break;
      }
      case 'Remap': {
        const ein = findEdge(n.id, 'in');
        const x = ein ? evalScalar(ein.fromNodeId, ein.fromPort) : { glsl: f32(n.params.value ?? 0.5), val: n.params.value ?? 0.5 };
        const inMin = n.params.inMin ?? 0.0;
        const inMax = Math.abs((n.params.inMax ?? 1.0) - inMin) < 1e-4 ? inMin + 0.001 : (n.params.inMax ?? 1.0);
        const outMin = n.params.outMin ?? 0.0;
        const outMax = n.params.outMax ?? 1.0;
        const tVal = (x.val - inMin) / (inMax - inMin);
        const mapped = outMin + (outMax - outMin) * Math.max(0, Math.min(1, tVal));
        res = {
          glsl: `mix(${f32(outMin)}, ${f32(outMax)}, clamp(((${x.glsl}) - ${f32(inMin)}) / ${f32(inMax - inMin)}, 0.0, 1.0))`,
          val: mapped,
        };
        break;
      }
      case 'MathAdd':
      case 'MathMul':
      case 'Power': {
        const ea = findEdge(n.id, 'a');
        const eb = findEdge(n.id, 'b');
        const a = ea ? evalScalar(ea.fromNodeId, ea.fromPort) : { glsl: '0.5', val: 0.5 };
        const defaultB = n.kind === 'Power' ? (n.params.power ?? n.params.value ?? 2.0) : (n.params.value ?? 0.5);
        const b = eb ? evalScalar(eb.fromNodeId, eb.fromPort) : { glsl: f32(defaultB), val: defaultB };
        if (n.kind === 'MathAdd') {
          res = { glsl: `(${a.glsl} + ${b.glsl})`, val: a.val + b.val };
        } else if (n.kind === 'MathMul') {
          res = { glsl: `(${a.glsl} * ${b.glsl})`, val: a.val * b.val };
        } else {
          const safeBase = `max(0.0001, ${a.glsl})`;
          res = { glsl: `pow(${safeBase}, ${b.glsl})`, val: Math.pow(Math.max(0.0001, a.val), b.val) };
        }
        break;
      }
      case 'Clamp': {
        const ein = findEdge(n.id, 'in');
        const x = ein ? evalScalar(ein.fromNodeId, ein.fromPort) : { glsl: f32(n.params.value ?? 0.5), val: n.params.value ?? 0.5 };
        const lo = n.params.minVal ?? n.params.inMin ?? 0.0;
        const hiRaw = n.params.maxVal ?? n.params.inMax ?? 1.0;
        const hi = Math.max(lo + 0.001, hiRaw);
        res = { glsl: `clamp(${x.glsl}, ${f32(lo)}, ${f32(hi)})`, val: Math.max(lo, Math.min(hi, x.val)) };
        break;
      }
      case 'Abs': {
        const ein = findEdge(n.id, 'in');
        const x = ein ? evalScalar(ein.fromNodeId, ein.fromPort) : { glsl: f32(n.params.value ?? 0.5), val: n.params.value ?? 0.5 };
        res = { glsl: `abs(${x.glsl})`, val: Math.abs(x.val) };
        break;
      }
      case 'OneMinus': {
        const ein = findEdge(n.id, 'in');
        const x = ein ? evalScalar(ein.fromNodeId, ein.fromPort) : { glsl: f32(n.params.value ?? 0.5), val: n.params.value ?? 0.5 };
        res = { glsl: `(1.0 - ${x.glsl})`, val: 1 - x.val };
        break;
      }
      case 'CosWave': {
        const ein = findEdge(n.id, 'in');
        const x = ein ? evalScalar(ein.fromNodeId, ein.fromPort) : { glsl: `uTime * ${f32(n.params.speed ?? 1.0)}`, val: 0.5 };
        res = { glsl: `(0.5 + 0.5 * cos(${x.glsl}))`, val: 0.5 + 0.5 * Math.cos(x.val) };
        break;
      }
      case 'Lerp': {
        const ea = findEdge(n.id, 'a');
        const eb = findEdge(n.id, 'b');
        const et = findEdge(n.id, 't');
        const a = ea ? evalScalar(ea.fromNodeId, ea.fromPort) : { glsl: '0.0', val: 0.0 };
        const b = eb ? evalScalar(eb.fromNodeId, eb.fromPort) : { glsl: '1.0', val: 1.0 };
        const t = et ? evalScalar(et.fromNodeId, et.fromPort) : { glsl: f32(n.params.blend ?? 0.5), val: n.params.blend ?? 0.5 };
        res = { glsl: `mix(${a.glsl}, ${b.glsl}, clamp(${t.glsl}, 0.0, 1.0))`, val: a.val + (b.val - a.val) * clamp01(t.val) };
        break;
      }
      case 'Dot': {
        const ea = findEdge(n.id, 'a');
        const eb = findEdge(n.id, 'b');
        const a = ea ? evalVec3(ea.fromNodeId, ea.fromPort) : { glsl: 'normalize(vNormalW)', val: [0, 1, 0] as Vec3 };
        const b = eb ? evalVec3(eb.fromNodeId, eb.fromPort) : { glsl: 'normalize(vViewDirW)', val: [0, 0, 1] as Vec3 };
        res = {
          glsl: `dot(${a.glsl}, ${b.glsl})`,
          val: a.val[0] * b.val[0] + a.val[1] * b.val[1] + a.val[2] * b.val[2],
        };
        break;
      }
      case 'MetallicRoughness': {
        const em = findEdge(n.id, 'metallic');
        const er = findEdge(n.id, 'roughness');
        if (port === 'metOut') {
          res = em ? evalScalar(em.fromNodeId, em.fromPort) : { glsl: f32(n.params.value ?? 0.65), val: n.params.value ?? 0.65 };
        } else {
          res = er ? evalScalar(er.fromNodeId, er.fromPort) : { glsl: f32(n.params.blend ?? 0.28), val: n.params.blend ?? 0.28 };
        }
        break;
      }
      case 'CustomFunction': {
        const ea = findEdge(n.id, 'a');
        const eb = findEdge(n.id, 'b');
        const eUv = findEdge(n.id, 'uv');
        const a = ea ? evalScalar(ea.fromNodeId, ea.fromPort) : { glsl: f32(n.params.value ?? 0.5), val: n.params.value ?? 0.5 };
        const b = eb ? evalScalar(eb.fromNodeId, eb.fromPort) : { glsl: f32(n.params.blend ?? 0.5), val: n.params.blend ?? 0.5 };
        const uv = eUv ? evalVec2(eUv.fromNodeId, eUv.fromPort) : 'vUv';
        const validated = validateCustomCodeExpression(n);
        const bound = replaceIdentifiersSinglePass(validated.expr, {
          uv,
          a: `(${a.glsl})`,
          b: `(${b.glsl})`,
        });
        res = { glsl: `(${bound})`, val: clamp01((a.val + b.val) * 0.5) };
        break;
      }
      case 'SubGraph': {
        const et = findEdge(n.id, 't');
        const t = et ? evalScalar(et.fromNodeId, et.fromPort) : { glsl: f32(n.params.blend ?? 0.5), val: n.params.blend ?? 0.5 };
        const sg = resolveSubGraph(n);
        if (!sg) {
          res = { glsl: t.glsl, val: t.val };
        } else {
          const safeFn = `orvexSubGraphVal_${safeIdent(n.params.subGraphId || n.id)}`;
          res = {
            glsl: `(${safeFn}(${t.glsl}))`,
            val: clamp01(sg.pbrPreview.emissiveStrength * 0.5 + (1 - sg.pbrPreview.roughness) * 0.5),
          };
        }
        break;
      }
      case 'Color': {
        const c = n.params.color ?? [1, 1, 1];
        const lum = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
        res = { glsl: `dot(${vec3Glsl(c)}, vec3(0.299, 0.587, 0.114))`, val: lum };
        break;
      }
      default:
        res = { glsl: '0.5', val: 0.5 };
    }
    visited.delete(key);
    return res;
  };

  const evalVec3 = (nodeId: string, port: string): { glsl: string; val: Vec3 } => {
    const key = `v3:${nodeId}:${port}`;
    if (visited.has(key)) return { glsl: 'vec3(0.8)', val: [0.8, 0.8, 0.8] };
    visited.add(key);
    const n = nodeMap.get(nodeId);
    if (!n) {
      visited.delete(key);
      return { glsl: 'vec3(0.8)', val: [0.8, 0.8, 0.8] };
    }
    let res: { glsl: string; val: Vec3 };
    if (n.kind === 'Color') {
      const c = n.params.color ?? [0.8, 0.8, 0.8];
      res = { glsl: vec3Glsl(c), val: [c[0], c[1], c[2]] };
    } else if (n.kind === 'Texture2D') {
      const eUv = findEdge(n.id, 'uv');
      const uvExpr = eUv ? evalVec2(eUv.fromNodeId, eUv.fromPort) : 'vUv';
      const tint = n.params.color ?? [0.85, 0.88, 0.92];
      res = {
        glsl: `(orvexProceduralTex(${uvExpr}, ${f32(n.params.scale ?? 4.0)}).rgb * ${vec3Glsl(tint)})`,
        val: [...tint] as Vec3,
      };
    } else if (n.kind === 'TriplanarMapping') {
      const es = findEdge(n.id, 'scale');
      const sc = es ? evalScalar(es.fromNodeId, es.fromPort) : { glsl: f32(n.params.scale ?? 2.2), val: n.params.scale ?? 2.2 };
      const tint = n.params.color ?? [0.55, 0.56, 0.6];
      res = {
        glsl: `(orvexTriplanar(vWorldPosW, normalize(vNormalW), ${sc.glsl}) * ${vec3Glsl(tint)})`,
        val: [...tint] as Vec3,
      };
    } else if (n.kind === 'Iridescence') {
      const es = findEdge(n.id, 'strength');
      const st = es ? evalScalar(es.fromNodeId, es.fromPort) : { glsl: f32(n.params.iridescenceStrength ?? 0.85), val: n.params.iridescenceStrength ?? 0.85 };
      res = {
        glsl: `orvexIridescence(normalize(vNormalW), normalize(vViewDirW), ${st.glsl})`,
        val: [0.42, 0.78, 0.92],
      };
    } else if (n.kind === 'Subsurface') {
      const eb = findEdge(n.id, 'base');
      const et = findEdge(n.id, 'thickness');
      const base = eb ? evalVec3(eb.fromNodeId, eb.fromPort) : { glsl: vec3Glsl(n.params.sssTint ?? [0.3, 0.85, 0.58]), val: n.params.sssTint ?? [0.3, 0.85, 0.58] as Vec3 };
      const thick = et ? evalScalar(et.fromNodeId, et.fromPort) : { glsl: '0.5', val: 0.5 };
      const tint = n.params.sssTint ?? [0.35, 0.95, 0.65];
      const tr = f32(n.params.sssTranslucency ?? 0.7);
      res = {
        glsl: `(${base.glsl} * 0.22 + ${vec3Glsl(tint)} * (max(0.0, (dot(normalize(vNormalW), normalize(vec3(0.6, 0.8, 0.6))) + 0.45) / 1.45) * 0.35 + pow(max(0.0001, clamp(dot(normalize(vViewDirW), -normalize(vec3(0.6, 0.8, 0.6)) + normalize(vNormalW) * 0.35), 0.0, 1.0)), 2.5) * 0.75 + pow(max(0.0001, 1.0 - abs(dot(normalize(vNormalW), normalize(vViewDirW)))), 1.6) * 0.55) * ${tr} * (0.4 + 0.6 * ${thick.glsl}))`,
        val: [tint[0] * 0.55, tint[1] * 0.55, tint[2] * 0.55],
      };
    } else if (n.kind === 'ColorRamp') {
      const et = findEdge(n.id, 't');
      const t = et ? evalScalar(et.fromNodeId, et.fromPort) : { glsl: f32(n.params.blend ?? 0.5), val: n.params.blend ?? 0.5 };
      const cA = n.params.rampColorA ?? [0.08, 0.09, 0.14];
      const cB = n.params.rampColorB ?? [0.98, 0.45, 0.14];
      const wt = clamp01(t.val);
      res = {
        glsl: `orvexColorRamp(${t.glsl}, ${vec3Glsl(cA)}, ${vec3Glsl(cB)})`,
        val: [
          cA[0] + (cB[0] - cA[0]) * wt,
          cA[1] + (cB[1] - cA[1]) * wt,
          cA[2] + (cB[2] - cA[2]) * wt,
        ],
      };
    } else if (n.kind === 'Mix') {
      const ea = findEdge(n.id, 'a');
      const eb = findEdge(n.id, 'b');
      const et = findEdge(n.id, 't');
      const a = ea ? evalVec3(ea.fromNodeId, ea.fromPort) : { glsl: 'vec3(0.8)', val: [0.8, 0.8, 0.8] as Vec3 };
      const b = eb ? evalVec3(eb.fromNodeId, eb.fromPort) : { glsl: 'vec3(0.95, 0.42, 0.2)', val: [0.95, 0.42, 0.2] as Vec3 };
      const t = et ? evalScalar(et.fromNodeId, et.fromPort) : { glsl: f32(n.params.blend ?? 0.5), val: n.params.blend ?? 0.5 };
      const wt = clamp01(t.val);
      res = {
        glsl: `mix(${a.glsl}, ${b.glsl}, clamp(${t.glsl}, 0.0, 1.0))`,
        val: [
          a.val[0] + (b.val[0] - a.val[0]) * wt,
          a.val[1] + (b.val[1] - a.val[1]) * wt,
          a.val[2] + (b.val[2] - a.val[2]) * wt,
        ],
      };
    } else if (n.kind === 'NormalMap') {
      const eUv = findEdge(n.id, 'uv');
      const uvExpr = eUv ? evalVec2(eUv.fromNodeId, eUv.fromPort) : 'vUv';
      const str = f32(n.params.value ?? 1.0);
      res = {
        glsl: `normalize(vNormalW + vec3(orvexSimplex2D(${uvExpr} * 8.0) - 0.5, orvexSimplex2D(${uvExpr} * 8.0 + 3.1) - 0.5, 0.0) * ${str})`,
        val: [0, 1, 0],
      };
    } else if (n.kind === 'NormalBlend') {
      const ea = findEdge(n.id, 'a');
      const eb = findEdge(n.id, 'b');
      const et = findEdge(n.id, 't');
      const a = ea ? evalVec3(ea.fromNodeId, ea.fromPort) : { glsl: 'normalize(vNormalW)', val: [0, 1, 0] as Vec3 };
      const b = eb ? evalVec3(eb.fromNodeId, eb.fromPort) : { glsl: 'vec3(0.0, 0.0, 1.0)', val: [0, 0, 1] as Vec3 };
      const t = et ? evalScalar(et.fromNodeId, et.fromPort) : { glsl: f32(n.params.blend ?? 0.5), val: n.params.blend ?? 0.5 };
      res = {
        glsl: `normalize(mix(${a.glsl}, ${b.glsl}, clamp(${t.glsl}, 0.0, 1.0)))`,
        val: [0, 1, 0],
      };
    } else if (n.kind === 'Cross') {
      const ea = findEdge(n.id, 'a');
      const eb = findEdge(n.id, 'b');
      const a = ea ? evalVec3(ea.fromNodeId, ea.fromPort) : { glsl: 'normalize(vNormalW)', val: [0, 1, 0] as Vec3 };
      const b = eb ? evalVec3(eb.fromNodeId, eb.fromPort) : { glsl: 'normalize(vViewDirW)', val: [0, 0, 1] as Vec3 };
      res = {
        glsl: `cross(${a.glsl}, ${b.glsl})`,
        val: [
          a.val[1] * b.val[2] - a.val[2] * b.val[1],
          a.val[2] * b.val[0] - a.val[0] * b.val[2],
          a.val[0] * b.val[1] - a.val[1] * b.val[0],
        ],
      };
    } else if (n.kind === 'CustomFunction') {
      const ea = findEdge(n.id, 'a');
      const eb = findEdge(n.id, 'b');
      const eUv = findEdge(n.id, 'uv');
      const a = ea ? evalScalar(ea.fromNodeId, ea.fromPort) : { glsl: f32(n.params.value ?? 0.5), val: n.params.value ?? 0.5 };
      const b = eb ? evalScalar(eb.fromNodeId, eb.fromPort) : { glsl: f32(n.params.blend ?? 0.5), val: n.params.blend ?? 0.5 };
      const uv = eUv ? evalVec2(eUv.fromNodeId, eUv.fromPort) : 'vUv';
      const validated = validateCustomCodeExpression(n);
      const isVec3Expr = /\bvec3\s*\(/.test(validated.expr);
      const bound = replaceIdentifiersSinglePass(validated.expr, {
        uv,
        a: `(${a.glsl})`,
        b: `(${b.glsl})`,
      });
      res = isVec3Expr
        ? { glsl: `(${bound})`, val: [0.6, 0.6, 0.6] }
        : { glsl: `vec3(${bound})`, val: [clamp01((a.val + b.val) * 0.5), clamp01((a.val + b.val) * 0.5), clamp01((a.val + b.val) * 0.5)] };
    } else if (n.kind === 'SubGraph') {
      const ea = findEdge(n.id, 'a');
      const et = findEdge(n.id, 't');
      const inA = ea ? evalVec3(ea.fromNodeId, ea.fromPort) : { glsl: 'vec3(0.85)', val: [0.85, 0.85, 0.85] as Vec3 };
      const inT = et ? evalScalar(et.fromNodeId, et.fromPort) : { glsl: f32(n.params.blend ?? 0.5), val: n.params.blend ?? 0.5 };
      const sg = resolveSubGraph(n);
      if (!sg) {
        res = inA;
      } else {
        const safeFn = `orvexSubGraphRgb_${safeIdent(n.params.subGraphId || n.id)}`;
        const prevAlb = sg.pbrPreview.albedoColor;
        const w = clamp01(inT.val);
        res = {
          glsl: `${safeFn}(${inA.glsl}, ${inT.glsl})`,
          val: [
            inA.val[0] * (1 - w) + prevAlb[0] * w,
            inA.val[1] * (1 - w) + prevAlb[1] * w,
            inA.val[2] * (1 - w) + prevAlb[2] * w,
          ],
        };
      }
    } else {
      const s = evalScalar(nodeId, port);
      res = { glsl: `vec3(${s.glsl})`, val: [s.val, s.val, s.val] };
    }
    visited.delete(key);
    return res;
  };

  let albedoExpr = { glsl: 'vec3(0.82, 0.84, 0.88)', val: [0.82, 0.84, 0.88] as Vec3 };
  let metalExpr = { glsl: '0.05', val: 0.05 };
  let roughExpr = { glsl: '0.45', val: 0.45 };
  let emissiveExpr = { glsl: 'vec3(0.0)', val: [0, 0, 0] as Vec3 };
  let emissiveStrExpr = { glsl: '0.0', val: 0.0 };
  let alphaClipExpr = { glsl: '1.0', val: 1.0 };
  let normalExpr = { glsl: 'normalize(vNormalW)', val: [0, 1, 0] as Vec3 };
  let hasNormalOverride = false;
  let subsurfaceExpr = { glsl: 'vec3(0.0)', val: [0, 0, 0] as Vec3 };
  let vertexOffsetGlsl = 'vec3(0.0)';
  let usesVertexDisplacement = false;

  let postColorExpr = { glsl: 'vec3(1.0)', val: [1, 1, 1] as Vec3 };
  let postVignetteExpr = { glsl: '0.25', val: 0.25 };
  let postChromaticExpr = { glsl: '0.08', val: 0.08 };
  let postDistortionExpr = { glsl: '0.1', val: 0.1 };

  let alphaClipThreshold: number | undefined = undefined;
  let hasAlphaClip = false;
  if (domain === 'PostProcess' && postOutNode && errors.length === 0) {
    const ec = findEdge(postOutNode.id, 'color');
    if (ec) postColorExpr = evalVec3(ec.fromNodeId, ec.fromPort);
    const ev = findEdge(postOutNode.id, 'vignette');
    if (ev) postVignetteExpr = evalScalar(ev.fromNodeId, ev.fromPort);
    const eca = findEdge(postOutNode.id, 'chromatic');
    if (eca) postChromaticExpr = evalScalar(eca.fromNodeId, eca.fromPort);
    const ed = findEdge(postOutNode.id, 'distortion');
    if (ed) postDistortionExpr = evalScalar(ed.fromNodeId, ed.fromPort);
    albedoExpr = postColorExpr;
  } else if (surfaceOutNode && errors.length === 0) {
    const eAlb = findEdge(surfaceOutNode.id, 'albedo');
    if (eAlb) albedoExpr = evalVec3(eAlb.fromNodeId, eAlb.fromPort);
    const eMet = findEdge(surfaceOutNode.id, 'metallic');
    if (eMet) metalExpr = evalScalar(eMet.fromNodeId, eMet.fromPort);
    const eRgh = findEdge(surfaceOutNode.id, 'roughness');
    if (eRgh) roughExpr = evalScalar(eRgh.fromNodeId, eRgh.fromPort);
    const eNorm = findEdge(surfaceOutNode.id, 'normal');
    if (eNorm) {
      normalExpr = evalVec3(eNorm.fromNodeId, eNorm.fromPort);
      hasNormalOverride = true;
    }
    const eEm = findEdge(surfaceOutNode.id, 'emissive');
    if (eEm) {
      emissiveExpr = evalVec3(eEm.fromNodeId, eEm.fromPort);
      emissiveStrExpr = { glsl: f32(surfaceOutNode.params.value ?? 0.25), val: surfaceOutNode.params.value ?? 0.25 };
    }
    const eEmS = findEdge(surfaceOutNode.id, 'emissiveStrength');
    if (eEmS) emissiveStrExpr = evalScalar(eEmS.fromNodeId, eEmS.fromPort);
    const eAlpha = findEdge(surfaceOutNode.id, 'alphaClip');
    if (eAlpha) {
      alphaClipExpr = evalScalar(eAlpha.fromNodeId, eAlpha.fromPort);
      alphaClipThreshold = clamp01(surfaceOutNode.params.edge0 ?? 0.25);
      hasAlphaClip = true;
    }
    const eSss = findEdge(surfaceOutNode.id, 'subsurface');
    if (eSss) subsurfaceExpr = evalVec3(eSss.fromNodeId, eSss.fromPort);

    const eVert = findEdge(surfaceOutNode.id, 'vertexOffset');
    if (eVert) {
      const dispNode = nodeMap.get(eVert.fromNodeId);
      if (dispNode && dispNode.kind === 'VertexDisplacement') {
        const ampEdge = findEdge(dispNode.id, 'amp');
        const spdEdge = findEdge(dispNode.id, 'speed');
        const ampGlsl = ampEdge
          ? evalScalar(ampEdge.fromNodeId, ampEdge.fromPort).glsl
          : f32(dispNode.params.displacementAmp ?? 0.12);
        const spdGlsl = spdEdge
          ? evalScalar(spdEdge.fromNodeId, spdEdge.fromPort).glsl
          : f32(dispNode.params.speed ?? 2.0);
        vertexOffsetGlsl = `inNormal * (sin(inPos.x * 3.5 + inPos.z * 2.5 + uTime * ${spdGlsl}) * ${ampGlsl})`;
        usesVertexDisplacement = true;
      } else {
        const offsetVec = evalVec3(eVert.fromNodeId, eVert.fromPort);
        vertexOffsetGlsl = replaceIdentifiersSinglePass(offsetVec.glsl, {
          vUv: 'uv',
          vNormalW: 'inNormal',
          vWorldPosW: 'inPos',
          vViewDirW: 'vec3(0.0, 0.0, 1.0)',
        });
        usesVertexDisplacement = true;
      }
    }
  }

  // Also ensure referenced SubGraphs are triggered if present in SurfaceOutput / PostProcessOutput
  for (const n of doc.nodes) {
    if (n.kind === 'SubGraph' && !compiledSubGraphs.has(n.params.subGraphId ?? '')) {
      resolveSubGraph(n);
    }
  }

  // Extract the inner expressions of each compiled SubGraph so SubGraph nodes execute live procedural logic
  const extractSubGraphBody = (sub: CompiledShaderResult): { alb: string; em: string; rgh: string; met: string } => {
    const albM = /outAlbedo\s*=\s*([^;]+);/.exec(sub.surfaceBodyGlsl);
    const emM = /outEmissive\s*=\s*([^;]+);/.exec(sub.surfaceBodyGlsl);
    const rghM = /outRoughness\s*=\s*clamp\(([^,]+),/.exec(sub.surfaceBodyGlsl);
    const metM = /outMetallic\s*=\s*clamp\(([^,]+),/.exec(sub.surfaceBodyGlsl);
    return {
      alb: albM ? albM[1].trim() : vec3Glsl(sub.pbrPreview.albedoColor.slice(0, 3) as Vec3),
      em: emM ? emM[1].trim() : vec3Glsl(sub.pbrPreview.emissiveColor),
      rgh: rghM ? rghM[1].trim() : f32(sub.pbrPreview.roughness),
      met: metM ? metM[1].trim() : f32(sub.pbrPreview.metallic),
    };
  };

  const subGraphHelpersGlsl = Array.from(compiledSubGraphs.entries())
    .map(([sgId, sub]) => {
      const safe = safeIdent(sgId);
      const body = extractSubGraphBody(sub);
      // Rename nested helper calls if any collision could happen; surface body uses already-defined orvex* helpers
      return `vec3 orvexSubGraphRgb_${safe}(vec3 inA, float inT) {\n  vec3 sgAlbedo = ${body.alb};\n  vec3 sgEmissive = ${body.em};\n  vec3 sgColor = sgAlbedo + sgEmissive * 0.45;\n  return mix(inA, sgColor, clamp(inT, 0.0, 1.0));\n}\nfloat orvexSubGraphVal_${safe}(float inT) {\n  float sgMet = clamp(${body.met}, 0.0, 1.0);\n  float sgRgh = clamp(${body.rgh}, 0.08, 1.0);\n  float sgVal = clamp(0.5 * sgMet + 0.5 * (1.0 - sgRgh), 0.0, 1.0);\n  return clamp(sgVal * (0.5 + 0.5 * inT), 0.0, 1.0);\n}`;
    })
    .join('\n');

  const subGraphHelpersWgsl = Array.from(compiledSubGraphs.entries())
    .map(([sgId, sub]) => {
      const safe = safeIdent(sgId);
      const body = extractSubGraphBody(sub);
      const albWgsl = glslExprToWgsl(body.alb).replace(/\borvexSubsurface\(\)/g, 'vec3<f32>(0.0)');
      const emWgsl = glslExprToWgsl(body.em).replace(/\borvexSubsurface\(\)/g, 'vec3<f32>(0.0)');
      const metWgsl = glslExprToWgsl(body.met);
      const rghWgsl = glslExprToWgsl(body.rgh);
      return `fn orvexSubGraphRgb_${safe}(inA: vec3<f32>, inT: f32, in: FragmentInput) -> vec3<f32> {\n  let sgColor = (${albWgsl}) + (${emWgsl}) * 0.45;\n  return mix(inA, sgColor, clamp(inT, 0.0, 1.0));\n}\nfn orvexSubGraphVal_${safe}(inT: f32, in: FragmentInput) -> f32 {\n  let sgVal = clamp(0.5 * clamp(${metWgsl}, 0.0, 1.0) + 0.5 * (1.0 - clamp(${rghWgsl}, 0.08, 1.0)), 0.0, 1.0);\n  return clamp(sgVal * (0.5 + 0.5 * inT), 0.0, 1.0);\n}`;
    })
    .join('\n');

  const subsurfaceGlsl = `vec3 orvexSubsurface() {\n  return ${subsurfaceExpr.glsl};\n}`;
  const vertexDisplacementGlsl = `vec3 orvexVertexOffset(vec3 inPos, vec3 inNormal) {\n  return ${vertexOffsetGlsl};\n}`;

  const surfaceBodyGlsl = `
float orvexCellHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 orvexCellHash2(vec2 p) {
  return vec2(orvexCellHash(p), orvexCellHash(p + vec2(37.2, 91.7)));
}

float orvexHashNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = orvexCellHash(i);
  float b = orvexCellHash(i + vec2(1.0, 0.0));
  float c = orvexCellHash(i + vec2(0.0, 1.0));
  float d = orvexCellHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

vec2 orvexGrad2(vec2 p) {
  vec2 h = orvexCellHash2(p) * 2.0 - 1.0;
  float l = max(length(h), 0.0001);
  return h / l;
}

float orvexSimplex2D(vec2 p) {
  const float K1 = 0.366025404; // (sqrt(3)-1)/2
  const float K2 = 0.211324865; // (3-sqrt(3))/6
  vec2 i = floor(p + (p.x + p.y) * K1);
  vec2 a = p - i + (i.x + i.y) * K2;
  float m = step(a.y, a.x);
  vec2 o = vec2(m, 1.0 - m);
  vec2 b = a - o + K2;
  vec2 c = a - 1.0 + 2.0 * K2;
  vec3 h = max(0.5 - vec3(dot(a, a), dot(b, b), dot(c, c)), 0.0);
  vec3 n = h * h * h * h * vec3(
    dot(a, orvexGrad2(i)),
    dot(b, orvexGrad2(i + o)),
    dot(c, orvexGrad2(i + 1.0))
  );
  return clamp(0.5 + 0.5 * dot(n, vec3(70.0)), 0.0, 1.0);
}

float orvexFbm2D(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    value += amp * orvexSimplex2D(p);
    p = rot * p * 2.02 + vec2(1.7, 9.2);
    amp *= 0.5;
  }
  return clamp(value, 0.0, 1.0);
}

float orvexVoronoi(vec2 p, float metricMode) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float md = 4.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = orvexCellHash2(n + g);
      vec2 r = g + o - f;
      float d = metricMode > 1.5
        ? max(abs(r.x), abs(r.y))
        : (metricMode > 0.5 ? abs(r.x) + abs(r.y) : length(r));
      md = min(md, d);
    }
  }
  return clamp(1.0 - md, 0.0, 1.0);
}

float orvexWorleyFBM(vec2 p, int octaves) {
  float sum = 0.0;
  float amp = 0.55;
  float freq = 1.0;
  for (int o = 0; o < 4; o++) {
    if (o >= octaves) break;
    sum += amp * orvexVoronoi(p * freq, 0.0);
    freq *= 2.05;
    amp *= 0.5;
  }
  return clamp(sum, 0.0, 1.0);
}

vec3 orvexWorldToTangentView(vec3 nW, vec3 vW) {
  vec3 up = abs(nW.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 t = normalize(cross(up, nW));
  vec3 b = normalize(cross(nW, t));
  return normalize(vec3(dot(vW, t), dot(vW, b), dot(vW, nW)));
}

vec2 orvexParallaxUV(vec2 uv, vec3 viewDirTS, float depth, float h) {
  const int POM_STEPS = 8;
  float layerDepth = 1.0 / float(POM_STEPS);
  float curLayerDepth = 0.0;
  vec2 deltaUv = (viewDirTS.xy / max(0.35, abs(viewDirTS.z))) * (depth * max(0.05, h)) / float(POM_STEPS);
  vec2 curUv = uv;
  float curHeight = 1.0 - clamp(orvexHashNoise(curUv * 12.0) * 0.65 + h * 0.35, 0.0, 1.0);
  for (int i = 0; i < POM_STEPS; i++) {
    if (curLayerDepth >= curHeight) break;
    curUv -= deltaUv;
    curHeight = 1.0 - clamp(orvexHashNoise(curUv * 12.0) * 0.65 + h * 0.35, 0.0, 1.0);
    curLayerDepth += layerDepth;
  }
  vec2 prevUv = curUv + deltaUv;
  float afterDepth = curHeight - curLayerDepth;
  float beforeDepth = (1.0 - clamp(orvexHashNoise(prevUv * 12.0) * 0.65 + h * 0.35, 0.0, 1.0)) - curLayerDepth + layerDepth;
  float weight = clamp(afterDepth / max(0.0001, afterDepth - beforeDepth), 0.0, 1.0);
  return mix(curUv, prevUv, weight);
}

vec3 orvexTriplanar(vec3 worldPosW, vec3 nW, float scale) {
  vec3 w = pow(max(abs(nW), vec3(0.0001)), vec3(4.0));
  w = w / max(0.001, w.x + w.y + w.z);
  float cx = orvexHashNoise(worldPosW.yz * scale + vec2(1.3, 0.7));
  float cy = orvexSimplex2D(worldPosW.xz * scale * 1.15);
  float cz = orvexVoronoi(worldPosW.xy * scale * 0.9, 0.0);
  return vec3(cx) * w.x + vec3(cy) * w.y + vec3(cz) * w.z;
}

vec3 orvexIridescence(vec3 nW, vec3 vW, float strength) {
  float cosTheta = clamp(dot(nW, vW), 0.0, 1.0);
  vec3 thin = 0.5 + 0.5 * cos(6.28318 * (cosTheta * 1.8 + vec3(0.0, 0.33, 0.67)));
  return mix(vec3(0.85), thin, clamp(strength, 0.0, 1.5));
}

vec3 orvexColorRamp(float t, vec3 colA, vec3 colB) {
  return mix(colA, colB, clamp(t, 0.0, 1.0));
}

vec4 orvexProceduralTex(vec2 uv, float scale) {
  float n1 = orvexHashNoise(uv * scale);
  float n2 = orvexHashNoise(uv * scale * 2.3 + vec2(4.1, 2.7));
  float v = clamp(n1 * 0.65 + n2 * 0.35, 0.0, 1.0);
  return vec4(vec3(0.55 + v * 0.45), v);
}

${subsurfaceGlsl}

${subGraphHelpersGlsl}

vec3 orvexNormalW() {
  return normalize(${normalExpr.glsl});
}

void orvexSurface(out vec3 outAlbedo, out float outMetallic, out float outRoughness, out vec3 outEmissive, out float outAlpha) {
  outAlbedo = ${albedoExpr.glsl};
  outMetallic = clamp(${metalExpr.glsl}, 0.0, 1.0);
  outRoughness = clamp(${roughExpr.glsl}, 0.08, 1.0);
  outEmissive = (${emissiveExpr.glsl} * max(0.0, ${emissiveStrExpr.glsl})) + orvexSubsurface();
  outAlpha = clamp(${alphaClipExpr.glsl}, 0.0, 1.0);
}
`;

  const postProcessGlsl = `void orvexPostProcess(sampler2D tDiffuse, vec2 uv, out vec4 outColor) {
  float ca = clamp(${postChromaticExpr.glsl}, 0.0, 1.0) * 0.01;
  vec3 src;
  src.r = texture2D(tDiffuse, clamp(uv + vec2(ca, 0.0), 0.001, 0.999)).r;
  src.g = texture2D(tDiffuse, uv).g;
  src.b = texture2D(tDiffuse, clamp(uv - vec2(ca, 0.0), 0.001, 0.999)).b;
  float dist = clamp(${postDistortionExpr.glsl}, 0.0, 1.0);
  float scan = 1.0 - dist * 0.18 * (0.5 + 0.5 * sin(uv.y * 420.0 + uTime * 8.0));
  float vig = smoothstep(0.95, 0.25, length(uv - vec2(0.5)));
  float vigAmt = clamp(${postVignetteExpr.glsl}, 0.0, 1.0);
  vec3 graded = src * ${postColorExpr.glsl} * scan * mix(1.0 - vigAmt, 1.0, vig);
  outColor = vec4(clamp(graded, 0.0, 4.0), 1.0);
}`;

  const glslFragment = domain === 'PostProcess'
    ? `// Auto-generated by ORVEX Shader Graph [PostProcess] (${doc.name})
uniform float uTime;
uniform sampler2D tDiffuse;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vViewDirW;
varying vec3 vWorldPosW;
${surfaceBodyGlsl}
${postProcessGlsl}`
    : `// Auto-generated by ORVEX Shader Graph [Surface] (${doc.name})
uniform float uTime;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vViewDirW;
varying vec3 vWorldPosW;
${surfaceBodyGlsl}`;

  const wgslFragment = buildWgslFragment({
    name: doc.name,
    domain,
    albedoExpr: albedoExpr.glsl,
    metalExpr: metalExpr.glsl,
    roughExpr: roughExpr.glsl,
    emissiveExpr: emissiveExpr.glsl,
    emissiveStrExpr: emissiveStrExpr.glsl,
    subsurfaceExpr: subsurfaceExpr.glsl,
    subGraphHelpersWgsl,
    postColorExpr: postColorExpr.glsl,
    postVignetteExpr: postVignetteExpr.glsl,
    postDistortionExpr: postDistortionExpr.glsl,
  });

  // Populate 1-based GLSL line numbers on diagnostics
  const glslLines = glslFragment.split('\n');
  const surfaceLineIdx = glslLines.findIndex((l) => l.includes('void orvexSurface') || l.includes('void orvexPostProcess'));
  for (const d of diagnostics) {
    if (d.line === undefined) {
      d.line = surfaceLineIdx >= 0 ? surfaceLineIdx + 1 : 1;
    }
  }

  const usesTime =
    domain === 'PostProcess'
      ? surfaceBodyGlsl.includes('uTime') || postProcessGlsl.includes('uTime')
      : surfaceBodyGlsl.includes('uTime') || vertexDisplacementGlsl.includes('uTime');
  const texturePaths = doc.nodes
    .filter((n) => n.kind === 'Texture2D' && n.params.texturePath)
    .map((n) => n.params.texturePath!);

  const tslCode = buildTslShaderCode(doc, domain);

  const semanticHash = hashShaderProgramKey(
    [
      domain,
      errors.length === 0 ? '1' : '0',
      usesVertexDisplacement ? '1' : '0',
      hasAlphaClip ? `ac:${alphaClipThreshold ?? 0.25}` : 'noac',
      hasNormalOverride ? 'nrm:1' : 'nrm:0',
      surfaceBodyGlsl,
      vertexDisplacementGlsl,
      postProcessGlsl,
    ].join('|'),
  );

  return {
    valid: errors.length === 0,
    domain,
    errors,
    diagnostics,
    glslFragment,
    wgslFragment,
    tslCode,
    postProcessGlsl,
    surfaceBodyGlsl,
    vertexDisplacementGlsl,
    subsurfaceGlsl,
    usesTime,
    usesVertexDisplacement,
    hasAlphaClip,
    hasNormalOverride,
    alphaClipThreshold,
    semanticHash,
    texturePaths,
    pbrPreview: {
      albedoColor: [
        clamp01(albedoExpr.val[0]),
        clamp01(albedoExpr.val[1]),
        clamp01(albedoExpr.val[2]),
        1,
      ],
      metallic: clamp01(metalExpr.val),
      roughness: Math.max(0.08, clamp01(roughExpr.val)),
      clearcoat: 0.08,
      emissiveColor: [
        clamp01(emissiveExpr.val[0] + subsurfaceExpr.val[0] * 0.5),
        clamp01(emissiveExpr.val[1] + subsurfaceExpr.val[1] * 0.5),
        clamp01(emissiveExpr.val[2] + subsurfaceExpr.val[2] * 0.5),
      ],
      emissiveStrength: Math.max(0, Math.min(3.5, emissiveStrExpr.val + (subsurfaceExpr.val[1] > 0.05 ? 0.35 : 0))),
    },
  };
}

export function verifyCompiledShaderOnWebGl(
  compiled: CompiledShaderResult,
  gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined,
): ShaderDiagnostic[] {
  if (!gl || typeof gl.createShader !== 'function') return [];
  const out: ShaderDiagnostic[] = [];
  const vertSrc = `
    precision highp float;
    attribute vec3 position;
    attribute vec3 normal;
    attribute vec2 uv;
    uniform float uTime;
    varying vec2 vUv;
    varying vec3 vNormalW;
    varying vec3 vViewDirW;
    varying vec3 vWorldPosW;
    ${compiled.vertexDisplacementGlsl}
    void main() {
      vUv = uv;
      vec3 p = position + orvexVertexOffset(position, normal);
      vNormalW = normalize(normal);
      vViewDirW = normalize(vec3(0.0, 0.0, 1.0));
      vWorldPosW = p;
      gl_Position = vec4(p, 1.0);
    }
  `;
  const fragSrc = `
    precision highp float;
    uniform float uTime;
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    varying vec3 vNormalW;
    varying vec3 vViewDirW;
    varying vec3 vWorldPosW;
    ${compiled.surfaceBodyGlsl}
    ${compiled.domain === 'PostProcess' ? compiled.postProcessGlsl : ''}
    void main() {
      ${
        compiled.domain === 'PostProcess'
          ? `vec4 ppCol;\n      orvexPostProcess(tDiffuse, vUv, ppCol);\n      gl_FragColor = ppCol;`
          : `vec3 alb; float m; float r; vec3 em; float a;\n      orvexSurface(alb, m, r, em, a);\n      gl_FragColor = vec4(alb + em, a);`
      }
    }
  `;

  const checkStage = (type: number, src: string, label: string) => {
    const sh = gl.createShader(type);
    if (!sh) return;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    const ok = gl.getShaderParameter(sh, gl.COMPILE_STATUS);
    if (!ok) {
      const log = (gl.getShaderInfoLog(sh) || `${label} compile failed`).trim();
      for (const rawLine of log.split('\n')) {
        const clean = rawLine.trim();
        if (!clean) continue;
        const m = /ERROR:\s*\d+:(\d+):\s*(.*)/.exec(clean);
        out.push({
          line: m ? parseInt(m[1], 10) : 1,
          message: `[WebGL ${label}] ${m ? m[2] : clean}`,
          severity: 'error',
        });
      }
    }
    gl.deleteShader(sh);
  };

  checkStage(gl.VERTEX_SHADER, vertSrc, 'Vertex');
  checkStage(gl.FRAGMENT_SHADER, fragSrc, 'Fragment');
  return out;
}

function hash2Cpu(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Evaluates a live 2D procedural preview RGBA sample for any Shader Graph node
 * so node cards can render crisp procedural thumbnails on Canvas2D without WebGL context limits.
 */
export function evaluateNodeSwatchRgba(
  node: ShaderGraphNode,
  u: number,
  v: number,
  timeSec = 0,
): [number, number, number, number] {
  const toByte = (x: number) => Math.max(0, Math.min(255, Math.round(clamp01(x) * 255)));

  switch (node.kind) {
    case 'Color': {
      const c = node.params.color ?? [0.8, 0.8, 0.8];
      return [toByte(c[0]), toByte(c[1]), toByte(c[2]), 255];
    }
    case 'Float': {
      const g = toByte(node.params.value ?? 0.5);
      return [g, g, g, 255];
    }
    case 'Time':
    case 'CosWave': {
      const spd = node.params.speed ?? 1.5;
      const val = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * spd + timeSec * spd);
      const b = toByte(val);
      return [toByte(val * 0.4), b, 240, 255];
    }
    case 'Noise':
    case 'SimplexNoise': {
      const sc = node.params.scale ?? 6;
      const gx = Math.floor(u * sc);
      const gy = Math.floor(v * sc);
      const fx = u * sc - gx;
      const fy = v * sc - gy;
      const a = hash2Cpu(gx, gy);
      const b = hash2Cpu(gx + 1, gy);
      const c = hash2Cpu(gx, gy + 1);
      const d = hash2Cpu(gx + 1, gy + 1);
      const n = a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
      const val = toByte(n);
      return [val, val, val, 255];
    }
    case 'VoronoiNoise':
    case 'WorleyFBM': {
      const sc = node.params.scale ?? 4.5;
      const px = u * sc;
      const py = v * sc;
      const nx = Math.floor(px);
      const ny = Math.floor(py);
      let md = 4;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const ox = nx + i + hash2Cpu(nx + i, ny + j);
          const oy = ny + j + hash2Cpu(nx + i + 17, ny + j + 31);
          const dx = ox - px;
          const dy = oy - py;
          const d =
            node.params.voronoiMetric === 'manhattan'
              ? Math.abs(dx) + Math.abs(dy)
              : node.params.voronoiMetric === 'chebychev'
              ? Math.max(Math.abs(dx), Math.abs(dy))
              : Math.hypot(dx, dy);
          if (d < md) md = d;
        }
      }
      const val = toByte(1 - md);
      return [val, Math.min(255, Math.round(val * 0.92)), 255, 255];
    }
    case 'Fresnel': {
      const dist = Math.min(1, Math.hypot(u - 0.5, v - 0.5) * 2);
      const val = Math.pow(dist, node.params.power ?? 2.5);
      return [toByte(val * 0.5), toByte(val * 0.85), toByte(val), 255];
    }
    case 'Iridescence': {
      const phase = u * 1.4 + v * 0.8 + timeSec * 0.25;
      return [
        toByte(0.5 + 0.5 * Math.cos(6.283 * phase)),
        toByte(0.5 + 0.5 * Math.cos(6.283 * (phase + 0.33))),
        toByte(0.5 + 0.5 * Math.cos(6.283 * (phase + 0.67))),
        255,
      ];
    }
    case 'Subsurface': {
      const c = node.params.sssTint ?? [0.35, 0.95, 0.65];
      const glow = Math.max(0.2, 1 - Math.hypot(u - 0.5, v - 0.5) * 1.4);
      return [toByte(c[0] * glow), toByte(c[1] * glow), toByte(c[2] * glow), 255];
    }
    case 'ColorRamp': {
      const cA = node.params.rampColorA ?? [0.08, 0.09, 0.14];
      const cB = node.params.rampColorB ?? [0.98, 0.45, 0.14];
      return [
        toByte(cA[0] + (cB[0] - cA[0]) * u),
        toByte(cA[1] + (cB[1] - cA[1]) * u),
        toByte(cA[2] + (cB[2] - cA[2]) * u),
        255,
      ];
    }
    case 'VertexDisplacement': {
      const wave = 0.5 + 0.5 * Math.sin(u * 10 + v * 6 + timeSec * (node.params.speed ?? 2));
      return [toByte(wave * 0.3), toByte(wave * 0.85), toByte(0.95), 255];
    }
    case 'TriplanarMapping': {
      const c = node.params.color ?? [0.55, 0.56, 0.6];
      const band = u > 0.5 ? 0.85 : 1.0;
      return [toByte(c[0] * band), toByte(c[1] * band), toByte(c[2] * band), 255];
    }
    default: {
      const checker = ((Math.floor(u * 4) + Math.floor(v * 4)) % 2) * 0.12 + 0.22;
      const b = toByte(checker);
      return [b, b + 8, b + 20, 255];
    }
  }
}

function f32(n: number): string {
  const safe = Number.isFinite(n) ? n : 0;
  return Number.isInteger(safe) ? `${safe}.0` : safe.toFixed(3);
}

function vec3Glsl(c: Vec3): string {
  return `vec3(${f32(c[0])}, ${f32(c[1])}, ${f32(c[2])})`;
}

function safeIdent(raw: string): string {
  return (raw || 'sg').replace(/[^a-zA-Z0-9_]/g, '_');
}

export function hashShaderProgramKey(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function replaceIdentifiersSinglePass(
  expr: string,
  replacements: Record<string, string>,
): string {
  return expr.replace(/\b[A-Za-z_][A-Za-z0-9_]*\b/g, (token) =>
    Object.prototype.hasOwnProperty.call(replacements, token) ? replacements[token] : token,
  );
}

function glslExprToWgsl(expr: string): string {
  let out = expr
    .replace(/\bvec2\s*\(/g, 'vec2<f32>(')
    .replace(/\bvec3\s*\(/g, 'vec3<f32>(')
    .replace(/\bvec4\s*\(/g, 'vec4<f32>(')
    .replace(/\bfloat\s*\(/g, 'f32(')
    .replace(/\bint\s*\(/g, 'i32(')
    .replace(/\bvUv\b/g, 'in.uv')
    .replace(/\bvNormalW\b/g, 'in.normalW')
    .replace(/\bvViewDirW\b/g, 'in.viewDirW')
    .replace(/\bvWorldPosW\b/g, 'in.worldPosW')
    .replace(/\buTime\b/g, 'uUniforms.time');
  // Ensure SubGraph WGSL calls receive FragmentInput `in` even with nested parentheses
  const fnMarker = /orvexSubGraph(Rgb|Val)_([A-Za-z0-9_]+)\(/g;
  let result = '';
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = fnMarker.exec(out)) !== null) {
    const openParenIdx = match.index + match[0].length - 1;
    let depth = 1;
    let i = openParenIdx + 1;
    while (i < out.length && depth > 0) {
      if (out[i] === '(') depth++;
      else if (out[i] === ')') depth--;
      i++;
    }
    if (depth !== 0) break;
    const args = out.slice(openParenIdx + 1, i - 1).trim();
    result += out.slice(lastIdx, openParenIdx + 1);
    if (!args || args.endsWith(', in')) {
      result += out.slice(openParenIdx + 1, i);
    } else {
      result += `${args}, in)`;
    }
    lastIdx = i;
    fnMarker.lastIndex = i;
  }
  result += out.slice(lastIdx);
  return result;
}

function buildWgslFragment(params: {
  name: string;
  domain: ShaderGraphDomain;
  albedoExpr: string;
  metalExpr: string;
  roughExpr: string;
  emissiveExpr: string;
  emissiveStrExpr: string;
  subsurfaceExpr: string;
  subGraphHelpersWgsl: string;
  postColorExpr: string;
  postVignetteExpr: string;
  postDistortionExpr: string;
}): string {
  const header = `// Auto-generated WebGPU WGSL by ORVEX Shader Graph [${params.domain}] (${params.name})
struct OrvexUniforms {
  time: f32,
  _pad0: f32,
  _pad1: f32,
  _pad2: f32,
};
@group(0) @binding(0) var<uniform> uUniforms: OrvexUniforms;

struct FragmentInput {
  @location(0) uv: vec2<f32>,
  @location(1) normalW: vec3<f32>,
  @location(2) viewDirW: vec3<f32>,
  @location(3) worldPosW: vec3<f32>,
};

fn orvexCellHash(p_in: vec2<f32>) -> f32 {
  var p = fract(p_in * vec2<f32>(123.34, 456.21));
  p += vec2<f32>(dot(p, p + vec2<f32>(45.32)));
  return fract(p.x * p.y);
}

fn orvexHashNoise(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2<f32>(3.0) - 2.0 * f);
  let a = orvexCellHash(i);
  let b = orvexCellHash(i + vec2<f32>(1.0, 0.0));
  let c = orvexCellHash(i + vec2<f32>(0.0, 1.0));
  let d = orvexCellHash(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn orvexGrad2(p: vec2<f32>) -> vec2<f32> {
  let h = vec2<f32>(orvexCellHash(p), orvexCellHash(p + vec2<f32>(37.2, 91.7))) * 2.0 - vec2<f32>(1.0);
  return h / max(length(h), 0.0001);
}

fn orvexSimplex2D(p: vec2<f32>) -> f32 {
  let K1: f32 = 0.366025404;
  let K2: f32 = 0.211324865;
  let i = floor(p + (p.x + p.y) * K1);
  let a = p - i + (i.x + i.y) * K2;
  let m = step(a.y, a.x);
  let o = vec2<f32>(m, 1.0 - m);
  let b = a - o + K2;
  let c = a - 1.0 + 2.0 * K2;
  let h = max(vec3<f32>(0.5) - vec3<f32>(dot(a, a), dot(b, b), dot(c, c)), vec3<f32>(0.0));
  let n = h * h * h * h * vec3<f32>(
    dot(a, orvexGrad2(i)),
    dot(b, orvexGrad2(i + o)),
    dot(c, orvexGrad2(i + vec2<f32>(1.0)))
  );
  return clamp(0.5 + 0.5 * dot(n, vec3<f32>(70.0)), 0.0, 1.0);
}

fn orvexVoronoi(p: vec2<f32>, metricMode: f32) -> f32 {
  let n = floor(p);
  let f = fract(p);
  var md: f32 = 4.0;
  for (var j: i32 = -1; j <= 1; j = j + 1) {
    for (var i: i32 = -1; i <= 1; i = i + 1) {
      let g = vec2<f32>(f32(i), f32(j));
      let cell = n + g;
      let o = vec2<f32>(orvexCellHash(cell), orvexCellHash(cell + vec2<f32>(37.2, 91.7)));
      let r = g + o - f;
      var d: f32 = length(r);
      if (metricMode > 1.5) {
        d = max(abs(r.x), abs(r.y));
      } else if (metricMode > 0.5) {
        d = abs(r.x) + abs(r.y);
      }
      md = min(md, d);
    }
  }
  return clamp(1.0 - md, 0.0, 1.0);
}

fn orvexWorleyFBM(p: vec2<f32>, octaves: i32) -> f32 {
  var sum = 0.0;
  var amp = 0.55;
  var freq = 1.0;
  for (var o: i32 = 0; o < 4; o = o + 1) {
    if (o >= octaves) { break; }
    sum = sum + amp * orvexVoronoi(p * freq, 0.0);
    freq = freq * 2.05;
    amp = amp * 0.5;
  }
  return clamp(sum, 0.0, 1.0);
}

fn orvexWorldToTangentView(nW: vec3<f32>, vW: vec3<f32>) -> vec3<f32> {
  let up = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(nW.y) > 0.99);
  let t = normalize(cross(up, nW));
  let b = normalize(cross(nW, t));
  return normalize(vec3<f32>(dot(vW, t), dot(vW, b), dot(vW, nW)));
}

fn orvexParallaxUV(uv: vec2<f32>, viewDirTS: vec3<f32>, depth: f32, h: f32) -> vec2<f32> {
  let offset = (viewDirTS.xy / max(0.35, abs(viewDirTS.z))) * (h * depth);
  return uv - offset;
}

fn orvexProceduralTex(uv: vec2<f32>, scale: f32) -> vec4<f32> {
  let n1 = orvexHashNoise(uv * scale);
  let n2 = orvexHashNoise(uv * scale * 2.3 + vec2<f32>(4.1, 2.7));
  let v = clamp(n1 * 0.65 + n2 * 0.35, 0.0, 1.0);
  return vec4<f32>(vec3<f32>(0.55 + v * 0.45), v);
}

fn orvexColorRamp(t: f32, colA: vec3<f32>, colB: vec3<f32>) -> vec3<f32> {
  return mix(colA, colB, clamp(t, 0.0, 1.0));
}

fn orvexIridescence(nW: vec3<f32>, vW: vec3<f32>, strength: f32) -> vec3<f32> {
  let cosTheta = clamp(dot(nW, vW), 0.0, 1.0);
  let thin = vec3<f32>(0.5) + 0.5 * cos(6.28318 * (cosTheta * 1.8 + vec3<f32>(0.0, 0.33, 0.67)));
  return mix(vec3<f32>(0.85), thin, clamp(strength, 0.0, 1.5));
}

fn orvexTriplanar(worldPosW: vec3<f32>, nW: vec3<f32>, scale: f32) -> vec3<f32> {
  let wRaw = pow(max(abs(nW), vec3<f32>(0.0001)), vec3<f32>(4.0));
  let w = wRaw / max(0.001, wRaw.x + wRaw.y + wRaw.z);
  let cx = orvexHashNoise(worldPosW.yz * scale + vec2<f32>(1.3, 0.7));
  let cy = orvexSimplex2D(worldPosW.xz * scale * 1.15);
  let cz = orvexVoronoi(worldPosW.xy * scale * 0.9, 0.0);
  return vec3<f32>(cx) * w.x + vec3<f32>(cy) * w.y + vec3<f32>(cz) * w.z;
}

${params.subGraphHelpersWgsl}`;

  if (params.domain === 'PostProcess') {
    const tint = glslExprToWgsl(params.postColorExpr);
    const vig = glslExprToWgsl(params.postVignetteExpr);
    const dist = glslExprToWgsl(params.postDistortionExpr);
    return `${header}
@fragment
fn fs_main(in: FragmentInput) -> @location(0) vec4<f32> {
  let scan = 1.0 - clamp(${dist}, 0.0, 1.0) * 0.18 * (0.5 + 0.5 * sin(in.uv.y * 420.0 + uUniforms.time * 8.0));
  let vigMask = smoothstep(0.95, 0.25, length(in.uv - vec2<f32>(0.5)));
  let col = (${tint}) * scan * mix(1.0 - clamp(${vig}, 0.0, 1.0), 1.0, vigMask);
  return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(4.0)), 1.0);
}`;
  }

  const alb = glslExprToWgsl(params.albedoExpr);
  const met = glslExprToWgsl(params.metalExpr);
  const rgh = glslExprToWgsl(params.roughExpr);
  const em = glslExprToWgsl(params.emissiveExpr);
  const ems = glslExprToWgsl(params.emissiveStrExpr);
  const sss = glslExprToWgsl(params.subsurfaceExpr);

  return `${header}
@fragment
fn fs_main(in: FragmentInput) -> @location(0) vec4<f32> {
  let n = normalize(in.normalW);
  let l = normalize(vec3<f32>(0.6, 0.8, 0.6));
  let ndl = max(dot(n, l), 0.12);
  let albedo = ${alb};
  let metallic = clamp(${met}, 0.0, 1.0);
  let roughness = clamp(${rgh}, 0.08, 1.0);
  let emissive = (${em}) * max(0.0, ${ems}) + (${sss});
  let lit = albedo * ndl * (1.0 - metallic * 0.3) + vec3<f32>((1.0 - roughness) * 0.18) + emissive;
  return vec4<f32>(lit, 1.0);
}`;
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
}

function clamp01OrNum(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number.NaN;
  return Number.isFinite(n) ? Math.max(-20, Math.min(20, n)) : fallback;
}

function sanitizeCustomGlslExpr(raw: string): string {
  const cleaned = raw.replace(/[;{}]/g, '').trim();
  if (!cleaned) return '0.5';
  return cleaned.slice(0, 160);
}

// ============================================================================
// Three Shading Language (TSL) Compiler & Runtime MeshPhysicalNodeMaterial
// ============================================================================

export function buildTslShaderCode(
  doc: ShaderGraphDocument,
  domain: ShaderGraphDomain = doc.domain ?? 'Surface',
): string {
  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const findEdge = (toNodeId: string, toPort: string) =>
    doc.edges.find((e) => e.toNodeId === toNodeId && e.toPort === toPort);
  const visited = new Set<string>();

  const evalTslVec2 = (nodeId: string, port: string): string => {
    const k = `tsl2:${nodeId}:${port}`;
    if (visited.has(k)) return 'uv()';
    visited.add(k);
    const n = nodeMap.get(nodeId);
    let expr = 'uv()';
    if (n?.kind === 'UVTransform') {
      const eUv = findEdge(n.id, 'uv');
      const base = eUv ? evalTslVec2(eUv.fromNodeId, eUv.fromPort) : 'uv()';
      const tx = f32(n.params.tilingX ?? 1.0);
      const ty = f32(n.params.tilingY ?? 1.0);
      const px = f32(n.params.panX ?? 0.0);
      const py = f32(n.params.panY ?? 0.0);
      expr = `${base}.mul(vec2(${tx}, ${ty})).add(vec2(${px}, ${py}).mul(time))`;
    } else if (n?.kind === 'ParallaxOcclusion') {
      const eUv = findEdge(n.id, 'uv');
      const eH = findEdge(n.id, 'height');
      const base = eUv ? evalTslVec2(eUv.fromNodeId, eUv.fromPort) : 'uv()';
      const h = eH ? evalTslScalar(eH.fromNodeId, eH.fromPort) : `float(${f32(n.params.value ?? 0.5)})`;
      const depth = f32(n.params.pomDepth ?? 0.06);
      expr = `${base}.sub(positionViewDirection.xy.div(max(0.35, abs(positionViewDirection.z))).mul(${h}).mul(${depth}))`;
    }
    visited.delete(k);
    return expr;
  };

  const evalTslScalar = (nodeId: string, port: string): string => {
    const k = `tsl1:${nodeId}:${port}`;
    if (visited.has(k)) return 'float(0.5)';
    visited.add(k);
    const n = nodeMap.get(nodeId);
    let expr = 'float(0.5)';
    if (n) {
      switch (n.kind) {
        case 'Float':
          expr = `float(${f32(clamp01OrNum(n.params.value, 0.5))})`;
          break;
        case 'Time':
          expr = `sin(time.mul(${f32(n.params.speed ?? 1.0)})).mul(0.5).add(0.5)`;
          break;
        case 'CosWave': {
          const ein = findEdge(n.id, 'in');
          const x = ein ? evalTslScalar(ein.fromNodeId, ein.fromPort) : `time.mul(${f32(n.params.speed ?? 1.0)})`;
          expr = `cos(${x}).mul(0.5).add(0.5)`;
          break;
        }
        case 'Fresnel': {
          const pe = findEdge(n.id, 'power');
          const pw = pe ? evalTslScalar(pe.fromNodeId, pe.fromPort) : `float(${f32(n.params.power ?? 3.0)})`;
          expr = `pow(max(0.0001, oneMinus(max(dot(normalize(normalWorld), normalize(positionViewDirection)), 0.0))), max(0.01, ${pw}))`;
          break;
        }
        case 'Noise':
        case 'SimplexNoise': {
          const eUv = findEdge(n.id, 'uv');
          const uvExpr = eUv ? evalTslVec2(eUv.fromNodeId, eUv.fromPort) : 'uv()';
          expr = `mx_noise_float(${uvExpr}.mul(${f32(n.params.scale ?? 6.0)})).mul(0.5).add(0.5)`;
          break;
        }
        case 'VoronoiNoise':
        case 'WorleyFBM': {
          const eUv = findEdge(n.id, 'uv');
          const uvExpr = eUv ? evalTslVec2(eUv.fromNodeId, eUv.fromPort) : 'uv()';
          expr = `oneMinus(clamp(mx_worley_noise_float(${uvExpr}.mul(${f32(n.params.scale ?? 4.5)})), 0.0, 1.0))`;
          break;
        }
        case 'Texture2D': {
          const eUv = findEdge(n.id, 'uv');
          const uvExpr = eUv ? evalTslVec2(eUv.fromNodeId, eUv.fromPort) : 'uv()';
          expr = `mx_noise_float(${uvExpr}.mul(${f32(n.params.scale ?? 4.0)})).mul(0.5).add(0.5)`;
          break;
        }
        case 'TriplanarMapping':
          expr = `clamp(abs(normalWorld.y), 0.0, 1.0)`;
          break;
        case 'Step': {
          const ee = findEdge(n.id, 'edge');
          const ex = findEdge(n.id, 'x');
          const edge = ee ? evalTslScalar(ee.fromNodeId, ee.fromPort) : `float(${f32(n.params.edge0 ?? 0.5)})`;
          const x = ex ? evalTslScalar(ex.fromNodeId, ex.fromPort) : 'float(0.5)';
          expr = `step(${edge}, ${x})`;
          break;
        }
        case 'Smoothstep': {
          const ee = findEdge(n.id, 'edge');
          const ex = findEdge(n.id, 'x');
          const e0 = ee ? evalTslScalar(ee.fromNodeId, ee.fromPort) : `float(${f32(n.params.edge0 ?? 0.2)})`;
          const x = ex ? evalTslScalar(ex.fromNodeId, ex.fromPort) : 'float(0.5)';
          expr = `smoothstep(${e0}, float(${f32(n.params.edge1 ?? 0.8)}), ${x})`;
          break;
        }
        case 'Remap': {
          const ein = findEdge(n.id, 'in');
          const x = ein ? evalTslScalar(ein.fromNodeId, ein.fromPort) : `float(${f32(n.params.value ?? 0.5)})`;
          const inMin = n.params.inMin ?? 0.0;
          const inMax = Math.abs((n.params.inMax ?? 1.0) - inMin) < 1e-4 ? inMin + 0.001 : (n.params.inMax ?? 1.0);
          expr = `mix(${f32(n.params.outMin ?? 0.0)}, ${f32(n.params.outMax ?? 1.0)}, clamp((${x}).sub(${f32(inMin)}).div(${f32(inMax - inMin)}), 0.0, 1.0))`;
          break;
        }
        case 'MathAdd':
        case 'MathMul':
        case 'Power': {
          const ea = findEdge(n.id, 'a');
          const eb = findEdge(n.id, 'b');
          const a = ea ? evalTslScalar(ea.fromNodeId, ea.fromPort) : 'float(0.5)';
          const defaultB = n.kind === 'Power' ? (n.params.power ?? n.params.value ?? 2.0) : (n.params.value ?? 0.5);
          const b = eb ? evalTslScalar(eb.fromNodeId, eb.fromPort) : `float(${f32(defaultB)})`;
          if (n.kind === 'MathAdd') expr = `add(${a}, ${b})`;
          else if (n.kind === 'MathMul') expr = `mul(${a}, ${b})`;
          else expr = `pow(max(0.0001, ${a}), ${b})`;
          break;
        }
        case 'Clamp': {
          const ein = findEdge(n.id, 'in');
          const x = ein ? evalTslScalar(ein.fromNodeId, ein.fromPort) : `float(${f32(n.params.value ?? 0.5)})`;
          const lo = n.params.minVal ?? n.params.inMin ?? 0;
          const hi = Math.max(lo + 0.001, n.params.maxVal ?? n.params.inMax ?? 1);
          expr = `clamp(${x}, ${f32(lo)}, ${f32(hi)})`;
          break;
        }
        case 'Abs': {
          const ein = findEdge(n.id, 'in');
          const x = ein ? evalTslScalar(ein.fromNodeId, ein.fromPort) : `float(${f32(n.params.value ?? 0.5)})`;
          expr = `abs(${x})`;
          break;
        }
        case 'OneMinus': {
          const ein = findEdge(n.id, 'in');
          const x = ein ? evalTslScalar(ein.fromNodeId, ein.fromPort) : `float(${f32(n.params.value ?? 0.5)})`;
          expr = `oneMinus(${x})`;
          break;
        }
        case 'Lerp': {
          const ea = findEdge(n.id, 'a');
          const eb = findEdge(n.id, 'b');
          const et = findEdge(n.id, 't');
          const a = ea ? evalTslScalar(ea.fromNodeId, ea.fromPort) : 'float(0.0)';
          const b = eb ? evalTslScalar(eb.fromNodeId, eb.fromPort) : 'float(1.0)';
          const t = et ? evalTslScalar(et.fromNodeId, et.fromPort) : `float(${f32(n.params.blend ?? 0.5)})`;
          expr = `mix(${a}, ${b}, clamp(${t}, 0.0, 1.0))`;
          break;
        }
        case 'Dot': {
          const ea = findEdge(n.id, 'a');
          const eb = findEdge(n.id, 'b');
          const a = ea ? evalTslVec3(ea.fromNodeId, ea.fromPort) : 'normalWorld';
          const b = eb ? evalTslVec3(eb.fromNodeId, eb.fromPort) : 'positionViewDirection';
          expr = `dot(${a}, ${b})`;
          break;
        }
        case 'MetallicRoughness': {
          const em = findEdge(n.id, 'metallic');
          const er = findEdge(n.id, 'roughness');
          expr = port === 'metOut'
            ? em ? evalTslScalar(em.fromNodeId, em.fromPort) : `float(${f32(n.params.value ?? 0.65)})`
            : er ? evalTslScalar(er.fromNodeId, er.fromPort) : `float(${f32(n.params.blend ?? 0.28)})`;
          break;
        }
        case 'Color': {
          const c = n.params.color ?? [1, 1, 1];
          expr = `dot(vec3(${f32(c[0])}, ${f32(c[1])}, ${f32(c[2])}), vec3(0.299, 0.587, 0.114))`;
          break;
        }
        default:
          expr = 'float(0.5)';
      }
    }
    visited.delete(k);
    return expr;
  };

  const evalTslVec3 = (nodeId: string, port: string): string => {
    const k = `tsl3:${nodeId}:${port}`;
    if (visited.has(k)) return 'vec3(0.8)';
    visited.add(k);
    const n = nodeMap.get(nodeId);
    let expr = 'vec3(0.8)';
    if (n) {
      if (n.kind === 'Color') {
        const c = n.params.color ?? [0.8, 0.8, 0.8];
        expr = `vec3(${f32(c[0])}, ${f32(c[1])}, ${f32(c[2])})`;
      } else if (n.kind === 'Mix') {
        const ea = findEdge(n.id, 'a');
        const eb = findEdge(n.id, 'b');
        const et = findEdge(n.id, 't');
        const a = ea ? evalTslVec3(ea.fromNodeId, ea.fromPort) : 'vec3(0.8)';
        const b = eb ? evalTslVec3(eb.fromNodeId, eb.fromPort) : 'vec3(0.95, 0.42, 0.2)';
        const t = et ? evalTslScalar(et.fromNodeId, et.fromPort) : `float(${f32(n.params.blend ?? 0.5)})`;
        expr = `mix(${a}, ${b}, clamp(${t}, 0.0, 1.0))`;
      } else if (n.kind === 'ColorRamp') {
        const et = findEdge(n.id, 't');
        const t = et ? evalTslScalar(et.fromNodeId, et.fromPort) : `float(${f32(n.params.blend ?? 0.5)})`;
        const cA = n.params.rampColorA ?? [0.08, 0.09, 0.14];
        const cB = n.params.rampColorB ?? [0.98, 0.45, 0.14];
        expr = `mix(vec3(${f32(cA[0])}, ${f32(cA[1])}, ${f32(cA[2])}), vec3(${f32(cB[0])}, ${f32(cB[1])}, ${f32(cB[2])}), clamp(${t}, 0.0, 1.0))`;
      } else if (n.kind === 'Iridescence') {
        const es = findEdge(n.id, 'strength');
        const st = es ? evalTslScalar(es.fromNodeId, es.fromPort) : `float(${f32(n.params.iridescenceStrength ?? 0.85)})`;
        expr = `mix(vec3(0.85), cos(clamp(dot(normalize(normalWorld), normalize(positionViewDirection)), 0.0, 1.0).mul(1.8).add(vec3(0.0, 0.33, 0.67)).mul(6.28318)).mul(0.5).add(0.5), clamp(${st}, 0.0, 1.5))`;
      } else if (n.kind === 'Subsurface') {
        const eb = findEdge(n.id, 'base');
        const et = findEdge(n.id, 'thickness');
        const tint = n.params.sssTint ?? [0.35, 0.95, 0.65];
        const base = eb ? evalTslVec3(eb.fromNodeId, eb.fromPort) : `vec3(${f32(tint[0])}, ${f32(tint[1])}, ${f32(tint[2])})`;
        const thick = et ? evalTslScalar(et.fromNodeId, et.fromPort) : 'float(0.5)';
        expr = `${base}.mul(0.25).add(vec3(${f32(tint[0])}, ${f32(tint[1])}, ${f32(tint[2])}).mul(pow(max(0.0001, oneMinus(abs(dot(normalize(normalWorld), normalize(positionViewDirection))))), 1.6)).mul(${f32(n.params.sssTranslucency ?? 0.7)}).mul(${thick}.mul(0.6).add(0.4)))`;
      } else if (n.kind === 'TriplanarMapping') {
        const es = findEdge(n.id, 'scale');
        const sc = es ? evalTslScalar(es.fromNodeId, es.fromPort) : `float(${f32(n.params.scale ?? 2.2)})`;
        const tint = n.params.color ?? [0.55, 0.56, 0.6];
        expr = `vec3(mx_noise_float(positionWorld.xz.mul(${sc})).mul(abs(normalWorld.y)).add(mx_noise_float(positionWorld.yz.mul(${sc})).mul(abs(normalWorld.x))).add(mx_noise_float(positionWorld.xy.mul(${sc})).mul(abs(normalWorld.z)))).mul(vec3(${f32(tint[0])}, ${f32(tint[1])}, ${f32(tint[2])}))`;
      } else if (n.kind === 'NormalMap') {
        const eUv = findEdge(n.id, 'uv');
        const uvExpr = eUv ? evalTslVec2(eUv.fromNodeId, eUv.fromPort) : 'uv()';
        const str = f32(n.params.value ?? 1.0);
        expr = `normalize(normalWorld.add(vec3(mx_noise_float(${uvExpr}.mul(8.0)), mx_noise_float(${uvExpr}.mul(8.0).add(3.1)), 0.0).mul(${str})))`;
      } else if (n.kind === 'NormalBlend') {
        const ea = findEdge(n.id, 'a');
        const eb = findEdge(n.id, 'b');
        const et = findEdge(n.id, 't');
        const a = ea ? evalTslVec3(ea.fromNodeId, ea.fromPort) : 'normalize(normalWorld)';
        const b = eb ? evalTslVec3(eb.fromNodeId, eb.fromPort) : 'vec3(0.0, 0.0, 1.0)';
        const t = et ? evalTslScalar(et.fromNodeId, et.fromPort) : `float(${f32(n.params.blend ?? 0.5)})`;
        expr = `normalize(mix(${a}, ${b}, clamp(${t}, 0.0, 1.0)))`;
      } else if (n.kind === 'Cross') {
        const ea = findEdge(n.id, 'a');
        const eb = findEdge(n.id, 'b');
        expr = `cross(${ea ? evalTslVec3(ea.fromNodeId, ea.fromPort) : 'normalWorld'}, ${eb ? evalTslVec3(eb.fromNodeId, eb.fromPort) : 'positionViewDirection'})`;
      } else {
        expr = `vec3(${evalTslScalar(nodeId, port)})`;
      }
    }
    visited.delete(k);
    return expr;
  };

  const outNode = doc.nodes.find((n) => n.kind === 'SurfaceOutput');
  const postOutNode = doc.nodes.find((n) => n.kind === 'PostProcessOutput');

  if (domain === 'PostProcess' && postOutNode) {
    const ec = findEdge(postOutNode.id, 'color');
    const ev = findEdge(postOutNode.id, 'vignette');
    const ed = findEdge(postOutNode.id, 'distortion');
    const tint = ec ? evalTslVec3(ec.fromNodeId, ec.fromPort) : 'vec3(1.0)';
    const vig = ev ? evalTslScalar(ev.fromNodeId, ev.fromPort) : 'float(0.25)';
    const dist = ed ? evalTslScalar(ed.fromNodeId, ed.fromPort) : 'float(0.1)';
    return `// Auto-generated Three Shading Language (TSL) [PostProcess] (${doc.name})
import { vec3, vec2, float, uv, time, sin, mix, clamp, smoothstep, length } from 'three/tsl';

export function buildOrvexPostPass(sceneColorNode) {
  const scan = float(1.0).sub(clamp(${dist}, 0.0, 1.0).mul(0.18).mul(sin(uv().y.mul(420.0).add(time.mul(8.0))).mul(0.5).add(0.5)));
  const vigMask = smoothstep(0.95, 0.25, length(uv().sub(vec2(0.5))));
  return sceneColorNode.rgb.mul(${tint}).mul(scan).mul(mix(float(1.0).sub(clamp(${vig}, 0.0, 1.0)), 1.0, vigMask));
}`;
  }

  const eAlb = outNode ? findEdge(outNode.id, 'albedo') : undefined;
  const eMet = outNode ? findEdge(outNode.id, 'metallic') : undefined;
  const eRgh = outNode ? findEdge(outNode.id, 'roughness') : undefined;
  const eEm = outNode ? findEdge(outNode.id, 'emissive') : undefined;
  const eEmS = outNode ? findEdge(outNode.id, 'emissiveStrength') : undefined;
  const eSss = outNode ? findEdge(outNode.id, 'subsurface') : undefined;
  const eNorm = outNode ? findEdge(outNode.id, 'normal') : undefined;
  const eVert = outNode ? findEdge(outNode.id, 'vertexOffset') : undefined;

  const albedoTsl = eAlb ? evalTslVec3(eAlb.fromNodeId, eAlb.fromPort) : 'vec3(0.82, 0.84, 0.88)';
  const metalTsl = eMet ? evalTslScalar(eMet.fromNodeId, eMet.fromPort) : 'float(0.05)';
  const roughTsl = eRgh ? evalTslScalar(eRgh.fromNodeId, eRgh.fromPort) : 'float(0.45)';
  const emBaseTsl = eEm ? evalTslVec3(eEm.fromNodeId, eEm.fromPort) : 'vec3(0.0)';
  const emStrTsl = eEmS
    ? evalTslScalar(eEmS.fromNodeId, eEmS.fromPort)
    : `float(${f32(outNode?.params.value ?? (eEm ? 0.25 : 0.0))})`;
  const sssTsl = eSss ? evalTslVec3(eSss.fromNodeId, eSss.fromPort) : null;
  const normTsl = eNorm ? evalTslVec3(eNorm.fromNodeId, eNorm.fromPort) : null;

  let dispSnippet = '';
  if (eVert) {
    const dispNode = nodeMap.get(eVert.fromNodeId);
    if (dispNode?.kind === 'VertexDisplacement') {
      const ampEdge = findEdge(dispNode.id, 'amp');
      const spdEdge = findEdge(dispNode.id, 'speed');
      const ampTsl = ampEdge ? evalTslScalar(ampEdge.fromNodeId, ampEdge.fromPort) : `float(${f32(dispNode.params.displacementAmp ?? 0.12)})`;
      const spdTsl = spdEdge ? evalTslScalar(spdEdge.fromNodeId, spdEdge.fromPort) : `float(${f32(dispNode.params.speed ?? 2.0)})`;
      dispSnippet = `\n  const wavePhase = positionLocal.x.mul(3.5).add(positionLocal.z.mul(2.5)).add(time.mul(${spdTsl}));\n  material.positionNode = positionLocal.add(normalize(normalLocal).mul(sin(wavePhase).mul(${ampTsl})));`;
    }
  }
  const normSnippet = normTsl ? `\n  material.normalNode = ${normTsl};` : '';

  return `// Auto-generated Three Shading Language (TSL) [Surface] (${doc.name})
import { MeshPhysicalNodeMaterial } from 'three/webgpu';
import {
  abs, add, clamp, cos, cross, dot, float, max, mix, mul,
  mx_noise_float, mx_worley_noise_float, normalLocal, normalWorld, normalize,
  oneMinus, positionLocal, positionWorld, positionViewDirection, pow, sin,
  smoothstep, step, time, uv, vec2, vec3
} from 'three/tsl';

export function create${safeIdent(doc.name)}TslMaterial() {
  const material = new MeshPhysicalNodeMaterial();
  material.colorNode = ${albedoTsl};
  material.metalnessNode = clamp(${metalTsl}, 0.0, 1.0);
  material.roughnessNode = clamp(${roughTsl}, 0.08, 1.0);
  material.emissiveNode = ${emBaseTsl}.mul(max(0.0, ${emStrTsl}))${sssTsl ? `.add(${sssTsl})` : ''};${normSnippet}${dispSnippet}
  return material;
}`;
}

/**
 * Instantiates a real GPU-native Three.js MeshPhysicalNodeMaterial driven by TSL nodes
 * compiled from the Shader Graph document (for WebGPU + NodeMaterial pipelines).
 */
export function createTslMaterialFromShaderGraph(
  doc: ShaderGraphDocument,
): MeshPhysicalNodeMaterial | null {
  try {
    const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
    const findEdge = (toNodeId: string, toPort: string) =>
      doc.edges.find((e) => e.toNodeId === toNodeId && e.toPort === toPort);
    const outNode = doc.nodes.find((n) => n.kind === 'SurfaceOutput');
    if (!outNode) return null;

    const visited = new Set<string>();
    const toFloat = (v: number) => tslFloat(Number.isFinite(v) ? v : 0);

    const buildVec2Node = (nodeId: string, port: string): any => {
      const k = `n2:${nodeId}:${port}`;
      if (visited.has(k)) return tslUv();
      visited.add(k);
      const n = nodeMap.get(nodeId);
      let res: any = tslUv();
      if (n?.kind === 'UVTransform') {
        const eUv = findEdge(n.id, 'uv');
        const base = eUv ? buildVec2Node(eUv.fromNodeId, eUv.fromPort) : tslUv();
        const tiling = tslVec2(n.params.tilingX ?? 1.0, n.params.tilingY ?? 1.0);
        const pan = tslVec2(n.params.panX ?? 0.0, n.params.panY ?? 0.0);
        res = tslAdd(tslMul(base, tiling), tslMul(pan, tslTime));
      } else if (n?.kind === 'ParallaxOcclusion') {
        const eUv = findEdge(n.id, 'uv');
        const eH = findEdge(n.id, 'height');
        const base = eUv ? buildVec2Node(eUv.fromNodeId, eUv.fromPort) : tslUv();
        const h = eH ? buildScalarNode(eH.fromNodeId, eH.fromPort) : toFloat(n.params.value ?? 0.5);
        const depth = toFloat(n.params.pomDepth ?? 0.06);
        const denom = tslMax(toFloat(0.35), tslAbs(tslViewDir.z));
        const offset = tslMul(tslDiv(tslViewDir.xy, denom), tslMul(h, depth));
        res = tslSub(base, offset);
      }
      visited.delete(k);
      return res;
    };

    const buildScalarNode = (nodeId: string, port: string): any => {
      const k = `n1:${nodeId}:${port}`;
      if (visited.has(k)) return toFloat(0.5);
      visited.add(k);
      const n = nodeMap.get(nodeId);
      let res: any = toFloat(0.5);
      if (n) {
        switch (n.kind) {
          case 'Float':
            res = toFloat(clamp01OrNum(n.params.value, 0.5));
            break;
          case 'Time':
            res = tslAdd(toFloat(0.5), tslMul(toFloat(0.5), tslSin(tslMul(tslTime, toFloat(n.params.speed ?? 1.0)))));
            break;
          case 'CosWave': {
            const ein = findEdge(n.id, 'in');
            const x = ein ? buildScalarNode(ein.fromNodeId, ein.fromPort) : tslMul(tslTime, toFloat(n.params.speed ?? 1.0));
            res = tslAdd(toFloat(0.5), tslMul(toFloat(0.5), tslCos(x)));
            break;
          }
          case 'Fresnel': {
            const pe = findEdge(n.id, 'power');
            const pw = pe ? buildScalarNode(pe.fromNodeId, pe.fromPort) : toFloat(n.params.power ?? 3.0);
            const ndotv = tslMax(tslDot(tslNormalWorld, tslViewDir), toFloat(0.0));
            res = tslPow(tslMax(tslOneMinus(ndotv), toFloat(0.0001)), tslMax(pw, toFloat(0.01)));
            break;
          }
          case 'Noise':
          case 'SimplexNoise': {
            const eUv = findEdge(n.id, 'uv');
            const uvN = eUv ? buildVec2Node(eUv.fromNodeId, eUv.fromPort) : tslUv();
            res = tslClamp(tslAdd(tslMul(tslNoiseFloat(tslMul(uvN, toFloat(n.params.scale ?? 6.0))), toFloat(0.5)), toFloat(0.5)), 0, 1);
            break;
          }
          case 'VoronoiNoise':
          case 'WorleyFBM': {
            const eUv = findEdge(n.id, 'uv');
            const uvN = eUv ? buildVec2Node(eUv.fromNodeId, eUv.fromPort) : tslUv();
            res = tslOneMinus(tslClamp(tslWorleyNoiseFloat(tslMul(uvN, toFloat(n.params.scale ?? 4.5))), 0, 1));
            break;
          }
          case 'TriplanarMapping':
            res = tslClamp(tslAbs(tslNormalWorld.y), 0, 1);
            break;
          case 'Step': {
            const ee = findEdge(n.id, 'edge');
            const ex = findEdge(n.id, 'x');
            res = tslStep(ee ? buildScalarNode(ee.fromNodeId, ee.fromPort) : toFloat(n.params.edge0 ?? 0.5), ex ? buildScalarNode(ex.fromNodeId, ex.fromPort) : toFloat(0.5));
            break;
          }
          case 'Smoothstep': {
            const ee = findEdge(n.id, 'edge');
            const ex = findEdge(n.id, 'x');
            res = tslSmoothstep(ee ? buildScalarNode(ee.fromNodeId, ee.fromPort) : toFloat(n.params.edge0 ?? 0.2), toFloat(n.params.edge1 ?? 0.8), ex ? buildScalarNode(ex.fromNodeId, ex.fromPort) : toFloat(0.5));
            break;
          }
          case 'Remap': {
            const ein = findEdge(n.id, 'in');
            const x = ein ? buildScalarNode(ein.fromNodeId, ein.fromPort) : toFloat(n.params.value ?? 0.5);
            const inMin = n.params.inMin ?? 0.0;
            const inMax = Math.abs((n.params.inMax ?? 1.0) - inMin) < 1e-4 ? inMin + 0.001 : (n.params.inMax ?? 1.0);
            const t = tslClamp(tslDiv(tslSub(x, toFloat(inMin)), toFloat(inMax - inMin)), 0, 1);
            res = tslMix(toFloat(n.params.outMin ?? 0.0), toFloat(n.params.outMax ?? 1.0), t);
            break;
          }
          case 'MathAdd':
          case 'MathMul':
          case 'Power': {
            const ea = findEdge(n.id, 'a');
            const eb = findEdge(n.id, 'b');
            const a = ea ? buildScalarNode(ea.fromNodeId, ea.fromPort) : toFloat(0.5);
            const defaultB = n.kind === 'Power' ? (n.params.power ?? n.params.value ?? 2.0) : (n.params.value ?? 0.5);
            const b = eb ? buildScalarNode(eb.fromNodeId, eb.fromPort) : toFloat(defaultB);
            res = n.kind === 'MathAdd' ? tslAdd(a, b) : n.kind === 'MathMul' ? tslMul(a, b) : tslPow(tslMax(toFloat(0.0001), a), b);
            break;
          }
          case 'Clamp': {
            const ein = findEdge(n.id, 'in');
            const x = ein ? buildScalarNode(ein.fromNodeId, ein.fromPort) : toFloat(n.params.value ?? 0.5);
            const lo = n.params.minVal ?? n.params.inMin ?? 0;
            const hi = Math.max(lo + 0.001, n.params.maxVal ?? n.params.inMax ?? 1);
            res = tslClamp(x, lo, hi);
            break;
          }
          case 'Abs': {
            const ein = findEdge(n.id, 'in');
            res = tslAbs(ein ? buildScalarNode(ein.fromNodeId, ein.fromPort) : toFloat(n.params.value ?? 0.5));
            break;
          }
          case 'OneMinus': {
            const ein = findEdge(n.id, 'in');
            res = tslOneMinus(ein ? buildScalarNode(ein.fromNodeId, ein.fromPort) : toFloat(n.params.value ?? 0.5));
            break;
          }
          case 'Lerp': {
            const ea = findEdge(n.id, 'a');
            const eb = findEdge(n.id, 'b');
            const et = findEdge(n.id, 't');
            res = tslMix(
              ea ? buildScalarNode(ea.fromNodeId, ea.fromPort) : toFloat(0),
              eb ? buildScalarNode(eb.fromNodeId, eb.fromPort) : toFloat(1),
              tslClamp(et ? buildScalarNode(et.fromNodeId, et.fromPort) : toFloat(n.params.blend ?? 0.5), 0, 1),
            );
            break;
          }
          case 'Dot': {
            const ea = findEdge(n.id, 'a');
            const eb = findEdge(n.id, 'b');
            res = tslDot(
              ea ? buildVec3Node(ea.fromNodeId, ea.fromPort) : tslNormalWorld,
              eb ? buildVec3Node(eb.fromNodeId, eb.fromPort) : tslViewDir,
            );
            break;
          }
          case 'MetallicRoughness': {
            const em = findEdge(n.id, 'metallic');
            const er = findEdge(n.id, 'roughness');
            res = port === 'metOut'
              ? em ? buildScalarNode(em.fromNodeId, em.fromPort) : toFloat(n.params.value ?? 0.65)
              : er ? buildScalarNode(er.fromNodeId, er.fromPort) : toFloat(n.params.blend ?? 0.28);
            break;
          }
          case 'Color': {
            const c = n.params.color ?? [1, 1, 1];
            res = tslDot(tslVec3(c[0], c[1], c[2]), tslVec3(0.299, 0.587, 0.114));
            break;
          }
          default:
            res = toFloat(0.5);
        }
      }
      visited.delete(k);
      return res;
    };

    const buildVec3Node = (nodeId: string, port: string): any => {
      const k = `n3:${nodeId}:${port}`;
      if (visited.has(k)) return tslVec3(0.8, 0.8, 0.8);
      visited.add(k);
      const n = nodeMap.get(nodeId);
      let res: any = tslVec3(0.8, 0.8, 0.8);
      if (n) {
        if (n.kind === 'Color') {
          const c = n.params.color ?? [0.8, 0.8, 0.8];
          res = tslColor(new THREE.Color(c[0], c[1], c[2]));
        } else if (n.kind === 'Mix') {
          const ea = findEdge(n.id, 'a');
          const eb = findEdge(n.id, 'b');
          const et = findEdge(n.id, 't');
          res = tslMix(
            ea ? buildVec3Node(ea.fromNodeId, ea.fromPort) : tslVec3(0.8, 0.8, 0.8),
            eb ? buildVec3Node(eb.fromNodeId, eb.fromPort) : tslVec3(0.95, 0.42, 0.2),
            tslClamp(et ? buildScalarNode(et.fromNodeId, et.fromPort) : toFloat(n.params.blend ?? 0.5), 0, 1),
          );
        } else if (n.kind === 'ColorRamp') {
          const et = findEdge(n.id, 't');
          const cA = n.params.rampColorA ?? [0.08, 0.09, 0.14];
          const cB = n.params.rampColorB ?? [0.98, 0.45, 0.14];
          res = tslMix(
            tslVec3(cA[0], cA[1], cA[2]),
            tslVec3(cB[0], cB[1], cB[2]),
            tslClamp(et ? buildScalarNode(et.fromNodeId, et.fromPort) : toFloat(n.params.blend ?? 0.5), 0, 1),
          );
        } else if (n.kind === 'Iridescence') {
          const es = findEdge(n.id, 'strength');
          const st = es ? buildScalarNode(es.fromNodeId, es.fromPort) : toFloat(n.params.iridescenceStrength ?? 0.85);
          const cosTheta = tslClamp(tslDot(tslNormalWorld, tslViewDir), 0, 1);
          const angleVec = tslAdd(tslMul(cosTheta, toFloat(1.8)), tslVec3(0.0, 0.33, 0.67));
          const thin = tslAdd(tslVec3(0.5, 0.5, 0.5), tslMul(tslCos(tslMul(angleVec, toFloat(6.28318))), toFloat(0.5)));
          res = tslMix(tslVec3(0.85, 0.85, 0.85), thin, tslClamp(st, 0, 1.5));
        } else if (n.kind === 'Subsurface') {
          const eb = findEdge(n.id, 'base');
          const et = findEdge(n.id, 'thickness');
          const tint = n.params.sssTint ?? [0.35, 0.95, 0.65];
          const base = eb ? buildVec3Node(eb.fromNodeId, eb.fromPort) : tslVec3(tint[0], tint[1], tint[2]);
          const thick = et ? buildScalarNode(et.fromNodeId, et.fromPort) : toFloat(0.5);
          const rim = tslPow(tslMax(toFloat(0.0001), tslOneMinus(tslAbs(tslDot(tslNormalWorld, tslViewDir)))), toFloat(1.6));
          res = tslAdd(
            tslMul(base, toFloat(0.25)),
            tslMul(tslMul(tslVec3(tint[0], tint[1], tint[2]), rim), tslMul(toFloat(n.params.sssTranslucency ?? 0.7), tslAdd(toFloat(0.4), tslMul(thick, toFloat(0.6))))),
          );
        } else if (n.kind === 'TriplanarMapping') {
          const es = findEdge(n.id, 'scale');
          const sc = es ? buildScalarNode(es.fromNodeId, es.fromPort) : toFloat(n.params.scale ?? 2.2);
          const tint = n.params.color ?? [0.55, 0.56, 0.6];
          const nVal = tslClamp(tslAdd(tslMul(tslNoiseFloat(tslMul(tslUv(), sc)), toFloat(0.5)), toFloat(0.5)), 0, 1);
          res = tslMul(tslVec3(nVal, nVal, nVal), tslVec3(tint[0], tint[1], tint[2]));
        } else if (n.kind === 'NormalMap') {
          const eUv = findEdge(n.id, 'uv');
          const uvN = eUv ? buildVec2Node(eUv.fromNodeId, eUv.fromPort) : tslUv();
          const str = toFloat(n.params.value ?? 1.0);
          const nx = tslNoiseFloat(tslMul(uvN, toFloat(8.0)));
          const ny = tslNoiseFloat(tslAdd(tslMul(uvN, toFloat(8.0)), toFloat(3.1)));
          res = tslNormalize(tslAdd(tslNormalWorld, tslMul(tslVec3(nx, ny, toFloat(0)), str)));
        } else if (n.kind === 'NormalBlend') {
          const ea = findEdge(n.id, 'a');
          const eb = findEdge(n.id, 'b');
          const et = findEdge(n.id, 't');
          const na: any = ea ? buildVec3Node(ea.fromNodeId, ea.fromPort) : tslNormalWorld;
          const nb: any = eb ? buildVec3Node(eb.fromNodeId, eb.fromPort) : tslVec3(0, 0, 1);
          const nt: any = tslClamp(et ? buildScalarNode(et.fromNodeId, et.fromPort) : toFloat(n.params.blend ?? 0.5), 0, 1);
          const termA: any = tslMul(na, tslOneMinus(nt));
          const termB: any = tslMul(nb, nt);
          res = tslNormalize(tslAdd(termA, termB) as any);
        } else if (n.kind === 'Texture2D') {
          const eUv = findEdge(n.id, 'uv');
          const uvN = eUv ? buildVec2Node(eUv.fromNodeId, eUv.fromPort) : tslUv();
          const tint = n.params.color ?? [0.85, 0.88, 0.92];
          const nVal = tslClamp(tslAdd(tslMul(tslNoiseFloat(tslMul(uvN, toFloat(n.params.scale ?? 4.0))), toFloat(0.5)), toFloat(0.5)), 0, 1);
          res = tslMul(tslVec3(nVal, nVal, nVal), tslVec3(tint[0], tint[1], tint[2]));
        } else if (n.kind === 'Cross') {
          const ea = findEdge(n.id, 'a');
          const eb = findEdge(n.id, 'b');
          res = tslCross(
            ea ? buildVec3Node(ea.fromNodeId, ea.fromPort) : tslNormalWorld,
            eb ? buildVec3Node(eb.fromNodeId, eb.fromPort) : tslViewDir,
          );
        } else {
          const s = buildScalarNode(nodeId, port);
          res = tslVec3(s, s, s);
        }
      }
      visited.delete(k);
      return res;
    };

    const mat = new MeshPhysicalNodeMaterial();
    const eAlb = findEdge(outNode.id, 'albedo');
    if (eAlb) mat.colorNode = buildVec3Node(eAlb.fromNodeId, eAlb.fromPort);
    const eMet = findEdge(outNode.id, 'metallic');
    if (eMet) mat.metalnessNode = tslClamp(buildScalarNode(eMet.fromNodeId, eMet.fromPort), 0, 1);
    const eRgh = findEdge(outNode.id, 'roughness');
    if (eRgh) mat.roughnessNode = tslClamp(buildScalarNode(eRgh.fromNodeId, eRgh.fromPort), 0.08, 1);

    const eEm = findEdge(outNode.id, 'emissive');
    const eEmS = findEdge(outNode.id, 'emissiveStrength');
    const eSss = findEdge(outNode.id, 'subsurface');
    if (eEm || eSss) {
      const emColor = eEm ? buildVec3Node(eEm.fromNodeId, eEm.fromPort) : tslVec3(0, 0, 0);
      const emStr = eEmS ? buildScalarNode(eEmS.fromNodeId, eEmS.fromPort) : toFloat(outNode.params.value ?? 0.25);
      const emScaled = tslMul(emColor, tslMax(toFloat(0), emStr));
      mat.emissiveNode = eSss ? tslAdd(emScaled, buildVec3Node(eSss.fromNodeId, eSss.fromPort)) : emScaled;
    }

    const eAlpha = findEdge(outNode.id, 'alphaClip');
    if (eAlpha) {
      mat.opacityNode = tslClamp(buildScalarNode(eAlpha.fromNodeId, eAlpha.fromPort), 0, 1);
      mat.alphaTest = clamp01(outNode.params.edge0 ?? 0.25);
    }

    const eVert = findEdge(outNode.id, 'vertexOffset');
    if (eVert) {
      const dispNode = nodeMap.get(eVert.fromNodeId);
      if (dispNode?.kind === 'VertexDisplacement') {
        const ampEdge = findEdge(dispNode.id, 'amp');
        const spdEdge = findEdge(dispNode.id, 'speed');
        const amp = ampEdge ? buildScalarNode(ampEdge.fromNodeId, ampEdge.fromPort) : toFloat(dispNode.params.displacementAmp ?? 0.12);
        const spd = spdEdge ? buildScalarNode(spdEdge.fromNodeId, spdEdge.fromPort) : toFloat(dispNode.params.speed ?? 2.0);
        const phase = tslAdd(
          tslAdd(tslMul(tslPositionLocal.x, toFloat(3.5)), tslMul(tslPositionLocal.z, toFloat(2.5))),
          tslMul(tslTime, spd),
        );
        mat.positionNode = tslAdd(tslPositionLocal, tslMul(tslNormalize(tslNormalLocal), tslMul(tslSin(phase), amp)));
      }
    }

    return mat;
  } catch {
    return null;
  }
}

