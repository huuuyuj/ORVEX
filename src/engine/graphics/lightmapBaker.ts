import * as THREE from 'three';
import { clampEnvironmentSettings, evaluateEnvironment } from './environment';
import {
  bakeLightmapBatchSync,
  LightmapBakeWorkerRequest,
  LightmapBakeWorkerResponse,
  LightmapColliderBox,
  LightmapTargetJob,
} from './lightmapWorker';
import type { SceneDocument } from '../core/types';

export interface LightmapBakeOptions {
  resolution?: number;
  samplesPerTexel?: number;
  lightmapIntensity?: number;
  staticOnly?: boolean;
}

export interface BakedEntityLightmap {
  entityId: string;
  width: number;
  height: number;
  dataUrl: string;
  texture: THREE.DataTexture;
}

export interface SceneLightmapBakeResult {
  bakedCount: number;
  durationMs: number;
  usedWorker: boolean;
  maps: Record<string, BakedEntityLightmap>;
  updatedScene: SceneDocument;
}

// Pure-TypeScript minimal uncompressed PNG encoder (works in Browser, Node, and Vitest)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function writeU32BE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  writeU32BE(chunk, 0, data.length);
  chunk[4] = type.charCodeAt(0);
  chunk[5] = type.charCodeAt(1);
  chunk[6] = type.charCodeAt(2);
  chunk[7] = type.charCodeAt(3);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  writeU32BE(chunk, 8 + data.length, crc);
  return chunk;
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function encodeRgbaToPngDataUrl(
  width: number,
  height: number,
  rgba: Uint8Array,
): string {
  const stride = width * 4;
  const rawScanlines = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOut = y * (stride + 1);
    rawScanlines[rowOut] = 0; // filter None
    rawScanlines.set(rgba.subarray(y * stride, (y + 1) * stride), rowOut + 1);
  }

  // Zlib stream using uncompressed stored deflate blocks (max 65535 bytes each)
  const blocks: Uint8Array[] = [];
  blocks.push(new Uint8Array([0x78, 0x01]));
  let offset = 0;
  while (offset < rawScanlines.length) {
    const remaining = rawScanlines.length - offset;
    const blockLen = Math.min(65535, remaining);
    const isFinal = offset + blockLen >= rawScanlines.length ? 1 : 0;
    const header = new Uint8Array(5);
    header[0] = isFinal;
    header[1] = blockLen & 0xff;
    header[2] = (blockLen >>> 8) & 0xff;
    const nlen = ~blockLen & 0xffff;
    header[3] = nlen & 0xff;
    header[4] = (nlen >>> 8) & 0xff;
    blocks.push(header);
    blocks.push(rawScanlines.subarray(offset, offset + blockLen));
    offset += blockLen;
  }
  const adler = new Uint8Array(4);
  writeU32BE(adler, 0, adler32(rawScanlines));
  blocks.push(adler);

  const idatLen = blocks.reduce((acc, b) => acc + b.length, 0);
  const idatPayload = new Uint8Array(idatLen);
  let pos = 0;
  for (const b of blocks) {
    idatPayload.set(b, pos);
    pos += b.length;
  }

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIhdr = makePngChunk('IHDR', ihdr);
  const cIdat = makePngChunk('IDAT', idatPayload);
  const cIend = makePngChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  let p = 0;
  png.set(sig, p); p += sig.length;
  png.set(cIhdr, p); p += cIhdr.length;
  png.set(cIdat, p); p += cIdat.length;
  png.set(cIend, p);

  return `data:image/png;base64,${uint8ToBase64(png)}`;
}

export function createLightmapDataTexture(
  width: number,
  height: number,
  rgba: Uint8Array,
): THREE.DataTexture {
  const tex = new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function decodePngDataUrlToTexture(dataUrl: string): THREE.Texture | null {
  if (!dataUrl || typeof document === 'undefined') return null;
  const img = new Image();
  const tex = new THREE.Texture(img);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  img.onload = () => {
    tex.needsUpdate = true;
  };
  img.src = dataUrl;
  return tex;
}

function runWorkerBake(req: LightmapBakeWorkerRequest): Promise<{
  response: LightmapBakeWorkerResponse;
  usedWorker: boolean;
}> {
  if (typeof Worker === 'undefined' || typeof window === 'undefined') {
    return Promise.resolve({
      response: bakeLightmapBatchSync(req),
      usedWorker: false,
    });
  }

  return new Promise((resolve) => {
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL('./lightmapWorker.ts', import.meta.url), {
        type: 'module',
      });
      const timer = window.setTimeout(() => {
        worker?.terminate();
        resolve({ response: bakeLightmapBatchSync(req), usedWorker: false });
      }, 8000);
      worker.onmessage = (ev: MessageEvent<LightmapBakeWorkerResponse>) => {
        window.clearTimeout(timer);
        worker?.terminate();
        resolve({ response: ev.data, usedWorker: true });
      };
      worker.onerror = () => {
        window.clearTimeout(timer);
        worker?.terminate();
        resolve({ response: bakeLightmapBatchSync(req), usedWorker: false });
      };
      worker.postMessage(req);
    } catch {
      worker?.terminate();
      resolve({ response: bakeLightmapBatchSync(req), usedWorker: false });
    }
  });
}

