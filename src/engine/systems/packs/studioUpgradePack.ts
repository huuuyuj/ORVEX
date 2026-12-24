import { generateUuidHex } from '../../scene/sceneOps';
import {
  AvatarBoneMaskDef,
  EntityData,
  FCurveTrackDef,
  FogVolumeComponent,
  GreyboxComponent,
  LightCookiePattern,
  LightIesProfile,
  PrefabDocument,
  RagdollConfig,
  RopeVerletComponent,
  SceneDocument,
  SplineComponent,
  SplineControlPoint,
  Vec3,
} from '../../core/types';

// ============================================================================
// 1. Graphics: 3D LUT (.CUBE), EV Histogram, IES/Cookies, Froxel Fog & DRS
// ============================================================================

export type LutPresetId =
  | 'None'
  | 'CinematicTealOrange'
  | 'NoirMonochrome'
  | 'WarmKodak'
  | 'SciFiCool'
  | 'CyberAmber';

export interface ParsedCubeLut {
  title: string;
  size: number;
  data: Float32Array;
}

export function parseCubeLutText(cubeText: string): ParsedCubeLut {
  const lines = cubeText.split(/\r?\n/);
  let title = 'Custom LUT';
  let size = 16;
  const values: number[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('TITLE')) {
      title = line.replace(/^TITLE\s+/, '').replace(/^"|"$/g, '').trim() || title;
      continue;
    }
    if (line.startsWith('LUT_3D_SIZE')) {
      const parsed = Number.parseInt(line.split(/\s+/)[1] || '16', 10);
      if (Number.isFinite(parsed) && parsed >= 2 && parsed <= 64) size = parsed;
      continue;
    }
    if (line.startsWith('DOMAIN_MIN') || line.startsWith('DOMAIN_MAX')) continue;
    const parts = line.split(/\s+/).map(Number);
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      values.push(parts[0], parts[1], parts[2]);
    }
  }

  return {
    title,
    size,
    data: new Float32Array(values),
  };
}

export function applyLutColorGrading(
  rgb: Vec3,
  preset: LutPresetId,
  intensity = 1.0,
): Vec3 {
  const t = Math.max(0, Math.min(1, intensity));
  if (preset === 'None' || t <= 0) return rgb;
  const [r, g, b] = rgb;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  let target: Vec3 = [r, g, b];

  if (preset === 'CinematicTealOrange') {
    const shadowWeight = Math.max(0, 1 - lum * 1.4);
    const highWeight = Math.max(0, lum * 1.35 - 0.35);
    target = [
      Math.min(1, r * (1 + highWeight * 0.28) - shadowWeight * 0.08),
      Math.min(1, g * (1 + highWeight * 0.06) + shadowWeight * 0.04),
      Math.min(1, b * (1 - highWeight * 0.14) + shadowWeight * 0.16),
    ];
  } else if (preset === 'NoirMonochrome') {
    const c = Math.max(0, Math.min(1, (lum - 0.5) * 1.28 + 0.5));
    target = [c, c, c * 1.02];
  } else if (preset === 'WarmKodak') {
    target = [
      Math.min(1, r * 1.12 + 0.02),
      Math.min(1, g * 1.02 + 0.01),
      Math.max(0, b * 0.86),
    ];
  } else if (preset === 'SciFiCool') {
    target = [
      Math.max(0, r * 0.88),
      Math.min(1, g * 1.04 + 0.02),
      Math.min(1, b * 1.16 + 0.04),
    ];
  } else if (preset === 'CyberAmber') {
    target = [
      Math.min(1, r * 1.18 + 0.03),
      Math.min(1, g * 0.96 + lum * 0.06),
      Math.max(0, b * 0.74),
    ];
  }

  return [
    r + (target[0] - r) * t,
    g + (target[1] - g) * t,
    b + (target[2] - b) * t,
  ];
}

export interface ExposureHistogramData {
  bins: number[]; // 32 bins normalized 0..1
  avgEv: number;
  clippedHighlightsPct: number;
  crushedShadowsPct: number;
}

