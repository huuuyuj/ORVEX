import type { SceneDocument } from '../core/types';

export interface EncryptedSaveEnvelope {
  version: 2;
  algorithm: 'AES-256-GCM+HMAC-SHA256';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  slotIndex: number;
  projectName: string;
  sceneName: string;
  savedAtIso: string;
  score: number;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  hmacB64: string;
}

export interface DecryptedSavePayload {
  slotIndex: number;
  projectName: string;
  sceneName: string;
  savedAtIso: string;
  score: number;
  scene: SceneDocument;
}

const ENCRYPTED_SLOT_PREFIX = 'orvex.encSaveSlot.v2';
const memoryEncryptedStore = new Map<string, string>();
const PBKDF2_ITERATIONS = 100_000;

function getWebCrypto(): Crypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error('WebCrypto subtle API is unavailable in this environment.');
  }
  return c;
}

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

async function deriveKeys(
  passphrase: string,
  salt: Uint8Array,
  iterations = PBKDF2_ITERATIONS,
): Promise<{ aesKey: CryptoKey; hmacKey: CryptoKey }> {
  const cryptoApi = getWebCrypto();
  const baseKey = await cryptoApi.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derivedBits = await cryptoApi.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      iterations,
    },
    baseKey,
    512, // 256 bits AES-GCM + 256 bits HMAC-SHA256
  );
  const fullBytes = new Uint8Array(derivedBits);
  const aesRaw = fullBytes.slice(0, 32);
  const hmacRaw = fullBytes.slice(32, 64);

  const aesKey = await cryptoApi.subtle.importKey(
    'raw',
    toArrayBuffer(aesRaw),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  const hmacKey = await cryptoApi.subtle.importKey(
    'raw',
    toArrayBuffer(hmacRaw),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
  return { aesKey, hmacKey };
}

function buildHmacInput(
  version: number,
  slotIndex: number,
  salt: Uint8Array,
  iv: Uint8Array,
  ciphertext: Uint8Array,
): Uint8Array {
  const header = new TextEncoder().encode(`ORVEX-SAVE-v${version}:slot=${slotIndex}:`);
  const out = new Uint8Array(header.length + salt.length + iv.length + ciphertext.length);
  out.set(header, 0);
  out.set(salt, header.length);
  out.set(iv, header.length + salt.length);
  out.set(ciphertext, header.length + salt.length + iv.length);
  return out;
}

function slotStorageKey(projectName: string, slotIndex: number): string {
  return `${ENCRYPTED_SLOT_PREFIX}:${projectName || 'default'}:slot${slotIndex}`;
}

function writeRaw(key: string, val: string): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(key, val);
      return;
    } catch {
      // fall back to memory store
    }
  }
  memoryEncryptedStore.set(key, val);
}

function readRaw(key: string): string | null {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return memoryEncryptedStore.get(key) ?? null;
    }
  }
  return memoryEncryptedStore.get(key) ?? null;
}

export async function sealSavePayload(
  payload: DecryptedSavePayload,
  passphrase: string,
): Promise<EncryptedSaveEnvelope> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Save encryption passphrase must be at least 4 characters.');
  }
  const cryptoApi = getWebCrypto();
  const salt = cryptoApi.getRandomValues(new Uint8Array(16));
  const iv = cryptoApi.getRandomValues(new Uint8Array(12));
  const { aesKey, hmacKey } = await deriveKeys(passphrase, salt, PBKDF2_ITERATIONS);

  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBuf = await cryptoApi.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(plaintext),
  );
  const ciphertext = new Uint8Array(encryptedBuf);
  const macData = buildHmacInput(2, payload.slotIndex, salt, iv, ciphertext);
  const hmacBuf = await cryptoApi.subtle.sign('HMAC', hmacKey, toArrayBuffer(macData));

  return {
    version: 2,
    algorithm: 'AES-256-GCM+HMAC-SHA256',
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    slotIndex: payload.slotIndex,
    projectName: payload.projectName,
    sceneName: payload.sceneName,
    savedAtIso: payload.savedAtIso,
    score: payload.score,
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    ciphertextB64: toBase64(ciphertext),
    hmacB64: toBase64(new Uint8Array(hmacBuf)),
  };
}

