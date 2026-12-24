import { EntityData, NetReplicationComponent, SceneDocument, Vec3 } from '../core/types';

export type RpcKind = 'ServerRpc' | 'ClientRpc';

export interface RpcPacketRecord {
  id: string;
  seq: number;
  kind: RpcKind;
  entityId: string;
  entityName: string;
  netId: number;
  methodName: string;
  argsJson: string;
  byteSize: number;
  reliable: boolean;
  sentAtMs: number;
  deliverAtMs: number;
  dropped: boolean;
  delivered: boolean;
  senderPeerId?: string;
  rejectedReason?: string;
}

export interface NetEntitySnapshot {
  entityId: string;
  entityName: string;
  netId: number;
  ownerPeerId: string;
  predictedPos: Vec3;
  serverPos: Vec3;
  predictedRot: Vec3;
  serverRot: Vec3;
  reconcileError: number;
  isRelevant: boolean;
  distanceToObserver: number;
  effectiveHz: number;
  bytesPerSec: number;
  priorityScore: number;
  lastSeqAcked: number;
}

export interface NetMetrics {
  rttMs: number;
  jitterMs: number;
  packetLossPct: number;
  bandwidthBudgetBytesPerSec: number;
  usedBytesPerSec: number;
  relevantCount: number;
  culledCount: number;
  totalPacketsSent: number;
  droppedPackets: number;
  reconciliations: number;
  lastBinaryDeltaBytes?: number;
  lastCompressionRatio?: number;
}

// =============================================================================
// 1. BIT-PACKED BINARY DELTA COMPRESSION
// =============================================================================

export const enum DeltaFieldMask {
  None = 0,
  PosX = 1 << 0,
  PosY = 1 << 1,
  PosZ = 1 << 2,
  RotX = 1 << 3,
  RotY = 1 << 4,
  RotZ = 1 << 5,
  Velocity = 1 << 6,
  SyncVars = 1 << 7,
}

export const BINARY_PACKET_MAGIC = 0x4f56; // 'OV'
export const BINARY_PACKET_SNAPSHOT_DELTA = 1;

export type SyncVarPrimitive = number | boolean | string;

export interface ReplicatedEntityFrame {
  netId: number;
  pos: Vec3;
  rot: Vec3;
  vel?: Vec3;
  syncVars?: Record<string, SyncVarPrimitive>;
  lastAckedInputSeq?: number;
}

export interface EncodedDeltaPacket {
  bytes: Uint8Array;
  tick: number;
  baseTick: number;
  serverTimeMs: number;
  entityCount: number;
  dirtyEntityCount: number;
  rawJsonBytes: number;
  deltaBytes: number;
  compressionRatio: number;
}

export interface DecodedDeltaPacket {
  tick: number;
  baseTick: number;
  serverTimeMs: number;
  frames: ReplicatedEntityFrame[];
}

export class BinaryBitWriter {
  private bytes: number[] = [];
  private currentByte = 0;
  private bitPos = 0;

  public writeBits(value: number, bitCount: number): void {
    const v = value >>> 0;
    for (let i = 0; i < bitCount; i++) {
      const bit = (v >>> i) & 1;
      this.currentByte |= bit << this.bitPos;
      this.bitPos++;
      if (this.bitPos === 8) {
        this.bytes.push(this.currentByte);
        this.currentByte = 0;
        this.bitPos = 0;
      }
    }
  }

  public writeBool(flag: boolean): void {
    this.writeBits(flag ? 1 : 0, 1);
  }

  public writeUint8(value: number): void {
    this.writeBits(value & 0xff, 8);
  }

  public writeUint16(value: number): void {
    this.writeBits(value & 0xffff, 16);
  }

  public writeUint32(value: number): void {
    this.writeBits(value & 0xffff, 16);
    this.writeBits((value >>> 16) & 0xffff, 16);
  }

  public writeSignedBits(value: number, bitCount: number): void {
    const mask = bitCount === 32 ? 0xffffffff : (1 << bitCount) - 1;
    this.writeBits(Math.trunc(value) & mask, bitCount);
  }

  public writeFloat32(value: number): void {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setFloat32(0, value, true);
    const view = new Uint8Array(buf);
    for (let i = 0; i < 4; i++) this.writeUint8(view[i]);
  }

  public writeString(str: string): void {
    const encoder = new TextEncoder();
    const encoded = encoder.encode(str);
    const len = Math.min(encoded.length, 65535);
    this.writeUint16(len);
    for (let i = 0; i < len; i++) this.writeUint8(encoded[i]);
  }

  public toUint8Array(): Uint8Array {
    const out = this.bitPos > 0 ? [...this.bytes, this.currentByte] : [...this.bytes];
    return new Uint8Array(out);
  }
}

export class BinaryBitReader {
  private byteIndex = 0;
  private bitPos = 0;

  constructor(private readonly data: Uint8Array) {}

  public readBits(bitCount: number): number {
    let result = 0;
    for (let i = 0; i < bitCount; i++) {
      if (this.byteIndex >= this.data.length) return result >>> 0;
      const bit = (this.data[this.byteIndex] >>> this.bitPos) & 1;
      result |= bit << i;
      this.bitPos++;
      if (this.bitPos === 8) {
        this.bitPos = 0;
        this.byteIndex++;
      }
    }
    return result >>> 0;
  }

  public readBool(): boolean {
    return this.readBits(1) === 1;
  }

  public readUint8(): number {
    return this.readBits(8);
  }

  public readUint16(): number {
    return this.readBits(16);
  }

  public readUint32(): number {
    const lo = this.readBits(16);
    const hi = this.readBits(16);
    return ((hi << 16) | lo) >>> 0;
  }

  public readSignedBits(bitCount: number): number {
    const raw = this.readBits(bitCount);
    if (bitCount === 32) return raw | 0;
    const signBit = 1 << (bitCount - 1);
    return (raw & signBit) !== 0 ? raw - (1 << bitCount) : raw;
  }

  public readFloat32(): number {
    const buf = new ArrayBuffer(4);
    const view = new Uint8Array(buf);
    for (let i = 0; i < 4; i++) view[i] = this.readUint8();
    return new DataView(buf).getFloat32(0, true);
  }

  public readString(): string {
    const len = this.readUint16();
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = this.readUint8();
    return new TextDecoder().decode(bytes);
  }
}

const POS_QUANT_SCALE = 1000; // 1 millimeter resolution
const ROT_QUANT_SCALE = 182.044; // maps [-180..180) deg to int16 [-32768..32767]

function quantizePos(v: number): number {
  return Math.round(v * POS_QUANT_SCALE);
}

function dequantizePos(q: number): number {
  return Number((q / POS_QUANT_SCALE).toFixed(4));
}

function normalizeDeg180(deg: number): number {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (d >= 180) d -= 360;
  return d;
}

function quantizeAngle16(deg: number): number {
  const n = normalizeDeg180(deg);
  return Math.max(-32767, Math.min(32767, Math.round(n * ROT_QUANT_SCALE)));
}

function dequantizeAngle16(q: number): number {
  return Number((q / ROT_QUANT_SCALE).toFixed(3));
}

