import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ClientPredictionController,
  ReplicatedEntityFrame,
  SnapshotInterpolationBuffer,
  SyncVarStore,
  computeInterestSet,
  decodeSnapshotBinaryDelta,
  encodeSnapshotBinaryDelta,
  validateRpcDispatch,
} from '../../network/netcode';
import { AuthoritativeNetcodeRoom } from '../../network/netcodeServer';
import { createDefaultComponent, createDefaultScene, createEntityInScene } from '../../scene/sceneOps';

test('Phase 6.1: Bit-packed binary delta compression reduces payload and round-trips cleanly', () => {
  const baseline = new Map<number, ReplicatedEntityFrame>([
    [1001, { netId: 1001, pos: [1.0, 0.0, 2.0], rot: [0, 45, 0], vel: [0, 0, 0], syncVars: { hp: 100, alive: true }, lastAckedInputSeq: 1 }],
    [1002, { netId: 1002, pos: [8.0, 0.0, -4.0], rot: [0, 0, 0], vel: [0, 0, 0], syncVars: { hp: 50 }, lastAckedInputSeq: 0 }],
  ]);

  // Only netId 1001 moved slightly on X and updated hp SyncVar; 1002 is completely unchanged
  const nextFrames: ReplicatedEntityFrame[] = [
    { netId: 1001, pos: [1.45, 0.0, 2.0], rot: [0, 45, 0], vel: [0, 0, 0], syncVars: { hp: 85, alive: true }, lastAckedInputSeq: 2 },
    { netId: 1002, pos: [8.0, 0.0, -4.0], rot: [0, 0, 0], vel: [0, 0, 0], syncVars: { hp: 50 }, lastAckedInputSeq: 0 },
  ];

  const encoded = encodeSnapshotBinaryDelta(nextFrames, baseline, 24, 23, 2400);
  assert.equal(encoded.dirtyEntityCount, 1);
  assert.ok(encoded.deltaBytes < encoded.rawJsonBytes * 0.5, `Expected <50% JSON size, got ${encoded.deltaBytes} vs ${encoded.rawJsonBytes}`);

  const decoded = decodeSnapshotBinaryDelta(encoded.bytes, baseline);
  assert.equal(decoded.tick, 24);
  assert.equal(decoded.frames.length, 2);
  const f1001 = decoded.frames.find((f) => f.netId === 1001)!;
  const f1002 = decoded.frames.find((f) => f.netId === 1002)!;
  assert.ok(Math.abs(f1001.pos[0] - 1.45) < 0.005);
  assert.equal(f1001.syncVars?.hp, 85);
  assert.equal(f1001.syncVars?.alive, true);
  assert.equal(f1001.lastAckedInputSeq, 2);
  assert.deepEqual(f1002.pos, [8.0, 0.0, -4.0]);
});

test('Phase 6.2: SnapshotInterpolationBuffer interpolates entity poses smoothly with 100ms delay', () => {
  const buf = new SnapshotInterpolationBuffer(100);
  buf.pushSnapshot(1, 1000, [{ netId: 10, pos: [0, 0, 0], rot: [0, 350, 0], vel: [10, 0, 0] }]);
  buf.pushSnapshot(2, 1100, [{ netId: 10, pos: [10, 0, 0], rot: [0, 10, 0], vel: [10, 0, 0] }]);

  // At currentServerTimeMs = 1150ms -> renderTimeMs = 1050ms -> alpha = 0.5
  const pose = buf.sampleEntity(10, 1150);
  assert.ok(pose);
  assert.equal(pose.extrapolated, false);
  assert.ok(Math.abs(pose.alpha - 0.5) < 1e-4);
  assert.ok(Math.abs(pose.pos[0] - 5.0) < 0.01);
  // Shortest-angle wrap between 350 and 10 deg passes through 0/360
  const wrappedYaw = ((pose.rot[1] % 360) + 360) % 360;
  assert.ok(wrappedYaw < 1 || wrappedYaw > 359, `Expected ~0deg yaw wrap, got ${pose.rot[1]}`);
});

