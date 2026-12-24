import type { PrefabDocument, SceneDocument, ScriptAssetFile } from '../../core/types';

// ============================================================================
// #41 Enhanced C# IntelliSense Completion & Parameter Signature Catalog
// ============================================================================

export interface CSharpCompletionSpec {
  label: string;
  insertText: string;
  signature: string;
  detail: string;
  category: 'Physics' | 'Transform' | 'Input' | 'Audio' | 'UI' | 'Scene' | 'Snippet';
}

export const CSHARP_ENHANCED_COMPLETIONS: CSharpCompletionSpec[] = [
  {
    label: 'Physics.OverlapSphere',
    insertText: 'Physics.OverlapSphere(transform.position.x, transform.position.y, transform.position.z, 5.0f)',
    signature: 'int OverlapSphere(float x, float y, float z, float radius)',
    detail: 'Returns count of colliders inside radius & stores hit names',
    category: 'Physics',
  },
  {
    label: 'Physics.OverlapBox',
    insertText: 'Physics.OverlapBox(transform.position.x, transform.position.y, transform.position.z, 2.0f, 2.0f, 2.0f)',
    signature: 'int OverlapBox(float x, float y, float z, float hx, float hy, float hz)',
    detail: 'Returns count of colliders overlapping box extents',
    category: 'Physics',
  },
  {
    label: 'Physics.Raycast',
    insertText: 'Physics.Raycast(0.0f, 2.0f, 0.0f, 0.0f, -1.0f, 0.0f, 50.0f)',
    signature: 'bool Raycast(float ox, float oy, float oz, float dx, float dy, float dz, float maxDist)',
    detail: 'Casts ray against Rapier colliders and updates Physics.Hit*',
    category: 'Physics',
  },
  {
    label: 'Object.FindWithTag',
    insertText: 'Object.FindWithTag("Player")',
    signature: 'string FindWithTag(string tag)',
    detail: 'Finds first active entity matching tag and returns its id',
    category: 'Scene',
  },
  {
    label: 'SceneManager.LoadSceneAdditive',
    insertText: 'SceneManager.LoadSceneAdditive("Level_SubZone.orvexscene");',
    signature: 'void LoadSceneAdditive(string sceneName)',
    detail: 'Loads additive scene layer asynchronously at runtime',
    category: 'Scene',
  },
  {
    label: 'Audio.PlayOneShot',
    insertText: 'Audio.PlayOneShot("Audio/impact.wav", 0.85f);',
    signature: 'void PlayOneShot(string clipPath, float volume)',
    detail: 'Triggers non-looping SFX through Master/SFX mixer bus',
    category: 'Audio',
  },
  {
    label: 'UI.SetText',
    insertText: 'UI.SetText("HudScore", "Score: " + score);',
    signature: 'void SetText(string entityName, string text)',
    detail: 'Updates HUD UIElement text dynamically',
    category: 'UI',
  },
  {
    label: 'transform.Translate',
    insertText: 'transform.Translate(0.0f, 0.0f, speed * Time.deltaTime);',
    signature: 'void Translate(float dx, float dy, float dz)',
    detail: 'Moves entity transform in meters',
    category: 'Transform',
  },
  {
    label: 'Input.GetAxis',
    insertText: 'Input.GetAxis("Horizontal")',
    signature: 'float GetAxis(string axisName)',
    detail: 'Reads smoothed WASD / Arrow / Touch / Gamepad axis (-1..1)',
    category: 'Input',
  },
  {
    label: 'Snippet: OnTriggerEnter',
    insertText: 'public override void OnTriggerEnter(string otherName)\n    {\n        Debug.Log("Entered trigger: " + otherName);\n    }',
    signature: 'override void OnTriggerEnter(string otherName)',
    detail: 'Collider trigger volume callback',
    category: 'Snippet',
  },
];