export function encodeSnapshotBinaryDelta(
  frames: ReplicatedEntityFrame[],
  baselineMap: Map<number, ReplicatedEntityFrame>,
  tick: number,
  baseTick: number,
  serverTimeMs: number,
): EncodedDeltaPacket {
  const writer = new BinaryBitWriter();
  writer.writeUint16(BINARY_PACKET_MAGIC);
  writer.writeUint8(BINARY_PACKET_SNAPSHOT_DELTA);
  writer.writeUint32(tick);
  writer.writeUint32(baseTick);
  writer.writeFloat32(serverTimeMs);

  const dirtyEntries: Array<{ frame: ReplicatedEntityFrame; mask: number; dirtySyncKeys: string[] }> = [];

  for (const frame of frames) {
    const base = baselineMap.get(frame.netId);
    let mask = 0;

    const qpx = quantizePos(frame.pos[0]);
    const qpy = quantizePos(frame.pos[1]);
    const qpz = quantizePos(frame.pos[2]);

    const qrx = quantizeAngle16(frame.rot[0]);
    const qry = quantizeAngle16(frame.rot[1]);
    const qrz = quantizeAngle16(frame.rot[2]);

    if (!base || quantizePos(base.pos[0]) !== qpx) mask |= DeltaFieldMask.PosX;
    if (!base || quantizePos(base.pos[1]) !== qpy) mask |= DeltaFieldMask.PosY;
    if (!base || quantizePos(base.pos[2]) !== qpz) mask |= DeltaFieldMask.PosZ;
    if (!base || quantizeAngle16(base.rot[0]) !== qrx) mask |= DeltaFieldMask.RotX;
    if (!base || quantizeAngle16(base.rot[1]) !== qry) mask |= DeltaFieldMask.RotY;
    if (!base || quantizeAngle16(base.rot[2]) !== qrz) mask |= DeltaFieldMask.RotZ;

    const vel = frame.vel ?? [0, 0, 0];
    const baseVel = base?.vel ?? [0, 0, 0];
    if (
      !base ||
      quantizePos(baseVel[0]) !== quantizePos(vel[0]) ||
      quantizePos(baseVel[1]) !== quantizePos(vel[1]) ||
      quantizePos(baseVel[2]) !== quantizePos(vel[2])
    ) {
      mask |= DeltaFieldMask.Velocity;
    }

    const dirtySyncKeys: string[] = [];
    if (frame.syncVars) {
      for (const [k, v] of Object.entries(frame.syncVars)) {
        if (!base?.syncVars || base.syncVars[k] !== v) {
          dirtySyncKeys.push(k);
        }
      }
    }
    if (dirtySyncKeys.length > 0) {
      mask |= DeltaFieldMask.SyncVars;
    }

    if (mask !== 0 || (frame.lastAckedInputSeq ?? 0) !== (base?.lastAckedInputSeq ?? 0)) {
      dirtyEntries.push({ frame, mask, dirtySyncKeys });
    }
  }

  writer.writeUint16(dirtyEntries.length);

  for (const { frame, mask, dirtySyncKeys } of dirtyEntries) {
    const base = baselineMap.get(frame.netId);
    writer.writeUint32(frame.netId);
    writer.writeUint8(mask);
    writer.writeUint32(frame.lastAckedInputSeq ?? 0);

    const writeAxisDelta = (val: number, baseVal: number | undefined) => {
      const q = quantizePos(val);
      const bq = baseVal !== undefined ? quantizePos(baseVal) : 0;
      const diff = q - bq;
      const fitsSmall = baseVal !== undefined && diff >= -8192 && diff <= 8191;
      writer.writeBool(fitsSmall);
      if (fitsSmall) {
        writer.writeSignedBits(diff, 14);
      } else {
        writer.writeSignedBits(q, 24);
      }
    };

    if (mask & DeltaFieldMask.PosX) writeAxisDelta(frame.pos[0], base?.pos[0]);
    if (mask & DeltaFieldMask.PosY) writeAxisDelta(frame.pos[1], base?.pos[1]);
    if (mask & DeltaFieldMask.PosZ) writeAxisDelta(frame.pos[2], base?.pos[2]);

    if (mask & DeltaFieldMask.RotX) writer.writeSignedBits(quantizeAngle16(frame.rot[0]), 16);
    if (mask & DeltaFieldMask.RotY) writer.writeSignedBits(quantizeAngle16(frame.rot[1]), 16);
    if (mask & DeltaFieldMask.RotZ) writer.writeSignedBits(quantizeAngle16(frame.rot[2]), 16);

    if (mask & DeltaFieldMask.Velocity) {
      const vel = frame.vel ?? [0, 0, 0];
      writer.writeSignedBits(Math.max(-32767, Math.min(32767, Math.round(vel[0] * 100))), 16);
      writer.writeSignedBits(Math.max(-32767, Math.min(32767, Math.round(vel[1] * 100))), 16);
      writer.writeSignedBits(Math.max(-32767, Math.min(32767, Math.round(vel[2] * 100))), 16);
    }

    if (mask & DeltaFieldMask.SyncVars && frame.syncVars) {
      writer.writeUint8(Math.min(255, dirtySyncKeys.length));
      for (const k of dirtySyncKeys.slice(0, 255)) {
        const val = frame.syncVars[k];
        writer.writeString(k);
        if (typeof val === 'boolean') {
          writer.writeBits(0, 2);
          writer.writeBool(val);
        } else if (typeof val === 'number') {
          writer.writeBits(1, 2);
          writer.writeFloat32(val);
        } else {
          writer.writeBits(2, 2);
          writer.writeString(String(val));
        }
      }
    }
  }

  const bytes = writer.toUint8Array();
  const rawJsonBytes = new TextEncoder().encode(JSON.stringify({ tick, serverTimeMs, frames })).length;
  return {
    bytes,
    tick,
    baseTick,
    serverTimeMs,
    entityCount: frames.length,
    dirtyEntityCount: dirtyEntries.length,
    rawJsonBytes,
    deltaBytes: bytes.byteLength,
    compressionRatio: rawJsonBytes > 0 ? Number((bytes.byteLength / rawJsonBytes).toFixed(3)) : 1,
  };
}

export function decodeSnapshotBinaryDelta(
  bytes: Uint8Array,
  baselineMap: Map<number, ReplicatedEntityFrame>,
): DecodedDeltaPacket {
  const reader = new BinaryBitReader(bytes);
  const magic = reader.readUint16();
  if (magic !== BINARY_PACKET_MAGIC) {
    throw new Error(`Invalid ORVEX binary net packet magic: 0x${magic.toString(16)}`);
  }
  const packetType = reader.readUint8();
  if (packetType !== BINARY_PACKET_SNAPSHOT_DELTA) {
    throw new Error(`Unsupported binary net packet type: ${packetType}`);
  }
  const tick = reader.readUint32();
  const baseTick = reader.readUint32();
  const serverTimeMs = reader.readFloat32();
  const dirtyCount = reader.readUint16();

  const updatedById = new Map<number, ReplicatedEntityFrame>();
  for (const [netId, base] of baselineMap.entries()) {
    updatedById.set(netId, {
      netId: base.netId,
      pos: [...base.pos] as Vec3,
      rot: [...base.rot] as Vec3,
      vel: base.vel ? ([...base.vel] as Vec3) : [0, 0, 0],
      syncVars: base.syncVars ? { ...base.syncVars } : undefined,
      lastAckedInputSeq: base.lastAckedInputSeq,
    });
  }

  for (let i = 0; i < dirtyCount; i++) {
    const netId = reader.readUint32();
    const mask = reader.readUint8();
    const lastAckedInputSeq = reader.readUint32();

    const base = updatedById.get(netId) ?? {
      netId,
      pos: [0, 0, 0] as Vec3,
      rot: [0, 0, 0] as Vec3,
      vel: [0, 0, 0] as Vec3,
    };

    const readAxis = (prevVal: number): number => {
      const isSmallDelta = reader.readBool();
      if (isSmallDelta) {
        const diff = reader.readSignedBits(14);
        return dequantizePos(quantizePos(prevVal) + diff);
      }
      const absQ = reader.readSignedBits(24);
      return dequantizePos(absQ);
    };

    if (mask & DeltaFieldMask.PosX) base.pos[0] = readAxis(base.pos[0]);
    if (mask & DeltaFieldMask.PosY) base.pos[1] = readAxis(base.pos[1]);
    if (mask & DeltaFieldMask.PosZ) base.pos[2] = readAxis(base.pos[2]);

    if (mask & DeltaFieldMask.RotX) base.rot[0] = dequantizeAngle16(reader.readSignedBits(16));
    if (mask & DeltaFieldMask.RotY) base.rot[1] = dequantizeAngle16(reader.readSignedBits(16));
    if (mask & DeltaFieldMask.RotZ) base.rot[2] = dequantizeAngle16(reader.readSignedBits(16));

    if (mask & DeltaFieldMask.Velocity) {
      base.vel = [
        Number((reader.readSignedBits(16) / 100).toFixed(3)),
        Number((reader.readSignedBits(16) / 100).toFixed(3)),
        Number((reader.readSignedBits(16) / 100).toFixed(3)),
      ];
    }

    if (mask & DeltaFieldMask.SyncVars) {
      const count = reader.readUint8();
      base.syncVars = { ...(base.syncVars ?? {}) };
      for (let s = 0; s < count; s++) {
        const key = reader.readString();
        const typeTag = reader.readBits(2);
        if (typeTag === 0) {
          base.syncVars[key] = reader.readBool();
        } else if (typeTag === 1) {
          base.syncVars[key] = Number(reader.readFloat32().toFixed(4));
        } else {
          base.syncVars[key] = reader.readString();
        }
      }
    }

    base.lastAckedInputSeq = lastAckedInputSeq;
    updatedById.set(netId, base);
  }

  return {
    tick,
    baseTick,
    serverTimeMs,
    frames: Array.from(updatedById.values()),
  };
}

// =============================================================================
// 2. SNAPSHOT INTERPOLATION BUFFER
// =============================================================================

export interface TimedSnapshot {
  tick: number;
  serverTimeMs: number;
  framesByNetId: Map<number, ReplicatedEntityFrame>;
}

export interface InterpolatedEntityPose {
  netId: number;
  pos: Vec3;
  rot: Vec3;
  vel: Vec3;
  alpha: number;
  extrapolated: boolean;
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngleDeg(a: number, b: number, t: number): number {
  let diff = ((b - a + 540) % 360) - 180;
  return a + diff * t;
}

export class SnapshotInterpolationBuffer {
  private snapshots: TimedSnapshot[] = [];
  private interpolationDelayMs: number;
  private maxSnapshots: number;

