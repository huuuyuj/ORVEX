import type { EntityData, SceneDocument, Vec3 } from './types';

// Archetype bitmask flags for zero-allocation queries
export const ARCH_ACTIVE = 1 << 0;
export const ARCH_TRANSFORM = 1 << 1;
export const ARCH_RIGIDBODY = 1 << 2;
export const ARCH_COLLIDER = 1 << 3;
export const ARCH_AI = 1 << 4;
export const ARCH_PARTICLES = 1 << 5;
export const ARCH_RENDER = 1 << 6;
export const ARCH_AUDIO = 1 << 7;

const DEG_TO_RAD = Math.PI / 180;

// Pre-allocated scratch buffers so updateWorldTransforms() generates zero GC garbage
const _scratchLocal = new Float32Array(16);
const _scratchParent = new Float32Array(16);

function writeTrsMatrix(
  out: Float32Array,
  offset: number,
  px: number,
  py: number,
  pz: number,
  rxDeg: number,
  ryDeg: number,
  rzDeg: number,
  sx: number,
  sy: number,
  sz: number,
): void {
  const rx = rxDeg * DEG_TO_RAD;
  const ry = ryDeg * DEG_TO_RAD;
  const rz = rzDeg * DEG_TO_RAD;

  const cx = Math.cos(rx);
  const sxx = Math.sin(rx);
  const cy = Math.cos(ry);
  const syy = Math.sin(ry);
  const cz = Math.cos(rz);
  const szz = Math.sin(rz);

  // Intrinsic XYZ rotation matrix (column-major) * scale
  const a = cy * cz;
  const b = cy * szz;
  const c = -syy;

  const d = sxx * syy * cz - cx * szz;
  const e = sxx * syy * szz + cx * cz;
  const f = sxx * cy;

  const g = cx * syy * cz + sxx * szz;
  const h = cx * syy * szz - sxx * cz;
  const i = cx * cy;

  out[offset + 0] = a * sx;
  out[offset + 1] = b * sx;
  out[offset + 2] = c * sx;
  out[offset + 3] = 0;

  out[offset + 4] = d * sy;
  out[offset + 5] = e * sy;
  out[offset + 6] = f * sy;
  out[offset + 7] = 0;

  out[offset + 8] = g * sz;
  out[offset + 9] = h * sz;
  out[offset + 10] = i * sz;
  out[offset + 11] = 0;

  out[offset + 12] = px;
  out[offset + 13] = py;
  out[offset + 14] = pz;
  out[offset + 15] = 1;
}

function mulMat4ColumnMajor(
  out: Float32Array,
  outOff: number,
  a: Float32Array,
  aOff: number,
  b: Float32Array,
  bOff: number,
): void {
  const a00 = a[aOff + 0], a10 = a[aOff + 1], a20 = a[aOff + 2], a30 = a[aOff + 3];
  const a01 = a[aOff + 4], a11 = a[aOff + 5], a21 = a[aOff + 6], a31 = a[aOff + 7];
  const a02 = a[aOff + 8], a12 = a[aOff + 9], a22 = a[aOff + 10], a32 = a[aOff + 11];
  const a03 = a[aOff + 12], a13 = a[aOff + 13], a23 = a[aOff + 14], a33 = a[aOff + 15];

  for (let col = 0; col < 4; col++) {
    const bo = bOff + col * 4;
    const b0 = b[bo + 0], b1 = b[bo + 1], b2 = b[bo + 2], b3 = b[bo + 3];
    const oo = outOff + col * 4;
    out[oo + 0] = a00 * b0 + a01 * b1 + a02 * b2 + a03 * b3;
    out[oo + 1] = a10 * b0 + a11 * b1 + a12 * b2 + a13 * b3;
    out[oo + 2] = a20 * b0 + a21 * b1 + a22 * b2 + a23 * b3;
    out[oo + 3] = a30 * b0 + a31 * b1 + a32 * b2 + a33 * b3;
  }
}

export interface EcsMemoryStats {
  capacity: number;
  count: number;
  typedArrayBytes: number;
  activeArchetypeBuckets: number;
}

/**
 * Hybrid ECS Sparse-Set + Structure-of-Arrays (SoA) TypedArray World.
 * Preserves Scene Tree parent-child relationships via dense parent index + topological order,
 * while storing high-frequency Transform matrices, Physics kinematics, AI states, and Particle
 * counters in contiguous TypedArrays for >10,000 entities without GC spikes.
 */