export function computeExposureHistogram(pixels: Uint8Array | Uint8ClampedArray): ExposureHistogramData {
  const bins = new Array<number>(32).fill(0);
  if (!pixels || pixels.length < 4) {
    return { bins, avgEv: 0, clippedHighlightsPct: 0, crushedShadowsPct: 0 };
  }
  const totalPixels = Math.floor(pixels.length / 4);
  let lumSum = 0;
  let clipped = 0;
  let crushed = 0;

  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i] / 255;
    const g = pixels[i + 1] / 255;
    const b = pixels[i + 2] / 255;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    lumSum += lum;
    if (lum >= 0.96) clipped += 1;
    if (lum <= 0.04) crushed += 1;
    const binIdx = Math.min(31, Math.max(0, Math.floor(lum * 31.999)));
    bins[binIdx] += 1;
  }

  const maxBin = Math.max(1, ...bins);
  for (let i = 0; i < 32; i++) {
    bins[i] = Number((bins[i] / maxBin).toFixed(3));
  }
  const meanLum = Math.max(0.001, lumSum / Math.max(1, totalPixels));
  const avgEv = Number(Math.log2(meanLum / 0.18).toFixed(2));
  return {
    bins,
    avgEv,
    clippedHighlightsPct: Number(((clipped / Math.max(1, totalPixels)) * 100).toFixed(1)),
    crushedShadowsPct: Number(((crushed / Math.max(1, totalPixels)) * 100).toFixed(1)),
  };
}

export function evaluateLightCookieAndIes(
  uv: [number, number],
  cookie: LightCookiePattern = 'None',
  ies: LightIesProfile = 'None',
): number {
  const u = uv[0] * 2 - 1;
  const v = uv[1] * 2 - 1;
  const radial = Math.sqrt(u * u + v * v);
  let cookieMask = 1;

  if (cookie === 'WindowGrate') {
    const gx = Math.abs(Math.sin(u * Math.PI * 3));
    const gy = Math.abs(Math.sin(v * Math.PI * 3));
    cookieMask = gx > 0.2 && gy > 0.2 ? 1.0 : 0.12;
  } else if (cookie === 'FoliageCanopy') {
    const leafNoise = Math.sin(u * 11 + v * 5) * Math.cos(v * 9 - u * 4);
    cookieMask = leafNoise > -0.15 ? 0.95 : 0.24;
  } else if (cookie === 'TacticalFlashlight') {
    const ring = radial < 0.72 ? 1.0 : Math.max(0, 1 - (radial - 0.72) * 3.5);
    const innerHotspot = radial < 0.28 ? 1.25 : 0.85;
    cookieMask = ring * innerHotspot;
  } else if (cookie === 'Grid') {
    cookieMask = Math.abs(u % 0.35) < 0.05 || Math.abs(v % 0.35) < 0.05 ? 0.15 : 1.0;
  }

  let iesWeight = 1;
  if (ies === 'StreetLamp') {
    iesWeight = Math.max(0.1, 1.15 - radial * 0.65) * (0.85 + 0.15 * Math.cos(Math.atan2(v, u) * 2));
  } else if (ies === 'DownlightWide') {
    iesWeight = Math.max(0, Math.cos(Math.min(Math.PI * 0.5, radial * 1.25)));
  } else if (ies === 'SpotNarrow') {
    iesWeight = Math.exp(-radial * radial * 5.2);
  } else if (ies === 'MuseumWash') {
    iesWeight = Math.max(0.05, 1 - Math.pow(radial, 1.4)) * (v > -0.35 ? 1.1 : 0.5);
  }

  return Math.max(0, Math.min(1.5, cookieMask * iesWeight));
}

export function sampleFroxelFogVolumes(
  worldPos: Vec3,
  entities: EntityData[],
): { density: number; scatterColor: Vec3; absorption: number } {
  let totalDensity = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  let absorption = 0;

  for (const ent of entities) {
    if (!ent.active || !ent.fogVolume || !ent.fogVolume.enabled) continue;
    const fv: FogVolumeComponent = ent.fogVolume;
    const dx = Math.abs(worldPos[0] - ent.transform.position[0]);
    const dy = Math.abs(worldPos[1] - ent.transform.position[1]);
    const dz = Math.abs(worldPos[2] - ent.transform.position[2]);
    const hx = Math.max(0.1, fv.size[0] * 0.5);
    const hy = Math.max(0.1, fv.size[1] * 0.5);
    const hz = Math.max(0.1, fv.size[2] * 0.5);

    let falloff = 0;
    if (fv.shape === 'Sphere') {
      const normDist = Math.sqrt((dx / hx) ** 2 + (dy / hy) ** 2 + (dz / hz) ** 2);
      if (normDist < 1) falloff = 1 - normDist * normDist;
    } else {
      if (dx <= hx && dy <= hy && dz <= hz) {
        const edge = Math.min(1 - dx / hx, 1 - dy / hy, 1 - dz / hz);
        falloff = Math.min(1, edge * 3);
      }
    }

    if (falloff > 0) {
      const d = fv.density * falloff;
      totalDensity += d;
      r += fv.scatterColor[0] * d;
      g += fv.scatterColor[1] * d;
      b += fv.scatterColor[2] * d;
      absorption = Math.max(absorption, fv.lightAbsorption * falloff);
    }
  }

  if (totalDensity <= 0.0001) {
    return { density: 0, scatterColor: [0.65, 0.78, 0.92], absorption: 0 };
  }
  return {
    density: Number(totalDensity.toFixed(4)),
    scatterColor: [r / totalDensity, g / totalDensity, b / totalDensity],
    absorption,
  };
}

