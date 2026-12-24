import { generateUuidHex } from '../scene/sceneOps';
import type { EntityData, SceneDocument, Vec3 } from '../core/types';

export interface ProceduralCsgMeshData {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
  vertexCount: number;
  triangleCount: number;
}

export type KitbashPropKind =
  | 'WoodenCrate'
  | 'ExplosiveBarrel'
  | 'StreetLamp'
  | 'TreasureChest'
  | 'CrystalBeacon'
  | 'JumpPad'
  | 'SlidingDoor';

export interface CsgStairsOptions {
  stepCount: number;
  width: number;
  height: number;
  depth: number;
}

export interface CsgSpiralStairsOptions {
  stepCount: number;
  innerRadius: number;
  outerRadius: number;
  totalHeight: number;
  turns: number;
}

export interface CsgArchOptions {
  width: number;
  height: number;
  thickness: number;
  segments: number;
}

function appendBoxMesh(
  outPos: number[],
  outNorm: number[],
  outUv: number[],
  outIdx: number[],
  cx: number,
  cy: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  rotYRad = 0,
): void {
  const hx = sx * 0.5;
  const hy = sy * 0.5;
  const hz = sz * 0.5;
  const cos = Math.cos(rotYRad);
  const sin = Math.sin(rotYRad);

  const rotatePt = (lx: number, ly: number, lz: number): Vec3 => [
    cx + lx * cos - lz * sin,
    cy + ly,
    cz + lx * sin + lz * cos,
  ];
  const rotateNorm = (nx: number, ny: number, nz: number): Vec3 => [
    nx * cos - nz * sin,
    ny,
    nx * sin + nz * cos,
  ];

  const faces: Array<{ norm: Vec3; verts: [Vec3, Vec3, Vec3, Vec3] }> = [
    { norm: [0, 1, 0], verts: [[-hx, hy, -hz], [hx, hy, -hz], [hx, hy, hz], [-hx, hy, hz]] },
    { norm: [0, -1, 0], verts: [[-hx, -hy, hz], [hx, -hy, hz], [hx, -hy, -hz], [-hx, -hy, -hz]] },
    { norm: [0, 0, 1], verts: [[-hx, -hy, hz], [-hx, hy, hz], [hx, hy, hz], [hx, -hy, hz]] },
    { norm: [0, 0, -1], verts: [[hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz], [-hx, -hy, -hz]] },
    { norm: [1, 0, 0], verts: [[hx, -hy, hz], [hx, hy, hz], [hx, hy, -hz], [hx, -hy, -hz]] },
    { norm: [-1, 0, 0], verts: [[-hx, -hy, -hz], [-hx, hy, -hz], [-hx, hy, hz], [-hx, -hy, hz]] },
  ];

  for (const f of faces) {
    const base = outPos.length / 3;
    const rn = rotateNorm(f.norm[0], f.norm[1], f.norm[2]);
    const uvs: Array<[number, number]> = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let i = 0; i < 4; i++) {
      const p = rotatePt(f.verts[i][0], f.verts[i][1], f.verts[i][2]);
      outPos.push(p[0], p[1], p[2]);
      outNorm.push(rn[0], rn[1], rn[2]);
      outUv.push(uvs[i][0], uvs[i][1]);
    }
    outIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

export function buildCsgStairsMesh(opts: Partial<CsgStairsOptions> = {}): ProceduralCsgMeshData {
  const steps = Math.max(2, Math.min(48, Math.round(opts.stepCount ?? 8)));
  const width = Math.max(0.5, Math.min(12, opts.width ?? 2.4));
  const totalH = Math.max(0.4, Math.min(20, opts.height ?? 2.8));
  const totalD = Math.max(0.8, Math.min(24, opts.depth ?? 4.2));

  const stepH = totalH / steps;
  const stepD = totalD / steps;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < steps; i++) {
    const h = stepH * (i + 1);
    const cz = -totalD * 0.5 + stepD * (i + 0.5);
    appendBoxMesh(positions, normals, uvs, indices, 0, h * 0.5, cz, width, h, stepD);
  }

  return {
    positions,
    normals,
    uvs,
    indices,
    vertexCount: positions.length / 3,
    triangleCount: indices.length / 3,
  };
}