export class HybridEcsWorld {
  private capacity: number;
  private count = 0;

  // Sparse-Set mapping: numeric entity slot <-> dense index
  private sparseSlots: Int32Array;
  private denseSlots: Uint32Array;
  private stringIdToSlot = new Map<string, number>();
  private slotToEntityId: string[] = [];
  private freeSlots: number[] = [];
  private nextSlot = 0;

  // Archetype masks & topological hierarchy indices
  public archetypeMask: Uint32Array;
  public parentDense: Int32Array;
  public depthOrder: Uint16Array;
  public sortedDenseIndices: Uint32Array;
  private hierarchyDirty = true;

  // SoA Transform buffers
  public localPos: Float32Array;
  public localRotDeg: Float32Array;
  public localScale: Float32Array;
  public worldMatrix: Float32Array;
  public dirtyTransform: Uint8Array;

  // SoA Physics body buffers
  public velocity: Float32Array;
  public angularVelocity: Float32Array;
  public invMass: Float32Array;
  public drag: Float32Array;
  public bodyFlags: Uint8Array; // bit0=enabled, bit1=dynamic, bit2=useGravity, bit3=buoyancy

  // SoA AI state buffers
  public aiAlertState: Uint8Array; // 0=Idle,1=Patrol,2=Suspicious,3=Combat,4=Flee
  public aiTimer: Float32Array;
  public aiTargetPos: Float32Array;

  // SoA Particle emitter counters
  public particleMax: Uint16Array;
  public particleRate: Float32Array;
  public particleActiveCount: Uint16Array;
  public particleAccumulator: Float32Array;

  // Archetype index buckets for O(k) queries
  private archetypeBuckets = new Map<number, Uint32Array>();
  private archetypeBucketSizes = new Map<number, number>();
  private bucketsDirty = true;

  constructor(initialCapacity = 1024) {
    this.capacity = Math.max(64, initialCapacity);
    this.sparseSlots = new Int32Array(this.capacity).fill(-1);
    this.denseSlots = new Uint32Array(this.capacity);
    this.archetypeMask = new Uint32Array(this.capacity);
    this.parentDense = new Int32Array(this.capacity).fill(-1);
    this.depthOrder = new Uint16Array(this.capacity);
    this.sortedDenseIndices = new Uint32Array(this.capacity);

    this.localPos = new Float32Array(this.capacity * 3);
    this.localRotDeg = new Float32Array(this.capacity * 3);
    this.localScale = new Float32Array(this.capacity * 3).fill(1);
    this.worldMatrix = new Float32Array(this.capacity * 16);
    this.dirtyTransform = new Uint8Array(this.capacity);

    this.velocity = new Float32Array(this.capacity * 3);
    this.angularVelocity = new Float32Array(this.capacity * 3);
    this.invMass = new Float32Array(this.capacity);
    this.drag = new Float32Array(this.capacity);
    this.bodyFlags = new Uint8Array(this.capacity);

    this.aiAlertState = new Uint8Array(this.capacity);
    this.aiTimer = new Float32Array(this.capacity);
    this.aiTargetPos = new Float32Array(this.capacity * 3);

    this.particleMax = new Uint16Array(this.capacity);
    this.particleRate = new Float32Array(this.capacity);
    this.particleActiveCount = new Uint16Array(this.capacity);
    this.particleAccumulator = new Float32Array(this.capacity);
  }

