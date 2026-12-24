import {
  encodeSnapshotBinaryDelta,
  integratePlayerMotion,
  LagCompHitResult,
  NetworkReplayRecorder,
  OrvexReplayFile,
  PlayerInputCommand,
  PredictedMotionState,
  ReplicatedEntityFrame,
  RpcKind,
  SyncVarPrimitive,
  SyncVarStore,
  validateRpcDispatch,
} from './netcode';
import { Vec3 } from '../core/types';

export interface RoomMetadata {
  roomId: string;
  roomName: string;
  sceneName: string;
  maxPlayers: number;
  tickRateHz: number;
  isPublic: boolean;
  recordingReplay: boolean;
}

interface PoseHistorySnapshot {
  timestampMs: number;
  tick: number;
  entities: Array<{
    netId: number;
    ownerPeerId: string;
    pos: Vec3;
    radius: number;
  }>;
}

export interface ServerPeerSession {
  peerId: string;
  displayName: string;
  netId: number;
  observerPos: Vec3;
  relevancyRadius: number;
  lastAckedInputSeq: number;
  motionState: PredictedMotionState;
  rot: Vec3;
  pendingInputs: PlayerInputCommand[];
  baselineByNetId: Map<number, ReplicatedEntityFrame>;
  lastAckedTick: number;
  syncVars: SyncVarStore;
  lastRpcTimestampMs: number;
  rpcCountInWindow: number;
}

export interface RoomPeerSummary {
  peerId: string;
  displayName: string;
  netId: number;
  lastAckedInputSeq: number;
  pos: Vec3;
}

export interface RoomTickOutput {
  tick: number;
  serverTimeMs: number;
  peerBinaryPackets: Map<string, Uint8Array>;
  relevantCountsByPeer: Map<string, number>;
  culledCountsByPeer: Map<string, number>;
}

/**
 * Authoritative multiplayer room simulation.
 * Runs server-side inside server.ts (/ws/netcode) and directly in unit tests.
 */
export class AuthoritativeNetcodeRoom {
  public readonly roomId: string;
  public metadata: RoomMetadata;
  private tick = 0;
  private nextNetId = 1001;
  private rpcSeq = 1;
  private peers = new Map<string, ServerPeerSession>();
  private poseHistory: PoseHistorySnapshot[] = [];
  private readonly replayRecorder = new NetworkReplayRecorder(3600);
  private worldEntities = new Map<
    number,
    {
      netId: number;
      ownerPeerId: string;
      pos: Vec3;
      rot: Vec3;
      vel: Vec3;
      relevancyRadius: number;
      syncVars: SyncVarStore;
    }
  >();

  constructor(roomId: string, opts?: Partial<Omit<RoomMetadata, 'roomId'>>) {
    this.roomId = roomId;
    this.metadata = {
      roomId,
      roomName: (opts?.roomName || roomId).slice(0, 48),
      sceneName: (opts?.sceneName || 'MainScene.orvexscene').slice(0, 64),
      maxPlayers: Math.max(2, Math.min(64, Number(opts?.maxPlayers) || 16)),
      tickRateHz: Math.max(10, Math.min(60, Number(opts?.tickRateHz) || 20)),
      isPublic: opts?.isPublic ?? true,
      recordingReplay: Boolean(opts?.recordingReplay),
    };
    if (this.metadata.recordingReplay) {
      this.replayRecorder.start(this.roomId, this.metadata.sceneName);
    }
  }