export function buildCsgSpiralStairsMesh(
  opts: Partial<CsgSpiralStairsOptions> = {},
): ProceduralCsgMeshData {
  const steps = Math.max(4, Math.min(64, Math.round(opts.stepCount ?? 14)));
  const innerR = Math.max(0.2, Math.min(5, opts.innerRadius ?? 0.55));
  const outerR = Math.max(innerR + 0.5, Math.min(10, opts.outerRadius ?? 2.4));
  const totalH = Math.max(1.0, Math.min(24, opts.totalHeight ?? 4.2));
  const turns = Math.max(0.25, Math.min(4, opts.turns ?? 1.0));

  const stepH = totalH / steps;
  const stepLen = outerR - innerR;
  const midR = (innerR + outerR) * 0.5;
  const stepWidth = Math.max(0.28, (2 * Math.PI * midR * turns) / steps * 1.15);

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Central pillar
  appendBoxMesh(positions, normals, uvs, indices, 0, totalH * 0.5, 0, innerR * 1.6, totalH, innerR * 1.6);

  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2 * turns;
    const cy = stepH * (i + 0.5);
    const cx = Math.cos(angle) * midR;
    const cz = Math.sin(angle) * midR;
    appendBoxMesh(positions, normals, uvs, indices, cx, cy, cz, stepLen, stepH * 0.45, stepWidth, -angle);
  }

  return {
    positions,
    normals,
    uvs,
    indices,
    vertexCount: positions.length / 3,
    triangleCount: indices.length / 3,
  };
}

export function buildCsgArchMesh(opts: Partial<CsgArchOptions> = {}): ProceduralCsgMeshData {
  const width = Math.max(1.0, Math.min(16, opts.width ?? 3.6));
  const height = Math.max(1.5, Math.min(16, opts.height ?? 3.8));
  const thick = Math.max(0.2, Math.min(4, opts.thickness ?? 0.7));
  const segs = Math.max(4, Math.min(24, Math.round(opts.segments ?? 10)));

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pillarW = Math.max(0.28, width * 0.16);
  const archRadius = (width - pillarW) * 0.5;
  const pillarH = Math.max(0.6, height - archRadius);

  // Left and right pillars
  appendBoxMesh(positions, normals, uvs, indices, -archRadius, pillarH * 0.5, 0, pillarW, pillarH, thick);
  appendBoxMesh(positions, normals, uvs, indices, archRadius, pillarH * 0.5, 0, pillarW, pillarH, thick);

  // Arch voussoirs
  const segArc = Math.PI / segs;
  const segLen = Math.max(0.22, archRadius * segArc * 1.2);
  for (let i = 0; i < segs; i++) {
    const theta = ((i + 0.5) / segs) * Math.PI;
    const cx = Math.cos(theta) * archRadius;
    const cy = pillarH + Math.sin(theta) * archRadius;
    appendBoxMesh(positions, normals, uvs, indices, cx, cy, 0, pillarW, segLen, thick, 0);
  }

  return {
    positions,
    normals,
    uvs,
    indices,
    vertexCount: positions.length / 3,
    triangleCount: indices.length / 3,
  };
}

export function computeSurfaceMagnetPose(
  hitPoint: Vec3,
  hitNormal: Vec3,
  entityScale: Vec3 = [1, 1, 1],
): { position: Vec3; rotation: Vec3 } {
  const nLen = Math.hypot(hitNormal[0], hitNormal[1], hitNormal[2]);
  const nx = nLen > 1e-5 ? hitNormal[0] / nLen : 0;
  const ny = nLen > 1e-5 ? hitNormal[1] / nLen : 1;
  const nz = nLen > 1e-5 ? hitNormal[2] / nLen : 0;

  const lift = Math.max(0.15, entityScale[1] * 0.5);
  const position: Vec3 = [
    Number((hitPoint[0] + nx * lift).toFixed(3)),
    Number((hitPoint[1] + ny * lift).toFixed(3)),
    Number((hitPoint[2] + nz * lift).toFixed(3)),
  ];

  // Align local +Y axis to hitNormal
  const pitchRad = Math.asin(Math.max(-1, Math.min(1, nz)));
  const rollRad = Math.atan2(-nx, Math.max(1e-4, ny));
  const RAD2DEG = 180 / Math.PI;
  const rotation: Vec3 = [
    Number((pitchRad * RAD2DEG).toFixed(2)),
    0,
    Number((rollRad * RAD2DEG).toFixed(2)),
  ];
  return { position, rotation };
}