  private ensureCapacity(required: number): void {
    if (required <= this.capacity) return;
    let nextCap = this.capacity;
    while (nextCap < required) nextCap *= 2;

    const growInt32 = (src: Int32Array, fill = 0) => {
      const dst = new Int32Array(nextCap);
      if (fill !== 0) dst.fill(fill);
      dst.set(src);
      return dst;
    };
    const growUint32 = (src: Uint32Array) => {
      const dst = new Uint32Array(nextCap);
      dst.set(src);
      return dst;
    };
    const growUint16 = (src: Uint16Array) => {
      const dst = new Uint16Array(nextCap);
      dst.set(src);
      return dst;
    };
    const growUint8 = (src: Uint8Array) => {
      const dst = new Uint8Array(nextCap);
      dst.set(src);
      return dst;
    };
    const growFloat32 = (src: Float32Array, stride = 1, fill = 0) => {
      const dst = new Float32Array(nextCap * stride);
      if (fill !== 0) dst.fill(fill);
      dst.set(src);
      return dst;
    };

    this.sparseSlots = growInt32(this.sparseSlots, -1);
    this.denseSlots = growUint32(this.denseSlots);
    this.archetypeMask = growUint32(this.archetypeMask);
    this.parentDense = growInt32(this.parentDense, -1);
    this.depthOrder = growUint16(this.depthOrder);
    this.sortedDenseIndices = growUint32(this.sortedDenseIndices);

    this.localPos = growFloat32(this.localPos, 3);
    this.localRotDeg = growFloat32(this.localRotDeg, 3);
    this.localScale = growFloat32(this.localScale, 3, 1);
    this.worldMatrix = growFloat32(this.worldMatrix, 16);
    this.dirtyTransform = growUint8(this.dirtyTransform);

    this.velocity = growFloat32(this.velocity, 3);
    this.angularVelocity = growFloat32(this.angularVelocity, 3);
    this.invMass = growFloat32(this.invMass, 1);
    this.drag = growFloat32(this.drag, 1);
    this.bodyFlags = growUint8(this.bodyFlags);

    this.aiAlertState = growUint8(this.aiAlertState);
    this.aiTimer = growFloat32(this.aiTimer, 1);
    this.aiTargetPos = growFloat32(this.aiTargetPos, 3);

    this.particleMax = growUint16(this.particleMax);
    this.particleRate = growFloat32(this.particleRate, 1);
    this.particleActiveCount = growUint16(this.particleActiveCount);
    this.particleAccumulator = growFloat32(this.particleAccumulator, 1);

    this.capacity = nextCap;
  }

  public getEntityCount(): number {
    return this.count;
  }

  public getDenseIndex(entityId: string): number {
    const slot = this.stringIdToSlot.get(entityId);
    if (slot === undefined) return -1;
    return this.sparseSlots[slot];
  }

  public getEntityIdByDense(denseIdx: number): string {
    return this.slotToEntityId[this.denseSlots[denseIdx]] ?? '';
  }

  public upsertEntity(entity: EntityData): number {
    let slot = this.stringIdToSlot.get(entity.id);
    let denseIdx = slot !== undefined ? this.sparseSlots[slot] : -1;

    if (denseIdx === -1) {
      if (slot === undefined) {
        slot = this.freeSlots.length > 0 ? this.freeSlots.pop()! : this.nextSlot++;
        this.ensureCapacity(Math.max(slot + 1, this.count + 1));
        this.stringIdToSlot.set(entity.id, slot);
        this.slotToEntityId[slot] = entity.id;
      } else {
        this.ensureCapacity(this.count + 1);
      }
      denseIdx = this.count++;
      this.sparseSlots[slot] = denseIdx;
      this.denseSlots[denseIdx] = slot;
    }

    let mask = ARCH_TRANSFORM;
    if (entity.active) mask |= ARCH_ACTIVE;
    if (entity.rigidbody?.enabled) mask |= ARCH_RIGIDBODY;
    if (entity.collider?.enabled) mask |= ARCH_COLLIDER;
    if (entity.aiBrain?.enabled) mask |= ARCH_AI;
    if (entity.particleEmitter?.enabled) mask |= ARCH_PARTICLES;
    if (entity.meshRenderer?.enabled) mask |= ARCH_RENDER;
    if (entity.audioSource?.enabled) mask |= ARCH_AUDIO;

    if (this.archetypeMask[denseIdx] !== mask) {
      this.archetypeMask[denseIdx] = mask;
      this.bucketsDirty = true;
    }

    const p3 = denseIdx * 3;
    const t = entity.transform;
    this.localPos[p3] = t.position[0];
    this.localPos[p3 + 1] = t.position[1];
    this.localPos[p3 + 2] = t.position[2];
    this.localRotDeg[p3] = t.rotation[0];
    this.localRotDeg[p3 + 1] = t.rotation[1];
    this.localRotDeg[p3 + 2] = t.rotation[2];
    this.localScale[p3] = t.scale[0];
    this.localScale[p3 + 1] = t.scale[1];
    this.localScale[p3 + 2] = t.scale[2];
    this.dirtyTransform[denseIdx] = 1;

    if (entity.rigidbody) {
      const rb = entity.rigidbody;
      const vel = rb.velocity ?? [0, 0, 0];
      const ang = rb.angularVelocity ?? [0, 0, 0];
      this.velocity[p3] = vel[0];
      this.velocity[p3 + 1] = vel[1];
      this.velocity[p3 + 2] = vel[2];
      this.angularVelocity[p3] = ang[0];
      this.angularVelocity[p3 + 1] = ang[1];
      this.angularVelocity[p3 + 2] = ang[2];
      this.invMass[denseIdx] = rb.bodyType === 'Dynamic' && rb.mass > 0 ? 1 / rb.mass : 0;
      this.drag[denseIdx] = rb.drag ?? 0.05;
      let flags = rb.enabled ? 1 : 0;
      if (rb.bodyType === 'Dynamic') flags |= 2;
      if (rb.useGravity) flags |= 4;
      if (rb.useBuoyancy) flags |= 8;
      this.bodyFlags[denseIdx] = flags;
    } else {
      this.bodyFlags[denseIdx] = 0;
      this.invMass[denseIdx] = 0;
    }

    if (entity.aiBrain) {
      const ai = entity.aiBrain;
      const stateCode =
        ai.alertState === 'Patrol'
          ? 1
          : ai.alertState === 'Suspicious'
          ? 2
          : ai.alertState === 'Combat'
          ? 3
          : ai.alertState === 'Flee'
          ? 4
          : 0;
      this.aiAlertState[denseIdx] = stateCode;
      this.aiTimer[denseIdx] = ai.attackTimerSec ?? 0;
      const target = ai.lastKnownTargetPos;
      if (target) {
        this.aiTargetPos[p3] = target[0];
        this.aiTargetPos[p3 + 1] = target[1];
        this.aiTargetPos[p3 + 2] = target[2];
      }
    }

    if (entity.particleEmitter) {
      const pe = entity.particleEmitter;
      this.particleMax[denseIdx] = Math.min(65535, Math.max(0, Math.round(pe.maxParticles)));
      this.particleRate[denseIdx] = pe.emissionRate;
    }

    return denseIdx;
  }

