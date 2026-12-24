import * as THREE from 'three';
import { SoftBodyState, stepSoftBodyVolume, stepVehicleSuspension } from '../../engine/systems/packs/advancedSystems';
import { SphFluidSolver } from '../../engine/physics/fluidSolver';
import { PhysicsWorld } from '../../engine/physics/physicsWorld';
import { FixedTimeAccumulator } from '../../engine/scene/sceneOps';
import {
  ActiveRagdollController,
  computeArchimedesBuoyancyForce,
  computeVehicleRpmAndSkid,
  spawnVoronoiFractureShards,
} from '../../engine/systems/packs/simulationUpgrade';
import { EntityData, SceneDocument, Vec3 } from '../../engine/core/types';
import { createGpuSphFluidCompute, GpuSphFluidComputeHandle } from '../../renderer/pipeline/gpuComputePipelines';
import type { WebGPURenderer } from 'three/webgpu';

const DEG_TO_RAD = Math.PI / 180;

export interface SoftBodyAndVehicleNodeView {
  mesh?: THREE.Object3D;
  softBodyGeo?: THREE.BufferGeometry;
  softBodyBasePositions?: Float32Array;
  vehicleWheelPivots?: THREE.Group[];
  vehicleWheelSpinners?: THREE.Mesh[];
}

export class PhysicsBridge {
  readonly physicsWorld = new PhysicsWorld();
  readonly fixedAccumulator = new FixedTimeAccumulator();
  readonly sphFluidSolver = new SphFluidSolver();
  readonly gpuFluidCompute: GpuSphFluidComputeHandle = createGpuSphFluidCompute(300);
  readonly softBodyStates = new Map<string, SoftBodyState>();
  readonly vehicleSpeeds = new Map<string, number>();
  readonly vehicleRpmMap = new Map<string, { rpm: number; shouldEmitSkid: boolean; slipIntensity: number }>();
  readonly ragdollController = new ActiveRagdollController();

  reset(): void {
    this.fixedAccumulator.reset();
    this.physicsWorld.reset();
    this.softBodyStates.clear();
    this.vehicleSpeeds.clear();
    this.vehicleRpmMap.clear();
    this.sphFluidSolver.clear();
    this.gpuFluidCompute.clear();
  }

  triggerFracture(sourceEntity: EntityData, impactPoint: Vec3, shardCount = 6): EntityData[] {
    return spawnVoronoiFractureShards(sourceEntity, impactPoint, shardCount);
  }

