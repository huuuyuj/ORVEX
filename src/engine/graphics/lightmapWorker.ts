// Web Worker for asynchronous static-scene lightmap baking (direct sun AABB ray shadow + sky hemisphere bounce + AO)

export interface LightmapColliderBox {
  entityId: string;
  min: [number, number, number];
  max: [number, number, number];
}

export interface LightmapTargetJob {
  entityId: string;
  center: [number, number, number];
  halfExtents: [number, number, number];
  resolution: number;
}

export interface LightmapBakeWorkerRequest {
  jobId: number;
  sunDir: [number, number, number];
  sunColor: [number, number, number];
  skyColor: [number, number, number];
  groundColor: [number, number, number];
  ambientIntensity: number;
  samplesPerTexel: number;
  targets: LightmapTargetJob[];
  occluders: LightmapColliderBox[];
}

export interface LightmapBakeWorkerResultEntry {
  entityId: string;
  width: number;
  height: number;
  rgba: Uint8Array;
}

export interface LightmapBakeWorkerResponse {
  jobId: number;
  results: LightmapBakeWorkerResultEntry[];
  durationMs: number;
}

function rayIntersectsAabb(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  box: LightmapColliderBox,
  maxDist: number,
): boolean {
  let tmin = 0.02;
  let tmax = maxDist;

  const invX = Math.abs(dx) > 1e-6 ? 1 / dx : 1e6;
  let t1 = (box.min[0] - ox) * invX;
  let t2 = (box.max[0] - ox) * invX;
  if (t1 > t2) {
    const tmp = t1;
    t1 = t2;
    t2 = tmp;
  }
  tmin = Math.max(tmin, t1);
  tmax = Math.min(tmax, t2);
  if (tmin > tmax) return false;

  const invY = Math.abs(dy) > 1e-6 ? 1 / dy : 1e6;
  t1 = (box.min[1] - oy) * invY;
  t2 = (box.max[1] - oy) * invY;
  if (t1 > t2) {
    const tmp = t1;
    t1 = t2;
    t2 = tmp;
  }
  tmin = Math.max(tmin, t1);
  tmax = Math.min(tmax, t2);
  if (tmin > tmax) return false;

  const invZ = Math.abs(dz) > 1e-6 ? 1 / dz : 1e6;
  t1 = (box.min[2] - oz) * invZ;
  t2 = (box.max[2] - oz) * invZ;
  if (t1 > t2) {
    const tmp = t1;
    t1 = t2;
    t2 = tmp;
  }
  tmin = Math.max(tmin, t1);
  tmax = Math.min(tmax, t2);
  return tmin <= tmax;
}

function hash01(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function bakeLightmapBatchSync(
  req: LightmapBakeWorkerRequest,
): LightmapBakeWorkerResponse {
  const t0 = performance.now();
  const sLen = Math.hypot(req.sunDir[0], req.sunDir[1], req.sunDir[2]) || 1;
  const sx = req.sunDir[0] / sLen;
  const sy = req.sunDir[1] / sLen;
  const sz = req.sunDir[2] / sLen;

  const samples = Math.max(1, Math.min(16, req.samplesPerTexel));
  const results: LightmapBakeWorkerResultEntry[] = [];

  for (const target of req.targets) {
    const res = Math.max(8, Math.min(256, target.resolution));
    const rgba = new Uint8Array(res * res * 4);
    const hy = target.center[1] + target.halfExtents[1] + 0.04;

    for (let y = 0; y < res; y++) {
      const v = (y + 0.5) / res - 0.5;
      const wz = target.center[2] + v * target.halfExtents[2] * 2;
      for (let x = 0; x < res; x++) {
        const u = (x + 0.5) / res - 0.5;
        const wx = target.center[0] + u * target.halfExtents[0] * 2;

        // Direct sunlight shadow test with soft jitter
        let unoccludedSun = 0;
        let aoVisible = 0;
        for (let s = 0; s < samples; s++) {
          const jx = (hash01((y * res + x) * 17 + s * 3) - 0.5) * 0.08;
          const jz = (hash01((y * res + x) * 31 + s * 7) - 0.5) * 0.08;
          const dx = sx + jx;
          const dy = Math.max(0.05, sy);
          const dz = sz + jz;
          const dl = Math.hypot(dx, dy, dz) || 1;

          let sunBlocked = false;
          for (let oi = 0; oi < req.occluders.length; oi++) {
            const box = req.occluders[oi];
            if (box.entityId === target.entityId) continue;
            if (rayIntersectsAabb(wx, hy, wz, dx / dl, dy / dl, dz / dl, box, 64)) {
              sunBlocked = true;
              break;
            }
          }
          if (!sunBlocked) unoccludedSun += 1;

          // Hemisphere AO probe ray
          const phi = hash01((y * res + x) * 53 + s * 11) * Math.PI * 2;
          const cosTheta = 0.25 + hash01((y * res + x) * 71 + s * 13) * 0.72;
          const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta));
          const ax = Math.cos(phi) * sinTheta;
          const ay = cosTheta;
          const az = Math.sin(phi) * sinTheta;

          let aoBlocked = false;
          for (let oi = 0; oi < req.occluders.length; oi++) {
            const box = req.occluders[oi];
            if (box.entityId === target.entityId) continue;
            if (rayIntersectsAabb(wx, hy, wz, ax, ay, az, box, 4.5)) {
              aoBlocked = true;
              break;
            }
          }
          if (!aoBlocked) aoVisible += 1;
        }

        const sunVis = unoccludedSun / samples;
        const aoFactor = 0.28 + 0.72 * (aoVisible / samples);
        const ndotl = Math.max(0, sy);

        const r =
          (req.sunColor[0] * ndotl * sunVis * 0.85 +
            (req.skyColor[0] * 0.65 + req.groundColor[0] * 0.35) * req.ambientIntensity * 0.65) *
          aoFactor;
        const g =
          (req.sunColor[1] * ndotl * sunVis * 0.85 +
            (req.skyColor[1] * 0.65 + req.groundColor[1] * 0.35) * req.ambientIntensity * 0.65) *
          aoFactor;
        const b =
          (req.sunColor[2] * ndotl * sunVis * 0.85 +
            (req.skyColor[2] * 0.65 + req.groundColor[2] * 0.35) * req.ambientIntensity * 0.65) *
          aoFactor;

        const idx = (y * res + x) * 4;
        rgba[idx] = Math.max(0, Math.min(255, Math.round(Math.min(1, r) * 255)));
        rgba[idx + 1] = Math.max(0, Math.min(255, Math.round(Math.min(1, g) * 255)));
        rgba[idx + 2] = Math.max(0, Math.min(255, Math.round(Math.min(1, b) * 255)));
        rgba[idx + 3] = 255;
      }
    }

    results.push({
      entityId: target.entityId,
      width: res,
      height: res,
      rgba,
    });
  }

  return {
    jobId: req.jobId,
    results,
    durationMs: Math.max(0.1, performance.now() - t0),
  };
}

interface WorkerPostScope {
  postMessage: (message: LightmapBakeWorkerResponse, transfer?: Transferable[]) => void;
  onmessage: ((ev: MessageEvent<LightmapBakeWorkerRequest>) => void) | null;
}

if (typeof self !== 'undefined' && typeof (self as unknown as WorkerPostScope).postMessage === 'function') {
  const scope = self as unknown as WorkerPostScope;
  scope.onmessage = (ev: MessageEvent<LightmapBakeWorkerRequest>) => {
    const resp = bakeLightmapBatchSync(ev.data);
    const transfers = resp.results.map((r) => r.rgba.buffer);
    scope.postMessage(resp, transfers);
  };
}