test('Phase 6.3: ClientPredictionController reconciles misprediction and replays unacked inputs', () => {
  const pred = new ClientPredictionController([0, 0, 0]);
  const c1 = pred.pushAndPredict({ dt: 0.05, moveX: 1, moveZ: 0 });
  const c2 = pred.pushAndPredict({ dt: 0.05, moveX: 1, moveZ: 0 });
  const c3 = pred.pushAndPredict({ dt: 0.05, moveX: 1, moveZ: 0 });
  assert.equal(c1.command.seq, 1);
  assert.equal(c3.command.seq, 3);
  assert.equal(pred.getPendingCount(), 3);

  // Server nudges player at seq=1 (authoritative knockback/wall slide to x=2.0)
  const rec = pred.reconcile(1, { pos: [2.0, 0, 0], vel: [6, 0, 0], grounded: true });
  assert.equal(rec.reconciled, true);
  assert.equal(rec.replayedInputs, 2); // replayed seq 2 & seq 3
  assert.equal(pred.getPendingCount(), 2);
  // 2.0 + 2 * (6.0 * 0.05) = 2.6
  assert.ok(Math.abs(rec.state.pos[0] - 2.6) < 0.01, `Expected 2.6, got ${rec.state.pos[0]}`);
});

test('Phase 6.4: SyncVarStore dirty-tracking, OnChanged hooks, and RPC ownership validation', () => {
  const store = new SyncVarStore();
  const events: string[] = [];
  store.onChanged('ammo', (k, prev, next) => events.push(`${k}:${prev}->${next}`));

  assert.equal(store.set('ammo', 30, true), true);
  assert.equal(store.set('ammo', 30, true), false); // no-op when unchanged
  assert.deepEqual(store.flushDirty(), { ammo: 30 });
  assert.equal(store.hasDirty(), false);
  assert.deepEqual(events, ['ammo:undefined->30']);

  const rep = {
    ...createDefaultComponent('netReplication').netReplication!,
    netId: 404,
    ownerPeerId: 'peer-alpha',
  };
  assert.equal(validateRpcDispatch('ServerRpc', 'CmdFire', '[1]', 'peer-alpha', rep).valid, true);
  assert.equal(validateRpcDispatch('ServerRpc', 'CmdFire', '[1]', 'peer-intruder', rep).valid, false);
  assert.equal(validateRpcDispatch('ClientRpc', 'RpcExplode', '[]', 'peer-alpha', rep).valid, false);
  assert.equal(validateRpcDispatch('ClientRpc', 'RpcExplode', '[]', 'server', rep).valid, true);
});

test('Phase 6.5: AuthoritativeNetcodeRoom processes inputs, interest management, and binary packets', () => {
  const room = new AuthoritativeNetcodeRoom('ranked-1');
  const p1 = room.addPeer('peer-1', 'Alice', [0, 0, 0]);
  const p2 = room.addPeer('peer-2', 'Bob', [120, 0, 0]); // outside p1 relevancyRadius (48m)

  room.registerWorldEntity({
    netId: 5001,
    pos: [5, 0, 0],
    relevancyRadius: 40,
    initialSyncVars: { capturePct: 25 },
  });

  room.queuePlayerInput('peer-1', { seq: 1, dt: 0.05, moveX: 0, moveZ: 1 });
  room.queuePlayerInput('peer-1', { seq: 2, dt: 0.05, moveX: 0, moveZ: 1 });

  const tick1 = room.stepTick(1000);
  assert.equal(tick1.tick, 1);
  assert.equal(p1.lastAckedInputSeq, 2);
  assert.ok(p1.motionState.pos[2] > 0.5);

  // Alice sees herself + nearby world entity 5001, Bob is culled by distance interest management
  assert.equal(tick1.relevantCountsByPeer.get('peer-1'), 2);
  assert.equal(tick1.culledCountsByPeer.get('peer-1'), 1);
  assert.equal(tick1.relevantCountsByPeer.get('peer-2'), 1); // Bob sees himself only

  const pktP1 = tick1.peerBinaryPackets.get('peer-1')!;
  const decodedP1 = decodeSnapshotBinaryDelta(pktP1, new Map());
  assert.equal(decodedP1.frames.length, 2);
  assert.equal(decodedP1.frames.find((f) => f.netId === p1.netId)?.lastAckedInputSeq, 2);
  assert.equal(p2.lastAckedInputSeq, 0);

  // Verify computeInterestSet helper
  const base = createDefaultScene();
  const near = createEntityInScene(base, { name: 'NearTarget', preset: 'NetEntity' });
  const far = createEntityInScene(near.scene, { name: 'FarTarget', preset: 'NetEntity' });
  const ents = far.scene.entities.map((e) => {
    if (e.id === near.createdId) {
      return { ...e, transform: { ...e.transform, position: [4, 0, 0] as [number, number, number] } };
    }
    if (e.id === far.createdId) {
      return { ...e, transform: { ...e.transform, position: [90, 0, 0] as [number, number, number] } };
    }
    return e;
  });
  const interest = computeInterestSet(ents, [0, 0, 0], 48000);
  assert.equal(interest.relevant.length, 1);
  assert.equal(interest.culled.length, 1);
});