  public addPeer(peerId: string, displayName?: string, spawnPos: Vec3 = [0, 0, 0]): ServerPeerSession {
    const existing = this.peers.get(peerId);
    if (existing) {
      if (displayName) existing.displayName = displayName.slice(0, 24);
      return existing;
    }
    const netId = this.nextNetId++;
    const idxOffset = this.peers.size * 2.2;
    const adjustedSpawn: Vec3 =
      spawnPos[0] === 0 && spawnPos[1] === 0 && spawnPos[2] === 0 && idxOffset > 0
        ? [Number(idxOffset.toFixed(2)), 0, 0]
        : [...spawnPos] as Vec3;
    const session: ServerPeerSession = {
      peerId,
      displayName: (displayName || `Player-${peerId.slice(-4)}`).slice(0, 24),
      netId,
      observerPos: [...adjustedSpawn] as Vec3,
      relevancyRadius: 48,
      lastAckedInputSeq: 0,
      motionState: {
        pos: [...adjustedSpawn] as Vec3,
        vel: [0, 0, 0],
        grounded: adjustedSpawn[1] <= 0.001,
      },
      rot: [0, 0, 0],
      pendingInputs: [],
      baselineByNetId: new Map(),
      lastAckedTick: 0,
      syncVars: new SyncVarStore(),
      lastRpcTimestampMs: 0,
      rpcCountInWindow: 0,
    };
    session.syncVars.set('health', 100, false);
    this.peers.set(peerId, session);
    return session;
  }

  public removePeer(peerId: string): void {
    this.peers.delete(peerId);
  }

  public getPeer(peerId: string): ServerPeerSession | undefined {
    return this.peers.get(peerId);
  }

  public getPeerCount(): number {
    return this.peers.size;
  }

  public getTick(): number {
    return this.tick;
  }

  public listPeers(): RoomPeerSummary[] {
    return Array.from(this.peers.values()).map((p) => ({
      peerId: p.peerId,
      displayName: p.displayName,
      netId: p.netId,
      lastAckedInputSeq: p.lastAckedInputSeq,
      pos: [...p.motionState.pos] as Vec3,
    }));
  }

  public setRecordingReplay(enabled: boolean): void {
    this.metadata.recordingReplay = enabled;
    if (enabled && !this.replayRecorder.isRecording()) {
      this.replayRecorder.start(this.roomId, this.metadata.sceneName);
    } else if (!enabled && this.replayRecorder.isRecording()) {
      this.replayRecorder.stop();
    }
  }

  public flushReplay(name?: string): OrvexReplayFile {
    const file = this.replayRecorder.stop(name);
    if (this.metadata.recordingReplay) {
      this.replayRecorder.start(this.roomId, this.metadata.sceneName);
    }
    return file;
  }