  constructor(interpolationDelayMs = 100, maxSnapshots = 32) {
    this.interpolationDelayMs = Math.max(0, interpolationDelayMs);
    this.maxSnapshots = Math.max(4, maxSnapshots);
  }

  public setInterpolationDelayMs(ms: number): void {
    this.interpolationDelayMs = Math.max(0, Math.min(500, ms));
  }

  public getInterpolationDelayMs(): number {
    return this.interpolationDelayMs;
  }

  public pushSnapshot(tick: number, serverTimeMs: number, frames: ReplicatedEntityFrame[]): void {
    const framesByNetId = new Map<number, ReplicatedEntityFrame>();
    for (const f of frames) {
      framesByNetId.set(f.netId, {
        ...f,
        pos: [...f.pos] as Vec3,
        rot: [...f.rot] as Vec3,
        vel: f.vel ? ([...f.vel] as Vec3) : [0, 0, 0],
        syncVars: f.syncVars ? { ...f.syncVars } : undefined,
      });
    }
    this.snapshots.push({ tick, serverTimeMs, framesByNetId });
    this.snapshots.sort((a, b) => a.serverTimeMs - b.serverTimeMs);
    if (this.snapshots.length > this.maxSnapshots) {
      this.snapshots.splice(0, this.snapshots.length - this.maxSnapshots);
    }
  }

  public clear(): void {
    this.snapshots = [];
  }

  public getSnapshotCount(): number {
    return this.snapshots.length;
  }

  public sampleEntity(netId: number, currentServerTimeMs: number): InterpolatedEntityPose | null {
    if (this.snapshots.length === 0) return null;
    const renderTimeMs = currentServerTimeMs - this.interpolationDelayMs;

    // Find bracketing snapshots [prev, next] where prev.serverTimeMs <= renderTimeMs <= next.serverTimeMs
    let prev: TimedSnapshot | null = null;
    let next: TimedSnapshot | null = null;

    for (let i = 0; i < this.snapshots.length; i++) {
      const s = this.snapshots[i];
      if (!s.framesByNetId.has(netId)) continue;
      if (s.serverTimeMs <= renderTimeMs) {
        prev = s;
      } else {
        next = s;
        break;
      }
    }

    if (prev && next) {
      const a = prev.framesByNetId.get(netId)!;
      const b = next.framesByNetId.get(netId)!;
      const span = Math.max(0.001, next.serverTimeMs - prev.serverTimeMs);
      const alpha = Math.max(0, Math.min(1, (renderTimeMs - prev.serverTimeMs) / span));
      return {
        netId,
        pos: [
          lerpNum(a.pos[0], b.pos[0], alpha),
          lerpNum(a.pos[1], b.pos[1], alpha),
          lerpNum(a.pos[2], b.pos[2], alpha),
        ],
        rot: [
          lerpAngleDeg(a.rot[0], b.rot[0], alpha),
          lerpAngleDeg(a.rot[1], b.rot[1], alpha),
          lerpAngleDeg(a.rot[2], b.rot[2], alpha),
        ],
        vel: [
          lerpNum(a.vel?.[0] ?? 0, b.vel?.[0] ?? 0, alpha),
          lerpNum(a.vel?.[1] ?? 0, b.vel?.[1] ?? 0, alpha),
          lerpNum(a.vel?.[2] ?? 0, b.vel?.[2] ?? 0, alpha),
        ],
        alpha,
        extrapolated: false,
      };
    }

    // Clamp / slight dead-reckoning extrapolation if renderTimeMs exceeds latest snapshot
    if (prev && !next) {
      const f = prev.framesByNetId.get(netId)!;
      const dtExtraSec = Math.min(0.15, Math.max(0, (renderTimeMs - prev.serverTimeMs) / 1000));
      const vx = f.vel?.[0] ?? 0;
      const vy = f.vel?.[1] ?? 0;
      const vz = f.vel?.[2] ?? 0;
      return {
        netId,
        pos: [
          f.pos[0] + vx * dtExtraSec,
          f.pos[1] + vy * dtExtraSec,
          f.pos[2] + vz * dtExtraSec,
        ],
        rot: [...f.rot] as Vec3,
        vel: [vx, vy, vz],
        alpha: 1,
        extrapolated: dtExtraSec > 0.001,
      };
    }

    if (!prev && next) {
      const f = next.framesByNetId.get(netId)!;
      return {
        netId,
        pos: [...f.pos] as Vec3,
        rot: [...f.rot] as Vec3,
        vel: [...(f.vel ?? [0, 0, 0])] as Vec3,
        alpha: 0,
        extrapolated: false,
      };
    }

    return null;
  }
}

// =============================================================================
// 3. CLIENT-SIDE PREDICTION + SERVER RECONCILIATION
// =============================================================================

export interface PlayerInputCommand {
  seq: number;
  dt: number;
  moveX: number;
  moveZ: number;
  yawDeg?: number;
  jump?: boolean;
  sprint?: boolean;
}

export interface PredictedMotionState {
  pos: Vec3;
  vel: Vec3;
  grounded: boolean;
}

export function integratePlayerMotion(
  state: PredictedMotionState,
  input: PlayerInputCommand,
  moveSpeed = 6.0,
  gravity = -18.0,
): PredictedMotionState {
  const dt = Math.max(0.001, Math.min(0.1, input.dt));
  const speed = moveSpeed * (input.sprint ? 1.55 : 1.0);
  const len = Math.hypot(input.moveX, input.moveZ);
  const nx = len > 1 ? input.moveX / len : input.moveX;
  const nz = len > 1 ? input.moveZ / len : input.moveZ;

  const yawRad = ((input.yawDeg ?? 0) * Math.PI) / 180;
  const cos = Math.cos(yawRad);
  const sin = Math.sin(yawRad);
  const worldX = nx * cos - nz * sin;
  const worldZ = nx * sin + nz * cos;

  const vx = worldX * speed;
  const vz = worldZ * speed;
  let vy = state.vel[1];
  let grounded = state.grounded;

  if (input.jump && grounded) {
    vy = 6.5;
    grounded = false;
  }
  vy += gravity * dt;

  let py = state.pos[1] + vy * dt;
  if (py <= 0) {
    py = 0;
    vy = 0;
    grounded = true;
  }

  return {
    pos: [state.pos[0] + vx * dt, py, state.pos[2] + vz * dt],
    vel: [vx, vy, vz],
    grounded,
  };
}

interface PendingPredictionFrame {
  seq: number;
  input: PlayerInputCommand;
  stateAfter: PredictedMotionState;
}

export interface ReconciliationResult {
  reconciled: boolean;
  correctionError: number;
  replayedInputs: number;
  ackedSeq: number;
  state: PredictedMotionState;
}

export class ClientPredictionController {
  private nextSeq = 1;
  private state: PredictedMotionState;
  private pendingFrames: PendingPredictionFrame[] = [];
  private reconciliationsCount = 0;
  private lastCorrectionError = 0;

  constructor(initialPos: Vec3 = [0, 0, 0]) {
    this.state = {
      pos: [...initialPos] as Vec3,
      vel: [0, 0, 0],
      grounded: initialPos[1] <= 0.001,
    };
  }

  public getState(): PredictedMotionState {
    return {
      pos: [...this.state.pos] as Vec3,
      vel: [...this.state.vel] as Vec3,
      grounded: this.state.grounded,
    };
  }

  public getPendingCount(): number {
    return this.pendingFrames.length;
  }

  public getReconciliationsCount(): number {
    return this.reconciliationsCount;
  }

  public getLastCorrectionError(): number {
    return this.lastCorrectionError;
  }

  public pushAndPredict(
    inputData: Omit<PlayerInputCommand, 'seq'>,
    moveSpeed = 6.0,
  ): { command: PlayerInputCommand; state: PredictedMotionState } {
    const command: PlayerInputCommand = {
      ...inputData,
      seq: this.nextSeq++,
    };
    this.state = integratePlayerMotion(this.state, command, moveSpeed);
    this.pendingFrames.push({
      seq: command.seq,
      input: command,
      stateAfter: this.getState(),
    });
    if (this.pendingFrames.length > 256) {
      this.pendingFrames.shift();
    }
    return { command, state: this.getState() };
  }