export function spawnCsgStructureInScene(
  scene: SceneDocument,
  kind: 'Stairs' | 'SpiralStairs' | 'Arch',
  origin: Vec3 = [0, 0, 0],
): { scene: SceneDocument; rootId: string; createdCount: number } {
  const entities = [...scene.entities];
  const rootId = generateUuidHex();
  let createdCount = 0;

  const root: EntityData = {
    id: rootId,
    name: `CSG_${kind}`,
    tag: 'Architecture',
    active: true,
    parentId: null,
    transform: { position: [...origin] as Vec3, rotation: [0, 0, 0], scale: [1, 1, 1] },
  };
  entities.push(root);
  createdCount++;

  const addBlock = (
    name: string,
    pos: Vec3,
    scale: Vec3,
    rotYDeg = 0,
    color: [number, number, number, number] = [0.62, 0.65, 0.7, 1],
  ) => {
    createdCount++;
    entities.push({
      id: generateUuidHex(),
      name,
      tag: 'Architecture',
      active: true,
      parentId: rootId,
      transform: { position: pos, rotation: [0, rotYDeg, 0], scale },
      meshRenderer: {
        enabled: true,
        meshType: 'Cube',
        meshAssetPath: '',
        materialAssetPath: '',
        albedoTexturePath: '',
        albedoColor: color,
        metallic: 0.08,
        roughness: 0.72,
        clearcoat: 0,
        normalStrength: 1,
        textureTiling: [1, 1],
        emissiveColor: [0, 0, 0],
        emissiveStrength: 0,
        castShadows: true,
        receiveShadows: true,
        doubleSided: false,
      },
      collider: {
        enabled: true,
        shape: 'Box',
        size: [1, 1, 1],
        center: [0, 0, 0],
        radius: 0.5,
        height: 1,
        isTrigger: false,
        material: { dynamicFriction: 0.6, staticFriction: 0.7, restitution: 0.1 },
      },
    });
  };

  if (kind === 'Stairs') {
    const steps = 8;
    const stepH = 0.28;
    const stepD = 0.52;
    for (let i = 0; i < steps; i++) {
      const h = stepH * (i + 1);
      addBlock(`Step_${i + 1}`, [0, h * 0.5, -2.0 + stepD * i], [2.4, h, stepD], 0);
    }
  } else if (kind === 'SpiralStairs') {
    const steps = 12;
    addBlock('CenterPillar', [0, 1.8, 0], [0.7, 3.6, 0.7], 0, [0.46, 0.49, 0.54, 1]);
    for (let i = 0; i < steps; i++) {
      const angleRad = (i / steps) * Math.PI * 2;
      const r = 1.45;
      addBlock(
        `SpiralStep_${i + 1}`,
        [Math.cos(angleRad) * r, 0.3 * (i + 1), Math.sin(angleRad) * r],
        [1.55, 0.18, 0.78],
        (-angleRad * 180) / Math.PI,
      );
    }
  } else {
    addBlock('LeftPillar', [-1.5, 1.4, 0], [0.65, 2.8, 0.75], 0);
    addBlock('RightPillar', [1.5, 1.4, 0], [0.65, 2.8, 0.75], 0);
    addBlock('ArchLintel', [0, 3.05, 0], [3.65, 0.58, 0.82], 0, [0.54, 0.58, 0.64, 1]);
  }

  return { scene: { ...scene, entities }, rootId, createdCount };
}