export function stepDynamicResolutionScale(
  currentScale: number,
  frameMs: number,
  targetFps = 60,
  minScale = 0.65,
): number {
  const targetMs = 1000 / Math.max(30, targetFps);
  const error = frameMs - targetMs;
  if (Math.abs(error) < 0.8) return currentScale;
  const delta = error > 0 ? -0.04 : 0.025;
  return Number(Math.max(minScale, Math.min(1.0, currentScale + delta)).toFixed(3));
}

export function computeHeightBlendWeights(
  heights: [number, number],
  weights: [number, number],
  contrast = 0.35,
): [number, number] {
  const depth = Math.max(0.02, contrast);
  const a1 = heights[0] + weights[0];
  const a2 = heights[1] + weights[1];
  const ma = Math.max(a1, a2) - depth;
  const b1 = Math.max(a1 - ma, 0);
  const b2 = Math.max(a2 - ma, 0);
  const sum = Math.max(0.0001, b1 + b2);
  return [b1 / sum, b2 / sum];
}

// ============================================================================
// 2. Level Design: 3D Spline Bezier Mesh, Greybox Extrude/Bool, Multi-Select,
//    Ruler/Clearance, Nested Prefab Diff
// ============================================================================

export function evaluateCubicBezier3D(
  p0: Vec3,
  p1: Vec3,
  p2: Vec3,
  p3: Vec3,
  t: number,
): Vec3 {
  const u = 1 - t;
  const uu = u * u;
  const tt = t * t;
  const uuu = uu * u;
  const ttt = tt * t;
  return [
    uuu * p0[0] + 3 * uu * t * p1[0] + 3 * u * tt * p2[0] + ttt * p3[0],
    uuu * p0[1] + 3 * uu * t * p1[1] + 3 * u * tt * p2[1] + ttt * p3[1],
    uuu * p0[2] + 3 * uu * t * p1[2] + 3 * u * tt * p2[2] + ttt * p3[2],
  ];
}

export function sampleSplinePolyline(spline: SplineComponent): Vec3[] {
  const pts = spline.controlPoints;
  if (!pts || pts.length < 2) return pts.map((p) => p.position);
  const out: Vec3[] = [];
  const segs = Math.max(4, Math.min(48, spline.segmentsPerSpan || 12));
  const spanCount = spline.closed ? pts.length : pts.length - 1;

  for (let i = 0; i < spanCount; i++) {
    const a: SplineControlPoint = pts[i];
    const b: SplineControlPoint = pts[(i + 1) % pts.length];
    for (let s = 0; s < segs; s++) {
      const t = s / segs;
      out.push(evaluateCubicBezier3D(a.position, a.handleOut, b.handleIn, b.position, t));
    }
  }
  if (!spline.closed) {
    out.push(pts[pts.length - 1].position);
  }
  return out;
}

export interface GeneratedSplineMesh {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
  totalLengthMeters: number;
}