  public reconcile(
    ackedSeq: number,
    authoritativeState: PredictedMotionState,
    moveSpeed = 6.0,
    errorThreshold = 0.02,
  ): ReconciliationResult {
    const ackedFrameIdx = this.pendingFrames.findIndex((f) => f.seq === ackedSeq);
    let correctionError = 0;

    if (ackedFrameIdx >= 0) {
      const predictedAtAck = this.pendingFrames[ackedFrameIdx].stateAfter;
      correctionError = Math.hypot(
        predictedAtAck.pos[0] - authoritativeState.pos[0],
        predictedAtAck.pos[1] - authoritativeState.pos[1],
        predictedAtAck.pos[2] - authoritativeState.pos[2],
      );
      this.pendingFrames.splice(0, ackedFrameIdx + 1);
    } else {
      // Remove any frames <= ackedSeq
      this.pendingFrames = this.pendingFrames.filter((f) => f.seq > ackedSeq);
      correctionError = Math.hypot(
        this.state.pos[0] - authoritativeState.pos[0],
        this.state.pos[1] - authoritativeState.pos[1],
        this.state.pos[2] - authoritativeState.pos[2],
      );
    }

    this.lastCorrectionError = Number(correctionError.toFixed(4));
    let reconciled = false;
    let replayedInputs = 0;

    if (correctionError > errorThreshold) {
      reconciled = true;
      this.reconciliationsCount++;
      let replayState: PredictedMotionState = {
        pos: [...authoritativeState.pos] as Vec3,
        vel: [...authoritativeState.vel] as Vec3,
        grounded: authoritativeState.grounded,
      };
      for (const frame of this.pendingFrames) {
        replayState = integratePlayerMotion(replayState, frame.input, moveSpeed);
        frame.stateAfter = {
          pos: [...replayState.pos] as Vec3,
          vel: [...replayState.vel] as Vec3,
          grounded: replayState.grounded,
        };
        replayedInputs++;
      }
      this.state = replayState;
    }

    return {
      reconciled,
      correctionError: this.lastCorrectionError,
      replayedInputs,
      ackedSeq,
      state: this.getState(),
    };
  }
}

// =============================================================================
// 4. [SyncVar] DIRTY-TRACKING + RPC VALIDATION + INTEREST MANAGEMENT
// =============================================================================

export type SyncVarChangeHook = (key: string, oldVal: SyncVarPrimitive | undefined, newVal: SyncVarPrimitive) => void;

export class SyncVarStore {
  private values = new Map<string, SyncVarPrimitive>();
  private dirtyKeys = new Set<string>();
  private hooks = new Map<string, SyncVarChangeHook[]>();

  public set(key: string, value: SyncVarPrimitive, markDirty = true): boolean {
    const prev = this.values.get(key);
    if (prev === value) return false;
    this.values.set(key, value);
    if (markDirty) {
      this.dirtyKeys.add(key);
    }
    const list = this.hooks.get(key);
    if (list) {
      for (const fn of list) fn(key, prev, value);
    }
    return true;
  }

  public get(key: string): SyncVarPrimitive | undefined {
    return this.values.get(key);
  }

  public getAll(): Record<string, SyncVarPrimitive> {
    return Object.fromEntries(this.values.entries());
  }

  public onChanged(key: string, cb: SyncVarChangeHook): () => void {
    const list = this.hooks.get(key) ?? [];
    list.push(cb);
    this.hooks.set(key, list);
    return () => {
      const next = (this.hooks.get(key) ?? []).filter((fn) => fn !== cb);
      this.hooks.set(key, next);
    };
  }

  public flushDirty(): Record<string, SyncVarPrimitive> {
    const delta: Record<string, SyncVarPrimitive> = {};
    for (const k of this.dirtyKeys) {
      const v = this.values.get(k);
      if (v !== undefined) delta[k] = v;
    }
    this.dirtyKeys.clear();
    return delta;
  }

  public hasDirty(): boolean {
    return this.dirtyKeys.size > 0;
  }

  public applyRemoteDelta(delta: Record<string, SyncVarPrimitive>): void {
    for (const [k, v] of Object.entries(delta)) {
      this.set(k, v, false);
    }
  }
}

export function validateRpcDispatch(
  kind: RpcKind,
  methodName: string,
  argsJson: string,
  senderPeerId: string,
  entityRep?: NetReplicationComponent,
  requireOwnership = true,
): { valid: boolean; reason?: string } {
  if (!methodName || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(methodName)) {
    return { valid: false, reason: 'Invalid RPC method identifier' };
  }
  if (argsJson.length > 16384) {
    return { valid: false, reason: 'RPC payload exceeds 16KB limit' };
  }
  if (kind === 'ServerRpc' && requireOwnership && entityRep) {
    if (entityRep.ownerPeerId && entityRep.ownerPeerId !== senderPeerId && senderPeerId !== 'server') {
      return {
        valid: false,
        reason: `Peer '${senderPeerId}' lacks ownership of netId #${entityRep.netId} (owner '${entityRep.ownerPeerId}')`,
      };
    }
  }
  if (kind === 'ClientRpc' && senderPeerId !== 'server' && requireOwnership) {
    return { valid: false, reason: 'ClientRpc can only be authoritative-broadcast by server' };
  }
  return { valid: true };
}

export interface InterestFilteredEntity {
  entity: EntityData;
  distance: number;
  priorityScore: number;
  effectiveHz: number;
  bytesPerSec: number;
}

export function computeInterestSet(
  entities: EntityData[],
  observerPos: Vec3,
  bandwidthBudgetBytesPerSec = 48000,
): { relevant: InterestFilteredEntity[]; culled: EntityData[]; usedBytesPerSec: number } {
  const replicated = entities.filter((e) => e.active && e.netReplication && e.netReplication.enabled);
  const inRadius: Array<{ entity: EntityData; rep: NetReplicationComponent; distance: number; priorityScore: number }> = [];
  const culled: EntityData[] = [];

  for (const ent of replicated) {
    const rep = ent.netReplication!;
    const p = ent.transform.position;
    const distance = Math.hypot(p[0] - observerPos[0], p[1] - observerPos[1], p[2] - observerPos[2]);
    if (distance <= rep.relevancyRadius) {
      const distFactor = Math.max(0.2, 1.0 - distance / (rep.relevancyRadius * 1.25));
      const priorityScore = rep.priority * (0.5 + distFactor * 1.5);
      inRadius.push({ entity: ent, rep, distance, priorityScore });
    } else {
      culled.push(ent);
    }
  }

  inRadius.sort((a, b) => b.priorityScore - a.priorityScore);
  let budgetRemaining = bandwidthBudgetBytesPerSec;
  let usedBytesPerSec = 0;
  const packetPayloadBytes = 48; // compressed binary delta payload budget per entity packet
  const relevant: InterestFilteredEntity[] = [];

  for (const item of inRadius) {
    const desiredBps = item.rep.updateRateHz * packetPayloadBytes;
    let effectiveHz = 0;
    let bytesPerSec = 0;
    if (budgetRemaining >= desiredBps) {
      effectiveHz = item.rep.updateRateHz;
      bytesPerSec = desiredBps;
    } else if (budgetRemaining >= packetPayloadBytes * 2) {
      effectiveHz = Math.max(2, Math.floor(budgetRemaining / packetPayloadBytes));
      bytesPerSec = effectiveHz * packetPayloadBytes;
    }
    if (effectiveHz > 0) {
      budgetRemaining = Math.max(0, budgetRemaining - bytesPerSec);
      usedBytesPerSec += bytesPerSec;
      relevant.push({
        entity: item.entity,
        distance: Number(item.distance.toFixed(2)),
        priorityScore: Number(item.priorityScore.toFixed(2)),
        effectiveHz,
        bytesPerSec,
      });
    } else {
      culled.push(item.entity);
    }
  }

  return { relevant, culled, usedBytesPerSec };
}

// =============================================================================
// 5. SPATIAL REPLICATION GRAPH ENGINE (LOCAL / IN-EDITOR SIMULATION + BINARY STATS)
// =============================================================================

export class ReplicationGraphEngine {
  private seqCounter = 1;
  private rpcSeqCounter = 1;
  private tickCounter = 1;
  private rttMs = 42;
  private jitterMs = 8;
  private packetLossPct = 0;
  private bandwidthBudgetBytesPerSec = 48000;
  private totalPacketsSent = 0;
  private droppedPackets = 0;
  private reconciliations = 0;
  private rngState = 0x9e3779b9;
  private lastBinaryDeltaBytes = 0;
  private lastCompressionRatio = 1;

  private rpcQueue: RpcPacketRecord[] = [];
  private snapshots = new Map<string, NetEntitySnapshot>();
  private binaryBaseline = new Map<number, ReplicatedEntityFrame>();
  private delayBuffer = new Map<
    string,
    Array<{ deliverAt: number; pos: Vec3; rot: Vec3; seq: number }>
  >();

  private nextRandom(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 0xffffffff;
  }

  public setNetworkConditions(opts: {
    rttMs?: number;
    jitterMs?: number;
    packetLossPct?: number;
    bandwidthBudgetBytesPerSec?: number;
  }): void {
    if (typeof opts.rttMs === 'number') this.rttMs = Math.max(0, Math.min(600, opts.rttMs));
    if (typeof opts.jitterMs === 'number')
      this.jitterMs = Math.max(0, Math.min(150, opts.jitterMs));
    if (typeof opts.packetLossPct === 'number')
      this.packetLossPct = Math.max(0, Math.min(45, opts.packetLossPct));
    if (typeof opts.bandwidthBudgetBytesPerSec === 'number') {
      this.bandwidthBudgetBytesPerSec = Math.max(2048, opts.bandwidthBudgetBytesPerSec);
    }
  }