  public rewindAndRaycastHit(params: {
    shooterPeerId: string;
    timestampMs: number;
    origin: Vec3;
    dir: Vec3;
    maxDist?: number;
    nowMs?: number;
  }): LagCompHitResult {
    const now = params.nowMs ?? Date.now();
    const clampedTime = Math.max(now - 1500, Math.min(now, Number(params.timestampMs) || now));
    const rewindMs = Math.max(0, Math.round(now - clampedTime));
    const maxDist = Math.max(1, Math.min(300, Number(params.maxDist) || 80));

    const dLen = Math.hypot(params.dir[0], params.dir[1], params.dir[2]) || 1;
    const dx = params.dir[0] / dLen;
    const dy = params.dir[1] / dLen;
    const dz = params.dir[2] / dLen;

    // Interpolate pose history at clampedTime
    let prev: PoseHistorySnapshot | null = null;
    let next: PoseHistorySnapshot | null = null;
    for (const snap of this.poseHistory) {
      if (snap.timestampMs <= clampedTime) prev = snap;
      else {
        next = snap;
        break;
      }
    }

    const candidates: Array<{ netId: number; ownerPeerId: string; pos: Vec3; radius: number }> = [];
    if (prev && next) {
      const t = Math.max(0, Math.min(1, (clampedTime - prev.timestampMs) / Math.max(1, next.timestampMs - prev.timestampMs)));
      for (const pe of prev.entities) {
        const ne = next.entities.find((x) => x.netId === pe.netId) ?? pe;
        candidates.push({
          netId: pe.netId,
          ownerPeerId: pe.ownerPeerId,
          pos: [
            pe.pos[0] + (ne.pos[0] - pe.pos[0]) * t,
            pe.pos[1] + (ne.pos[1] - pe.pos[1]) * t,
            pe.pos[2] + (ne.pos[2] - pe.pos[2]) * t,
          ],
          radius: pe.radius,
        });
      }
    } else if (prev || next) {
      const src = prev ?? next!;
      for (const e of src.entities) candidates.push(e);
    } else {
      for (const p of this.peers.values()) {
        candidates.push({ netId: p.netId, ownerPeerId: p.peerId, pos: [...p.motionState.pos] as Vec3, radius: 0.9 });
      }
      for (const w of this.worldEntities.values()) {
        candidates.push({ netId: w.netId, ownerPeerId: w.ownerPeerId, pos: [...w.pos] as Vec3, radius: 0.9 });
      }
    }

    let bestDist = maxDist;
    let hitNetId: number | null = null;
    let hitPos: Vec3 | undefined;

    for (const target of candidates) {
      if (target.ownerPeerId === params.shooterPeerId) continue;
      // Capsule/sphere center slightly elevated above foot position
      const cx = target.pos[0];
      const cy = target.pos[1] + 0.9;
      const cz = target.pos[2];
      const ocx = params.origin[0] - cx;
      const ocy = params.origin[1] - cy;
      const ocz = params.origin[2] - cz;
      const b = ocx * dx + ocy * dy + ocz * dz;
      const c = ocx * ocx + ocy * ocy + ocz * ocz - target.radius * target.radius;
      const disc = b * b - c;
      if (disc < 0) continue;
      const tHit = -b - Math.sqrt(disc);
      if (tHit >= 0 && tHit < bestDist) {
        bestDist = tHit;
        hitNetId = target.netId;
        hitPos = [
          Number((params.origin[0] + dx * tHit).toFixed(3)),
          Number((params.origin[1] + dy * tHit).toFixed(3)),
          Number((params.origin[2] + dz * tHit).toFixed(3)),
        ];
      }
    }

    return {
      hit: hitNetId !== null,
      shooterPeerId: params.shooterPeerId,
      hitNetId,
      hitPos,
      rewoundDistance: hitNetId !== null ? Number(bestDist.toFixed(3)) : undefined,
      rewindMs,
      serverTimeMs: now,
    };
  }

  public registerWorldEntity(params: {
    netId: number;
    ownerPeerId?: string;
    pos: Vec3;
    rot?: Vec3;
    vel?: Vec3;
    relevancyRadius?: number;
    initialSyncVars?: Record<string, SyncVarPrimitive>;
  }): void {
    const store = new SyncVarStore();
    if (params.initialSyncVars) {
      for (const [k, v] of Object.entries(params.initialSyncVars)) {
        store.set(k, v, false);
      }
    }
    this.worldEntities.set(params.netId, {
      netId: params.netId,
      ownerPeerId: params.ownerPeerId ?? 'server',
      pos: [...params.pos] as Vec3,
      rot: [...(params.rot ?? [0, 0, 0])] as Vec3,
      vel: [...(params.vel ?? [0, 0, 0])] as Vec3,
      relevancyRadius: Math.max(2, params.relevancyRadius ?? 40),
      syncVars: store,
    });
  }

  public queuePlayerInput(peerId: string, cmd: PlayerInputCommand): boolean {
    const peer = this.peers.get(peerId);
    if (!peer) return false;
    if (!Number.isFinite(cmd.seq) || cmd.seq <= peer.lastAckedInputSeq) {
      return false;
    }
    const clampedCmd: PlayerInputCommand = {
      seq: Math.floor(cmd.seq),
      dt: Math.max(0.001, Math.min(0.1, Number(cmd.dt) || 0.016)),
      moveX: Math.max(-1, Math.min(1, Number(cmd.moveX) || 0)),
      moveZ: Math.max(-1, Math.min(1, Number(cmd.moveZ) || 0)),
      yawDeg: Number.isFinite(cmd.yawDeg) ? Number(cmd.yawDeg) : peer.rot[1],
      jump: Boolean(cmd.jump),
      sprint: Boolean(cmd.sprint),
    };
    peer.pendingInputs.push(clampedCmd);
    if (peer.pendingInputs.length > 64) {
      peer.pendingInputs.shift();
    }
    return true;
  }

