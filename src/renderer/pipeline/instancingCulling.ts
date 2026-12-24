import * as THREE from 'three';
import type { EntityData, PrimitiveMeshType } from '../../engine/core/types';

export interface FrustumPlane6 {
  nx: number;
  ny: number;
  nz: number;
  d: number;
}

export interface CullingStats {
  totalTested: number;
  visibleCount: number;
  frustumCulledCount: number;
  occlusionCulledCount: number;
}

/**
 * Extracts 6 normalized world-space frustum planes from a column-major 4x4 ViewProjection matrix.
 */
export function extractFrustumPlanes(viewProjElements: ArrayLike<number>): FrustumPlane6[] {
  const m = viewProjElements;
  // Column-major elements: row i has m[i], m[i+4], m[i+8], m[i+12]
  const raw: [number, number, number, number][] = [
    [m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]], // Left
    [m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]], // Right
    [m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]], // Bottom
    [m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]], // Top
    [m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]], // Near
    [m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]], // Far
  ];

  return raw.map(([a, b, c, d]) => {
    const len = Math.hypot(a, b, c) || 1;
    return { nx: a / len, ny: b / len, nz: c / len, d: d / len };
  });
}

export function isSphereInFrustum(
  planes: readonly FrustumPlane6[],
  cx: number,
  cy: number,
  cz: number,
  radius: number,
): boolean {
  for (let i = 0; i < planes.length; i++) {
    const p = planes[i];
    if (p.nx * cx + p.ny * cy + p.nz * cz + p.d < -radius) {
      return false;
    }
  }
  return true;
}

interface HiZMipLevel {
  width: number;
  height: number;
  depths: Float32Array; // Max NDC depth [0..1], 1.0 = far plane / cleared
}

/**
 * Software Hierarchical Z-Buffer (Hi-Z depth pyramid) for conservative occlusion culling.
 * Rasterizes major opaque occluders front-to-back into mip 0, downsamples max-depth per 2x2 block,
 * and rejects test spheres/boxes whose nearest projected depth lies strictly behind the pyramid blocker.
 */
export class HiZOcclusionBuffer {
  public readonly baseWidth: number;
  public readonly baseHeight: number;
  private mips: HiZMipLevel[] = [];

  constructor(baseWidth = 64, baseHeight = 36) {
    this.baseWidth = Math.max(8, baseWidth);
    this.baseHeight = Math.max(8, baseHeight);
    let w = this.baseWidth;
    let h = this.baseHeight;
    while (w >= 2 || h >= 2) {
      this.mips.push({
        width: w,
        height: h,
        depths: new Float32Array(w * h).fill(1.0),
      });
      if (w === 1 && h === 1) break;
      w = Math.max(1, Math.floor(w / 2));
      h = Math.max(1, Math.floor(h / 2));
    }
  }

  public clear(): void {
    for (const mip of this.mips) {
      mip.depths.fill(1.0);
    }
  }

  public getMipCount(): number {
    return this.mips.length;
  }

  public getMip(level: number): HiZMipLevel | undefined {
    return this.mips[Math.max(0, Math.min(this.mips.length - 1, level))];
  }