export function buildSplineRibbonMesh(spline: SplineComponent): GeneratedSplineMesh {
  const centerLine = sampleSplinePolyline(spline);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  if (centerLine.length < 2) {
    return { positions, normals, uvs, indices, totalLengthMeters: 0 };
  }

  const halfW = Math.max(0.1, spline.width * 0.5);
  const heightThickness = spline.kind === 'Fence' ? 1.15 : spline.kind === 'Pipe' ? 0.4 : 0.08;
  let accumLen = 0;

  for (let i = 0; i < centerLine.length; i++) {
    const curr = centerLine[i];
    const prev = centerLine[Math.max(0, i - 1)];
    const next = centerLine[Math.min(centerLine.length - 1, i + 1)];
    if (i > 0) {
      accumLen += Math.hypot(curr[0] - prev[0], curr[1] - prev[1], curr[2] - prev[2]);
    }
    const tx = next[0] - prev[0];
    const tz = next[2] - prev[2];
    const tLen = Math.max(0.0001, Math.hypot(tx, tz));
    const rightX = -tz / tLen;
    const rightZ = tx / tLen;

    const yOffset = spline.kind === 'Fence' ? heightThickness * 0.5 : 0;
    const lx = curr[0] - rightX * halfW;
    const lz = curr[2] - rightZ * halfW;
    const rx = curr[0] + rightX * halfW;
    const rz = curr[2] + rightZ * halfW;

    positions.push(lx, curr[1] + yOffset, lz, rx, curr[1] + yOffset, rz);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, accumLen * 0.25, 1, accumLen * 0.25);

    if (i > 0) {
      const b = (i - 1) * 2;
      indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }

  return { positions, normals, uvs, indices, totalLengthMeters: Number(accumLen.toFixed(2)) };
}

export function applyGreyboxExtrudeScale(
  entity: EntityData,
  greybox: GreyboxComponent,
  faceAxis: 'x' | 'y' | 'z' = 'y',
): EntityData {
  const depth = Math.max(-2, Math.min(8, greybox.faceExtrudeDepth));
  const nextScale: Vec3 = [...entity.transform.scale];
  const nextPos: Vec3 = [...entity.transform.position];
  const idx = faceAxis === 'x' ? 0 : faceAxis === 'y' ? 1 : 2;
  nextScale[idx] = Math.max(0.2, nextScale[idx] + depth);
  nextPos[idx] += depth * 0.5;
  return {
    ...entity,
    transform: { ...entity.transform, position: nextPos, scale: nextScale },
    greybox,
  };
}

export function computeMultiEntityCentroid(entities: EntityData[], selectedIds: string[]): Vec3 {
  const matched = entities.filter((e) => selectedIds.includes(e.id));
  if (matched.length === 0) return [0, 0, 0];
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const e of matched) {
    sx += e.transform.position[0];
    sy += e.transform.position[1];
    sz += e.transform.position[2];
  }
  return [sx / matched.length, sy / matched.length, sz / matched.length];
}

