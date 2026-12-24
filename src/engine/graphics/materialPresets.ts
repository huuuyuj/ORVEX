import type { MeshRendererComponent, Vec2, Vec3, Vec4 } from '../core/types';

export type MaterialPatternKind =
  | 'grain'
  | 'brushed'
  | 'marble'
  | 'wood'
  | 'carbon'
  | 'concrete'
  | 'terrazzo';

export interface MaterialPreset {
  id: string;
  name: string;
  category: 'Stone' | 'Metal' | 'Organic' | 'Composite';
  pattern: MaterialPatternKind;
  albedoColor: Vec4;
  metallic: number;
  roughness: number;
  clearcoat: number;
  normalStrength: number;
  textureTiling: Vec2;
  emissiveColor: Vec3;
  emissiveStrength: number;
}

export const MATERIAL_PRESETS: readonly MaterialPreset[] = [
  {
    id: 'matte-ceramic',
    name: 'Matte Ceramic',
    category: 'Stone',
    pattern: 'grain',
    albedoColor: [0.85, 0.87, 0.89, 1.0],
    metallic: 0.0,
    roughness: 0.72,
    clearcoat: 0.06,
    normalStrength: 0.55,
    textureTiling: [2, 2],
    emissiveColor: [0, 0, 0],
    emissiveStrength: 0,
  },
  {
    id: 'brushed-titanium',
    name: 'Brushed Titanium',
    category: 'Metal',
    pattern: 'brushed',
    albedoColor: [0.64, 0.67, 0.72, 1.0],
    metallic: 0.86,
    roughness: 0.34,
    clearcoat: 0.08,
    normalStrength: 0.75,
    textureTiling: [2, 2],
    emissiveColor: [0, 0, 0],
    emissiveStrength: 0,
  },
  {
    id: 'satin-copper',
    name: 'Satin Copper',
    category: 'Metal',
    pattern: 'brushed',
    albedoColor: [0.76, 0.46, 0.33, 1.0],
    metallic: 0.88,
    roughness: 0.36,
    clearcoat: 0.06,
    normalStrength: 0.7,
    textureTiling: [2, 2],
    emissiveColor: [0, 0, 0],
    emissiveStrength: 0,
  },
  {
    id: 'honed-marble',
    name: 'Honed Marble',
    category: 'Stone',
    pattern: 'marble',
    albedoColor: [0.86, 0.84, 0.8, 1.0],
    metallic: 0.02,
    roughness: 0.44,
    clearcoat: 0.16,
    normalStrength: 0.6,
    textureTiling: [2, 2],
    emissiveColor: [0, 0, 0],
    emissiveStrength: 0,
  },
  {
    id: 'aged-walnut',
    name: 'Aged Walnut',
    category: 'Organic',
    pattern: 'wood',
    albedoColor: [0.43, 0.3, 0.22, 1.0],
    metallic: 0.0,
    roughness: 0.64,
    clearcoat: 0.1,
    normalStrength: 0.85,
    textureTiling: [2, 2],
    emissiveColor: [0, 0, 0],
    emissiveStrength: 0,
  },
  {
    id: 'forged-carbon',
    name: 'Forged Carbon',
    category: 'Composite',
    pattern: 'carbon',
    albedoColor: [0.16, 0.18, 0.22, 1.0],
    metallic: 0.18,
    roughness: 0.42,
    clearcoat: 0.22,
    normalStrength: 0.9,
    textureTiling: [3, 3],
    emissiveColor: [0, 0, 0],
    emissiveStrength: 0,
  },
  {
    id: 'architectural-concrete',
    name: 'Architectural Concrete',
    category: 'Stone',
    pattern: 'concrete',
    albedoColor: [0.55, 0.57, 0.6, 1.0],
    metallic: 0.0,
    roughness: 0.86,
    clearcoat: 0.0,
    normalStrength: 1.05,
    textureTiling: [3, 3],
    emissiveColor: [0, 0, 0],
    emissiveStrength: 0,
  },
  {
    id: 'smoked-slate',
    name: 'Smoked Slate',
    category: 'Stone',
    pattern: 'concrete',
    albedoColor: [0.27, 0.3, 0.35, 1.0],
    metallic: 0.04,
    roughness: 0.74,
    clearcoat: 0.04,
    normalStrength: 0.95,
    textureTiling: [3, 3],
    emissiveColor: [0, 0, 0],
    emissiveStrength: 0,
  },
  {
    id: 'velvet-basalt',
    name: 'Velvet Basalt',
    category: 'Stone',
    pattern: 'grain',
    albedoColor: [0.17, 0.19, 0.23, 1.0],
    metallic: 0.1,
    roughness: 0.6,
    clearcoat: 0.05,
    normalStrength: 0.65,
    textureTiling: [2, 2],
    emissiveColor: [0, 0, 0],
    emissiveStrength: 0,
  },
  {
    id: 'terrazzo-stone',
    name: 'Terrazzo Stone',
    category: 'Composite',
    pattern: 'terrazzo',
    albedoColor: [0.78, 0.76, 0.72, 1.0],
    metallic: 0.04,
    roughness: 0.52,
    clearcoat: 0.14,
    normalStrength: 0.75,
    textureTiling: [2, 2],
    emissiveColor: [0, 0, 0],
    emissiveStrength: 0,
  },
];

export function findMaterialPreset(presetId?: string | null): MaterialPreset | null {
  if (!presetId) return null;
  return MATERIAL_PRESETS.find((p) => p.id === presetId) ?? null;
}

export function applyMaterialPresetToMeshRenderer(
  mr: MeshRendererComponent,
  presetId: string,
): MeshRendererComponent {
  const preset = findMaterialPreset(presetId);
  if (!preset) {
    return {
      ...mr,
      materialPresetId: undefined,
    };
  }
  return {
    ...mr,
    materialPresetId: preset.id,
    albedoColor: [
      preset.albedoColor[0],
      preset.albedoColor[1],
      preset.albedoColor[2],
      mr.albedoColor[3] ?? preset.albedoColor[3],
    ],
    metallic: preset.metallic,
    roughness: preset.roughness,
    clearcoat: preset.clearcoat,
    normalStrength: preset.normalStrength,
    textureTiling: [...preset.textureTiling] as Vec2,
    emissiveColor: [...preset.emissiveColor] as Vec3,
    emissiveStrength: preset.emissiveStrength,
  };
}