  /**
   * Projects an axis-aligned box into clip/NDC space and returns its screen rectangle + min/max depth.
   * Returns null if behind camera or overlapping the near clip plane (conservative: never cull).
   */
  public projectAabbToScreen(
    viewProjElements: ArrayLike<number>,
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
  ): {
    uMin: number;
    uMax: number;
    vMin: number;
    vMax: number;
    zMin: number;
    zMax: number;
  } | null {
    const m = viewProjElements;
    const xs = [minX, maxX];
    const ys = [minY, maxY];
    const zs = [minZ, maxZ];

    let uMin = Infinity;
    let uMax = -Infinity;
    let vMin = Infinity;
    let vMax = -Infinity;
    let zMin = Infinity;
    let zMax = -Infinity;

    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          const px = xs[ix];
          const py = ys[iy];
          const pz = zs[iz];
          const cx = m[0] * px + m[4] * py + m[8] * pz + m[12];
          const cy = m[1] * px + m[5] * py + m[9] * pz + m[13];
          const cz = m[2] * px + m[6] * py + m[10] * pz + m[14];
          const cw = m[3] * px + m[7] * py + m[11] * pz + m[15];
          if (cw <= 0.05) {
            return null; // Intersects camera near plane -> conservative skip
          }
          const invW = 1 / cw;
          const u = cx * invW * 0.5 + 0.5;
          const v = cy * invW * 0.5 + 0.5;
          const z = cz * invW * 0.5 + 0.5; // NDC [-1,1] mapped to [0,1]
          if (u < uMin) uMin = u;
          if (u > uMax) uMax = u;
          if (v < vMin) vMin = v;
          if (v > vMax) vMax = v;
          if (z < zMin) zMin = z;
          if (z > zMax) zMax = z;
        }
      }
    }

    return {
      uMin: Math.max(0, Math.min(1, uMin)),
      uMax: Math.max(0, Math.min(1, uMax)),
      vMin: Math.max(0, Math.min(1, vMin)),
      vMax: Math.max(0, Math.min(1, vMax)),
      zMin: Math.max(0, Math.min(1, zMin)),
      zMax: Math.max(0, Math.min(1, zMax)),
    };
  }

  /**
   * Rasterizes a conservative occluder core AABB using its FAR depth (zMax) so only geometry
   * strictly behind the entire occluder depth slab gets culled.
   */
  public rasterizeOccluderAabb(
    viewProjElements: ArrayLike<number>,
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
  ): void {
    const proj = this.projectAabbToScreen(
      viewProjElements,
      minX,
      minY,
      minZ,
      maxX,
      maxY,
      maxZ,
    );
    if (!proj) return;
    const mip0 = this.mips[0];
    // Shrink occluder footprint slightly by 1 texel margin for conservative rasterization
    const x0 = Math.ceil(proj.uMin * (mip0.width - 1));
    const x1 = Math.floor(proj.uMax * (mip0.width - 1));
    const y0 = Math.ceil(proj.vMin * (mip0.height - 1));
    const y1 = Math.floor(proj.vMax * (mip0.height - 1));
    if (x1 < x0 || y1 < y0) return;

    const blockerDepth = proj.zMax;
    for (let y = Math.max(0, y0); y <= Math.min(mip0.height - 1, y1); y++) {
      const row = y * mip0.width;
      for (let x = Math.max(0, x0); x <= Math.min(mip0.width - 1, x1); x++) {
        if (blockerDepth < mip0.depths[row + x]) {
          mip0.depths[row + x] = blockerDepth;
        }
      }
    }
  }

  public buildPyramid(): void {
    for (let level = 1; level < this.mips.length; level++) {
      const prev = this.mips[level - 1];
      const curr = this.mips[level];
      for (let y = 0; y < curr.height; y++) {
        const sy0 = Math.min(prev.height - 1, y * 2);
        const sy1 = Math.min(prev.height - 1, sy0 + 1);
        for (let x = 0; x < curr.width; x++) {
          const sx0 = Math.min(prev.width - 1, x * 2);
          const sx1 = Math.min(prev.width - 1, sx0 + 1);
          const d00 = prev.depths[sy0 * prev.width + sx0];
          const d10 = prev.depths[sy0 * prev.width + sx1];
          const d01 = prev.depths[sy1 * prev.width + sx0];
          const d11 = prev.depths[sy1 * prev.width + sx1];
          // Conservative Hi-Z: store MAX depth across the 2x2 quad
          curr.depths[y * curr.width + x] = Math.max(d00, d10, d01, d11);
        }
      }
    }
  }

  /**
   * Returns true if the projected candidate AABB is completely hidden behind already-rasterized blockers.
   */
  public isAabbOccluded(
    viewProjElements: ArrayLike<number>,
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
  ): boolean {
    const proj = this.projectAabbToScreen(
      viewProjElements,
      minX,
      minY,
      minZ,
      maxX,
      maxY,
      maxZ,
    );
    if (!proj) return false;
    if (proj.uMax <= proj.uMin || proj.vMax <= proj.vMin) return false;

    const spanPx = Math.max(
      (proj.uMax - proj.uMin) * this.baseWidth,
      (proj.vMax - proj.vMin) * this.baseHeight,
    );
    const level = Math.max(
      0,
      Math.min(this.mips.length - 1, Math.ceil(Math.log2(Math.max(1, spanPx)))),
    );
    const mip = this.mips[level];
    const x0 = Math.max(0, Math.floor(proj.uMin * (mip.width - 1)));
    const x1 = Math.min(mip.width - 1, Math.floor(proj.uMax * (mip.width - 1)));
    const y0 = Math.max(0, Math.floor(proj.vMin * (mip.height - 1)));
    const y1 = Math.min(mip.height - 1, Math.floor(proj.vMax * (mip.height - 1)));

    let maxOccluderDepth = 0;
    for (let y = y0; y <= y1; y++) {
      const row = y * mip.width;
      for (let x = x0; x <= x1; x++) {
        const d = mip.depths[row + x];
        if (d > maxOccluderDepth) maxOccluderDepth = d;
      }
    }
    return proj.zMin > maxOccluderDepth + 0.002;
  }
}

