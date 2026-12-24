import * as THREE from 'three';
import {
  Fn,
  If,
  Loop,
  clamp,
  dot,
  float,
  instancedArray,
  instanceIndex,
  length,
  max,
  min,
  normalize,
  pow,
  sin,
  cos,
  sqrt,
  uint,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import type { ComputeNode, WebGPURenderer } from 'three/webgpu';
import { PointsNodeMaterial } from 'three/webgpu';
import { SphFluidSolver, type SphParticle } from '../../engine/physics/fluidSolver';
import {
  ClusterCullOutput,
  cullLightsClustered,
  FrustumCameraParams,
  LIGHT_CLUSTER_X,
  LIGHT_CLUSTER_Y,
  LIGHT_CLUSTER_Z,
} from '../../engine/graphics/lightCulling';
import type { EntityData, ShadowSettings } from '../../engine/core/types';

function makeVec4Storage(data: Float32Array) {
  return instancedArray(data, 'vec4');
}
function makeVec2Storage(data: Float32Array) {
  return instancedArray(data, 'vec2');
}

export interface GpuSphFluidComputeHandle {
  maxParticles: number;
  points: THREE.Points;
  positionsBuffer: ReturnType<typeof makeVec4Storage>;
  velocitiesBuffer: ReturnType<typeof makeVec4Storage>;
  densitiesBuffer: ReturnType<typeof makeVec2Storage>;
  stepGpu: (
    renderer: WebGPURenderer | null,
    entities: EntityData[],
    dt: number,
  ) => { usedGpuCompute: boolean; activeCount: number };
  readSyncParticles: () => SphParticle[];
  clear: () => void;
  dispose: () => void;
}

export function createGpuSphFluidCompute(maxParticles = 300): GpuSphFluidComputeHandle {
  const cpuFallback = new SphFluidSolver();
  const initialPositions = new Float32Array(maxParticles * 4);
  const initialVelocities = new Float32Array(maxParticles * 4);
  const initialDensities = new Float32Array(maxParticles * 2);

  for (let i = 0; i < maxParticles; i++) {
    initialPositions[i * 4 + 3] = -1; // inactive marker in .w
  }

  const positionsBuffer = makeVec4Storage(initialPositions);
  const velocitiesBuffer = makeVec4Storage(initialVelocities);
  const densitiesBuffer = makeVec2Storage(initialDensities);

  const uDt = uniform(0.016);
  const uActiveCount = uniform(0, 'uint');
  const uSmoothingRadius = uniform(0.65);
  const uRestDensity = uniform(1.0);
  const uStiffness = uniform(8.0);
  const uViscosity = uniform(0.18);
  const uFloorY = uniform(0.08);
  const uGravity = uniform(-9.81);
  const uFluidColor = uniform(new THREE.Color(0.22, 0.68, 0.98));

  const computeDensityPressure: ComputeNode = Fn(() => {
    const idx = instanceIndex;
    If(idx.lessThan(uActiveCount), () => {
      const posW = positionsBuffer.element(idx);
      const pos = posW.xyz;
      const density = float(0).toVar();
      const h = uSmoothingRadius;
      const h2 = h.mul(h);

      Loop(uActiveCount, ({ i }) => {
        const otherPosW = positionsBuffer.element(i);
        If(otherPosW.w.greaterThan(0), () => {
          const diff = pos.sub(otherPosW.xyz);
          const r2 = dot(diff, diff);
          If(r2.lessThan(h2), () => {
            const diffSq = h2.sub(r2);
            const kernel = pow(diffSq.div(max(h2, float(0.0001))), 3.0);
            density.addAssign(kernel);
          });
        });
      });

      const finalDensity = max(density, float(0.1));
      const pressure = max(float(0), finalDensity.sub(uRestDensity)).mul(uStiffness);
      densitiesBuffer.element(idx).assign(vec3(finalDensity, pressure, 0).xy);
    });
  })().compute(maxParticles);

  const computeIntegrateForces: ComputeNode = Fn(() => {
    const idx = instanceIndex;
    If(idx.lessThan(uActiveCount), () => {
      const posW = positionsBuffer.element(idx);
      If(posW.w.greaterThan(0), () => {
        const pos = posW.xyz.toVar();
        const velW = velocitiesBuffer.element(idx);
        const vel = velW.xyz.toVar();
        const selfDens = densitiesBuffer.element(idx);
        const h = uSmoothingRadius;

        const force = vec3(0, uGravity, 0).toVar();

        Loop(uActiveCount, ({ i }) => {
          If(i.notEqual(idx), () => {
            const otherPosW = positionsBuffer.element(i);
            If(otherPosW.w.greaterThan(0), () => {
              const diff = pos.sub(otherPosW.xyz);
              const dist = length(diff);
              If(dist.greaterThan(0.0001).and(dist.lessThan(h)), () => {
                const dir = diff.div(dist);
                const w = float(1.0).sub(dist.div(h));
                const otherDens = densitiesBuffer.element(i);
                const pTerm = selfDens.y.add(otherDens.y).mul(0.5);
                force.addAssign(dir.mul(pTerm.mul(w).mul(0.25)));

                const otherVel = velocitiesBuffer.element(i).xyz;
                force.addAssign(otherVel.sub(vel).mul(uViscosity.mul(w)));
              });
            });
          });
        });

        vel.addAssign(force.mul(uDt));
        vel.mulAssign(float(0.992));
        pos.addAssign(vel.mul(uDt));

        If(pos.y.lessThan(uFloorY), () => {
          pos.y.assign(uFloorY);
          If(vel.y.lessThan(0), () => {
            vel.y.mulAssign(float(-0.32));
            vel.x.mulAssign(float(0.92));
            vel.z.mulAssign(float(0.92));
          });
        });

        positionsBuffer.element(idx).assign(vec4(pos, posW.w));
        velocitiesBuffer.element(idx).assign(vec4(vel, velW.w));
      });
    });
  })().compute(maxParticles);

  const fluidGeom = new THREE.BufferGeometry();
  fluidGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxParticles * 3), 3));
  const fluidMat = new PointsNodeMaterial({
    size: 0.24,
    transparent: true,
    depthWrite: false,
  });
  fluidMat.positionNode = positionsBuffer.element(instanceIndex).xyz;
  fluidMat.opacityNode = clamp(positionsBuffer.element(instanceIndex).w, 0.0, 0.92);
  fluidMat.colorNode = uFluidColor;
  const points = new THREE.Points(fluidGeom, fluidMat);
  points.frustumCulled = false;
  points.visible = false;

  let gpuCursor = 0;
  let gpuActiveCount = 0;
  let emitAcc = 0;

  return {
    maxParticles,
    points,
    positionsBuffer,
    velocitiesBuffer,
    densitiesBuffer,
    stepGpu: (renderer, entities, dt) => {
      const clampedDt = Math.min(0.033, Math.max(0.001, dt));
      const emitters = entities.filter((e) => e.active && e.fluidEmitter?.enabled);
      if (emitters.length === 0) {
        points.visible = false;
        gpuActiveCount = 0;
        uActiveCount.value = 0;
        return { usedGpuCompute: false, activeCount: 0 };
      }

      const firstFluid = emitters[0].fluidEmitter!;
      uSmoothingRadius.value = Math.max(0.25, (firstFluid.particleRadius ?? 0.14) * 4.5);
      uRestDensity.value = Math.max(0.2, firstFluid.restDensity ?? 1.0);
      uStiffness.value = Math.max(0.5, (firstFluid.surfaceTension ?? 0.35) * 20.0);
      uViscosity.value = Math.max(0.01, firstFluid.viscosity ?? 0.18);
      uGravity.value = (firstFluid.gravityScale ?? 1.0) * -9.81;
      if (firstFluid.fluidColor) {
        uFluidColor.value.setRGB(
          firstFluid.fluidColor[0],
          firstFluid.fluidColor[1],
          firstFluid.fluidColor[2],
        );
      }
      uDt.value = clampedDt;

      const canGpuCompute =
        Boolean(renderer) &&
        typeof (renderer as unknown as { compute?: (c: ComputeNode) => void }).compute === 'function';

      if (canGpuCompute && renderer) {
        // Emit only new particle slots directly into GPU storage buffers without overwriting GPU-integrated state
        let uploadedNewSlots = false;
        const rate = Math.max(4, firstFluid.emissionRate ?? 28);
        emitAcc += rate * clampedDt;
        const toSpawn = Math.min(12, Math.floor(emitAcc));
        if (toSpawn > 0) emitAcc -= toSpawn;

        const budget = Math.min(maxParticles, Math.max(16, firstFluid.maxParticles ?? maxParticles));
        for (let s = 0; s < toSpawn; s++) {
          const em = emitters[(gpuCursor + s) % emitters.length];
          const slot = gpuCursor % budget;
          gpuCursor++;
          const jitterA = (gpuCursor * 0.61803398875) % 1;
          const jitterB = (gpuCursor * 0.38196601125) % 1;
          const angle = jitterA * Math.PI * 2;
          const rad = jitterB * 0.28;
          initialPositions[slot * 4] = em.transform.position[0] + Math.cos(angle) * rad;
          initialPositions[slot * 4 + 1] = em.transform.position[1];
          initialPositions[slot * 4 + 2] = em.transform.position[2] + Math.sin(angle) * rad;
          initialPositions[slot * 4 + 3] = 1;
          initialVelocities[slot * 4] = Math.cos(angle) * 0.45;
          initialVelocities[slot * 4 + 1] = -0.35;
          initialVelocities[slot * 4 + 2] = Math.sin(angle) * 0.45;
          initialVelocities[slot * 4 + 3] = 1;
          gpuActiveCount = Math.min(budget, Math.max(gpuActiveCount, slot + 1));
          uploadedNewSlots = true;
        }

        uActiveCount.value = gpuActiveCount;
        points.visible = gpuActiveCount > 0;
        if (gpuActiveCount > 0) {
          try {
            if (uploadedNewSlots) {
              (positionsBuffer.value as THREE.BufferAttribute).needsUpdate = true;
              (velocitiesBuffer.value as THREE.BufferAttribute).needsUpdate = true;
            }
            renderer.compute(computeDensityPressure);
            renderer.compute(computeIntegrateForces);
            return { usedGpuCompute: true, activeCount: gpuActiveCount };
          } catch {
            // Fall through to CPU solver only if WebGPU compute fails
          }
        } else {
          return { usedGpuCompute: true, activeCount: 0 };
        }
      }

      points.visible = false;
      cpuFallback.step(entities, clampedDt);
      return { usedGpuCompute: false, activeCount: cpuFallback.particles.length };
    },
    readSyncParticles: () => cpuFallback.particles,
    clear: () => {
      cpuFallback.clear();
      gpuCursor = 0;
      gpuActiveCount = 0;
      emitAcc = 0;
      points.visible = false;
      initialPositions.fill(0);
      initialVelocities.fill(0);
      for (let i = 0; i < maxParticles; i++) {
        initialPositions[i * 4 + 3] = -1;
      }
      (positionsBuffer.value as THREE.BufferAttribute).needsUpdate = true;
      (velocitiesBuffer.value as THREE.BufferAttribute).needsUpdate = true;
    },
    dispose: () => {
      computeDensityPressure.dispose();
      computeIntegrateForces.dispose();
      positionsBuffer.dispose();
      velocitiesBuffer.dispose();
      densitiesBuffer.dispose();
      fluidGeom.dispose();
      fluidMat.dispose();
    },
  };
}