  public removeEntity(entityId: string): boolean {
    const slot = this.stringIdToSlot.get(entityId);
    if (slot === undefined) return false;
    const denseIdx = this.sparseSlots[slot];
    if (denseIdx === -1) return false;

    const lastIdx = this.count - 1;
    if (denseIdx !== lastIdx) {
      const movedSlot = this.denseSlots[lastIdx];
      this.denseSlots[denseIdx] = movedSlot;
      this.sparseSlots[movedSlot] = denseIdx;
      this.copyDenseRecord(lastIdx, denseIdx);
    }

    this.sparseSlots[slot] = -1;
    this.stringIdToSlot.delete(entityId);
    this.slotToEntityId[slot] = '';
    this.freeSlots.push(slot);
    this.count = lastIdx;
    this.hierarchyDirty = true;
    this.bucketsDirty = true;
    return true;
  }

  private copyDenseRecord(from: number, to: number): void {
    this.archetypeMask[to] = this.archetypeMask[from];
    this.parentDense[to] = this.parentDense[from];
    this.depthOrder[to] = this.depthOrder[from];
    this.dirtyTransform[to] = 1;

    const f3 = from * 3;
    const t3 = to * 3;
    for (let k = 0; k < 3; k++) {
      this.localPos[t3 + k] = this.localPos[f3 + k];
      this.localRotDeg[t3 + k] = this.localRotDeg[f3 + k];
      this.localScale[t3 + k] = this.localScale[f3 + k];
      this.velocity[t3 + k] = this.velocity[f3 + k];
      this.angularVelocity[t3 + k] = this.angularVelocity[f3 + k];
      this.aiTargetPos[t3 + k] = this.aiTargetPos[f3 + k];
    }

    const f16 = from * 16;
    const t16 = to * 16;
    for (let k = 0; k < 16; k++) {
      this.worldMatrix[t16 + k] = this.worldMatrix[f16 + k];
    }

    this.invMass[to] = this.invMass[from];
    this.drag[to] = this.drag[from];
    this.bodyFlags[to] = this.bodyFlags[from];
    this.aiAlertState[to] = this.aiAlertState[from];
    this.aiTimer[to] = this.aiTimer[from];
    this.particleMax[to] = this.particleMax[from];
    this.particleRate[to] = this.particleRate[from];
    this.particleActiveCount[to] = this.particleActiveCount[from];
    this.particleAccumulator[to] = this.particleAccumulator[from];
  }