export function evaluateFrustumAndHiZCulling(
  entities: readonly EntityData[],
  viewProjElements: ArrayLike<number>,
  cameraPos: readonly [number, number, number],
  hiz: HiZOcclusionBuffer,
): { visibleIds: Set<string>; stats: CullingStats } {
  const planes = extractFrustumPlanes(viewProjElements);
  hiz.clear();

  const candidates: Array<{
    entity: EntityData;
    dist: number;
    radius: number;
    hx: number;
    hy: number;
    hz: number;
    isOccluder: boolean;
  }> = [];

  for (const entity of entities) {
    if (!entity.active || !entity.meshRenderer?.enabled) continue;
    const mr = entity.meshRenderer;
    const sx = Math.max(0.01, Math.abs(entity.transform.scale[0]));
    const sy = Math.max(0.01, Math.abs(entity.transform.scale[1]));
    const sz = Math.max(0.01, Math.abs(entity.transform.scale[2]));
    const hx = mr.meshType === 'Terrain' ? sx * 0.55 : sx * 0.55;
    const hy = mr.meshType === 'Terrain' ? Math.max(1.0, sy * 1.5) : sy * 0.55;
    const hz = mr.meshType === 'Terrain' ? sz * 0.55 : sz * 0.55;
    const radius = Math.hypot(hx, hy, hz);
    const [px, py, pz] = entity.transform.position;
    const dist = Math.hypot(px - cameraPos[0], py - cameraPos[1], pz - cameraPos[2]);
    const isOccluder =
      (mr.meshType === 'Cube' || mr.meshType === 'Cylinder') &&
      Math.max(sx, sy, sz) >= 1.5 &&
      !mr.doubleSided;
    candidates.push({ entity, dist, radius, hx, hy, hz, isOccluder });
  }

  candidates.sort((a, b) => a.dist - b.dist);

  let frustumCulledCount = 0;
  const frustumVisible: typeof candidates = [];
  for (const c of candidates) {
    const [px, py, pz] = c.entity.transform.position;
    if (!isSphereInFrustum(planes, px, py, pz, c.radius)) {
      frustumCulledCount++;
      continue;
    }
    frustumVisible.push(c);
  }

  // Rasterize top nearby large occluders into Hi-Z depth pyramid
  let occluderCount = 0;
  for (const c of frustumVisible) {
    if (!c.isOccluder) continue;
    const [px, py, pz] = c.entity.transform.position;
    hiz.rasterizeOccluderAabb(
      viewProjElements,
      px - c.hx * 0.85,
      py - c.hy * 0.85,
      pz - c.hz * 0.85,
      px + c.hx * 0.85,
      py + c.hy * 0.85,
      pz + c.hz * 0.85,
    );
    occluderCount++;
    if (occluderCount >= 32) break;
  }
  if (occluderCount > 0) {
    hiz.buildPyramid();
  }

  const visibleIds = new Set<string>();
  let occlusionCulledCount = 0;

  for (const c of frustumVisible) {
    const [px, py, pz] = c.entity.transform.position;
    const skipOcclusion =
      c.entity.meshRenderer?.meshType === 'Terrain' ||
      c.entity.meshRenderer?.meshType === 'WaterPlane' ||
      c.entity.tag === 'Player';

    if (
      !skipOcclusion &&
      occluderCount > 0 &&
      hiz.isAabbOccluded(
        viewProjElements,
        px - c.hx,
        py - c.hy,
        pz - c.hz,
        px + c.hx,
        py + c.hy,
        pz + c.hz,
      )
    ) {
      occlusionCulledCount++;
      continue;
    }
    visibleIds.add(c.entity.id);
  }

  return {
    visibleIds,
    stats: {
      totalTested: candidates.length,
      visibleCount: visibleIds.size,
      frustumCulledCount,
      occlusionCulledCount,
    },
  };
}

export interface InstancedBatchPlan {
  batchKey: string;
  meshType: PrimitiveMeshType;
  entityIds: string[];
  castShadows: boolean;
  receiveShadows: boolean;
  doubleSided: boolean;
}

