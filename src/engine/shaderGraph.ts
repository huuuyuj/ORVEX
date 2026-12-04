import type { Vec3, Vec4 } from './types';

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
  | 'SurfaceOutput';

export type ShaderValueType = 'float' | 'vec2' | 'vec3';

export interface ShaderPortDef {
  id: string;
  label: string;
  type: ShaderValueType;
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
  nodes: ShaderGraphNode[];
  edges: ShaderGraphEdge[];
}

export interface CompiledShaderResult {
  valid: boolean;
  errors: string[];
  glslFragment: string;
  surfaceBodyGlsl: string;
  vertexDisplacementGlsl: string;
  subsurfaceGlsl: string;
  usesTime: boolean;
  usesVertexDisplacement: boolean;
  alphaClipThreshold?: number;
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
  | 'VoronoiMagma';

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
    case 'SurfaceOutput':
      return {
        inputs: [
          { id: 'albedo', label: 'Base Color', type: 'vec3' },
          { id: 'metallic', label: 'Metallic', type: 'float' },
          { id: 'roughness', label: 'Roughness', type: 'float' },
          { id: 'emissive', label: 'Emissive', type: 'vec3' },
          { id: 'emissiveStrength', label: 'Glow Strength', type: 'float' },
          { id: 'alphaClip', label: 'Alpha Mask', type: 'float' },
          { id: 'subsurface', label: 'Subsurface', type: 'vec3' },
          { id: 'vertexOffset', label: 'Vertex Offset', type: 'vec3' },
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
  return createDefaultShaderGraph('StandardRimShader');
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

export function compileShaderGraph(doc: ShaderGraphDocument): CompiledShaderResult {
  const errors: string[] = [];
  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const outNode = doc.nodes.find((n) => n.kind === 'SurfaceOutput');
  if (!outNode) {
    errors.push('Missing SurfaceOutput node in graph.');
  }
  const cycleErr = detectShaderGraphCycle(doc);
  if (cycleErr) errors.push(cycleErr);

  for (const e of doc.edges) {
    const src = nodeMap.get(e.fromNodeId);
    const dst = nodeMap.get(e.toNodeId);
    if (!src || !dst) {
      errors.push(`Broken edge "${e.id}" references missing node.`);
      continue;
    }
    const outPort = getNodePorts(src.kind).outputs.find((p) => p.id === e.fromPort);
    const inPort = getNodePorts(dst.kind).inputs.find((p) => p.id === e.toPort);
    if (!outPort || !inPort) {
      errors.push(`Invalid port connection between "${src.title}" and "${dst.title}".`);
    }
  }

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
      expr = `orvexParallaxUV(${baseUv}, normalize(vViewDirW), ${depth}, ${h})`;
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
          glsl: `pow(1.0 - max(dot(normalize(vNormalW), normalize(vViewDirW)), 0.0), ${pw.glsl})`,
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
        res = { glsl: `clamp(abs(normalize(vNormalW).y), 0.0, 1.0)`, val: 0.5 };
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
        const b = eb ? evalScalar(eb.fromNodeId, eb.fromPort) : { glsl: f32(n.params.value ?? 0.5), val: n.params.value ?? 0.5 };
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
        const lo = n.params.minVal ?? 0.0;
        const hi = Math.max(lo + 0.001, n.params.maxVal ?? 1.0);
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
        const snippet = sanitizeCustomGlslExpr(n.params.customCode || 'sin(a * 6.2831 + uTime) * 0.5 + 0.5');
        const bound = snippet
          .replace(/\buv\b/g, uv)
          .replace(/\ba\b/g, `(${a.glsl})`)
          .replace(/\bb\b/g, `(${b.glsl})`);
        res = { glsl: `(${bound})`, val: clamp01((a.val + b.val) * 0.5) };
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
        glsl: `(orvexTriplanar(vUv * 4.0, normalize(vNormalW), ${sc.glsl}) * ${vec3Glsl(tint)})`,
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
        glsl: `(${base.glsl} * 0.25 + ${vec3Glsl(tint)} * pow(max(0.0, 1.0 - abs(dot(normalize(vNormalW), normalize(vViewDirW)))), 1.6) * ${tr} * (0.4 + 0.6 * ${thick.glsl}))`,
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
      const s = evalScalar(nodeId, 'out');
      res = { glsl: `vec3(${s.glsl})`, val: [s.val, s.val, s.val] };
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
  let subsurfaceExpr = { glsl: 'vec3(0.0)', val: [0, 0, 0] as Vec3 };
  let vertexOffsetGlsl = 'vec3(0.0)';
  let usesVertexDisplacement = false;

  if (outNode && errors.length === 0) {
    const eAlb = findEdge(outNode.id, 'albedo');
    if (eAlb) albedoExpr = evalVec3(eAlb.fromNodeId, eAlb.fromPort);
    const eMet = findEdge(outNode.id, 'metallic');
    if (eMet) metalExpr = evalScalar(eMet.fromNodeId, eMet.fromPort);
    const eRgh = findEdge(outNode.id, 'roughness');
    if (eRgh) roughExpr = evalScalar(eRgh.fromNodeId, eRgh.fromPort);
    const eEm = findEdge(outNode.id, 'emissive');
    if (eEm) {
      emissiveExpr = evalVec3(eEm.fromNodeId, eEm.fromPort);
      emissiveStrExpr = { glsl: f32(outNode.params.value ?? 0.25), val: outNode.params.value ?? 0.25 };
    }
    const eEmS = findEdge(outNode.id, 'emissiveStrength');
    if (eEmS) emissiveStrExpr = evalScalar(eEmS.fromNodeId, eEmS.fromPort);
    const eAlpha = findEdge(outNode.id, 'alphaClip');
    if (eAlpha) alphaClipExpr = evalScalar(eAlpha.fromNodeId, eAlpha.fromPort);
    const eSss = findEdge(outNode.id, 'subsurface');
    if (eSss) subsurfaceExpr = evalVec3(eSss.fromNodeId, eSss.fromPort);

    const eVert = findEdge(outNode.id, 'vertexOffset');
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
      }
    }
  }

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

float orvexSimplex2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(orvexCellHash(i), orvexCellHash(i + vec2(1.0, 0.0)), u.x),
    mix(orvexCellHash(i + vec2(0.0, 1.0)), orvexCellHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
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

vec2 orvexParallaxUV(vec2 uv, vec3 viewDirW, float depth, float h) {
  vec2 offset = viewDirW.xy / max(0.35, abs(viewDirW.z)) * (h * depth);
  return uv - offset;
}

vec3 orvexTriplanar(vec2 uv, vec3 nW, float scale) {
  vec3 w = abs(nW);
  w = w / max(0.001, w.x + w.y + w.z);
  float cx = orvexHashNoise(uv * scale + vec2(1.3, 0.7));
  float cy = orvexSimplex2D(uv * scale * 1.4);
  float cz = orvexVoronoi(uv * scale * 0.9, 0.0);
  return vec3(cx * 0.95, cy * 0.92, cz * 0.96) * (0.45 + 0.55 * (w.x + w.y + w.z));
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

void orvexSurface(out vec3 outAlbedo, out float outMetallic, out float outRoughness, out vec3 outEmissive, out float outAlpha) {
  outAlbedo = ${albedoExpr.glsl};
  outMetallic = clamp(${metalExpr.glsl}, 0.0, 1.0);
  outRoughness = clamp(${roughExpr.glsl}, 0.08, 1.0);
  outEmissive = (${emissiveExpr.glsl} * max(0.0, ${emissiveStrExpr.glsl})) + orvexSubsurface();
  outAlpha = clamp(${alphaClipExpr.glsl}, 0.0, 1.0);
}
`;

  const glslFragment = `// Auto-generated by ORVEX Shader Graph (${doc.name})
uniform float uTime;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vViewDirW;
${surfaceBodyGlsl}`;

  const usesTime = surfaceBodyGlsl.includes('uTime') || vertexDisplacementGlsl.includes('uTime');
  const texturePaths = doc.nodes
    .filter((n) => n.kind === 'Texture2D' && n.params.texturePath)
    .map((n) => n.params.texturePath!);

  return {
    valid: errors.length === 0,
    errors,
    glslFragment,
    surfaceBodyGlsl,
    vertexDisplacementGlsl,
    subsurfaceGlsl,
    usesTime,
    usesVertexDisplacement,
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