  public syncFromScene(scene: SceneDocument): void {
    const seen = new Set<string>();
    for (let i = 0; i < scene.entities.length; i++) {
      const ent = scene.entities[i];
      seen.add(ent.id);
      this.upsertEntity(ent);
    }

    // Remove entities no longer in scene
    for (const id of Array.from(this.stringIdToSlot.keys())) {
      if (!seen.has(id)) {
        this.removeEntity(id);
      }
    }

    // Link parent dense indices
    for (let i = 0; i < scene.entities.length; i++) {
      const ent = scene.entities[i];
      const denseIdx = this.getDenseIndex(ent.id);
      if (denseIdx === -1) continue;
      const pDense = ent.parentId ? this.getDenseIndex(ent.parentId) : -1;
      if (this.parentDense[denseIdx] !== pDense) {
        this.parentDense[denseIdx] = pDense;
        this.hierarchyDirty = true;
      }
    }
    this.hierarchyDirty = true;
    this.bucketsDirty = true;
  }

  private rebuildHierarchyOrder(): void {
    if (!this.hierarchyDirty) return;
    const n = this.count;
    for (let i = 0; i < n; i++) {
      let depth = 0;
      let p = this.parentDense[i];
      while (p >= 0 && depth < 64) {
        depth += 1;
        p = this.parentDense[p];
      }
      this.depthOrder[i] = depth;
      this.sortedDenseIndices[i] = i;
    }

    // Counting sort by depth for O(N) topological ordering
    let maxDepth = 0;
    for (let i = 0; i < n; i++) {
      if (this.depthOrder[i] > maxDepth) maxDepth = this.depthOrder[i];
    }
    if (maxDepth > 0) {
      const counts = new Int32Array(maxDepth + 1);
      for (let i = 0; i < n; i++) counts[this.depthOrder[i]]++;
      for (let d = 1; d <= maxDepth; d++) counts[d] += counts[d - 1];
      for (let i = n - 1; i >= 0; i--) {
        const d = this.depthOrder[i];
        counts[d] -= 1;
        this.sortedDenseIndices[counts[d]] = i;
      }
    }
    this.hierarchyDirty = false;
  }

  public updateWorldTransforms(): void {
    this.rebuildHierarchyOrder();
    const n = this.count;
    for (let k = 0; k < n; k++) {
      const i = this.sortedDenseIndices[k];
      const p = this.parentDense[i];
      const p3 = i * 3;
      const mOff = i * 16;
      const parentDirty = p >= 0 && this.dirtyTransform[p] === 1;
      if (this.dirtyTransform[i] === 0 && !parentDirty) continue;

      if (p < 0) {
        writeTrsMatrix(
          this.worldMatrix,
          mOff,
          this.localPos[p3],
          this.localPos[p3 + 1],
          this.localPos[p3 + 2],
          this.localRotDeg[p3],
          this.localRotDeg[p3 + 1],
          this.localRotDeg[p3 + 2],
          this.localScale[p3],
          this.localScale[p3 + 1],
          this.localScale[p3 + 2],
        );
      } else {
        writeTrsMatrix(
          _scratchLocal,
          0,
          this.localPos[p3],
          this.localPos[p3 + 1],
          this.localPos[p3 + 2],
          this.localRotDeg[p3],
          this.localRotDeg[p3 + 1],
          this.localRotDeg[p3 + 2],
          this.localScale[p3],
          this.localScale[p3 + 1],
          this.localScale[p3 + 2],
        );
        const pOff = p * 16;
        _scratchParent.set(this.worldMatrix.subarray(pOff, pOff + 16));
        mulMat4ColumnMajor(this.worldMatrix, mOff, _scratchParent, 0, _scratchLocal, 0);
      }
      this.dirtyTransform[i] = 1;
    }
    // Clear dirty flags after full pass
    this.dirtyTransform.fill(0, 0, n);
  }

  public stepKinematics(fixedDt: number, gravityY = -9.81): number {
    if (fixedDt <= 0) return 0;
    let moved = 0;
    const n = this.count;
    for (let i = 0; i < n; i++) {
      const flags = this.bodyFlags[i];
      if ((flags & 3) !== 3) continue; // must be enabled (1) + dynamic (2)
      const p3 = i * 3;
      if ((flags & 4) !== 0) {
        this.velocity[p3 + 1] += gravityY * fixedDt;
      }
      const damp = Math.exp(-Math.max(0, this.drag[i]) * fixedDt);
      this.velocity[p3] *= damp;
      this.velocity[p3 + 1] *= damp;
      this.velocity[p3 + 2] *= damp;

      this.localPos[p3] += this.velocity[p3] * fixedDt;
      this.localPos[p3 + 1] += this.velocity[p3 + 1] * fixedDt;
      this.localPos[p3 + 2] += this.velocity[p3 + 2] * fixedDt;
      this.dirtyTransform[i] = 1;
      moved += 1;
    }
    return moved;
  }