  public getConditions() {
    return {
      rttMs: this.rttMs,
      jitterMs: this.jitterMs,
      packetLossPct: this.packetLossPct,
      bandwidthBudgetBytesPerSec: this.bandwidthBudgetBytesPerSec,
    };
  }

  public sendRpc(params: {
    kind: RpcKind;
    entityId: string;
    entityName: string;
    netId: number;
    methodName: string;
    args?: unknown[];
    reliable?: boolean;
    nowMs?: number;
    senderPeerId?: string;
  }): RpcPacketRecord {
    const now = params.nowMs ?? Date.now();
    const argsJson = JSON.stringify(params.args ?? []);
    const reliable = params.reliable ?? true;
    const dropped = !reliable && this.nextRandom() * 100 < this.packetLossPct;
    const jitter = (this.nextRandom() - 0.5) * 2 * this.jitterMs;
    const oneWay = Math.max(2, this.rttMs * 0.5 + jitter);
    const packet: RpcPacketRecord = {
      id: `rpc-${this.rpcSeqCounter++}`,
      seq: this.rpcSeqCounter,
      kind: params.kind,
      entityId: params.entityId,
      entityName: params.entityName,
      netId: params.netId,
      methodName: params.methodName,
      argsJson,
      byteSize: 28 + params.methodName.length + argsJson.length,
      reliable,
      sentAtMs: now,
      deliverAtMs: now + oneWay,
      dropped,
      delivered: false,
      senderPeerId: params.senderPeerId,
    };
    this.totalPacketsSent++;
    if (dropped) this.droppedPackets++;
    this.rpcQueue = [...this.rpcQueue.slice(-49), packet];
    return packet;
  }

  public getRpcLog(): RpcPacketRecord[] {
    return this.rpcQueue;
  }

  public clearRpcLog(): void {
    this.rpcQueue = [];
  }

  public getLatestSnapshots(): NetEntitySnapshot[] {
    return Array.from(this.snapshots.values());
  }

  public reset(): void {
    this.seqCounter = 1;
    this.rpcSeqCounter = 1;
    this.tickCounter = 1;
    this.totalPacketsSent = 0;
    this.droppedPackets = 0;
    this.reconciliations = 0;
    this.lastBinaryDeltaBytes = 0;
    this.lastCompressionRatio = 1;
    this.rpcQueue = [];
    this.snapshots.clear();
    this.binaryBaseline.clear();
    this.delayBuffer.clear();
  }

  public dispatchRpc(
    entityId: string,
    kind: RpcKind,
    methodName: string,
    payload: string,
    scene?: SceneDocument,
  ): RpcPacketRecord {
    const ent = scene?.entities.find((e) => e.id === entityId);
    return this.sendRpc({
      kind,
      entityId,
      entityName: ent?.name ?? entityId,
      netId: ent?.netReplication?.netId ?? 1,
      methodName,
      args: payload ? [payload] : [],
      reliable: true,
    });
  }

  public step(
    scene: SceneDocument,
    observerPosOrDt: Vec3 | number,
    dtSecondsOrNowMs?: number,
    nowMsArg?: number,
  ): {
    snapshots: NetEntitySnapshot[];
    metrics: NetMetrics;
    deliveredRpcs: RpcPacketRecord[];
  } {
    const camEnt = scene.entities.find((e) => e.active && e.camera?.primary);
    const defaultObserver: Vec3 = camEnt?.transform.position ?? [0, 0, 0];
    const observerPos: Vec3 = Array.isArray(observerPosOrDt) ? observerPosOrDt : defaultObserver;
    const dtSeconds: number = Array.isArray(observerPosOrDt)
      ? dtSecondsOrNowMs ?? 0.016
      : observerPosOrDt;
    const nowMs: number = Array.isArray(observerPosOrDt)
      ? nowMsArg ?? Date.now()
      : dtSecondsOrNowMs ?? Date.now();

    const deliveredRpcs: RpcPacketRecord[] = [];
    for (const pkt of this.rpcQueue) {
      if (!pkt.delivered && !pkt.dropped && nowMs >= pkt.deliverAtMs) {
        pkt.delivered = true;
        deliveredRpcs.push(pkt);
      }
    }

    const netEntities = scene.entities.filter(
      (e) => e.active && e.netReplication && e.netReplication.enabled,
    );

    const scored = netEntities.map((ent) => {
      const rep = ent.netReplication!;
      const p = ent.transform.position;
      const dist = Math.hypot(
        p[0] - observerPos[0],
        p[1] - observerPos[1],
        p[2] - observerPos[2],
      );
      const isRelevant = dist <= rep.relevancyRadius;
      const distFactor = isRelevant ? Math.max(0.2, 1.0 - dist / (rep.relevancyRadius * 1.25)) : 0;
      const priorityScore = rep.priority * (0.5 + distFactor * 1.5);
      return { ent, rep, dist, isRelevant, priorityScore };
    });

    scored.sort((a, b) => b.priorityScore - a.priorityScore);

    let budgetRemaining = this.bandwidthBudgetBytesPerSec;
    let usedBytesPerSec = 0;
    let relevantCount = 0;
    let culledCount = 0;
    const packetPayloadBytes = 64;
    const nextSnapshots: NetEntitySnapshot[] = [];
    const relevantFrames: ReplicatedEntityFrame[] = [];

    for (const item of scored) {
      const { ent, rep, dist, isRelevant, priorityScore } = item;
      const predPos: Vec3 = [...ent.transform.position] as Vec3;
      const predRot: Vec3 = [...ent.transform.rotation] as Vec3;

      let effectiveHz = 0;
      let bytesPerSec = 0;

      if (isRelevant) {
        const desiredBps = rep.updateRateHz * packetPayloadBytes;
        if (budgetRemaining >= desiredBps) {
          effectiveHz = rep.updateRateHz;
          bytesPerSec = desiredBps;
        } else if (budgetRemaining >= packetPayloadBytes * 2) {
          effectiveHz = Math.max(2, Math.floor(budgetRemaining / packetPayloadBytes));
          bytesPerSec = effectiveHz * packetPayloadBytes;
        }
        if (effectiveHz > 0) {
          relevantCount++;
          budgetRemaining = Math.max(0, budgetRemaining - bytesPerSec);
          usedBytesPerSec += bytesPerSec;
          relevantFrames.push({
            netId: rep.netId,
            pos: predPos,
            rot: predRot,
            vel: ent.rigidbody?.velocity ?? [0, 0, 0],
          });
        } else {
          culledCount++;
        }
      } else {
        culledCount++;
      }

      const seq = this.seqCounter++;
      const dropped = this.nextRandom() * 100 < this.packetLossPct;
      const oneWay = Math.max(0, this.rttMs * 0.5 + (this.nextRandom() - 0.5) * this.jitterMs);

      const q = this.delayBuffer.get(ent.id) ?? [];
      if (!dropped && effectiveHz > 0) {
        this.totalPacketsSent++;
        q.push({
          deliverAt: nowMs + oneWay,
          pos: predPos,
          rot: predRot,
          seq,
        });
      } else if (effectiveHz > 0) {
        this.totalPacketsSent++;
        this.droppedPackets++;
      }

      const prev = this.snapshots.get(ent.id);
      let serverPos: Vec3 = prev ? [...prev.serverPos] : [...predPos];
      let serverRot: Vec3 = prev ? [...prev.serverRot] : [...predRot];
      let lastSeqAcked = prev?.lastSeqAcked ?? 0;

      while (q.length > 0 && q[0].deliverAt <= nowMs) {
        const ack = q.shift()!;
        serverPos = ack.pos;
        serverRot = ack.rot;
        lastSeqAcked = ack.seq;
      }
      if (q.length > 16) q.splice(0, q.length - 16);
      this.delayBuffer.set(ent.id, q);

      const alpha = rep.interpolate ? Math.min(1, dtSeconds * 14) : 1;
      if (prev && rep.interpolate && oneWay < 8) {
        serverPos = [
          prev.serverPos[0] + (predPos[0] - prev.serverPos[0]) * alpha,
          prev.serverPos[1] + (predPos[1] - prev.serverPos[1]) * alpha,
          prev.serverPos[2] + (predPos[2] - prev.serverPos[2]) * alpha,
        ];
      }

      const reconcileError = Math.hypot(
        predPos[0] - serverPos[0],
        predPos[1] - serverPos[1],
        predPos[2] - serverPos[2],
      );
      if (rep.clientPredicted && reconcileError > 0.35) {
        this.reconciliations++;
      }

      const snap: NetEntitySnapshot = {
        entityId: ent.id,
        entityName: ent.name,
        netId: rep.netId,
        ownerPeerId: rep.ownerPeerId,
        predictedPos: predPos,
        serverPos,
        predictedRot: predRot,
        serverRot,
        reconcileError: Number(reconcileError.toFixed(3)),
        isRelevant: isRelevant && effectiveHz > 0,
        distanceToObserver: Number(dist.toFixed(2)),
        effectiveHz,
        bytesPerSec,
        priorityScore: Number(priorityScore.toFixed(2)),
        lastSeqAcked,
      };
      this.snapshots.set(ent.id, snap);
      nextSnapshots.push(snap);
    }

    if (relevantFrames.length > 0) {
      const encoded = encodeSnapshotBinaryDelta(
        relevantFrames,
        this.binaryBaseline,
        this.tickCounter,
        Math.max(0, this.tickCounter - 1),
        nowMs,
      );
      this.lastBinaryDeltaBytes = encoded.deltaBytes;
      this.lastCompressionRatio = encoded.compressionRatio;
      this.tickCounter++;
      for (const f of relevantFrames) {
        this.binaryBaseline.set(f.netId, {
          ...f,
          pos: [...f.pos] as Vec3,
          rot: [...f.rot] as Vec3,
          vel: f.vel ? ([...f.vel] as Vec3) : [0, 0, 0],
        });
      }
    }

    return {
      snapshots: nextSnapshots,
      metrics: {
        rttMs: this.rttMs,
        jitterMs: this.jitterMs,
        packetLossPct: this.packetLossPct,
        bandwidthBudgetBytesPerSec: this.bandwidthBudgetBytesPerSec,
        usedBytesPerSec,
        relevantCount,
        culledCount,
        totalPacketsSent: this.totalPacketsSent,
        droppedPackets: this.droppedPackets,
        reconciliations: this.reconciliations,
        lastBinaryDeltaBytes: this.lastBinaryDeltaBytes,
        lastCompressionRatio: this.lastCompressionRatio,
      },
      deliveredRpcs,
    };
  }
}

// =============================================================================
// 6. WEBRTC DATACHANNEL + WEBSOCKET MULTIPLAYER TRANSPORT CLIENT
// =============================================================================

export type NetcodeConnectionState = 'disconnected' | 'connecting' | 'connected';

export interface NetcodePeerInfo {
  peerId: string;
  displayName: string;
  netId: number;
  webrtcOpen: boolean;
}

export interface LagCompHitResult {
  hit: boolean;
  shooterPeerId: string;
  hitNetId: number | null;
  hitPos?: Vec3;
  rewoundDistance?: number;
  rewindMs: number;
  serverTimeMs: number;
}

export interface NetcodeRoomTelemetry {
  roomId: string;
  peerId: string;
  serverTick: number;
  transportMode: 'webrtc+ws' | 'ws-binary' | 'offline';
  lastDeltaBytes: number;
  lastCompressionRatio: number;
  reconciliations: number;
  pendingInputs: number;
  lastCorrectionError: number;
  peers: NetcodePeerInfo[];
}

export class OrvexNetcodeClient {
  private ws: WebSocket | null = null;
  private peerId: string;
  private roomId: string;
  private displayName: string;
  private status: NetcodeConnectionState = 'disconnected';
  private assignedNetId = 0;
  private serverTick = 0;
  private lastDeltaBytes = 0;
  private lastCompressionRatio = 1;
  private baselineFrames = new Map<number, ReplicatedEntityFrame>();
  private interpolationBuffer = new SnapshotInterpolationBuffer(100);
  private prediction = new ClientPredictionController([0, 0, 0]);
  private syncVars = new Map<number, SyncVarStore>();
  private rpcHandlers = new Map<string, Array<(args: unknown[], senderPeerId: string) => void>>();
  private peerConnections = new Map<string, RTCPeerConnection>();
  private dataChannels = new Map<string, RTCDataChannel>();
  private peers: NetcodePeerInfo[] = [];
  private disposed = false;

