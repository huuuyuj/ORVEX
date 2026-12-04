import { SceneDocument, Vec3 } from './types';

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
}

/**
 * Spatial Replication Graph + Prediction/Reconciliation + RPC Pipeline Simulator.
 */
export class ReplicationGraphEngine {
  private seqCounter = 1;
  private rpcSeqCounter = 1;
  private rttMs = 42;
  private jitterMs = 8;
  private packetLossPct = 0;
  private bandwidthBudgetBytesPerSec = 48000;
  private totalPacketsSent = 0;
  private droppedPackets = 0;
  private reconciliations = 0;
  private rngState = 0x9e3779b9;

  private rpcQueue: RpcPacketRecord[] = [];
  private snapshots = new Map<string, NetEntitySnapshot>();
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
    this.totalPacketsSent = 0;
    this.droppedPackets = 0;
    this.reconciliations = 0;
    this.rpcQueue = [];
    this.snapshots.clear();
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

  /**
   * Advances spatial relevancy culling, bandwidth priority allocation,
   * client prediction + server reconciliation, and RPC delivery queue.
   */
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

    // Score relevancy & priority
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
        } else {
          culledCount++;
        }
      } else {
        culledCount++;
      }

      // Simulate RTT delayed authoritative server snapshot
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

      let prev = this.snapshots.get(ent.id);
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

      // Interpolation smoothing when RTT == 0 or remote peer entity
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
      },
      deliveredRpcs,
    };
  }
}
