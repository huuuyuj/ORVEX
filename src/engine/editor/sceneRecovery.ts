import { clampEnvironmentSettings } from '../graphics/environment';
import { SceneDocument } from '../core/types';

export interface SceneRecoverySnapshot {
  projectRoot: string;
  sceneFilename: string;
  savedAtIso: string;
  entityCount: number;
  scene: SceneDocument;
}

export interface KeyValueStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const STORAGE_KEY_PREFIX = 'orvex_autosave_v1::';

function resolveStorage(adapter?: KeyValueStorageAdapter): KeyValueStorageAdapter | null {
  if (adapter) return adapter;
  if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  return null;
}

export function getRecoveryStorageKey(projectRoot: string, sceneFilename: string): string {
  const normRoot = (projectRoot || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  const normFile = (sceneFilename || 'MainScene.orvexscene').replace(/[^a-zA-Z0-9_.-]/g, '_');
  return `${STORAGE_KEY_PREFIX}${normRoot}::${normFile}`;
}

export function saveRecoverySnapshot(
  projectRoot: string,
  sceneFilename: string,
  scene: SceneDocument,
  adapter?: KeyValueStorageAdapter,
): SceneRecoverySnapshot | null {
  const storage = resolveStorage(adapter);
  if (!storage) return null;
  const snapshot: SceneRecoverySnapshot = {
    projectRoot,
    sceneFilename,
    savedAtIso: new Date().toISOString(),
    entityCount: scene.entities.length,
    scene: {
      ...scene,
      environment: clampEnvironmentSettings(scene.environment),
    },
  };
  try {
    storage.setItem(getRecoveryStorageKey(projectRoot, sceneFilename), JSON.stringify(snapshot));
    return snapshot;
  } catch {
    return null;
  }
}

export function loadRecoverySnapshot(
  projectRoot: string,
  sceneFilename: string,
  adapter?: KeyValueStorageAdapter,
): SceneRecoverySnapshot | null {
  const storage = resolveStorage(adapter);
  if (!storage) return null;
  try {
    const raw = storage.getItem(getRecoveryStorageKey(projectRoot, sceneFilename));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SceneRecoverySnapshot>;
    if (!parsed?.scene || !Array.isArray(parsed.scene.entities)) return null;
    return {
      projectRoot: parsed.projectRoot || projectRoot,
      sceneFilename: parsed.sceneFilename || sceneFilename,
      savedAtIso: parsed.savedAtIso || new Date().toISOString(),
      entityCount: parsed.scene.entities.length,
      scene: {
        ...parsed.scene,
        environment: clampEnvironmentSettings(parsed.scene.environment),
      },
    };
  } catch {
    return null;
  }
}

export function clearRecoverySnapshot(
  projectRoot: string,
  sceneFilename: string,
  adapter?: KeyValueStorageAdapter,
): void {
  const storage = resolveStorage(adapter);
  if (!storage) return;
  try {
    storage.removeItem(getRecoveryStorageKey(projectRoot, sceneFilename));
  } catch {
    // ignore storage failures
  }
}

const DIRTY_SESSION_PREFIX = 'orvex_dirty_session_v1::';

export function getDirtySessionKey(projectRoot: string, sceneFilename: string): string {
  const normRoot = (projectRoot || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  const normFile = (sceneFilename || 'MainScene.orvexscene').replace(/[^a-zA-Z0-9_.-]/g, '_');
  return `${DIRTY_SESSION_PREFIX}${normRoot}::${normFile}`;
}

export function markDirtyRecoverySession(
  projectRoot: string,
  sceneFilename: string,
  adapter?: KeyValueStorageAdapter,
): void {
  const storage = resolveStorage(adapter);
  if (!storage) return;
  try {
    storage.setItem(getDirtySessionKey(projectRoot, sceneFilename), new Date().toISOString());
  } catch {
    // ignore
  }
}

export function clearDirtyRecoverySession(
  projectRoot: string,
  sceneFilename: string,
  adapter?: KeyValueStorageAdapter,
): void {
  const storage = resolveStorage(adapter);
  if (!storage) return;
  try {
    storage.removeItem(getDirtySessionKey(projectRoot, sceneFilename));
  } catch {
    // ignore
  }
}

export function hasDirtyRecoverySession(
  projectRoot: string,
  sceneFilename: string,
  adapter?: KeyValueStorageAdapter,
): boolean {
  const storage = resolveStorage(adapter);
  if (!storage) return false;
  try {
    return Boolean(storage.getItem(getDirtySessionKey(projectRoot, sceneFilename)));
  } catch {
    return false;
  }
}