  private onTelemetry?: (telemetry: NetcodeRoomTelemetry) => void;
  private onSnapshotDecoded?: (packet: DecodedDeltaPacket) => void;
  private onRpcReceived?: (pkt: RpcPacketRecord) => void;
  private onLagCompResult?: (result: LagCompHitResult) => void;

  constructor(opts?: {
    roomId?: string;
    peerId?: string;
    displayName?: string;
    onTelemetry?: (telemetry: NetcodeRoomTelemetry) => void;
    onSnapshotDecoded?: (packet: DecodedDeltaPacket) => void;
    onRpcReceived?: (pkt: RpcPacketRecord) => void;
    onLagCompResult?: (result: LagCompHitResult) => void;
  }) {
    this.roomId = (opts?.roomId || 'arena-1').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'arena-1';
    this.peerId = opts?.peerId || `mp-${Math.random().toString(16).slice(2, 10)}`;
    this.displayName = opts?.displayName || `Player-${this.peerId.slice(-4).toUpperCase()}`;
    this.onTelemetry = opts?.onTelemetry;
    this.onSnapshotDecoded = opts?.onSnapshotDecoded;
    this.onRpcReceived = opts?.onRpcReceived;
    this.onLagCompResult = opts?.onLagCompResult;
  }

  public getPeerId(): string {
    return this.peerId;
  }

  public getRoomId(): string {
    return this.roomId;
  }

  public getAssignedNetId(): number {
    return this.assignedNetId;
  }

  public getStatus(): NetcodeConnectionState {
    return this.status;
  }

  public getPredictionController(): ClientPredictionController {
    return this.prediction;
  }

  public getInterpolationBuffer(): SnapshotInterpolationBuffer {
    return this.interpolationBuffer;
  }

  public getSyncVarStore(netId: number): SyncVarStore {
    let store = this.syncVars.get(netId);
    if (!store) {
      store = new SyncVarStore();
      this.syncVars.set(netId, store);
    }
    return store;
  }

  public registerRpcHandler(
    methodName: string,
    handler: (args: unknown[], senderPeerId: string) => void,
  ): () => void {
    const list = this.rpcHandlers.get(methodName) ?? [];
    list.push(handler);
    this.rpcHandlers.set(methodName, list);
    return () => {
      this.rpcHandlers.set(
        methodName,
        (this.rpcHandlers.get(methodName) ?? []).filter((h) => h !== handler),
      );
    };
  }

  public getTelemetry(): NetcodeRoomTelemetry {
    const anyWebRtc = Array.from(this.dataChannels.values()).some((dc) => dc.readyState === 'open');
    return {
      roomId: this.roomId,
      peerId: this.peerId,
      serverTick: this.serverTick,
      transportMode:
        this.status !== 'connected' ? 'offline' : anyWebRtc ? 'webrtc+ws' : 'ws-binary',
      lastDeltaBytes: this.lastDeltaBytes,
      lastCompressionRatio: this.lastCompressionRatio,
      reconciliations: this.prediction.getReconciliationsCount(),
      pendingInputs: this.prediction.getPendingCount(),
      lastCorrectionError: this.prediction.getLastCorrectionError(),
      peers: this.peers.map((p) => ({
        ...p,
        webrtcOpen: this.dataChannels.get(p.peerId)?.readyState === 'open',
      })),
    };
  }