export async function openSaveEnvelope(
  envelope: EncryptedSaveEnvelope,
  passphrase: string,
): Promise<{ ok: boolean; payload: DecryptedSavePayload | null; error?: string }> {
  try {
    if (!envelope || envelope.version !== 2 || envelope.algorithm !== 'AES-256-GCM+HMAC-SHA256') {
      return { ok: false, payload: null, error: 'Unsupported encrypted save format.' };
    }
    const cryptoApi = getWebCrypto();
    const salt = fromBase64(envelope.saltB64);
    const iv = fromBase64(envelope.ivB64);
    const ciphertext = fromBase64(envelope.ciphertextB64);
    const mac = fromBase64(envelope.hmacB64);

    const { aesKey, hmacKey } = await deriveKeys(
      passphrase,
      salt,
      envelope.iterations || PBKDF2_ITERATIONS,
    );

    const macData = buildHmacInput(envelope.version, envelope.slotIndex, salt, iv, ciphertext);
    const macValid = await cryptoApi.subtle.verify(
      'HMAC',
      hmacKey,
      toArrayBuffer(mac),
      toArrayBuffer(macData),
    );
    if (!macValid) {
      return { ok: false, payload: null, error: 'HMAC-SHA256 integrity verification failed (tampered or wrong key).' };
    }

    const plainBuf = await cryptoApi.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      aesKey,
      toArrayBuffer(ciphertext),
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as DecryptedSavePayload;
    if (!parsed || !parsed.scene || !Array.isArray(parsed.scene.entities)) {
      return { ok: false, payload: null, error: 'Decrypted payload missing scene entities.' };
    }
    return { ok: true, payload: parsed };
  } catch {
    return { ok: false, payload: null, error: 'Decryption failed (invalid passphrase or corrupted ciphertext).' };
  }
}

export async function saveEncryptedSlot(
  projectName: string,
  scene: SceneDocument,
  slotIndex: number,
  passphrase: string,
  opts?: { score?: number; rotateBackups?: number },
): Promise<EncryptedSaveEnvelope> {
  const maxBackups = Math.max(0, Math.min(5, opts?.rotateBackups ?? 2));
  if (maxBackups > 0) {
    for (let b = maxBackups; b >= 1; b--) {
      const srcKey =
        b === 1
          ? slotStorageKey(projectName, slotIndex)
          : `${slotStorageKey(projectName, slotIndex)}.bak${b - 1}`;
      const prev = readRaw(srcKey);
      if (prev) {
        writeRaw(`${slotStorageKey(projectName, slotIndex)}.bak${b}`, prev);
      }
    }
  }

  const envelope = await sealSavePayload(
    {
      slotIndex,
      projectName,
      sceneName: scene.sceneName,
      savedAtIso: new Date().toISOString(),
      score: opts?.score ?? 0,
      scene: structuredClone(scene),
    },
    passphrase,
  );
  writeRaw(slotStorageKey(projectName, slotIndex), JSON.stringify(envelope));
  return envelope;
}

export async function loadEncryptedSlot(
  projectName: string,
  slotIndex: number,
  passphrase: string,
): Promise<{ ok: boolean; payload: DecryptedSavePayload | null; error?: string }> {
  const raw = readRaw(slotStorageKey(projectName, slotIndex));
  if (!raw) return { ok: false, payload: null, error: 'Encrypted save slot is empty.' };
  try {
    const parsed = JSON.parse(raw) as EncryptedSaveEnvelope;
    return await openSaveEnvelope(parsed, passphrase);
  } catch {
    return { ok: false, payload: null, error: 'Failed to parse encrypted save envelope.' };
  }
}

export function listEncryptedSlotMetadata(
  projectName: string,
  maxSlots = 4,
): Array<Pick<EncryptedSaveEnvelope, 'slotIndex' | 'sceneName' | 'savedAtIso' | 'score' | 'algorithm'> | null> {
  const out: Array<Pick<EncryptedSaveEnvelope, 'slotIndex' | 'sceneName' | 'savedAtIso' | 'score' | 'algorithm'> | null> = [];
  for (let i = 0; i < maxSlots; i++) {
    const raw = readRaw(slotStorageKey(projectName, i));
    if (!raw) {
      out.push(null);
      continue;
    }
    try {
      const env = JSON.parse(raw) as EncryptedSaveEnvelope;
      out.push({
        slotIndex: env.slotIndex,
        sceneName: env.sceneName,
        savedAtIso: env.savedAtIso,
        score: env.score,
        algorithm: env.algorithm,
      });
    } catch {
      out.push(null);
    }
  }
  return out;
}