const INSTANCING_ELIGIBLE_TYPES = new Set<PrimitiveMeshType>([
  'Cube',
  'Sphere',
  'Plane',
  'Cylinder',
  'Capsule',
]);

/**
 * Groups static visible MeshRenderer entities with matching geometry & material properties into
 * GPU InstancedMesh batches when 2 or more share the exact batch key.
 */
export function buildInstancedBatchKey(entity: EntityData): string | null {
  const mr = entity.meshRenderer;
  if (!entity.active || !mr || !mr.enabled) return null;
  if (!INSTANCING_ELIGIBLE_TYPES.has(mr.meshType)) return null;
  if (mr.shaderGraph || mr.videoTexturePath) return null;
  if (entity.cloth?.enabled || entity.softBody?.enabled || entity.animator?.enabled) return null;
  if (entity.lodGroup?.enabled || entity.tag === 'Player' || entity.name.includes('Beacon')) {
    return null;
  }

  const c = mr.albedoColor;
  const em = mr.emissiveColor;
  return [
    mr.meshType,
    `${c[0].toFixed(3)},${c[1].toFixed(3)},${c[2].toFixed(3)},${c[3].toFixed(3)}`,
    mr.metallic.toFixed(3),
    mr.roughness.toFixed(3),
    (mr.clearcoat ?? 0).toFixed(2),
    `${em[0].toFixed(2)},${em[1].toFixed(2)},${em[2].toFixed(2)}:${mr.emissiveStrength.toFixed(2)}`,
    mr.albedoTexturePath || '',
    mr.normalMapPath || '',
    mr.roughnessMapPath || '',
    mr.metallicMapPath || '',
    mr.aoMapPath || '',
    mr.emissiveMapPath || '',
    mr.materialPresetId || '',
    mr.castShadows ? '1' : '0',
    mr.receiveShadows ? '1' : '0',
    mr.doubleSided ? '1' : '0',
  ].join('|');
}

export function planInstancedBatches(
  entities: readonly EntityData[],
  excludedEntityIds?: ReadonlySet<string>,
  minBatchSize = 2,
): {
  batches: InstancedBatchPlan[];
  batchedEntityIds: Set<string>;
  savedDrawCalls: number;
} {
  const groups = new Map<string, EntityData[]>();
  for (const entity of entities) {
    if (excludedEntityIds?.has(entity.id)) continue;
    const key = buildInstancedBatchKey(entity);
    if (!key) continue;
    const list = groups.get(key);
    if (list) list.push(entity);
    else groups.set(key, [entity]);
  }

  const batches: InstancedBatchPlan[] = [];
  const batchedEntityIds = new Set<string>();
  let savedDrawCalls = 0;

  for (const [batchKey, list] of groups.entries()) {
    if (list.length < minBatchSize) continue;
    const first = list[0];
    const mr = first.meshRenderer!;
    batches.push({
      batchKey,
      meshType: mr.meshType,
      entityIds: list.map((e) => e.id),
      castShadows: mr.castShadows,
      receiveShadows: mr.receiveShadows,
      doubleSided: mr.doubleSided,
    });
    for (const e of list) batchedEntityIds.add(e.id);
    savedDrawCalls += list.length - 1;
  }

  return { batches, batchedEntityIds, savedDrawCalls };
}

/**
 * Runtime Three.js GPU InstancedMesh Batcher that hides individual duplicate static meshes
 * and renders them via shared THREE.InstancedMesh draw calls.
 */
export class AutoInstancingManager {
  public readonly group = new THREE.Group();
  private activeMeshes = new Map<string, THREE.InstancedMesh>();
  private dummy = new THREE.Object3D();
  private lastBatchedIds = new Set<string>();

  constructor() {
    this.group.name = '__OrvexInstancedBatches';
  }