  public connect(wsUrlOverride?: string): void {
    if (this.disposed || typeof WebSocket === 'undefined') return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const url =
      wsUrlOverride ??
      (typeof window !== 'undefined'
        ? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws/netcode?room=${encodeURIComponent(this.roomId)}&peerId=${encodeURIComponent(this.peerId)}`
        : `ws://127.0.0.1:3000/ws/netcode?room=${encodeURIComponent(this.roomId)}&peerId=${encodeURIComponent(this.peerId)}`);

    this.status = 'connecting';
    this.emitTelemetry();

    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      if (this.disposed) {
        ws.close();
        return;
      }
      this.status = 'connected';
      this.sendJson({
        type: 'net:join',
        roomId: this.roomId,
        peerId: this.peerId,
        displayName: this.displayName,
      });
      this.emitTelemetry();
    };

    ws.onmessage = (evt) => {
      if (evt.data instanceof ArrayBuffer) {
        this.handleBinaryFrame(new Uint8Array(evt.data));
        return;
      }
      if (typeof Blob !== 'undefined' && evt.data instanceof Blob) {
        evt.data.arrayBuffer().then((buf) => this.handleBinaryFrame(new Uint8Array(buf)));
        return;
      }
      try {
        const msg = JSON.parse(String(evt.data)) as Record<string, unknown>;
        this.handleJsonMessage(msg);
      } catch {
        // ignore malformed control frame
      }
    };

    ws.onclose = () => {
      this.ws = null;
      this.status = 'disconnected';
      this.closeAllPeerConnections();
      this.emitTelemetry();
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  public sendPlayerInput(input: Omit<PlayerInputCommand, 'seq'>): PlayerInputCommand {
    const { command } = this.prediction.pushAndPredict(input);
    const payload = {
      type: 'net:input',
      roomId: this.roomId,
      peerId: this.peerId,
      command,
    };
    this.sendOverFastestChannel(JSON.stringify(payload));
    return command;
  }

  public sendObserverPosition(pos: Vec3): void {
    this.sendJson({
      type: 'net:observer',
      roomId: this.roomId,
      peerId: this.peerId,
      pos,
    });
  }

  public sendRpc(
    kind: RpcKind,
    netId: number,
    methodName: string,
    args: unknown[] = [],
  ): void {
    this.sendJson({
      type: 'net:rpc',
      roomId: this.roomId,
      peerId: this.peerId,
      kind,
      netId,
      methodName,
      args,
    });
  }

  public sendSyncVarUpdate(netId: number, key: string, value: SyncVarPrimitive): void {
    this.getSyncVarStore(netId).set(key, value, true);
    this.sendJson({
      type: 'net:syncvar',
      roomId: this.roomId,
      peerId: this.peerId,
      netId,
      delta: { [key]: value },
    });
  }

  public sendLagCompHitCheck(
    origin: Vec3,
    dir: Vec3,
    timestampMs = Date.now(),
    maxDist = 80,
  ): void {
    this.sendJson({
      type: 'net:lagCompHit',
      roomId: this.roomId,
      peerId: this.peerId,
      origin,
      dir,
      timestampMs,
      maxDist,
    });
  }

  public disconnect(): void {
    this.disposed = true;
    this.closeAllPeerConnections();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.status = 'disconnected';
    this.emitTelemetry();
  }

  private handleBinaryFrame(bytes: Uint8Array): void {
    try {
      const decoded = decodeSnapshotBinaryDelta(bytes, this.baselineFrames);
      this.serverTick = decoded.tick;
      this.lastDeltaBytes = bytes.byteLength;
      const rawEst = Math.max(bytes.byteLength, decoded.frames.length * 140);
      this.lastCompressionRatio = Number((bytes.byteLength / rawEst).toFixed(3));

      for (const f of decoded.frames) {
        this.baselineFrames.set(f.netId, {
          ...f,
          pos: [...f.pos] as Vec3,
          rot: [...f.rot] as Vec3,
          vel: f.vel ? ([...f.vel] as Vec3) : [0, 0, 0],
          syncVars: f.syncVars ? { ...f.syncVars } : undefined,
        });
        if (f.syncVars) {
          this.getSyncVarStore(f.netId).applyRemoteDelta(f.syncVars);
        }
        if (f.netId === this.assignedNetId && typeof f.lastAckedInputSeq === 'number' && f.lastAckedInputSeq > 0) {
          this.prediction.reconcile(f.lastAckedInputSeq, {
            pos: f.pos,
            vel: f.vel ?? [0, 0, 0],
            grounded: f.pos[1] <= 0.001,
          });
        }
      }

      this.interpolationBuffer.pushSnapshot(decoded.tick, decoded.serverTimeMs, decoded.frames);
      this.onSnapshotDecoded?.(decoded);
      this.emitTelemetry();
    } catch {
      // ignore corrupted binary packet
    }
  }

  private handleJsonMessage(msg: Record<string, unknown>): void {
    const type = String(msg.type || '');
    if (type === 'net:welcome') {
      if (typeof msg.netId === 'number') this.assignedNetId = msg.netId;
      if (typeof msg.serverTick === 'number') this.serverTick = msg.serverTick;
      if (Array.isArray(msg.peers)) {
        this.syncPeers(msg.peers as Array<{ peerId: string; displayName: string; netId: number }>);
      }
      this.emitTelemetry();
      return;
    }

    if (type === 'net:peers' && Array.isArray(msg.peers)) {
      this.syncPeers(msg.peers as Array<{ peerId: string; displayName: string; netId: number }>);
      this.emitTelemetry();
      return;
    }

    if (type === 'net:rpc') {
      const methodName = String(msg.methodName || '');
      const args = Array.isArray(msg.args) ? msg.args : [];
      const sender = String(msg.senderPeerId || 'server');
      const pkt: RpcPacketRecord = {
        id: String(msg.id || `rpc-${Date.now()}`),
        seq: Number(msg.seq || 0),
        kind: (msg.kind === 'ServerRpc' ? 'ServerRpc' : 'ClientRpc') as RpcKind,
        entityId: String(msg.entityId || ''),
        entityName: String(msg.entityName || `Net#${msg.netId ?? 0}`),
        netId: Number(msg.netId || 0),
        methodName,
        argsJson: JSON.stringify(args),
        byteSize: JSON.stringify(msg).length,
        reliable: true,
        sentAtMs: Number(msg.sentAtMs || Date.now()),
        deliverAtMs: Date.now(),
        dropped: false,
        delivered: true,
        senderPeerId: sender,
      };
      this.onRpcReceived?.(pkt);
      const handlers = this.rpcHandlers.get(methodName);
      if (handlers) {
        for (const fn of handlers) fn(args, sender);
      }
      return;
    }

    if (type === 'net:syncvar' && typeof msg.netId === 'number' && msg.delta && typeof msg.delta === 'object') {
      this.getSyncVarStore(msg.netId).applyRemoteDelta(msg.delta as Record<string, SyncVarPrimitive>);
      return;
    }

    if (type === 'net:lagCompHitResult') {
      this.onLagCompResult?.({
        hit: Boolean(msg.hit),
        shooterPeerId: String(msg.shooterPeerId || this.peerId),
        hitNetId: typeof msg.hitNetId === 'number' ? msg.hitNetId : null,
        hitPos: Array.isArray(msg.hitPos) ? (msg.hitPos as Vec3) : undefined,
        rewoundDistance: typeof msg.rewoundDistance === 'number' ? msg.rewoundDistance : undefined,
        rewindMs: Number(msg.rewindMs || 0),
        serverTimeMs: Number(msg.serverTimeMs || Date.now()),
      });
      return;
    }

    // WebRTC mesh signaling
    if ((type === 'rtc:offer' || type === 'rtc:answer' || type === 'rtc:ice') && typeof msg.fromPeerId === 'string') {
      void this.handleWebRtcSignal(type, msg.fromPeerId, msg);
    }
  }

  private syncPeers(nextPeers: Array<{ peerId: string; displayName: string; netId: number }>): void {
    this.peers = nextPeers.map((p) => ({
      ...p,
      webrtcOpen: this.dataChannels.get(p.peerId)?.readyState === 'open',
    }));

    // Initiate WebRTC DataChannel offer for remote peers with lexicographically larger peerId
    if (typeof RTCPeerConnection !== 'undefined') {
      const activeIds = new Set(nextPeers.map((p) => p.peerId));
      for (const [remoteId, pc] of this.peerConnections.entries()) {
        if (!activeIds.has(remoteId)) {
          pc.close();
          this.peerConnections.delete(remoteId);
          this.dataChannels.delete(remoteId);
        }
      }
      for (const p of nextPeers) {
        if (p.peerId !== this.peerId && this.peerId < p.peerId && !this.peerConnections.has(p.peerId)) {
          void this.initiateWebRtcPeer(p.peerId);
        }
      }
    }
  }

  private async initiateWebRtcPeer(remotePeerId: string): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') return;
    try {
      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      this.peerConnections.set(remotePeerId, pc);
      const dc = pc.createDataChannel('orvex-state', { ordered: false, maxRetransmits: 0 });
      this.attachDataChannel(remotePeerId, dc);

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          this.sendJson({
            type: 'rtc:ice',
            roomId: this.roomId,
            fromPeerId: this.peerId,
            targetPeerId: remotePeerId,
            candidate: ev.candidate.toJSON(),
          });
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.sendJson({
        type: 'rtc:offer',
        roomId: this.roomId,
        fromPeerId: this.peerId,
        targetPeerId: remotePeerId,
        sdp: pc.localDescription,
      });
    } catch {
      // WebSocket fallback remains active seamlessly
    }
  }

  private async handleWebRtcSignal(
    type: string,
    fromPeerId: string,
    msg: Record<string, unknown>,
  ): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') return;
    try {
      let pc = this.peerConnections.get(fromPeerId);
      if (type === 'rtc:offer') {
        if (!pc) {
          pc = new RTCPeerConnection({
            iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
          });
          this.peerConnections.set(fromPeerId, pc);
          pc.ondatachannel = (ev) => this.attachDataChannel(fromPeerId, ev.channel);
          pc.onicecandidate = (ev) => {
            if (ev.candidate) {
              this.sendJson({
                type: 'rtc:ice',
                roomId: this.roomId,
                fromPeerId: this.peerId,
                targetPeerId: fromPeerId,
                candidate: ev.candidate.toJSON(),
              });
            }
          };
        }
        await pc.setRemoteDescription(msg.sdp as RTCSessionDescriptionInit);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.sendJson({
          type: 'rtc:answer',
          roomId: this.roomId,
          fromPeerId: this.peerId,
          targetPeerId: fromPeerId,
          sdp: pc.localDescription,
        });
      } else if (type === 'rtc:answer' && pc) {
        await pc.setRemoteDescription(msg.sdp as RTCSessionDescriptionInit);
      } else if (type === 'rtc:ice' && pc && msg.candidate) {
        await pc.addIceCandidate(msg.candidate as RTCIceCandidateInit);
      }
    } catch {
      // keep WebSocket fallback
    }
  }