export function getContextualCSharpCompletions(
  source: string,
  cursorOffset: number,
): CSharpCompletionSpec[] {
  const safeOffset = Math.max(0, Math.min(source.length, cursorOffset));
  const lineStart = source.lastIndexOf('\n', safeOffset - 1) + 1;
  const beforeCursor = source.slice(lineStart, safeOffset).trim();
  const match = beforeCursor.match(/([a-zA-Z0-9_.]+)$/);
  const token = (match?.[1] ?? '').toLowerCase();
  if (!token) return CSHARP_ENHANCED_COMPLETIONS;
  const filtered = CSHARP_ENHANCED_COMPLETIONS.filter(
    (c) =>
      c.label.toLowerCase().includes(token) ||
      c.category.toLowerCase().includes(token) ||
      c.detail.toLowerCase().includes(token),
  );
  return filtered.length > 0 ? filtered : CSHARP_ENHANCED_COMPLETIONS;
}

// ============================================================================
// #46 Pure Deterministic RGBA -> PNG Buffer Encoder (PWA Icons & PBR Maps)
// ============================================================================

const CRC32_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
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

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return out;
}

export function encodeRgbaToPngBytes(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const rawScanlines = new Uint8Array(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    const rowOut = y * (1 + w * 4);
    rawScanlines[rowOut] = 0; // filter None
    const rowIn = y * w * 4;
    rawScanlines.set(rgba.subarray(rowIn, rowIn + w * 4), rowOut + 1);
  }

  // Uncompressed deflate stored blocks inside zlib wrapper (valid PNG everywhere)
  const blockCount = Math.max(1, Math.ceil(rawScanlines.length / 65535));
  const zlib = new Uint8Array(2 + rawScanlines.length + blockCount * 5 + 4);
  zlib[0] = 0x78;
  zlib[1] = 0x01;
  let pos = 2;
  let offset = 0;
  for (let b = 0; b < blockCount; b++) {
    const len = Math.min(65535, rawScanlines.length - offset);
    const isFinal = b === blockCount - 1 ? 1 : 0;
    zlib[pos++] = isFinal;
    zlib[pos++] = len & 0xff;
    zlib[pos++] = (len >>> 8) & 0xff;
    const nlen = ~len & 0xffff;
    zlib[pos++] = nlen & 0xff;
    zlib[pos++] = (nlen >>> 8) & 0xff;
    zlib.set(rawScanlines.subarray(offset, offset + len), pos);
    pos += len;
    offset += len;
  }
  const adler = adler32(rawScanlines);
  new DataView(zlib.buffer).setUint32(pos, adler, false);

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, w, false);
  ihdrView.setUint32(4, h, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1 = makePngChunk('IHDR', ihdr);
  const c2 = makePngChunk('IDAT', zlib);
  const c3 = makePngChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let p = 0;
  png.set(sig, p);
  p += sig.length;
  png.set(c1, p);
  p += c1.length;
  png.set(c2, p);
  p += c2.length;
  png.set(c3, p);
  return png;
}

export function generateOrvexBrandIconPng(size: number): Uint8Array {
  const s = Math.max(16, Math.min(512, Math.floor(size)));
  const rgba = new Uint8Array(s * s * 4);
  const cx = s * 0.5;
  const cy = s * 0.5;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      const nx = (x - cx) / (s * 0.42);
      const ny = (y - cy) / (s * 0.42);
      const hex = Math.max(Math.abs(nx) * 0.866 + Math.abs(ny) * 0.5, Math.abs(ny));
      if (hex < 0.78 && hex > 0.52) {
        rgba[i] = 56;
        rgba[i + 1] = 189;
        rgba[i + 2] = 248;
        rgba[i + 3] = 255;
      } else if (hex <= 0.52 && Math.abs(nx) < 0.14) {
        rgba[i] = 240;
        rgba[i + 1] = 106;
        rgba[i + 2] = 53;
        rgba[i + 3] = 255;
      } else {
        rgba[i] = 11;
        rgba[i + 1] = 15;
        rgba[i + 2] = 23;
        rgba[i + 3] = 255;
      }
    }
  }
  return encodeRgbaToPngBytes(s, s, rgba);
}

// ============================================================================
// #48 Export Asset Tree-Shaker & Dependency Analyzer
// ============================================================================

export interface ExportTreeShakeResult {
  referencedAssets: string[];
  unusedAssets: string[];
  keptCount: number;
  strippedCount: number;
}