export interface GpuClusteredLightCullingHandle {
  totalClusters: number;
  dispatchCulling: (
    renderer: WebGPURenderer | null,
    entities: EntityData[],
    camera: FrustumCameraParams,
    budget: number,
    shadowSettings: ShadowSettings,
  ) => ClusterCullOutput & { usedGpuCompute: boolean };
  dispose: () => void;
}

export function createGpuClusteredLightCullingCompute(maxLights = 128): GpuClusteredLightCullingHandle {
  const totalClusters = LIGHT_CLUSTER_X * LIGHT_CLUSTER_Y * LIGHT_CLUSTER_Z;
  const lightBoundsRaw = new Float32Array(maxLights * 4);
  const clusterMaskRaw = new Uint32Array(totalClusters);

  const lightBoundsBuf = instancedArray(lightBoundsRaw, 'vec4');
  const clusterMaskBuf = instancedArray(clusterMaskRaw, 'uint');

  const uLightCount = uniform(0, 'uint');
  const uCamPos = uniform(new THREE.Vector3());
  const uCamForward = uniform(new THREE.Vector3(0, 0, -1));
  const uNearFar = uniform(new THREE.Vector2(0.1, 200));

  const computeClusterLightCull: ComputeNode = Fn(() => {
    const clusterIdx = instanceIndex;
    If(clusterIdx.lessThan(uint(totalClusters)), () => {
      const zSlice = clusterIdx.div(uint(LIGHT_CLUSTER_X * LIGHT_CLUSTER_Y));
      const rem = clusterIdx.mod(uint(LIGHT_CLUSTER_X * LIGHT_CLUSTER_Y));
      const yTile = rem.div(uint(LIGHT_CLUSTER_X));
      const xTile = rem.mod(uint(LIGHT_CLUSTER_X));

      const sliceRatio = float(zSlice).add(0.5).div(float(LIGHT_CLUSTER_Z));
      const sliceDepth = uNearFar.x.mul(pow(uNearFar.y.div(max(uNearFar.x, float(0.05))), sliceRatio));
      const tileNdcX = float(xTile).add(0.5).div(float(LIGHT_CLUSTER_X)).mul(2.0).sub(1.0);
      const tileNdcY = float(yTile).add(0.5).div(float(LIGHT_CLUSTER_Y)).mul(2.0).sub(1.0);
      const clusterCenter = uCamPos
        .add(uCamForward.mul(sliceDepth))
        .add(vec3(tileNdcX.mul(sliceDepth.mul(0.45)), tileNdcY.mul(sliceDepth.mul(0.35)), 0));

      const bitMask = uint(0).toVar();
      const cap = min(uLightCount.toFloat(), float(31)).toUint();
      Loop(cap, ({ i }) => {
        const lBound = lightBoundsBuf.element(i);
        const dist = length(lBound.xyz.sub(clusterCenter));
        If(dist.lessThan(lBound.w.add(sliceDepth.mul(0.28))), () => {
          bitMask.bitOrAssign(uint(1).shiftLeft(uint(i)));
        });
      });
      clusterMaskBuf.element(clusterIdx).assign(bitMask);
    });
  })().compute(totalClusters);

  return {
    totalClusters,
    dispatchCulling: (renderer, entities, camera, budget, shadowSettings) => {
      const cpuResult = cullLightsClustered(entities, camera, budget, shadowSettings);
      const lightCount = Math.min(maxLights, cpuResult.activeLights.length);
      uLightCount.value = lightCount;
      uCamPos.value.set(camera.position[0], camera.position[1], camera.position[2]);
      uCamForward.value.set(camera.forward[0], camera.forward[1], camera.forward[2]).normalize();
      uNearFar.value.set(Math.max(0.05, camera.nearClip), Math.max(10, camera.farClip));

      for (let i = 0; i < lightCount; i++) {
        const l = cpuResult.activeLights[i];
        lightBoundsRaw[i * 4] = l.position[0];
        lightBoundsRaw[i * 4 + 1] = l.position[1];
        lightBoundsRaw[i * 4 + 2] = l.position[2];
        lightBoundsRaw[i * 4 + 3] = Math.max(0.5, l.range);
      }

      let usedGpuCompute = false;
      if (renderer && lightCount > 0 && typeof (renderer as unknown as { compute?: (c: ComputeNode) => void }).compute === 'function') {
        try {
          (lightBoundsBuf.value as THREE.BufferAttribute).needsUpdate = true;
          renderer.compute(computeClusterLightCull);
          usedGpuCompute = true;
        } catch {
          usedGpuCompute = false;
        }
      }

      return { ...cpuResult, usedGpuCompute };
    },
    dispose: () => {
      computeClusterLightCull.dispose();
      lightBoundsBuf.dispose();
      clusterMaskBuf.dispose();
    },
  };
}

