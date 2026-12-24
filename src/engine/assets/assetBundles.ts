import type {
  AddressablesCatalog,
  AssetBundleEntryMeta,
  AssetBundleManifest,
} from '../core/types';

// ============================================================================
// ORVEX Asset Bundles (.orvexbundle), Addressables & IndexedDB Cache + Parsers
// ============================================================================

const IDB_NAME = 'ORVEX_AssetCache';
const IDB_VERSION = 1;
const IDB_STORE_ASSETS = 'assets';
const IDB_STORE_CATALOG = 'catalog';

const ORVX_BUNDLE_MAGIC = [0x4f, 0x52, 0x56, 0x58, 0x42, 0x4e, 0x44, 0x4c]; // "ORVXBNDL"

export interface CachedAssetRecord {
  key: string; // normalized assetPath or addressable address
  assetPath: string;
  bytes: ArrayBuffer;
  mimeType: string;
  sha256: string;
  versionStamp: number;
  cachedAt: number;
}

export interface AssetFormatInspection {
  format: 'WAV' | 'PNG' | 'HDR' | 'OBJ' | 'FBX' | 'GLB' | 'GLTF' | 'UNKNOWN';
  summary: Record<string, string | number>;
}

export function fnv1aHex(bytes: Uint8Array): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.byteLength; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function parseWavHeader(bytes: Uint8Array): AssetFormatInspection['summary'] | null {
  if (bytes.byteLength < 44) return null;
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (tag !== 'RIFF' || wave !== 'WAVE') return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let audioFormat = 1;
  let channels = 2;
  let sampleRate = 44100;
  let byteRate = 176400;
  let bitsPerSample = 16;
  let dataSize = 0;

  while (offset + 8 <= bytes.byteLength) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3],
    );
    const chunkSize = view.getUint32(offset + 4, true);
    offset += 8;
    if (chunkId === 'fmt ' && offset + 16 <= bytes.byteLength) {
      audioFormat = view.getUint16(offset, true);
      channels = view.getUint16(offset + 2, true);
      sampleRate = view.getUint32(offset + 4, true);
      byteRate = view.getUint32(offset + 8, true);
      bitsPerSample = view.getUint16(offset + 14, true);
    } else if (chunkId === 'data') {
      dataSize = chunkSize;
    }
    offset += chunkSize + (chunkSize % 2);
  }

  const durationSec = byteRate > 0 ? Number((dataSize / byteRate).toFixed(2)) : 0;
  return {
    codec: audioFormat === 1 ? 'PCM' : audioFormat === 3 ? 'IEEE_FLOAT' : `FMT_${audioFormat}`,
    channels,
    sampleRate,
    bitsPerSample,
    durationSec,
    dataBytes: dataSize,
  };
}

export function parsePngDimensions(bytes: Uint8Array): AssetFormatInspection['summary'] | null {
  if (bytes.byteLength < 26) return null;
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
    return null;
  }
  const ihdr = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (ihdr !== 'IHDR') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  const bitDepth = bytes[24];
  const colorType = bytes[25];
  return { width, height, bitDepth, colorType };
}

export function parseHdrDimensions(bytes: Uint8Array): AssetFormatInspection['summary'] | null {
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(2048, bytes.byteLength)));
  if (!head.includes('#?RADIANCE') && !head.includes('#?RGBE')) return null;
  const resMatch = head.match(/([-+]Y)\s+(\d+)\s+([-+]X)\s+(\d+)/);
  if (!resMatch) return { hdrFormat: 'RADIANCE' };
  return {
    hdrFormat: 'RADIANCE',
    height: Number(resMatch[2]),
    width: Number(resMatch[4]),
  };
}

export function parseObjSummary(text: string): AssetFormatInspection['summary'] {
  let vertices = 0;
  let normals = 0;
  let uvs = 0;
  let faces = 0;
  let mtllib = '';
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('v ')) vertices += 1;
    else if (line.startsWith('vn ')) normals += 1;
    else if (line.startsWith('vt ')) uvs += 1;
    else if (line.startsWith('f ')) faces += 1;
    else if (line.startsWith('mtllib ') && !mtllib) mtllib = line.slice(7).trim();
  }
  const out: Record<string, string | number> = { vertices, normals, uvs, faces };
  if (mtllib) out.mtllib = mtllib;
  return out;
}