  public sync(
    entities: readonly EntityData[],
    excludedIds: ReadonlySet<string>,
    getBaseGeometry: (meshType: PrimitiveMeshType) => THREE.BufferGeometry | null,
    getEntityMaterial: (entityId: string) => THREE.Material | null,
    isSoftwareGl: boolean,
  ): { batchCount: number; instancedEntityCount: number; savedDrawCalls: number; batchedIds: Set<string> } {
    const plan = planInstancedBatches(entities, excludedIds, 2);
    const activeKeys = new Set(plan.batches.map((b) => b.batchKey));

    for (const [key, mesh] of this.activeMeshes.entries()) {
      if (!activeKeys.has(key)) {
        this.group.remove(mesh);
        this.activeMeshes.delete(key);
      }
    }

    const entityMap = new Map(entities.map((e) => [e.id, e]));
    let renderedBatches = 0;
    const confirmedBatched = new Set<string>();

    for (const batch of plan.batches) {
      const geo = getBaseGeometry(batch.meshType);
      const sourceMat = getEntityMaterial(batch.entityIds[0]);
      if (!geo || !sourceMat) continue;

      let inst = this.activeMeshes.get(batch.batchKey);
      if (!inst || inst.instanceMatrix.count < batch.entityIds.length) {
        if (inst) this.group.remove(inst);
        const cap = Math.max(8, batch.entityIds.length * 2);
        inst = new THREE.InstancedMesh(geo, sourceMat, cap);
        inst.frustumCulled = false;
        inst.name = `Instanced_${batch.meshType}`;
        this.activeMeshes.set(batch.batchKey, inst);
        this.group.add(inst);
      } else if (inst.material !== sourceMat) {
        inst.material = sourceMat;
      }

      inst.castShadow = !isSoftwareGl && batch.castShadows;
      inst.receiveShadow = !isSoftwareGl && batch.receiveShadows;
      inst.count = batch.entityIds.length;

      batch.entityIds.forEach((eid, idx) => {
        const ent = entityMap.get(eid);
        if (!ent) return;
        this.dummy.position.set(
          ent.transform.position[0],
          ent.transform.position[1],
          ent.transform.position[2],
        );
        this.dummy.rotation.set(
          (ent.transform.rotation[0] * Math.PI) / 180,
          (ent.transform.rotation[1] * Math.PI) / 180,
          (ent.transform.rotation[2] * Math.PI) / 180,
          'XYZ',
        );
        this.dummy.scale.set(
          Math.max(0.01, ent.transform.scale[0]),
          Math.max(0.01, ent.transform.scale[1]),
          Math.max(0.01, ent.transform.scale[2]),
        );
        this.dummy.updateMatrix();
        inst!.setMatrixAt(idx, this.dummy.matrix);
        confirmedBatched.add(eid);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      renderedBatches++;
    }

    this.lastBatchedIds = confirmedBatched;
    return {
      batchCount: renderedBatches,
      instancedEntityCount: confirmedBatched.size,
      savedDrawCalls: Math.max(0, confirmedBatched.size - renderedBatches),
      batchedIds: confirmedBatched,
    };
  }

  public isEntityBatched(entityId: string): boolean {
    return this.lastBatchedIds.has(entityId);
  }

  public dispose(): void {
    this.activeMeshes.clear();
    this.group.clear();
    this.lastBatchedIds.clear();
  }
}

/**
 * WebGL2 hardware occlusion query manager using ANY_SAMPLES_PASSED with 1-frame deferred async readback.
 * Strictly guarded when running under software GL (SwiftShader/llvmpipe) to prevent stalls.
 */
export class HardwareOcclusionQueryManager {
  private readonly queries = new Map<string, WebGLQuery>();
  private readonly pending = new Set<string>();
  private readonly lastVisible = new Map<string, boolean>();
  private readonly testProgram: WebGLProgram | null = null;
  private readonly testVao: WebGLVertexArrayObject | null = null;
  private readonly testVbo: WebGLBuffer | null = null;
  private readonly uMvpLoc: WebGLUniformLocation | null = null;
  private readonly supported: boolean;
  private readonly mvpMat = new THREE.Matrix4();
  private readonly boxMat = new THREE.Matrix4();
  private readonly boxPos = new THREE.Vector3();
  private readonly boxQuat = new THREE.Quaternion();
  private readonly boxScale = new THREE.Vector3();

  constructor(private readonly gl: WebGL2RenderingContext | null, isSoftwareGl: boolean) {
    this.supported = Boolean(gl && !isSoftwareGl && typeof gl.createQuery === 'function');
    if (!this.supported || !gl) return;

    try {
      const vsSrc = `#version 300 es
        layout(location=0) in vec3 aPos;
        uniform mat4 uMvp;
        void main() { gl_Position = uMvp * vec4(aPos, 1.0); }`;
      const fsSrc = `#version 300 es
        precision lowp float;
        out vec4 outCol;
        void main() { outCol = vec4(0.0); }`;
      const vs = gl.createShader(gl.VERTEX_SHADER)!;
      const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
      gl.shaderSource(vs, vsSrc);
      gl.compileShader(vs);
      gl.shaderSource(fs, fsSrc);
      gl.compileShader(fs);
      const prog = gl.createProgram()!;
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        return;
      }

      // Unit bounding cube triangles (36 vertices)
      const p = [
        -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5,
        0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.5, 0.5, -0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5,
        -0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5,
        -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, -0.5, -0.5, -0.5, 0.5, -0.5, 0.5, -0.5, -0.5, 0.5,
        0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, -0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5,
        -0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, -0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, -0.5,
      ];
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(p), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);

      this.testProgram = prog;
      this.testVao = vao;
      this.testVbo = vbo;
      this.uMvpLoc = gl.getUniformLocation(prog, 'uMvp');
    } catch {
      this.supported = false;
    }
  }