  public syncTransformsToScene(scene: SceneDocument): void {
    for (let i = 0; i < scene.entities.length; i++) {
      const ent = scene.entities[i];
      const denseIdx = this.getDenseIndex(ent.id);
      if (denseIdx === -1) continue;
      const p3 = denseIdx * 3;
      ent.transform.position[0] = this.localPos[p3];
      ent.transform.position[1] = this.localPos[p3 + 1];
      ent.transform.position[2] = this.localPos[p3 + 2];
      if (ent.rigidbody && (this.bodyFlags[denseIdx] & 3) === 3) {
        if (!ent.rigidbody.velocity) ent.rigidbody.velocity = [0, 0, 0];
        ent.rigidbody.velocity[0] = this.velocity[p3];
        ent.rigidbody.velocity[1] = this.velocity[p3 + 1];
        ent.rigidbody.velocity[2] = this.velocity[p3 + 2];
      }
    }
  }

  public getWorldPosition(entityId: string, out: Vec3 = [0, 0, 0]): Vec3 {
    const denseIdx = this.getDenseIndex(entityId);
    if (denseIdx === -1) return out;
    const mOff = denseIdx * 16;
    out[0] = this.worldMatrix[mOff + 12];
    out[1] = this.worldMatrix[mOff + 13];
    out[2] = this.worldMatrix[mOff + 14];
    return out;
  }

  private rebuildArchetypeBuckets(): void {
    if (!this.bucketsDirty) return;
    this.archetypeBucketSizes.clear();
    const n = this.count;
    for (let i = 0; i < n; i++) {
      const mask = this.archetypeMask[i];
      this.archetypeBucketSizes.set(mask, (this.archetypeBucketSizes.get(mask) ?? 0) + 1);
    }
    for (const [mask, size] of this.archetypeBucketSizes.entries()) {
      const existing = this.archetypeBuckets.get(mask);
      if (!existing || existing.length < size) {
        this.archetypeBuckets.set(mask, new Uint32Array(Math.max(size, 16)));
      }
      this.archetypeBucketSizes.set(mask, 0);
    }
    for (let i = 0; i < n; i++) {
      const mask = this.archetypeMask[i];
      const idx = this.archetypeBucketSizes.get(mask) ?? 0;
      this.archetypeBuckets.get(mask)![idx] = i;
      this.archetypeBucketSizes.set(mask, idx + 1);
    }
    this.bucketsDirty = false;
  }

  /**
   * Zero-allocation archetype iteration over dense entity indices matching `requiredMask`.
   */
  public forEachArchetype(requiredMask: number, visitor: (denseIdx: number) => void): number {
    this.rebuildArchetypeBuckets();
    let visited = 0;
    for (const [mask, size] of this.archetypeBucketSizes.entries()) {
      if ((mask & requiredMask) !== requiredMask || size === 0) continue;
      const bucket = this.archetypeBuckets.get(mask)!;
      for (let i = 0; i < size; i++) {
        visitor(bucket[i]);
        visited += 1;
      }
    }
    return visited;
  }

  public getStats(): EcsMemoryStats {
    this.rebuildArchetypeBuckets();
    const typedArrayBytes =
      this.sparseSlots.byteLength +
      this.denseSlots.byteLength +
      this.archetypeMask.byteLength +
      this.parentDense.byteLength +
      this.depthOrder.byteLength +
      this.sortedDenseIndices.byteLength +
      this.localPos.byteLength +
      this.localRotDeg.byteLength +
      this.localScale.byteLength +
      this.worldMatrix.byteLength +
      this.dirtyTransform.byteLength +
      this.velocity.byteLength +
      this.angularVelocity.byteLength +
      this.invMass.byteLength +
      this.drag.byteLength +
      this.bodyFlags.byteLength +
      this.aiAlertState.byteLength +
      this.aiTimer.byteLength +
      this.aiTargetPos.byteLength +
      this.particleMax.byteLength +
      this.particleRate.byteLength +
      this.particleActiveCount.byteLength +
      this.particleAccumulator.byteLength;

    return {
      capacity: this.capacity,
      count: this.count,
      typedArrayBytes,
      activeArchetypeBuckets: this.archetypeBucketSizes.size,
    };
  }
}