export function parseFbxSummary(bytes: Uint8Array): AssetFormatInspection['summary'] {
  const magic = String.fromCharCode(...bytes.subarray(0, Math.min(20, bytes.byteLength)));
  if (magic.startsWith('Kaydara FBX Binary') && bytes.byteLength >= 27) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const fbxVersion = view.getUint32(23, true);
    return { encoding: 'Binary', fbxVersion };
  }
  return { encoding: 'ASCII' };
}

export function inspectAssetBytes(filename: string, bytes: Uint8Array): AssetFormatInspection {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.wav')) {
    return { format: 'WAV', summary: parseWavHeader(bytes) ?? {} };
  }
  if (lower.endsWith('.png')) {
    return { format: 'PNG', summary: parsePngDimensions(bytes) ?? {} };
  }
  if (lower.endsWith('.hdr')) {
    return { format: 'HDR', summary: parseHdrDimensions(bytes) ?? {} };
  }
  if (lower.endsWith('.obj')) {
    const text = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.byteLength, 2 * 1024 * 1024)));
    return { format: 'OBJ', summary: parseObjSummary(text) };
  }
  if (lower.endsWith('.fbx')) {
    return { format: 'FBX', summary: parseFbxSummary(bytes) };
  }
  if (lower.endsWith('.glb')) {
    if (bytes.byteLength >= 20) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (view.getUint32(0, true) === 0x46546c67) {
        const chunkLen = view.getUint32(12, true);
        try {
          const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + chunkLen)));
          return {
            format: 'GLB',
            summary: {
              meshes: Array.isArray(json.meshes) ? json.meshes.length : 0,
              materials: Array.isArray(json.materials) ? json.materials.length : 0,
              animations: Array.isArray(json.animations) ? json.animations.length : 0,
            },
          };
        } catch {
          return { format: 'GLB', summary: {} };
        }
      }
    }
    return { format: 'GLB', summary: {} };
  }
  if (lower.endsWith('.gltf')) {
    try {
      const json = JSON.parse(new TextDecoder().decode(bytes));
      return {
        format: 'GLTF',
        summary: {
          meshes: Array.isArray(json.meshes) ? json.meshes.length : 0,
          materials: Array.isArray(json.materials) ? json.materials.length : 0,
          animations: Array.isArray(json.animations) ? json.animations.length : 0,
        },
      };
    } catch {
      return { format: 'GLTF', summary: {} };
    }
  }
  return { format: 'UNKNOWN', summary: {} };
}

// ----------------------------------------------------------------------------
// .orvexbundle Container Packer / Unpacker
// Format: [8B "ORVXBNDL"][4B version=1][4B manifestLen][manifest UTF-8][payloads...]
// ----------------------------------------------------------------------------
export function packOrvexBundle(
  bundleName: string,
  items: Array<{
    address: string;
    assetPath: string;
    uuid: string;
    category: string;
    labels: string[];
    dependencies: string[];
    bytes: Uint8Array;
  }>,
): { buffer: Uint8Array; manifest: AssetBundleManifest } {
  const entries: AssetBundleEntryMeta[] = [];
  let payloadCursor = 0;
  for (const item of items) {
    entries.push({
      address: item.address,
      assetPath: item.assetPath,
      uuid: item.uuid,
      category: item.category,
      sha256: fnv1aHex(item.bytes),
      byteOffset: payloadCursor,
      byteLength: item.bytes.byteLength,
      labels: item.labels,
      dependencies: item.dependencies,
    });
    payloadCursor += item.bytes.byteLength;
  }

  const draftManifest: AssetBundleManifest = {
    version: 1,
    bundleName,
    createdAt: new Date().toISOString(),
    totalBytes: 0,
    compression: 'None',
    entries,
  };

  let manifestBytes = new TextEncoder().encode(JSON.stringify(draftManifest));
  const headerSize = 16;
  const totalBytes = headerSize + manifestBytes.byteLength + payloadCursor;
  draftManifest.totalBytes = totalBytes;
  // Re-encode with exact totalBytes (keep stable size by adjusting if length changed)
  manifestBytes = new TextEncoder().encode(JSON.stringify(draftManifest));
  const finalTotal = headerSize + manifestBytes.byteLength + payloadCursor;

  const out = new Uint8Array(finalTotal);
  out.set(ORVX_BUNDLE_MAGIC, 0);
  const view = new DataView(out.buffer);
  view.setUint32(8, 1, true);
  view.setUint32(12, manifestBytes.byteLength, true);
  out.set(manifestBytes, headerSize);

  let writePtr = headerSize + manifestBytes.byteLength;
  for (const item of items) {
    out.set(item.bytes, writePtr);
    writePtr += item.bytes.byteLength;
  }

  return { buffer: out, manifest: draftManifest };
}