export interface GpuParticleComputeHandle {
  maxParticles: number;
  points: THREE.Points;
  stepGpu: (
    renderer: WebGPURenderer | null,
    origin: [number, number, number],
    dt: number,
    gravity: number,
    turbulence: number,
  ) => boolean;
  dispose: () => void;
}

export function createGpuParticleCompute(maxParticles = 1024): GpuParticleComputeHandle {
  const posRaw = new Float32Array(maxParticles * 4);
  const velRaw = new Float32Array(maxParticles * 4);

  for (let i = 0; i < maxParticles; i++) {
    const angle = (i / maxParticles) * Math.PI * 2;
    posRaw[i * 4] = Math.cos(angle) * 0.4;
    posRaw[i * 4 + 1] = (i % 20) * 0.08;
    posRaw[i * 4 + 2] = Math.sin(angle) * 0.4;
    posRaw[i * 4 + 3] = (i % 100) / 100; // normalized age
    velRaw[i * 4] = Math.cos(angle) * 0.35;
    velRaw[i * 4 + 1] = 1.4 + (i % 7) * 0.2;
    velRaw[i * 4 + 2] = Math.sin(angle) * 0.35;
    velRaw[i * 4 + 3] = 2.0 + (i % 5) * 0.3; // maxLife
  }

  const posBuf = instancedArray(posRaw, 'vec4');
  const velBuf = instancedArray(velRaw, 'vec4');

  const uDt = uniform(0.016);
  const uGravity = uniform(-2.5);
  const uTurbulence = uniform(0.65);
  const uOrigin = uniform(new THREE.Vector3(0, 0.5, 0));
  const uTime = uniform(0.0);

  const computeParticles: ComputeNode = Fn(() => {
    const idx = instanceIndex;
    const pData = posBuf.element(idx);
    const vData = velBuf.element(idx);

    const pos = pData.xyz.toVar();
    const age = pData.w.toVar();
    const vel = vData.xyz.toVar();
    const maxLife = max(vData.w, float(0.25));

    const phase = float(idx).mul(0.37).add(uTime);
    const curlX = sin(pos.y.mul(2.1).add(phase)).mul(uTurbulence);
    const curlZ = cos(pos.x.mul(2.1).sub(phase)).mul(uTurbulence);

    vel.x.addAssign(curlX.mul(uDt));
    vel.y.addAssign(uGravity.mul(uDt));
    vel.z.addAssign(curlZ.mul(uDt));

    pos.addAssign(vel.mul(uDt));
    age.addAssign(uDt.div(maxLife));

    If(age.greaterThanEqual(1.0), () => {
      age.assign(0.0);
      const a = float(idx).mul(0.6180339);
      pos.assign(uOrigin.add(vec3(cos(a).mul(0.25), 0.05, sin(a).mul(0.25))));
      vel.assign(vec3(cos(a).mul(0.4), 1.8, sin(a).mul(0.4)));
    });

    posBuf.element(idx).assign(vec4(pos, age));
    velBuf.element(idx).assign(vec4(vel, maxLife));
  })().compute(maxParticles);

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxParticles * 3), 3));
  const mat = new PointsNodeMaterial({
    size: 0.12,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  mat.positionNode = posBuf.element(instanceIndex).xyz;
  mat.opacityNode = clamp(float(1.0).sub(posBuf.element(instanceIndex).w), 0.0, 1.0);
  mat.colorNode = vec3(0.35, 0.72, 1.0);

  const points = new THREE.Points(geom, mat);
  points.frustumCulled = false;
  points.visible = false;

  return {
    maxParticles,
    points,
    stepGpu: (renderer, origin, dt, gravity, turbulence) => {
      uOrigin.value.set(origin[0], origin[1], origin[2]);
      uDt.value = Math.min(0.05, Math.max(0.001, dt));
      uGravity.value = gravity;
      uTurbulence.value = turbulence;
      uTime.value += dt;

      if (renderer && typeof (renderer as unknown as { compute?: (c: ComputeNode) => void }).compute === 'function') {
        try {
          renderer.compute(computeParticles);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    },
    dispose: () => {
      computeParticles.dispose();
      posBuf.dispose();
      velBuf.dispose();
      geom.dispose();
      mat.dispose();
    },
  };
}