export function spawnKitbashPropInScene(
  scene: SceneDocument,
  kind: KitbashPropKind,
  position: Vec3 = [0, 0.6, 0],
): { scene: SceneDocument; createdId: string } {
  const id = generateUuidHex();
  const baseRenderer = {
    enabled: true,
    meshType: 'Cube' as const,
    meshAssetPath: '',
    materialAssetPath: '',
    albedoTexturePath: '',
    albedoColor: [0.62, 0.45, 0.28, 1] as [number, number, number, number],
    metallic: 0.1,
    roughness: 0.65,
    clearcoat: 0,
    normalStrength: 1,
    textureTiling: [1, 1] as [number, number],
    emissiveColor: [0, 0, 0] as Vec3,
    emissiveStrength: 0,
    castShadows: true,
    receiveShadows: true,
    doubleSided: false,
  };

  let entity: EntityData = {
    id,
    name: kind,
    tag: 'Prop',
    active: true,
    parentId: null,
    transform: { position: [...position] as Vec3, rotation: [0, 0, 0], scale: [1, 1, 1] },
    meshRenderer: { ...baseRenderer },
    collider: {
      enabled: true,
      shape: 'Box',
      size: [1, 1, 1],
      center: [0, 0, 0],
      radius: 0.5,
      height: 1,
      isTrigger: false,
      material: { dynamicFriction: 0.5, staticFriction: 0.6, restitution: 0.25 },
    },
  };

  if (kind === 'WoodenCrate') {
    entity.rigidbody = {
      enabled: true,
      bodyType: 'Dynamic',
      mass: 2.2,
      drag: 0.15,
      angularDrag: 0.3,
      useGravity: true,
    };
  } else if (kind === 'ExplosiveBarrel') {
    entity.tag = 'Explosive';
    entity.transform.scale = [0.75, 1.15, 0.75];
    entity.meshRenderer!.meshType = 'Cylinder';
    entity.meshRenderer!.albedoColor = [0.85, 0.18, 0.14, 1];
    entity.meshRenderer!.metallic = 0.55;
    entity.meshRenderer!.roughness = 0.36;
    entity.rigidbody = {
      enabled: true,
      bodyType: 'Dynamic',
      mass: 3.0,
      drag: 0.12,
      angularDrag: 0.25,
      useGravity: true,
    };
  } else if (kind === 'StreetLamp') {
    entity.transform.scale = [0.22, 3.6, 0.22];
    entity.transform.position[1] = position[1] + 1.3;
    entity.meshRenderer!.meshType = 'Cylinder';
    entity.meshRenderer!.albedoColor = [0.18, 0.2, 0.24, 1];
    entity.meshRenderer!.metallic = 0.85;
    entity.pointLight = {
      enabled: true,
      color: [1.0, 0.86, 0.62],
      intensity: 4.5,
      range: 14,
      castShadows: false,
      useKelvin: true,
      kelvin: 3400,
    };
  } else if (kind === 'TreasureChest') {
    entity.transform.scale = [1.15, 0.75, 0.8];
    entity.meshRenderer!.albedoColor = [0.78, 0.56, 0.18, 1];
    entity.meshRenderer!.metallic = 0.65;
    entity.meshRenderer!.roughness = 0.32;
    entity.rigidbody = {
      enabled: true,
      bodyType: 'Dynamic',
      mass: 4.5,
      drag: 0.2,
      angularDrag: 0.35,
      useGravity: true,
    };
  } else if (kind === 'CrystalBeacon') {
    entity.transform.scale = [0.55, 1.45, 0.55];
    entity.transform.rotation = [0, 35, 12];
    entity.meshRenderer!.meshType = 'Capsule';
    entity.meshRenderer!.albedoColor = [0.24, 0.82, 1.0, 1];
    entity.meshRenderer!.emissiveColor = [0.18, 0.76, 1.0];
    entity.meshRenderer!.emissiveStrength = 2.4;
    entity.meshRenderer!.roughness = 0.14;
    entity.pointLight = {
      enabled: true,
      color: [0.25, 0.82, 1.0],
      intensity: 3.2,
      range: 10,
      castShadows: false,
    };
  } else if (kind === 'JumpPad') {
    entity.tag = 'JumpPad';
    entity.transform.scale = [1.8, 0.24, 1.8];
    entity.meshRenderer!.albedoColor = [0.14, 0.86, 0.52, 1];
    entity.meshRenderer!.emissiveColor = [0.12, 0.92, 0.55];
    entity.meshRenderer!.emissiveStrength = 1.6;
    entity.collider!.isTrigger = true;
  } else if (kind === 'SlidingDoor') {
    entity.tag = 'Door';
    entity.transform.scale = [2.2, 2.8, 0.28];
    entity.transform.position[1] = position[1] + 0.9;
    entity.meshRenderer!.albedoColor = [0.32, 0.38, 0.46, 1];
    entity.meshRenderer!.metallic = 0.72;
    entity.meshRenderer!.roughness = 0.3;
  }

  return {
    scene: { ...scene, entities: [...scene.entities, entity] },
    createdId: id,
  };
}