export function unpackOrvexBundle(buffer: Uint8Array): {
  manifest: AssetBundleManifest;
  files: Map<string, Uint8Array>;
} | null {
  if (buffer.byteLength < 16) return null;
  for (let i = 0; i < ORVX_BUNDLE_MAGIC.length; i++) {
    if (buffer[i] !== ORVX_BUNDLE_MAGIC[i]) return null;
  }
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const manifestLen = view.getUint32(12, true);
  if (16 + manifestLen > buffer.byteLength) return null;
  const manifestText = new TextDecoder().decode(buffer.subarray(16, 16 + manifestLen));
  const manifest = JSON.parse(manifestText) as AssetBundleManifest;
  const payloadBase = 16 + manifestLen;
  const files = new Map<string, Uint8Array>();
  for (const entry of manifest.entries) {
    const start = payloadBase + entry.byteOffset;
    const end = start + entry.byteLength;
    if (end <= buffer.byteLength) {
      files.set(entry.address, buffer.subarray(start, end));
    }
  }
  return { manifest, files };
}

// ----------------------------------------------------------------------------
// IndexedDB Persistent Cache + Addressables Runtime
// ----------------------------------------------------------------------------
function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_ASSETS)) {
          db.createObjectStore(IDB_STORE_ASSETS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(IDB_STORE_CATALOG)) {
          db.createObjectStore(IDB_STORE_CATALOG, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function normalizeKey(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

export async function getIndexedDbAsset(keyOrPath: string): Promise<CachedAssetRecord | null> {
  const db = await openCacheDb();
  if (!db) return null;
  const norm = normalizeKey(keyOrPath);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_ASSETS, 'readonly');
      const store = tx.objectStore(IDB_STORE_ASSETS);
      const req = store.get(norm);
      req.onsuccess = () => resolve((req.result as CachedAssetRecord) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function putIndexedDbAsset(record: CachedAssetRecord): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  const normalizedRecord: CachedAssetRecord = {
    ...record,
    key: normalizeKey(record.key),
  };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_ASSETS, 'readwrite');
      tx.objectStore(IDB_STORE_ASSETS).put(normalizedRecord);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function invalidateIndexedDbAsset(assetPath: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  const norm = normalizeKey(assetPath);
  const alt = norm.startsWith('assets/') ? norm.slice(7) : `assets/${norm}`;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_ASSETS, 'readwrite');
      const store = tx.objectStore(IDB_STORE_ASSETS);
      store.delete(norm);
      store.delete(alt);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getIndexedDbStats(): Promise<{ count: number; totalBytes: number }> {
  const db = await openCacheDb();
  if (!db) return { count: 0, totalBytes: 0 };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_ASSETS, 'readonly');
      const store = tx.objectStore(IDB_STORE_ASSETS);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as CachedAssetRecord[]) || [];
        const totalBytes = items.reduce((acc, r) => acc + (r.bytes?.byteLength ?? 0), 0);
        resolve({ count: items.length, totalBytes });
      };
      req.onerror = () => resolve({ count: 0, totalBytes: 0 });
    } catch {
      resolve({ count: 0, totalBytes: 0 });
    }
  });
}

export async function clearIndexedDbCache(): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_ASSETS, 'readwrite');
      tx.objectStore(IDB_STORE_ASSETS).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export interface LoadAssetResult {
  address: string;
  assetPath: string;
  source: 'indexeddb-cache' | 'bundle-network' | 'direct-network';
  bytes: Uint8Array;
  loadTimeMs: number;
  sha256: string;
}

export class AddressableAssetManager {
  private catalog: AddressablesCatalog | null = null;
  private versionTokens = new Map<string, number>();

  public async refreshCatalog(): Promise<AddressablesCatalog | null> {
    try {
      const res = await fetch('/api/assets/bundles');
      if (!res.ok) return null;
      const data = (await res.json()) as { catalog?: AddressablesCatalog };
      if (data.catalog) {
        this.catalog = data.catalog;
        return data.catalog;
      }
    } catch {
      // offline or headless test
    }
    return null;
  }