function normalizeAssetRel(raw: string): string {
  return raw
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^Assets\//i, '')
    .trim();
}

export function analyzeExportAssetTreeShake(params: {
  scenes: SceneDocument[];
  prefabs?: PrefabDocument[];
  materialJsonMap?: Record<string, Record<string, unknown>>;
  allAssets: string[];
  scripts?: ScriptAssetFile[];
}): ExportTreeShakeResult {
  const used = new Set<string>();
  const addRef = (raw?: string | null) => {
    if (!raw || typeof raw !== 'string') return;
    const clean = normalizeAssetRel(raw);
    if (clean) used.add(clean);
  };

  const scanEntities = (entities: SceneDocument['entities']) => {
    for (const ent of entities) {
      addRef(ent.meshRenderer?.meshAssetPath);
      addRef(ent.meshRenderer?.materialAssetPath);
      addRef(ent.meshRenderer?.albedoTexturePath);
      addRef(ent.meshRenderer?.normalMapPath);
      addRef(ent.meshRenderer?.roughnessMapPath);
      addRef(ent.meshRenderer?.metallicMapPath);
      addRef(ent.meshRenderer?.aoMapPath);
      addRef(ent.meshRenderer?.emissiveMapPath);
      addRef(ent.meshRenderer?.videoTexturePath);
      addRef(ent.meshRenderer?.shaderGraphAssetPath);
      addRef(ent.meshRenderer?.lightmapPath);
      addRef(ent.audioSource?.clipPath);
      addRef(ent.videoPlayer?.videoPath);
      addRef(ent.decal?.albedoTexturePath);
      addRef(ent.uiElement?.imageAssetPath);
      addRef(ent.prefabRef?.prefabAssetPath);
      addRef(ent.script?.scriptAssetPath);
      if (ent.meshRenderer?.shaderGraph) {
        for (const n of ent.meshRenderer.shaderGraph.nodes) {
          addRef(n.params.texturePath);
        }
      }
    }
  };

  for (const sc of params.scenes) {
    addRef(sc.environment?.environmentHdriPath);
    scanEntities(sc.entities);
  }
  for (const pf of params.prefabs ?? []) {
    scanEntities(pf.entities);
  }
  if (params.materialJsonMap) {
    for (const [matPath, matObj] of Object.entries(params.materialJsonMap)) {
      if (!used.has(normalizeAssetRel(matPath))) continue;
      for (const key of [
        'albedoTexturePath',
        'normalMapPath',
        'roughnessMapPath',
        'metallicMapPath',
        'aoMapPath',
        'emissiveMapPath',
      ]) {
        const val = matObj[key];
        if (typeof val === 'string') addRef(val);
      }
    }
  }
  // Scan scripts for literal asset strings
  for (const sc of params.scripts ?? []) {
    const matches = sc.content.match(/["']([A-Za-z0-9_./-]+\.(?:png|jpg|jpeg|webp|glb|gltf|wav|mp3|ogg|orvexmat|orvexprefab|orvexscene))["']/gi);
    if (matches) {
      for (const m of matches) {
        addRef(m.slice(1, -1));
      }
    }
  }

  const referencedAssets: string[] = [];
  const unusedAssets: string[] = [];
  for (const asset of params.allAssets) {
    const clean = normalizeAssetRel(asset);
    if (used.has(clean)) {
      referencedAssets.push(asset);
    } else {
      unusedAssets.push(asset);
    }
  }

  return {
    referencedAssets,
    unusedAssets,
    keptCount: referencedAssets.length,
    strippedCount: unusedAssets.length,
  };
}

// ============================================================================
// #49 Cloud Snapshot Shareable URL Helper
// ============================================================================

export function buildCloudSnapshotShareUrl(
  origin: string,
  snapshotId: string,
  sceneFilename?: string,
): string {
  const base = origin.replace(/\/+$/, '');
  const qs = new URLSearchParams();
  qs.set('cloudSnap', snapshotId);
  if (sceneFilename) qs.set('scene', sceneFilename);
  return `${base}/player.html?${qs.toString()}`;
}