  private attachDataChannel(remotePeerId: string, dc: RTCDataChannel): void {
    this.dataChannels.set(remotePeerId, dc);
    dc.onopen = () => this.emitTelemetry();
    dc.onclose = () => {
      this.dataChannels.delete(remotePeerId);
      this.emitTelemetry();
    };
    dc.onmessage = (ev) => {
      if (ev.data instanceof ArrayBuffer) {
        this.handleBinaryFrame(new Uint8Array(ev.data));
      } else if (typeof ev.data === 'string') {
        try {
          const parsed = JSON.parse(ev.data) as Record<string, unknown>;
          this.handleJsonMessage(parsed);
        } catch {
          // ignore
        }
      }
    };
  }

  private sendOverFastestChannel(jsonText: string): void {
    // Authoritative server always receives over WebSocket; open DataChannels can mirror P2P hints
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(jsonText);
    }
  }

  private sendJson(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private closeAllPeerConnections(): void {
    for (const dc of this.dataChannels.values()) {
      try {
        dc.close();
      } catch {
        // ignore
      }
    }
    this.dataChannels.clear();
    for (const pc of this.peerConnections.values()) {
      try {
        pc.close();
      } catch {
        // ignore
      }
    }
    this.peerConnections.clear();
  }

  private emitTelemetry(): void {
    this.onTelemetry?.(this.getTelemetry());
  }
}

// =============================================================================
// 7. NETWORK REPLAY RECORDER & PLAYBACK (.orvexreplay)
// =============================================================================

export interface OrvexReplayEntitySample {
  netId: number;
  entityName: string;
  predictedPos: Vec3;
  serverPos: Vec3;
  reconcileError: number;
}

export interface OrvexReplayFrame {
  tick: number;
  timeMs: number;
  entities: OrvexReplayEntitySample[];
  rpcs: Array<{ kind: RpcKind; methodName: string; netId: number }>;
}

export interface OrvexReplayFile {
  version: 'orvex-replay-v1';
  id: string;
  name: string;
  roomId: string;
  sceneName: string;
  recordedAt: string;
  tickRateHz: number;
  durationMs: number;
  frames: OrvexReplayFrame[];
}

export class NetworkReplayRecorder {
  private recording = false;
  private startMs = 0;
  private roomId = 'arena-1';
  private sceneName = 'MainScene.orvexscene';
  private tickCounter = 0;
  private frames: OrvexReplayFrame[] = [];
  private readonly maxFrames: number;

  constructor(maxFrames = 3600) {
    this.maxFrames = Math.max(120, maxFrames);
  }

  public isRecording(): boolean {
    return this.recording;
  }

  public getFrameCount(): number {
    return this.frames.length;
  }

  public start(roomId = 'arena-1', sceneName = 'MainScene.orvexscene'): void {
    this.recording = true;
    this.startMs = Date.now();
    this.roomId = roomId;
    this.sceneName = sceneName;
    this.tickCounter = 0;
    this.frames = [];
  }

  public captureFrame(
    snapshots: readonly NetEntitySnapshot[],
    rpcs: readonly RpcPacketRecord[] = [],
  ): void {
    if (!this.recording) return;
    this.tickCounter++;
    const elapsed = Math.max(0, Date.now() - this.startMs);
    this.frames.push({
      tick: this.tickCounter,
      timeMs: elapsed,
      entities: snapshots.map((s) => ({
        netId: s.netId,
        entityName: s.entityName,
        predictedPos: [...s.predictedPos] as Vec3,
        serverPos: [...s.serverPos] as Vec3,
        reconcileError: s.reconcileError,
      })),
      rpcs: rpcs.map((r) => ({
        kind: r.kind,
        methodName: r.methodName,
        netId: r.netId,
      })),
    });
    if (this.frames.length > this.maxFrames) {
      this.frames.shift();
    }
  }

  public stop(name?: string): OrvexReplayFile {
    this.recording = false;
    const durationMs = this.frames.length > 0 ? this.frames[this.frames.length - 1].timeMs : 0;
    const id = `replay-${Date.now().toString(36)}`;
    return {
      version: 'orvex-replay-v1',
      id,
      name: (name || `Match_${this.roomId}_${id.slice(-4)}`).trim(),
      roomId: this.roomId,
      sceneName: this.sceneName,
      recordedAt: new Date().toISOString(),
      tickRateHz: 20,
      durationMs,
      frames: [...this.frames],
    };
  }
}

export class NetworkReplayPlayer {
  private replay: OrvexReplayFile | null = null;
  private playing = false;
  private speed = 1.0;
  private playheadMs = 0;

  public load(replay: OrvexReplayFile): void {
    this.replay = replay;
    this.playing = false;
    this.playheadMs = 0;
  }

  public getReplay(): OrvexReplayFile | null {
    return this.replay;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public getSpeed(): number {
    return this.speed;
  }

  public setSpeed(speed: number): void {
    this.speed = Math.max(0.25, Math.min(2.0, speed));
  }

  public play(): void {
    if (!this.replay || this.replay.frames.length === 0) return;
    if (this.playheadMs >= this.replay.durationMs) this.playheadMs = 0;
    this.playing = true;
  }

  public pause(): void {
    this.playing = false;
  }

  public seekTimeMs(ms: number): void {
    if (!this.replay) return;
    this.playheadMs = Math.max(0, Math.min(this.replay.durationMs, ms));
  }

  public getPlayheadMs(): number {
    return this.playheadMs;
  }

  public step(dtSec: number): void {
    if (!this.playing || !this.replay) return;
    this.playheadMs += Math.max(0, dtSec) * 1000 * this.speed;
    if (this.playheadMs >= this.replay.durationMs) {
      this.playheadMs = this.replay.durationMs;
      this.playing = false;
    }
  }

  public sampleCurrentFrame(): {
    frameIndex: number;
    timeMs: number;
    durationMs: number;
    entities: OrvexReplayEntitySample[];
    avgDriftM: number;
    maxDriftM: number;
  } | null {
    if (!this.replay || this.replay.frames.length === 0) return null;
    const frames = this.replay.frames;
    let idx = 0;
    for (let i = 0; i < frames.length; i++) {
      if (frames[i].timeMs <= this.playheadMs) idx = i;
      else break;
    }
    const f = frames[idx];
    const next = frames[Math.min(frames.length - 1, idx + 1)];
    const span = Math.max(1, next.timeMs - f.timeMs);
    const alpha = idx < frames.length - 1 ? Math.max(0, Math.min(1, (this.playheadMs - f.timeMs) / span)) : 0;

    let sumDrift = 0;
    let maxDrift = 0;
    const interpolated: OrvexReplayEntitySample[] = f.entities.map((ent) => {
      const nextEnt = next.entities.find((n) => n.netId === ent.netId) ?? ent;
      const predPos: Vec3 = [
        lerpNum(ent.predictedPos[0], nextEnt.predictedPos[0], alpha),
        lerpNum(ent.predictedPos[1], nextEnt.predictedPos[1], alpha),
        lerpNum(ent.predictedPos[2], nextEnt.predictedPos[2], alpha),
      ];
      const srvPos: Vec3 = [
        lerpNum(ent.serverPos[0], nextEnt.serverPos[0], alpha),
        lerpNum(ent.serverPos[1], nextEnt.serverPos[1], alpha),
        lerpNum(ent.serverPos[2], nextEnt.serverPos[2], alpha),
      ];
      const drift = Math.hypot(predPos[0] - srvPos[0], predPos[1] - srvPos[1], predPos[2] - srvPos[2]);
      sumDrift += drift;
      if (drift > maxDrift) maxDrift = drift;
      return {
        netId: ent.netId,
        entityName: ent.entityName,
        predictedPos: predPos,
        serverPos: srvPos,
        reconcileError: Number(drift.toFixed(4)),
      };
    });

    return {
      frameIndex: idx,
      timeMs: Math.round(this.playheadMs),
      durationMs: this.replay.durationMs,
      entities: interpolated,
      avgDriftM: interpolated.length > 0 ? Number((sumDrift / interpolated.length).toFixed(4)) : 0,
      maxDriftM: Number(maxDrift.toFixed(4)),
    };
  }
}