  public setCatalog(catalog: AddressablesCatalog): void {
    this.catalog = catalog;
  }

  public getCatalog(): AddressablesCatalog | null {
    return this.catalog;
  }

  public notifyHotReload(assetPath: string, timestamp: number): void {
    const k1 = normalizeKey(assetPath);
    const k2 = k1.startsWith('assets/') ? k1.slice(7) : `assets/${k1}`;
    this.versionTokens.set(k1, timestamp);
    this.versionTokens.set(k2, timestamp);
    void invalidateIndexedDbAsset(assetPath);
  }

  public getCacheBustQuery(assetPath: string): string {
    const token = this.versionTokens.get(normalizeKey(assetPath));
    return token ? `?v=${token}` : '';
  }

  public async loadAssetAsync(
    addressOrPath: string,
    opts?: { forceNetwork?: boolean },
  ): Promise<LoadAssetResult | null> {
    const t0 = performance.now();
    if (!this.catalog) {
      await this.refreshCatalog();
    }
    const entry = this.catalog?.addressMap?.[addressOrPath];
    const resolvedPath = entry?.assetPath ?? addressOrPath;
    const minToken = this.versionTokens.get(normalizeKey(resolvedPath)) ?? 0;

    if (!opts?.forceNetwork) {
      const cached = await getIndexedDbAsset(resolvedPath);
      if (cached && cached.versionStamp >= minToken) {
        return {
          address: addressOrPath,
          assetPath: cached.assetPath,
          source: 'indexeddb-cache',
          bytes: new Uint8Array(cached.bytes),
          loadTimeMs: Number((performance.now() - t0).toFixed(2)),
          sha256: cached.sha256,
        };
      }
    }

    // Attempt loading from built .orvexbundle first if entry belongs to a bundle
    if (entry?.bundleName) {
      try {
        const res = await fetch(`/project-bundles/${encodeURIComponent(entry.bundleName)}${this.getCacheBustQuery(resolvedPath)}`);
        if (res.ok) {
          const buf = new Uint8Array(await res.arrayBuffer());
          const unpacked = unpackOrvexBundle(buf);
          const itemBytes = unpacked?.files.get(entry.address);
          if (itemBytes) {
            const copy = new Uint8Array(itemBytes);
            const sha = fnv1aHex(copy);
            await putIndexedDbAsset({
              key: resolvedPath,
              assetPath: resolvedPath,
              bytes: copy.buffer,
              mimeType: 'application/octet-stream',
              sha256: sha,
              versionStamp: Math.max(minToken, Date.now()),
              cachedAt: Date.now(),
            });
            return {
              address: addressOrPath,
              assetPath: resolvedPath,
              source: 'bundle-network',
              bytes: copy,
              loadTimeMs: Number((performance.now() - t0).toFixed(2)),
              sha256: sha,
            };
          }
        }
      } catch {
        // fall through to direct fetch
      }
    }

    const cleanRel = resolvedPath.replace(/^Assets\//i, '');
    const url = `/project-assets/${cleanRel.split('/').map(encodeURIComponent).join('/')}${this.getCacheBustQuery(resolvedPath)}`;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const ab = await res.arrayBuffer();
      const bytes = new Uint8Array(ab);
      const sha = fnv1aHex(bytes);
      await putIndexedDbAsset({
        key: resolvedPath,
        assetPath: resolvedPath,
        bytes: ab,
        mimeType: res.headers.get('content-type') || 'application/octet-stream',
        sha256: sha,
        versionStamp: Math.max(minToken, Date.now()),
        cachedAt: Date.now(),
      });
      return {
        address: addressOrPath,
        assetPath: resolvedPath,
        source: 'direct-network',
        bytes,
        loadTimeMs: Number((performance.now() - t0).toFixed(2)),
        sha256: sha,
      };
    } catch {
      return null;
    }
  }

  public async preloadLabelAsync(label: string): Promise<LoadAssetResult[]> {
    if (!this.catalog) await this.refreshCatalog();
    if (!this.catalog) return [];
    const targets = Object.values(this.catalog.addressMap).filter((e) =>
      e.labels.includes(label),
    );
    const out: LoadAssetResult[] = [];
    for (const t of targets) {
      const loaded = await this.loadAssetAsync(t.address);
      if (loaded) out.push(loaded);
    }
    return out;
  }
}

export const sharedAddressables = new AddressableAssetManager();