export function computeRulerMeasurement(a: Vec3, b: Vec3, c?: Vec3): {
  distanceMeters: number;
  delta: Vec3;
  angleDeg: number;
  passesHumanDoorway: boolean;
} {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const dist = Math.hypot(dx, dy, dz);
  let angleDeg = 0;
  if (c) {
    const v1: Vec3 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const v2: Vec3 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
    const m1 = Math.max(0.0001, Math.hypot(...v1));
    const m2 = Math.max(0.0001, Math.hypot(...v2));
    const dot = (v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / (m1 * m2);
    angleDeg = Number(((Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI).toFixed(1));
  }
  return {
    distanceMeters: Number(dist.toFixed(3)),
    delta: [Number(dx.toFixed(3)), Number(dy.toFixed(3)), Number(dz.toFixed(3))],
    angleDeg,
    passesHumanDoorway: dist >= 0.9,
  };
}

export interface PrefabFieldDiffItem {
  path: string;
  prefabValue: string;
  instanceValue: string;
}

export function computePrefabVisualDiff(
  prefab: PrefabDocument | null | undefined,
  instanceEntity: EntityData,
): PrefabFieldDiffItem[] {
  if (!prefab) return [];
  const srcId = instanceEntity.prefabRef?.sourceEntityId || prefab.rootEntityId;
  const base = prefab.entities.find((e) => e.id === srcId) || prefab.entities[0];
  if (!base) return [];

  const diffs: PrefabFieldDiffItem[] = [];
  const compareScalar = (path: string, a: unknown, b: unknown) => {
    const sa = JSON.stringify(a);
    const sb = JSON.stringify(b);
    if (sa !== sb) {
      diffs.push({ path, prefabValue: sa ?? 'undefined', instanceValue: sb ?? 'undefined' });
    }
  };

  compareScalar('/name', base.name, instanceEntity.name);
  compareScalar('/transform/position', base.transform.position, instanceEntity.transform.position);
  compareScalar('/transform/rotation', base.transform.rotation, instanceEntity.transform.rotation);
  compareScalar('/transform/scale', base.transform.scale, instanceEntity.transform.scale);
  if (base.meshRenderer && instanceEntity.meshRenderer) {
    compareScalar('/meshRenderer/albedoColor', base.meshRenderer.albedoColor, instanceEntity.meshRenderer.albedoColor);
    compareScalar('/meshRenderer/roughness', base.meshRenderer.roughness, instanceEntity.meshRenderer.roughness);
    compareScalar('/meshRenderer/metallic', base.meshRenderer.metallic, instanceEntity.meshRenderer.metallic);
  }
  return diffs;
}

// ============================================================================
// 3. Physics, Animation & Rigging: F-Curve, 2D Blend Tree, Bone Mask, Look-At,
//    Verlet Rope, Active Ragdoll, Structural Stress Graph, Pro Character Ctrl,
//    Collision Matrix, Cutscene Sequencer
// ============================================================================

export function evaluateFCurveTrack(track: FCurveTrackDef, time: number): number {
  const pts = track.points;
  if (!pts || pts.length === 0) return 0;
  if (pts.length === 1 || time <= pts[0].time) return pts[0].value;
  if (time >= pts[pts.length - 1].time) return pts[pts.length - 1].value;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (time >= a.time && time <= b.time) {
      const dt = Math.max(0.0001, b.time - a.time);
      const u = (time - a.time) / dt;
      const u2 = u * u;
      const u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1;
      const h10 = u3 - 2 * u2 + u;
      const h01 = -2 * u3 + 3 * u2;
      const h11 = u3 - u2;
      return h00 * a.value + h10 * dt * a.outTangent + h01 * b.value + h11 * dt * b.inTangent;
    }
  }
  return pts[pts.length - 1].value;
}

export function evaluate2DDirectionalBlendTree(
  paramX: number,
  paramY: number,
  nodes: Array<{ clipName: string; position: [number, number] }>,
): Array<{ clipName: string; weight: number }> {
  if (!nodes || nodes.length === 0) return [];
  const raw = nodes.map((n) => {
    const dist = Math.hypot(paramX - n.position[0], paramY - n.position[1]);
    return { clipName: n.clipName, score: 1 / (0.04 + dist * dist) };
  });
  const sum = Math.max(0.0001, raw.reduce((acc, r) => acc + r.score, 0));
  return raw.map((r) => ({ clipName: r.clipName, weight: Number((r.score / sum).toFixed(3)) }));
}

export function filterBoneWeightsByMask(
  boneNames: string[],
  masks: AvatarBoneMaskDef[],
  baseWeight = 1.0,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const b of boneNames) out[b] = baseWeight;
  for (const mask of masks) {
    const activeSet = new Set(mask.bones);
    for (const b of boneNames) {
      if (activeSet.has(b)) {
        out[b] = Math.max(0, Math.min(1, mask.weight));
      }
    }
  }
  return out;
}

export function computeLookAtAimAngles(
  originPos: Vec3,
  forwardYawDeg: number,
  targetPos: Vec3,
  maxAngleDeg = 65,
  weight = 1.0,
): { yawDeg: number; pitchDeg: number } {
  const dx = targetPos[0] - originPos[0];
  const dy = targetPos[1] - originPos[1];
  const dz = targetPos[2] - originPos[2];
  const horiz = Math.max(0.0001, Math.hypot(dx, dz));
  const worldYaw = (Math.atan2(dx, dz) * 180) / Math.PI;
  let relYaw = ((worldYaw - forwardYawDeg + 540) % 360) - 180;
  let pitch = (Math.atan2(dy, horiz) * 180) / Math.PI;
  relYaw = Math.max(-maxAngleDeg, Math.min(maxAngleDeg, relYaw)) * weight;
  pitch = Math.max(-maxAngleDeg * 0.6, Math.min(maxAngleDeg * 0.6, pitch)) * weight;
  return { yawDeg: Number(relYaw.toFixed(2)), pitchDeg: Number(pitch.toFixed(2)) };
}

export interface VerletRopeSimState {
  points: Vec3[];
  prevPoints: Vec3[];
}

export function createVerletRopeState(start: Vec3, end: Vec3, segments: number): VerletRopeSimState {
  const count = Math.max(3, Math.min(48, segments));
  const points: Vec3[] = [];
  const prevPoints: Vec3[] = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const p: Vec3 = [
      start[0] + (end[0] - start[0]) * t,
      start[1] + (end[1] - start[1]) * t,
      start[2] + (end[2] - start[2]) * t,
    ];
    points.push([...p]);
    prevPoints.push([...p]);
  }
  return { points, prevPoints };
}