export interface Engine100Capability {
  id: number;
  group: string;
  title: string;
  module: string;
}

export const ENGINE_100_CAPABILITIES: Engine100Capability[] = [
  // 1-10: Zero-Error 2D UI & HUD
  { id: 1, group: '2D UI & HUD', title: 'ScreenSpaceOverlay & WorldSpace Dual UI Pipeline', module: 'HUDCanvasOverlay' },
  { id: 2, group: '2D UI & HUD', title: '10-Point Anchor & Stretch Zero-Clip Layout Engine', module: 'uiLayout' },
  { id: 3, group: '2D UI & HUD', title: 'Edit Mode Live UI Preview & Drag Positioning', module: 'HUDCanvasOverlay' },
  { id: 4, group: '2D UI & HUD', title: 'Crash-Proof C# OrvexUI & UI Runtime API', module: 'CSharpRuntime' },
  { id: 5, group: '2D UI & HUD', title: 'Interactive 4-State Button with Click Audio', module: 'HUDCanvasOverlay' },
  { id: 6, group: '2D UI & HUD', title: 'Dynamic World-Projected Floating Damage Popups', module: 'Viewport3D' },
  { id: 7, group: '2D UI & HUD', title: 'Ghost-Depletion Animated Health & Stamina Bars', module: 'HUDCanvasOverlay' },
  { id: 8, group: '2D UI & HUD', title: 'Circular & Radial Cooldown Progress Ring Widget', module: 'HUDCanvasOverlay' },
  { id: 9, group: '2D UI & HUD', title: '1-Click HUD Template Kits (RPG, Sci-Fi, Timer, Dialogue)', module: 'uiLayout' },
  { id: 10, group: '2D UI & HUD', title: 'Typewriter Dialogue & Subtitle Overlay Component', module: 'HUDCanvasOverlay' },
  // 11-20: Animation State Machine Overhaul
  { id: 11, group: 'Animation', title: 'Visual Animator State Machine Node Graph', module: 'AnimationTimeline' },
  { id: 12, group: 'Animation', title: 'Animator Parameter Blackboard (Float/Int/Bool/Trigger)', module: 'AnimationTimeline' },
  { id: 13, group: 'Animation', title: 'Transition Rules (>, <, ==, !=, Trigger) & ExitTime', module: 'animation' },
  { id: 14, group: 'Animation', title: 'Multi-Clip Cross-Fade Pose Blending', module: 'animation' },
  { id: 15, group: 'Animation', title: 'AnyState Global Interrupt Transitions', module: 'animation' },
  { id: 16, group: 'Animation', title: 'Multi-Select Dope Sheet & Batch Time Scaling', module: 'AnimationTimeline' },
  { id: 17, group: 'Animation', title: 'Additive Pose Layering & Spring Motion', module: 'animation' },
  { id: 18, group: 'Animation', title: 'Timeline Animation Event Markers & Sound Triggers', module: 'animation' },
  { id: 19, group: 'Animation', title: 'Two-Bone IK & Full-Body FABRIK Foot Grounding', module: 'animation' },
  { id: 20, group: 'Animation', title: 'Root Motion Delta & Cinematic Camera Sequencer', module: 'animation' },
  // 21-30: Supercharged Shader Graph
  { id: 21, group: 'Shader Graph', title: 'Subsurface Scattering (SSS) Translucency Output', module: 'shaderGraph' },
  { id: 22, group: 'Shader Graph', title: 'Triplanar World-Space Projection Node', module: 'shaderGraph' },
  { id: 23, group: 'Shader Graph', title: 'Voronoi Cellular Noise (Euclidean/Manhattan/Chebychev)', module: 'shaderGraph' },
  { id: 24, group: 'Shader Graph', title: 'Worley Fractal (FBM) Multi-Octave Turbulence Node', module: 'shaderGraph' },
  { id: 25, group: 'Shader Graph', title: 'Parallax Occlusion Mapping (POM) UV Depth Node', module: 'shaderGraph' },
  { id: 26, group: 'Shader Graph', title: 'Real-Time Vertex Position Displacement Output', module: 'Viewport3D' },
  { id: 27, group: 'Shader Graph', title: 'Live Procedural Node Preview Swatches', module: 'ShaderGraphEditor' },
  { id: 28, group: 'Shader Graph', title: 'Custom GLSL Expression Injection Node', module: 'shaderGraph' },
  { id: 29, group: 'Shader Graph', title: 'Thin-Film Iridescence & Fresnel Rim Shader', module: 'shaderGraph' },
  { id: 30, group: 'Shader Graph', title: 'Reoriented Normal Map Blend & Color Ramp', module: 'shaderGraph' },
  // 31-40: Gameplay & Physics Sandbox
  { id: 31, group: 'Gameplay', title: 'First-Person Gravity Beam Physics Grabber (E)', module: 'playerPhysicsRig' },
  { id: 32, group: 'Gameplay', title: 'Projectile Cannon Blaster with CCD Ballistics (LMB)', module: 'playerPhysicsRig' },
  { id: 33, group: 'Gameplay', title: '3-Mode Ammo Selector (Heavy Iron, Rubber, Plasma)', module: 'Viewport3D' },
  { id: 34, group: 'Gameplay', title: 'Throwable Velocity Impulse & Scroll Distance', module: 'playerPhysicsRig' },
  { id: 35, group: 'Gameplay', title: 'Camera-Mounted Flashlight Toggle (F)', module: 'Viewport3D' },
  { id: 36, group: 'Gameplay', title: 'Interactive Destructible Stacks & Toppling Physics', module: 'PhysicsWorld' },
  { id: 37, group: 'Gameplay', title: 'Physics Jump Pad & Bounce Volume Triggers', module: 'Kitbash' },
  { id: 38, group: 'Gameplay', title: 'Interactive Trigger Doors & Sliding Gates', module: 'Kitbash' },
  { id: 39, group: 'Gameplay', title: 'Play Mode Tactical Reticle & Target Lock Indicator', module: 'HUDCanvasOverlay' },
  { id: 40, group: 'Gameplay', title: 'Collectibles & Floating Beacon Triggers', module: 'CSharpRuntime' },
  // 41-50: WebAudio & Acoustics
  { id: 41, group: 'Audio', title: 'Zero-Asset WebAudio Procedural SFX Synthesizer', module: 'proceduralAudio' },
  { id: 42, group: 'Audio', title: '3D HRTF Spatial Audio Distance Attenuation', module: 'audio' },
  { id: 43, group: 'Audio', title: 'Acoustic EAX Reverb Zones (Cave/Cathedral/Hall)', module: 'audio' },
  { id: 44, group: 'Audio', title: 'Velocity-Scaled Doppler Frequency Shift', module: 'engineSystems80' },
  { id: 45, group: 'Audio', title: 'Wall Occlusion Low-Pass Acoustic Filtering', module: 'engineSystems80' },
  { id: 46, group: 'Audio', title: 'Multi-Stem Adaptive Music Intensity Crossfader', module: 'engineSystems80' },
  { id: 47, group: 'Audio', title: 'Surface-Aware Footstep Material Acoustics', module: 'proceduralAudio' },
  { id: 48, group: 'Audio', title: 'Procedural Explosion & Impact Velocity Audio', module: 'proceduralAudio' },
  { id: 49, group: 'Audio', title: 'Dual-Shelf EQ & Audio Clip OneShot API', module: 'audio' },
  { id: 50, group: 'Audio', title: 'VideoTexture Audio Sync & Playback Controls', module: 'Viewport3D' },
  // 51-60: Advanced Physics
  { id: 51, group: 'Physics', title: 'Rapier3D WASM RigidBody & Kinematic Fallback', module: 'PhysicsWorld' },
  { id: 52, group: 'Physics', title: 'Inverse-Square Radial Explosion Shockwave Impulse', module: 'playerPhysicsRig' },
  { id: 53, group: 'Physics', title: 'Verlet Cloth Banner Wind & Gravity Simulation', module: 'PhysicsWorld' },
  { id: 54, group: 'Physics', title: 'Archimedes Ocean Wave Multi-Point Buoyancy', module: 'PhysicsWorld' },
  { id: 55, group: 'Physics', title: '4-Wheel Raycast Vehicle Suspension & Drift', module: 'advancedSystems' },
  { id: 56, group: 'Physics', title: 'SPH Smoothed-Particle Hydrodynamics Fluid Solver', module: 'fluidSolver' },
  { id: 57, group: 'Physics', title: 'Soft Body Jelly Volume-Conserving Squash & Stretch', module: 'advancedSystems' },
  { id: 58, group: 'Physics', title: 'Distance, Spring & Hinge Physics Joints', module: 'PhysicsWorld' },
  { id: 59, group: 'Physics', title: 'Continuous Collision Detection (CCD) Anti-Tunneling', module: 'PhysicsWorld' },
  { id: 60, group: 'Physics', title: 'Voronoi Rigid-Body Fracture Shard Spawner', module: 'advancedSystems' },
  // 61-70: Cinematic Graphics & Lighting
  { id: 61, group: 'Graphics', title: '3D Core (Standard) & 3D HDR (UDR) Dual Pipeline', module: 'environment' },
  { id: 62, group: 'Graphics', title: 'Dynamic Sky-Matched PMREM Environment IBL', module: 'Viewport3D' },
  { id: 63, group: 'Graphics', title: 'Cascaded PCF Shadow Maps with Texel Snapping', module: 'lightingOverlays' },
  { id: 64, group: 'Graphics', title: 'Volumetric Sun Shafts & Height Fog Valley Pooling', module: 'Viewport3D' },
  { id: 65, group: 'Graphics', title: 'Screen-Space Decal Projector System', module: 'Viewport3D' },
  { id: 66, group: 'Graphics', title: 'SSAO + UnrealBloom + RCAS + SMAA/TAA Post-FX', module: 'Viewport3D' },
  { id: 67, group: 'Graphics', title: 'Bokeh Depth of Field & Velocity Motion Blur', module: 'lightingOverlays' },
  { id: 68, group: 'Graphics', title: 'SSGI Indirect Bounce & Voxel GI Light Grid', module: 'voxelGi' },
  { id: 69, group: 'Graphics', title: 'Vignette, Chromatic Aberration & Film Grain Lens FX', module: 'lightingOverlays' },
  { id: 70, group: 'Graphics', title: 'Dynamic Gerstner Wave Ocean & Weather Particles', module: 'waterTerrainWeather' },
  // 71-80: AI, C# & Gameplay Systems
  { id: 71, group: 'AI & Scripting', title: 'Embedded Split-Pane C# IDE with Syntax & Gutter Errors', module: 'CSharpExplorerPanel' },
  { id: 72, group: 'AI & Scripting', title: 'ORVEX C# IntelliSense & [SerializeField] Sync', module: 'CSharpRuntime' },
  { id: 73, group: 'AI & Scripting', title: 'Visual Script Node Graph to C# Class Codegen', module: 'VisualScriptingEditor' },
  { id: 74, group: 'AI & Scripting', title: 'Behavior Tree Sequence/Selector/Decorator Inspector', module: 'EngineWorkbenchPanel' },
  { id: 75, group: 'AI & Scripting', title: 'GOAP (Goal-Oriented Action Planning) A* Solver', module: 'engineSystems80' },
  { id: 76, group: 'AI & Scripting', title: 'NavMesh Bake & Dynamic A* Obstacle Pathfinding', module: 'navMesh' },
  { id: 77, group: 'AI & Scripting', title: 'Hitbox vs Hurtbox Combat Team Damage Matrix', module: 'PhysicsWorld' },
  { id: 78, group: 'AI & Scripting', title: 'Branching Quest Dialogue & Crafting Recipe Engine', module: 'EngineWorkbenchPanel' },
  { id: 79, group: 'AI & Scripting', title: 'In-Game Replay & Time Rewind Ring Buffer', module: 'advancedSystems' },
  { id: 80, group: 'AI & Scripting', title: 'In-App C# [Test] Runner & Per-Script Profiler', module: 'CSharpRuntime' },
  // 81-90: World Building, CSG & Terrain
  { id: 81, group: 'World & CSG', title: 'Modular CSG Straight Stairs, Spiral Stairs & Arch Builder', module: 'csgBuilder' },
  { id: 82, group: 'World & CSG', title: 'Shift Surface Magnet & Normal Alignment Snap', module: 'csgBuilder' },
  { id: 83, group: 'World & CSG', title: 'Kitbash 3D Prop Palette (Crate, Barrel, Lamp, Crystal)', module: 'csgBuilder' },
  { id: 84, group: 'World & CSG', title: 'BSP Procedural Dungeon & Wave Function Collapse Grid', module: 'advancedSystems' },
  { id: 85, group: 'World & CSG', title: 'Interactive Terrain Sculpt, Smooth & Flatten Brush', module: 'terrainBrush' },
  { id: 86, group: 'World & CSG', title: '4-Layer Terrain Splatmap Painting (Grass/Rock/Sand/Snow)', module: 'terrainBrush' },
  { id: 87, group: 'World & CSG', title: 'Procedural Foliage Scatter Brush with Wind Sway', module: 'waterTerrainWeather' },
  { id: 88, group: 'World & CSG', title: 'Hydraulic Droplet Terrain Erosion & Voxel Mesher', module: 'advancedSystems' },
  { id: 89, group: 'World & CSG', title: 'Auto-LOD Chain Mesh Simplifier & Distance Culling', module: 'meshLod' },
  { id: 90, group: 'World & CSG', title: 'Scene GI Lightmap & Probe Grid Baker', module: 'advancedSystems' },
  // 91-100: Editor, Netcode & Publishing
  { id: 91, group: 'Editor & Tools', title: 'High-Res Viewport PNG Screenshot Capture', module: 'Toolbar' },
  { id: 92, group: 'Editor & Tools', title: 'Bilingual EN / VI Quick Tooltips & UI Localization', module: 'Toolbar' },
  { id: 93, group: 'Editor & Tools', title: 'Prefab Creation, Instantiation & Override Revert', module: 'prefab' },
  { id: 94, group: 'Editor & Tools', title: 'One-Click Standalone Player Runtime Tab', module: 'playerMain' },
  { id: 95, group: 'Editor & Tools', title: 'Replication Graph & Client Prediction Netcode Lab', module: 'netcode' },
  { id: 96, group: 'Editor & Tools', title: 'Real-Time Memory, VRAM & Draw Call Profiler', module: 'ProfilerPanel' },
  { id: 97, group: 'Editor & Tools', title: 'Visual Physics Raycast & ShapeCast Debugger', module: 'EngineWorkbenchPanel' },
  { id: 98, group: 'Editor & Tools', title: 'Standalone WebGL Game Build & Zip Exporter', module: 'ExportBuildModal' },
  { id: 99, group: 'Editor & Tools', title: 'Crash Recovery Vault & Configurable Auto-Save', module: 'sceneRecovery' },
  { id: 100, group: 'Editor & Tools', title: 'Ctrl+K Global Command Palette & Workspace Presets', module: 'CommandPalette' },
];