  public isSupported(): boolean {
    return this.supported && Boolean(this.testProgram && this.testVao);
  }

  public pollAvailableResults(): void {
    if (!this.isSupported() || !this.gl) return;
    const gl = this.gl;
    for (const entityId of Array.from(this.pending)) {
      const q = this.queries.get(entityId);
      if (!q) {
        this.pending.delete(entityId);
        continue;
      }
      if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) {
        const samplesPassed = Number(gl.getQueryParameter(q, gl.QUERY_RESULT)) > 0;
        this.lastVisible.set(entityId, samplesPassed);
        this.pending.delete(entityId);
      }
    }
  }

  public isKnownOccluded(entityId: string): boolean {
    if (!this.isSupported()) return false;
    return this.lastVisible.get(entityId) === false;
  }

  public issueBoundingBoxQueries(
    candidates: readonly EntityData[],
    viewProj: THREE.Matrix4,
    maxPerFrame = 16,
  ): void {
    if (!this.isSupported() || !this.gl || !this.testProgram || !this.testVao) return;
    const gl = this.gl;
    const prevProg = gl.getParameter(gl.CURRENT_PROGRAM);
    const prevVao = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
    gl.useProgram(this.testProgram);
    gl.bindVertexArray(this.testVao);
    gl.colorMask(false, false, false, false);
    gl.depthMask(false);

    let issued = 0;
    for (const ent of candidates) {
      if (issued >= maxPerFrame) break;
      if (this.pending.has(ent.id)) continue;
      if (!ent.active || !ent.meshRenderer?.enabled) continue;
      if (ent.meshRenderer.meshType === 'Terrain' || ent.meshRenderer.meshType === 'WaterPlane') continue;

      let q = this.queries.get(ent.id);
      if (!q) {
        const created = gl.createQuery();
        if (!created) break;
        q = created;
        this.queries.set(ent.id, q);
      }

      this.boxPos.set(...ent.transform.position);
      this.boxQuat.setFromEuler(
        new THREE.Euler(
          (ent.transform.rotation[0] * Math.PI) / 180,
          (ent.transform.rotation[1] * Math.PI) / 180,
          (ent.transform.rotation[2] * Math.PI) / 180,
          'XYZ',
        ),
      );
      this.boxScale.set(
        Math.max(0.2, Math.abs(ent.transform.scale[0]) * 1.08),
        Math.max(0.2, Math.abs(ent.transform.scale[1]) * 1.08),
        Math.max(0.2, Math.abs(ent.transform.scale[2]) * 1.08),
      );
      this.boxMat.compose(this.boxPos, this.boxQuat, this.boxScale);
      this.mvpMat.multiplyMatrices(viewProj, this.boxMat);

      if (this.uMvpLoc) gl.uniformMatrix4fv(this.uMvpLoc, false, this.mvpMat.elements);
      gl.beginQuery(gl.ANY_SAMPLES_PASSED, q);
      gl.drawArrays(gl.TRIANGLES, 0, 36);
      gl.endQuery(gl.ANY_SAMPLES_PASSED);
      this.pending.add(ent.id);
      issued++;
    }

    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.bindVertexArray(prevVao);
    gl.useProgram(prevProg);
  }

  public dispose(): void {
    if (!this.gl) return;
    for (const q of this.queries.values()) {
      try {
        this.gl.deleteQuery(q);
      } catch {
        // ignore
      }
    }
    this.queries.clear();
    this.pending.clear();
    this.lastVisible.clear();
    if (this.testVbo) this.gl.deleteBuffer(this.testVbo);
    if (this.testVao) this.gl.deleteVertexArray(this.testVao);
    if (this.testProgram) this.gl.deleteProgram(this.testProgram);
  }
}