export function stepVerletRopeSimulation(
  state: VerletRopeSimState,
  startAnchor: Vec3,
  endAnchor: Vec3,
  rope: RopeVerletComponent,
  dt: number,
  windForce: Vec3 = [0, 0, 0],
): VerletRopeSimState {
  const n = state.points.length;
  if (n < 2) return state;
  const totalDist = Math.hypot(
    endAnchor[0] - startAnchor[0],
    endAnchor[1] - startAnchor[1],
    endAnchor[2] - startAnchor[2],
  );
  const segLen = (totalDist * (1 + Math.max(0, rope.slack))) / Math.max(1, n - 1);
  const g = -9.81 * rope.gravityScale;
  const dt2 = dt * dt;

  for (let i = 1; i < n - 1; i++) {
    const p = state.points[i];
    const prev = state.prevPoints[i];
    const vx = (p[0] - prev[0]) * 0.985;
    const vy = (p[1] - prev[1]) * 0.985;
    const vz = (p[2] - prev[2]) * 0.985;
    state.prevPoints[i] = [p[0], p[1], p[2]];
    p[0] += vx + windForce[0] * rope.windSensitivity * dt2;
    p[1] += vy + g * dt2;
    p[2] += vz + windForce[2] * rope.windSensitivity * dt2;
  }

  for (let iter = 0; iter < 5; iter++) {
    state.points[0] = [...startAnchor];
    state.points[n - 1] = [...endAnchor];
    for (let i = 0; i < n - 1; i++) {
      const a = state.points[i];
      const b = state.points[i + 1];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dz = b[2] - a[2];
      const dist = Math.max(0.0001, Math.hypot(dx, dy, dz));
      const diff = (dist - segLen) / dist;
      if (i > 0) {
        a[0] += dx * 0.5 * diff;
        a[1] += dy * 0.5 * diff;
        a[2] += dz * 0.5 * diff;
      }
      if (i + 1 < n - 1) {
        b[0] -= dx * 0.5 * diff;
        b[1] -= dy * 0.5 * diff;
        b[2] -= dz * 0.5 * diff;
      }
    }
  }
  return state;
}

export function stepActiveRagdollHitReaction(
  ragdoll: RagdollConfig,
  incomingImpulse: number,
  currentTiltDeg: Vec3,
  dt: number,
): { knockedOut: boolean; nextTiltDeg: Vec3; blendAlpha: number } {
  const knockedOut = ragdoll.knockedOut || incomingImpulse >= ragdoll.knockoutImpulseThreshold;
  if (knockedOut) {
    return {
      knockedOut: true,
      nextTiltDeg: [
        Math.min(85, currentTiltDeg[0] + 180 * dt),
        currentTiltDeg[1],
        Math.min(45, currentTiltDeg[2] + 60 * dt),
      ],
      blendAlpha: 1.0,
    };
  }
  const springFactor = Math.exp(-ragdoll.damping * dt * 0.4);
  const kick = Math.min(28, incomingImpulse * 0.8);
  return {
    knockedOut: false,
    nextTiltDeg: [
      (currentTiltDeg[0] + kick * dt) * springFactor,
      currentTiltDeg[1] * springFactor,
      currentTiltDeg[2] * springFactor,
    ],
    blendAlpha: ragdoll.activeRagdoll ? 0.35 : 0.0,
  };
}

export interface StructuralChunkNode {
  id: string;
  isAnchored: boolean;
  neighbors: string[];
  destroyed: boolean;
}

export function evaluateStructuralStressCollapse(
  chunks: StructuralChunkNode[],
): { unsupportedIds: string[] } {
  const byId = new Map(chunks.map((c) => [c.id, c]));
  const supported = new Set<string>();
  const queue: string[] = [];

  for (const c of chunks) {
    if (!c.destroyed && c.isAnchored) {
      supported.add(c.id);
      queue.push(c.id);
    }
  }

  while (queue.length > 0) {
    const id = queue.shift()!;
    const node = byId.get(id);
    if (!node) continue;
    for (const nid of node.neighbors) {
      const nb = byId.get(nid);
      if (nb && !nb.destroyed && !supported.has(nid)) {
        supported.add(nid);
        queue.push(nid);
      }
    }
  }

  const unsupportedIds = chunks
    .filter((c) => !c.destroyed && !supported.has(c.id))
    .map((c) => c.id);
  return { unsupportedIds };
}