  stepSoftBodiesAndVehicles(
    sceneDoc: SceneDocument,
    scriptInput: { w: boolean; a: boolean; s: boolean; d: boolean; space: boolean },
    scaledDt: number,
    getNode: (id: string) => SoftBodyAndVehicleNodeView | undefined,
  ): void {
    const waterPlanes = sceneDoc.entities.filter(
      (e) => e.active && e.meshRenderer?.enabled && e.meshRenderer.meshType === 'WaterPlane',
    );

    for (const ent of sceneDoc.entities) {
      if (!ent.active) continue;

      if (ent.animator?.ragdoll?.enabled) {
        this.ragdollController.step(ent, scaledDt);
      }

      if (ent.rigidbody?.enabled && ent.rigidbody.useBuoyancy && waterPlanes.length > 0) {
        let bestWaterY = -1e6;
        for (const wp of waterPlanes) {
          const hw = Math.max(4, Math.abs(wp.transform.scale[0]) * 10);
          const hd = Math.max(4, Math.abs(wp.transform.scale[2]) * 10);
          if (
            Math.abs(ent.transform.position[0] - wp.transform.position[0]) <= hw &&
            Math.abs(ent.transform.position[2] - wp.transform.position[2]) <= hd
          ) {
            bestWaterY = Math.max(bestWaterY, wp.transform.position[1]);
          }
        }
        if (bestWaterY > -1e5) {
          const vel = ent.rigidbody.velocity ?? [0, 0, 0];
          const buoy = computeArchimedesBuoyancyForce({
            entityY: ent.transform.position[1],
            entityScaleY: Math.max(0.2, Math.abs(ent.transform.scale[1])),
            waterLevelY: bestWaterY,
            mass: ent.rigidbody.mass || 1,
            fluidDensityRatio: ent.rigidbody.buoyancyDensity ?? 1.65,
            verticalVelocity: vel[1],
          });
          if (buoy.submergedFraction > 0) {
            const nextVy = vel[1] + buoy.upwardAcceleration * scaledDt;
            ent.rigidbody.velocity = [vel[0] * 0.985, nextVy, vel[2] * 0.985];
          }
        }
      }

      if (ent.softBody?.enabled) {
        const prevSb = this.softBodyStates.get(ent.id) ?? {
          compressionY: 0,
          velocityY: 0,
          radialBulge: 1,
        };
        const sb = stepSoftBodyVolume(prevSb, ent.softBody, ent.transform.position[1], scaledDt);
        this.softBodyStates.set(ent.id, sb);
        const node = getNode(ent.id);
        if (node?.softBodyGeo && node.softBodyBasePositions) {
          const squashY = Math.max(0.45, 1 + sb.compressionY);
          const bulgeXZ = Math.max(0.75, sb.radialBulge);
          const posAttr = node.softBodyGeo.getAttribute('position') as THREE.BufferAttribute;
          const arr = posAttr.array as Float32Array;
          const base = node.softBodyBasePositions;
          for (let vi = 0; vi < arr.length; vi += 3) {
            const bx = base[vi];
            const by = base[vi + 1];
            const bz = base[vi + 2];
            const bottomT = Math.max(0, Math.min(1, 0.5 - by));
            const localBulge = 1.0 + (bulgeXZ - 1.0) * (0.45 + bottomT * 0.75);
            arr[vi] = bx * localBulge;
            arr[vi + 1] = -0.5 + (by + 0.5) * squashY;
            arr[vi + 2] = bz * localBulge;
          }
          posAttr.needsUpdate = true;
        } else if (node?.mesh) {
          const squashY = Math.max(0.55, 1 + sb.compressionY);
          const bulgeXZ = Math.max(0.7, sb.radialBulge);
          node.mesh.scale.set(bulgeXZ, squashY, bulgeXZ);
        }
      }

      if (ent.vehicle?.enabled) {
        const throttle = (scriptInput.w ? 1 : 0) - (scriptInput.s ? 1 : 0);
        const steer = (scriptInput.a ? 1 : 0) - (scriptInput.d ? 1 : 0);
        ent.vehicle.throttleInput = throttle;
        ent.vehicle.steerInput = steer;
        ent.vehicle.brakeActive = Boolean(scriptInput.space);

        let wheelCompressions: [number, number, number, number] =
          ent.vehicle.wheelCompressions ?? [0.4, 0.4, 0.4, 0.4];
        let speedMs = (ent.vehicle.currentSpeedKmh ?? 0) / 3.6;

        if (!ent.rigidbody?.enabled) {
          const prevSpeedMs = this.vehicleSpeeds.get(ent.id) ?? 0;
          const vStep = stepVehicleSuspension(
            ent.vehicle,
            throttle,
            steer,
            scriptInput.space,
            prevSpeedMs,
            scaledDt,
          );
          this.vehicleSpeeds.set(ent.id, vStep.nextSpeedMs);
          ent.vehicle.currentSpeedKmh = vStep.telemetry.speedKmh;
          wheelCompressions = vStep.telemetry.wheelCompressions;
          speedMs = vStep.nextSpeedMs;
          if (Math.abs(vStep.nextSpeedMs) > 0.01) {
            const nextYaw = ent.transform.rotation[1] + steer * ent.vehicle.maxSteerDeg * scaledDt * 0.85;
            const yawRad = nextYaw * DEG_TO_RAD;
            ent.transform.rotation = [ent.transform.rotation[0], nextYaw, ent.transform.rotation[2]];
            ent.transform.position = [
              ent.transform.position[0] - Math.sin(yawRad) * vStep.nextSpeedMs * scaledDt,
              ent.transform.position[1],
              ent.transform.position[2] - Math.cos(yawRad) * vStep.nextSpeedMs * scaledDt,
            ];
          }
        }

        this.vehicleRpmMap.set(
          ent.id,
          computeVehicleRpmAndSkid(speedMs, throttle, steer, Boolean(scriptInput.space)),
        );

        const vNode = getNode(ent.id);
        if (vNode?.vehicleWheelPivots && vNode.vehicleWheelSpinners) {
          const steerAngleRad = steer * ent.vehicle.maxSteerDeg * DEG_TO_RAD * 0.65;
          vNode.vehicleWheelPivots[0].rotation.y = steerAngleRad;
          vNode.vehicleWheelPivots[1].rotation.y = steerAngleRad;
          const wheelSpin = (speedMs / Math.max(0.15, ent.vehicle.wheelRadius || 0.24)) * scaledDt;
          for (let wi = 0; wi < vNode.vehicleWheelSpinners.length; wi++) {
            vNode.vehicleWheelSpinners[wi].rotation.x -= wheelSpin;
            const suspLift = 0.35 - (wheelCompressions[wi] ?? 0.4) * 0.14;
            vNode.vehicleWheelPivots[wi].position.y = -suspLift;
          }
        }
        if (vNode?.mesh) {
          vNode.mesh.rotation.x = THREE.MathUtils.lerp(vNode.mesh.rotation.x, -throttle * 0.045, 0.15);
          vNode.mesh.rotation.z = THREE.MathUtils.lerp(
            vNode.mesh.rotation.z,
            steer * Math.min(1, Math.abs(speedMs) / 8) * 0.06,
            0.15,
          );
        }
      }
    }
  }

  stepFluids(
    sceneDoc: SceneDocument,
    scaledDt: number,
    webgpuRenderer: WebGPURenderer | null,
  ) {
    if (webgpuRenderer) {
      const gpuRes = this.gpuFluidCompute.stepGpu(webgpuRenderer, sceneDoc.entities, scaledDt);
      if (gpuRes.usedGpuCompute) {
        return [];
      }
    }
    this.sphFluidSolver.step(sceneDoc.entities, scaledDt);
    return this.sphFluidSolver.particles;
  }

  dispose(): void {
    this.reset();
    this.gpuFluidCompute.dispose();
  }
}