  public setPeerObserverPosition(peerId: string, pos: Vec3): void {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    if (pos.every((n) => Number.isFinite(n))) {
      peer.observerPos = [...pos] as Vec3;
    }
  }

  public applySyncVar(
    senderPeerId: string,
    netId: number,
    delta: Record<string, SyncVarPrimitive>,
  ): { accepted: boolean; reason?: string; appliedDelta?: Record<string, SyncVarPrimitive> } {
    const peerOwner = Array.from(this.peers.values()).find((p) => p.netId === netId);
    const worldEnt = this.worldEntities.get(netId);
    const ownerPeerId = peerOwner?.peerId ?? worldEnt?.ownerPeerId ?? 'server';
    const store = peerOwner?.syncVars ?? worldEnt?.syncVars;

    if (!store) {
      return { accepted: false, reason: `Unknown netId #${netId}` };
    }
    if (senderPeerId !== 'server' && ownerPeerId !== senderPeerId) {
      return {
        accepted: false,
        reason: `SyncVar write rejected: '${senderPeerId}' does not own netId #${netId}`,
      };
    }

    const appliedDelta: Record<string, SyncVarPrimitive> = {};
    for (const [k, v] of Object.entries(delta)) {
      if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') {
        const cleanVal = typeof v === 'string' ? v.slice(0, 256) : v;
        if (store.set(k, cleanVal, true)) {
          appliedDelta[k] = cleanVal;
        }
      }
    }
    return { accepted: true, appliedDelta };
  }

  public validateAndRouteRpc(
    senderPeerId: string,
    kind: RpcKind,
    netId: number,
    methodName: string,
    args: unknown[],
    nowMs = Date.now(),
  ): {
    accepted: boolean;
    reason?: string;
    packet?: Record<string, unknown>;
  } {
    const sender = this.peers.get(senderPeerId);
    if (senderPeerId !== 'server' && sender) {
      if (nowMs - sender.lastRpcTimestampMs > 1000) {
        sender.lastRpcTimestampMs = nowMs;
        sender.rpcCountInWindow = 0;
      }
      sender.rpcCountInWindow++;
      if (sender.rpcCountInWindow > 60) {
        return { accepted: false, reason: 'RPC rate limit exceeded (max 60/s)' };
      }
    }

    const peerOwner = Array.from(this.peers.values()).find((p) => p.netId === netId);
    const worldEnt = this.worldEntities.get(netId);
    const ownerPeerId = peerOwner?.peerId ?? worldEnt?.ownerPeerId ?? 'server';
    const argsJson = JSON.stringify(args ?? []);

    const validation = validateRpcDispatch(
      kind,
      methodName,
      argsJson,
      senderPeerId,
      {
        enabled: true,
        netId,
        ownerPeerId,
        priority: 2,
        updateRateHz: 20,
        relevancyRadius: 40,
        interpolate: true,
        clientPredicted: true,
        syncTransform: true,
        syncPhysics: true,
      },
      true,
    );
    if (!validation.valid) {
      return { accepted: false, reason: validation.reason };
    }

    const seq = this.rpcSeq++;
    return {
      accepted: true,
      packet: {
        type: 'net:rpc',
        id: `srv-rpc-${seq}`,
        seq,
        roomId: this.roomId,
        kind: kind === 'ServerRpc' ? 'ClientRpc' : kind,
        netId,
        methodName,
        args: args ?? [],
        senderPeerId,
        sentAtMs: nowMs,
      },
    };
  }

  public stepTick(nowMs = Date.now()): RoomTickOutput {
    this.tick++;

    // 1. Authoritatively process queued player input commands
    for (const peer of this.peers.values()) {
      peer.pendingInputs.sort((a, b) => a.seq - b.seq);
      while (peer.pendingInputs.length > 0) {
        const cmd = peer.pendingInputs.shift()!;
        if (cmd.seq <= peer.lastAckedInputSeq) continue;
        peer.motionState = integratePlayerMotion(peer.motionState, cmd);
        if (typeof cmd.yawDeg === 'number') {
          peer.rot[1] = cmd.yawDeg;
        }
        peer.lastAckedInputSeq = cmd.seq;
      }
      peer.observerPos = [...peer.motionState.pos] as Vec3;
    }

    // 2. Build all authoritative entity frames in room
    const allFrames: Array<{
      frame: ReplicatedEntityFrame;
      relevancyRadius: number;
    }> = [];

    for (const peer of this.peers.values()) {
      allFrames.push({
        frame: {
          netId: peer.netId,
          pos: [...peer.motionState.pos] as Vec3,
          rot: [...peer.rot] as Vec3,
          vel: [...peer.motionState.vel] as Vec3,
          syncVars: peer.syncVars.getAll(),
          lastAckedInputSeq: peer.lastAckedInputSeq,
        },
        relevancyRadius: peer.relevancyRadius,
      });
    }

    for (const ent of this.worldEntities.values()) {
      allFrames.push({
        frame: {
          netId: ent.netId,
          pos: [...ent.pos] as Vec3,
          rot: [...ent.rot] as Vec3,
          vel: [...ent.vel] as Vec3,
          syncVars: ent.syncVars.getAll(),
          lastAckedInputSeq: 0,
        },
        relevancyRadius: ent.relevancyRadius,
      });
    }

    // 2.5 Record 1500ms lag-compensation pose history + optional server replay frame
    this.poseHistory.push({
      timestampMs: nowMs,
      tick: this.tick,
      entities: [
        ...Array.from(this.peers.values()).map((p) => ({
          netId: p.netId,
          ownerPeerId: p.peerId,
          pos: [...p.motionState.pos] as Vec3,
          radius: 0.95,
        })),
        ...Array.from(this.worldEntities.values()).map((w) => ({
          netId: w.netId,
          ownerPeerId: w.ownerPeerId,
          pos: [...w.pos] as Vec3,
          radius: 0.95,
        })),
      ],
    });
    const cutoffMs = nowMs - 1600;
    while (this.poseHistory.length > 0 && this.poseHistory[0].timestampMs < cutoffMs) {
      this.poseHistory.shift();
    }

    if (this.metadata.recordingReplay) {
      if (!this.replayRecorder.isRecording()) {
        this.replayRecorder.start(this.roomId, this.metadata.sceneName);
      }
      this.replayRecorder.captureFrame(
        allFrames.map((item) => ({
          entityId: `net-${item.frame.netId}`,
          entityName: `Net#${item.frame.netId}`,
          netId: item.frame.netId,
          ownerPeerId: 'server',
          predictedPos: [...item.frame.pos] as Vec3,
          serverPos: [...item.frame.pos] as Vec3,
          predictedRot: [...item.frame.rot] as Vec3,
          serverRot: [...item.frame.rot] as Vec3,
          reconcileError: 0,
          isRelevant: true,
          distanceToObserver: 0,
          effectiveHz: this.metadata.tickRateHz,
          bytesPerSec: 0,
          priorityScore: 1,
          lastSeqAcked: item.frame.lastAckedInputSeq ?? 0,
        })),
        [],
      );
    }

    // 3. Per-peer distance interest filtering + bit-packed binary delta encoding
    const peerBinaryPackets = new Map<string, Uint8Array>();
    const relevantCountsByPeer = new Map<string, number>();
    const culledCountsByPeer = new Map<string, number>();

    for (const observer of this.peers.values()) {
      const relevantFrames: ReplicatedEntityFrame[] = [];
      let culled = 0;

      for (const item of allFrames) {
        const p = item.frame.pos;
        const dist = Math.hypot(
          p[0] - observer.observerPos[0],
          p[1] - observer.observerPos[1],
          p[2] - observer.observerPos[2],
        );
        if (item.frame.netId === observer.netId || dist <= item.relevancyRadius) {
          relevantFrames.push(item.frame);
        } else {
          culled++;
        }
      }

      const encoded = encodeSnapshotBinaryDelta(
        relevantFrames,
        observer.baselineByNetId,
        this.tick,
        observer.lastAckedTick,
        nowMs,
      );

      observer.lastAckedTick = this.tick;
      for (const f of relevantFrames) {
        observer.baselineByNetId.set(f.netId, {
          ...f,
          pos: [...f.pos] as Vec3,
          rot: [...f.rot] as Vec3,
          vel: f.vel ? ([...f.vel] as Vec3) : [0, 0, 0],
          syncVars: f.syncVars ? { ...f.syncVars } : undefined,
        });
      }

      peerBinaryPackets.set(observer.peerId, encoded.bytes);
      relevantCountsByPeer.set(observer.peerId, relevantFrames.length);
      culledCountsByPeer.set(observer.peerId, culled);
    }

    return {
      tick: this.tick,
      serverTimeMs: nowMs,
      peerBinaryPackets,
      relevantCountsByPeer,
      culledCountsByPeer,
    };
  }
}