export function stepProCharacterController(params: {
  pos: Vec3;
  desiredMove: Vec3;
  groundY: number;
  slopeAngleDeg: number;
  stepOffset: number;
  slopeLimitDeg: number;
  platformDelta?: Vec3;
}): { nextPos: Vec3; grounded: boolean; sliding: boolean } {
  const { pos, desiredMove, groundY, slopeAngleDeg, stepOffset, slopeLimitDeg, platformDelta } = params;
  const px = pos[0] + desiredMove[0] + (platformDelta?.[0] ?? 0);
  const pz = pos[2] + desiredMove[2] + (platformDelta?.[2] ?? 0);
  let py = pos[1] + (platformDelta?.[1] ?? 0);

  const heightDiff = groundY - py;
  let grounded = false;
  let sliding = false;

  if (heightDiff >= -0.08 && heightDiff <= stepOffset) {
    py = groundY;
    grounded = true;
    if (slopeAngleDeg > slopeLimitDeg) {
      sliding = true;
      py -= 0.08;
    }
  } else if (py < groundY) {
    py = groundY;
    grounded = true;
  }

  return {
    nextPos: [Number(px.toFixed(4)), Number(py.toFixed(4)), Number(pz.toFixed(4))],
    grounded,
    sliding,
  };
}

export function createDefaultCollisionMatrix(): boolean[] {
  return new Array<boolean>(16 * 16).fill(true);
}

export function canLayersCollide(matrix: boolean[] | undefined, layerA: number, layerB: number): boolean {
  if (!matrix || matrix.length < 256) return true;
  const a = Math.max(0, Math.min(15, Math.round(layerA)));
  const b = Math.max(0, Math.min(15, Math.round(layerB)));
  return Boolean(matrix[a * 16 + b]);
}

export function toggleCollisionLayerPair(matrix: boolean[], layerA: number, layerB: number): boolean[] {
  const next = matrix.length >= 256 ? matrix.slice() : createDefaultCollisionMatrix();
  const a = Math.max(0, Math.min(15, Math.round(layerA)));
  const b = Math.max(0, Math.min(15, Math.round(layerB)));
  const val = !next[a * 16 + b];
  next[a * 16 + b] = val;
  next[b * 16 + a] = val;
  return next;
}

export function combinePhysicsMaterials(
  a: number,
  b: number,
  mode: 'Average' | 'Min' | 'Max' = 'Average',
): number {
  if (mode === 'Min') return Math.min(a, b);
  if (mode === 'Max') return Math.max(a, b);
  return (a + b) * 0.5;
}

export function createComponentPresetRecord(
  componentKey: string,
  name: string,
  payload: unknown,
): { id: string; componentKey: string; name: string; payload: unknown; createdAt: string } {
  return {
    id: generateUuidHex(),
    componentKey,
    name: name.trim() || `${componentKey} Preset`,
    payload: structuredClone(payload),
    createdAt: new Date().toISOString(),
  };
}

export function dropEntityToSurface(
  entity: EntityData,
  scene: SceneDocument,
  fallbackY = 0,
): EntityData {
  let targetY = fallbackY;
  const ex = entity.transform.position[0];
  const ez = entity.transform.position[2];
  for (const other of scene.entities) {
    if (other.id === entity.id || !other.active || !other.meshRenderer) continue;
    if (other.meshRenderer.meshType === 'Plane' || other.meshRenderer.meshType === 'Cube' || other.meshRenderer.meshType === 'Terrain') {
      const halfX = Math.max(0.5, other.transform.scale[0] * 0.5);
      const halfZ = Math.max(0.5, other.transform.scale[2] * 0.5);
      if (Math.abs(ex - other.transform.position[0]) <= halfX && Math.abs(ez - other.transform.position[2]) <= halfZ) {
        const topY = other.transform.position[1] + other.transform.scale[1] * 0.5;
        if (topY <= entity.transform.position[1] + 0.5 && topY > targetY) {
          targetY = topY;
        }
      }
    }
  }
  const halfHeight = entity.transform.scale[1] * 0.5;
  return {
    ...entity,
    transform: {
      ...entity.transform,
      position: [ex, Number((targetY + halfHeight).toFixed(3)), ez],
    },
  };
}