let nextBakeJobId = 1;

/**
 * Asynchronously bakes static scene lightmaps (direct directional sun shadow occlusion +
 * sky/ground hemisphere bounce + hemisphere AO) using a Web Worker when available.
 */
export async function bakeSceneLightmapsAsync(
  scene: SceneDocument,
  options: LightmapBakeOptions = {},
): Promise<SceneLightmapBakeResult> {
  const resolution = Math.max(8, Math.min(128, options.resolution ?? 32));
  const samplesPerTexel = Math.max(1, Math.min(8, options.samplesPerTexel ?? 4));
  const lightmapIntensity = options.lightmapIntensity ?? 1.05;
  const staticOnly = options.staticOnly !== false;

  const envSettings = clampEnvironmentSettings(scene.environment);
  const envState = evaluateEnvironment(envSettings);

  const occluders: LightmapColliderBox[] = [];
  const targets: LightmapTargetJob[] = [];

  for (const ent of scene.entities) {
    if (!ent.active || !ent.meshRenderer?.enabled) continue;
    if (ent.meshRenderer.meshType === 'WaterPlane') continue;

    const sx = Math.max(0.2, Math.abs(ent.transform.scale[0]));
    const sy = Math.max(0.1, Math.abs(ent.transform.scale[1]));
    const sz = Math.max(0.2, Math.abs(ent.transform.scale[2]));
    const hx = ent.meshRenderer.meshType === 'Terrain' || ent.meshRenderer.meshType === 'Plane' ? sx * 0.5 : sx * 0.5;
    const hy = ent.meshRenderer.meshType === 'Plane' ? 0.05 : sy * 0.5;
    const hz = ent.meshRenderer.meshType === 'Terrain' || ent.meshRenderer.meshType === 'Plane' ? sz * 0.5 : sz * 0.5;

    if (ent.meshRenderer.castShadows && ent.meshRenderer.meshType !== 'Plane' && ent.meshRenderer.meshType !== 'Terrain') {
      occluders.push({
        entityId: ent.id,
        min: [
          ent.transform.position[0] - hx,
          ent.transform.position[1] - hy,
          ent.transform.position[2] - hz,
        ],
        max: [
          ent.transform.position[0] + hx,
          ent.transform.position[1] + hy,
          ent.transform.position[2] + hz,
        ],
      });
    }

    const isStaticReceiver =
      !staticOnly ||
      !ent.rigidbody?.enabled ||
      ent.rigidbody.bodyType === 'Static' ||
      ent.meshRenderer.meshType === 'Plane' ||
      ent.meshRenderer.meshType === 'Terrain';

    if (ent.meshRenderer.receiveShadows && isStaticReceiver) {
      targets.push({
        entityId: ent.id,
        center: [...ent.transform.position],
        halfExtents: [hx, hy, hz],
        resolution,
      });
    }
  }

  const req: LightmapBakeWorkerRequest = {
    jobId: nextBakeJobId++,
    sunDir: [...envState.sunDirection],
    sunColor: [...envState.sunColor],
    skyColor: [...envState.skyZenithColor],
    groundColor: [...envState.groundBounceColor],
    ambientIntensity: envState.ambientIntensity,
    samplesPerTexel,
    targets,
    occluders,
  };

  const { response, usedWorker } = await runWorkerBake(req);
  const maps: Record<string, BakedEntityLightmap> = {};

  for (const entry of response.results) {
    const dataUrl = encodeRgbaToPngDataUrl(entry.width, entry.height, entry.rgba);
    const texture = createLightmapDataTexture(entry.width, entry.height, entry.rgba);
    maps[entry.entityId] = {
      entityId: entry.entityId,
      width: entry.width,
      height: entry.height,
      dataUrl,
      texture,
    };
  }

  const updatedScene: SceneDocument = {
    ...scene,
    entities: scene.entities.map((ent) => {
      const baked = maps[ent.id];
      if (!baked || !ent.meshRenderer) return ent;
      return {
        ...ent,
        meshRenderer: {
          ...ent.meshRenderer,
          lightmapDataUrl: baked.dataUrl,
          lightmapIntensity,
        },
      };
    }),
  };

  return {
    bakedCount: Object.keys(maps).length,
    durationMs: response.durationMs,
    usedWorker,
    maps,
    updatedScene,
  };
}