export class DedicatedNetcodeHub {
  private rooms = new Map<string, AuthoritativeNetcodeRoom>();

  constructor() {
    this.getOrCreateRoom('arena-1', {
      roomName: 'Default Arena',
      sceneName: 'MainScene.orvexscene',
      maxPlayers: 16,
      tickRateHz: 20,
      isPublic: true,
    });
  }

  public getOrCreateRoom(
    roomId: string,
    opts?: Partial<Omit<RoomMetadata, 'roomId'>>,
  ): AuthoritativeNetcodeRoom {
    const clean = roomId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'arena-1';
    let room = this.rooms.get(clean);
    if (!room) {
      room = new AuthoritativeNetcodeRoom(clean, opts);
      this.rooms.set(clean, room);
    } else if (opts) {
      room.metadata = {
        ...room.metadata,
        ...(opts.roomName ? { roomName: opts.roomName.slice(0, 48) } : {}),
        ...(opts.sceneName ? { sceneName: opts.sceneName.slice(0, 64) } : {}),
        ...(typeof opts.maxPlayers === 'number'
          ? { maxPlayers: Math.max(2, Math.min(64, opts.maxPlayers)) }
          : {}),
        ...(typeof opts.tickRateHz === 'number'
          ? { tickRateHz: Math.max(10, Math.min(60, opts.tickRateHz)) }
          : {}),
        ...(typeof opts.isPublic === 'boolean' ? { isPublic: opts.isPublic } : {}),
      };
      if (typeof opts.recordingReplay === 'boolean') {
        room.setRecordingReplay(opts.recordingReplay);
      }
    }
    return room;
  }

  public getRoom(roomId: string): AuthoritativeNetcodeRoom | undefined {
    return this.rooms.get(roomId);
  }

  public deleteRoom(roomId: string): boolean {
    if (roomId === 'arena-1') return false;
    return this.rooms.delete(roomId);
  }

  public listRooms(): Array<RoomMetadata & { peerCount: number; tick: number }> {
    return Array.from(this.rooms.values()).map((r) => ({
      ...r.metadata,
      peerCount: r.getPeerCount(),
      tick: r.getTick(),
    }));
  }

  public pruneEmptyRooms(): void {
    for (const [id, room] of this.rooms.entries()) {
      if (room.getPeerCount() === 0 && id !== 'arena-1' && !room.metadata.isPublic) {
        this.rooms.delete(id);
      }
    }
  }
}
