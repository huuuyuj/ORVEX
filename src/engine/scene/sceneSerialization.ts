import { clampEnvironmentSettings } from '../graphics/environment';
import { sanitizeEntityData } from './sceneOps';
import {
  AssetEntry,
  EntityData,
  SceneDocument,
  ScriptAssetFile,
} from '../core/types';

export const CURRENT_SCENE_SCHEMA_VERSION = 5;

export interface MigrationReport {
  fromVersion: number;
  toVersion: number;
  migrated: boolean;
  changes: string[];
}

export interface SceneIntegrityIssue {
  id: string;
  severity: 'Error' | 'Warning';
  category: 'Hierarchy' | 'Transform' | 'Camera' | 'Asset' | 'Script' | 'Physics';
  message: string;
  entityId?: string;
}

export interface SceneDiffEntityChange {
  entityId: string;
  entityName: string;
  changedKeys: string[];
}

export interface SceneDiffReport {
  hasChanges: boolean;
  added: Array<{ id: string; name: string }>;
  removed: Array<{ id: string; name: string }>;
  modified: SceneDiffEntityChange[];
  environmentChanged: boolean;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(',')}}`;
}

export function computeSceneChecksum(scene: SceneDocument): string {
  const canonical = stableStringify({
    version: CURRENT_SCENE_SCHEMA_VERSION,
    sceneName: scene.sceneName,
    environment: clampEnvironmentSettings(scene.environment),
    entities: scene.entities,
  });
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function migrateSceneDocument(raw: Partial<SceneDocument> | unknown): {
  scene: SceneDocument;
  report: MigrationReport;
} {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<SceneDocument>;
  const fromVersion = typeof input.version === 'number' && Number.isFinite(input.version)
    ? input.version
    : 1;
  const changes: string[] = [];

  if (fromVersion < 2) {
    changes.push('Upgraded v1 transform/collider defaults to v2 schema');
  }
  if (fromVersion < 3) {
    changes.push('Added v3 EnvironmentSettings, shadows, and post-process defaults');
  }
  if (fromVersion < 4) {
    changes.push('Normalized v4 entity hierarchy, audio mixer groups, and deterministic GUID metadata');
  }
  if (fromVersion < CURRENT_SCENE_SCHEMA_VERSION) {
    changes.push('Migrated to v5 Hybrid ECS schema: prefab v2 overrides, GUID asset refs, and async chunk streaming');
  }

  const rawEntities = Array.isArray(input.entities) ? input.entities : [];
  const validObjectEntities = rawEntities.filter(
    (ent): ent is EntityData => Boolean(ent && typeof ent === 'object' && !Array.isArray(ent)),
  );
  if (validObjectEntities.length !== rawEntities.length) {
    changes.push(`Dropped ${rawEntities.length - validObjectEntities.length} invalid entity record(s)`);
  }
  const sanitizedEntities = validObjectEntities.map((ent) => sanitizeEntityData(ent));

  // Break any broken parentId references cleanly during migration
  const validIds = new Set(sanitizedEntities.map((e) => e.id));
  const normalizedEntities = sanitizedEntities.map((ent) => {
    let next = ent;
    if (next.parentId && !validIds.has(next.parentId)) {
      changes.push(`Cleared orphan parentId on '${next.name}'`);
      next = { ...next, parentId: null };
    }
    if (next.audioSource && !next.audioSource.mixerGroup) {
      next = {
        ...next,
        audioSource: {
          ...next.audioSource,
          mixerGroup: 'SFX' as const,
          occlusionEnabled: next.audioSource.occlusionEnabled ?? false,
        },
      };
    }
    if (next.prefabRef && !Array.isArray(next.prefabRef.overrides)) {
      next = {
        ...next,
        prefabRef: {
          ...next.prefabRef,
          overrides: [],
        },
      };
    }
    return next;
  });

  const normalizedWorldPartition = input.worldPartition
    ? {
        ...input.worldPartition,
        asyncStreaming: input.worldPartition.asyncStreaming ?? true,
        maxLoadsPerFrame: input.worldPartition.maxLoadsPerFrame ?? 2,
        maxUnloadsPerFrame: input.worldPartition.maxUnloadsPerFrame ?? 2,
      }
    : undefined;

  const normalizedCameraCuts = Array.isArray(input.cameraSequencerCuts)
    ? input.cameraSequencerCuts
        .filter((c) => c && typeof c.cameraEntityId === 'string' && Number.isFinite(c.timeSec))
        .map((c) => ({
          timeSec: Math.max(0, Number(c.timeSec)),
          cameraEntityId: c.cameraEntityId,
          ...(typeof c.fov === 'number' && Number.isFinite(c.fov) ? { fov: c.fov } : {}),
          ...(typeof c.blendSec === 'number' && Number.isFinite(c.blendSec) ? { blendSec: c.blendSec } : {}),
        }))
        .sort((a, b) => a.timeSec - b.timeSec)
    : undefined;

  const validNavMesh =
    input.navMesh &&
    typeof input.navMesh === 'object' &&
    !Array.isArray(input.navMesh) &&
    Number.isFinite((input.navMesh as { cellSize?: number }).cellSize ?? 1)
      ? input.navMesh
      : undefined;

  const scene: SceneDocument = {
    version: CURRENT_SCENE_SCHEMA_VERSION,
    sceneName:
      typeof input.sceneName === 'string' && input.sceneName.trim()
        ? input.sceneName.trim()
        : 'UntitledScene',
    environment: clampEnvironmentSettings(input.environment),
    ...(validNavMesh ? { navMesh: validNavMesh } : {}),
    ...(normalizedWorldPartition ? { worldPartition: normalizedWorldPartition } : {}),
    ...(normalizedCameraCuts && normalizedCameraCuts.length > 0
      ? { cameraSequencerCuts: normalizedCameraCuts }
      : {}),
    entities: normalizedEntities,
  };

  return {
    scene,
    report: {
      fromVersion,
      toVersion: CURRENT_SCENE_SCHEMA_VERSION,
      migrated: fromVersion !== CURRENT_SCENE_SCHEMA_VERSION || changes.length > 0,
      changes,
    },
  };
}

export function serializeSceneDeterministic(scene: SceneDocument): string {
  const { scene: normalized } = migrateSceneDocument(scene);
  return JSON.stringify(normalized, null, 2);
}

export function validateSceneIntegrity(
  scene: SceneDocument,
  assetsList: AssetEntry[] = [],
  scripts: ScriptAssetFile[] = [],
): SceneIntegrityIssue[] {
  const issues: SceneIntegrityIssue[] = [];
  const idCounts = new Map<string, number>();
  const entityMap = new Map<string, EntityData>();

  for (const ent of scene.entities) {
    idCounts.set(ent.id, (idCounts.get(ent.id) ?? 0) + 1);
    entityMap.set(ent.id, ent);
  }

  for (const [id, count] of idCounts.entries()) {
    if (count > 1) {
      issues.push({
        id: `dup-id-${id}`,
        severity: 'Error',
        category: 'Hierarchy',
        message: `Duplicate Entity UUID '${id}' (${count} occurrences).`,
        entityId: id,
      });
    }
  }

  const hasPrimaryCamera = scene.entities.some(
    (e) => e.active && e.camera?.enabled && e.camera.primary,
  );
  if (!hasPrimaryCamera) {
    issues.push({
      id: 'no-primary-camera',
      severity: 'Warning',
      category: 'Camera',
      message: 'No active Primary Camera found; standalone player will fall back to default view.',
    });
  }

  const knownAssetPaths = new Set(
    assetsList.map((a) => a.path.replace(/\\/g, '/').replace(/^Assets\//i, '').toLowerCase()),
  );
  const knownScriptClasses = new Set(scripts.map((s) => s.className));

  for (const ent of scene.entities) {
    if (ent.parentId) {
      if (ent.parentId === ent.id) {
        issues.push({
          id: `self-parent-${ent.id}`,
          severity: 'Error',
          category: 'Hierarchy',
          message: `Entity '${ent.name}' references itself as parent.`,
          entityId: ent.id,
        });
      } else if (!entityMap.has(ent.parentId)) {
        issues.push({
          id: `orphan-parent-${ent.id}`,
          severity: 'Error',
          category: 'Hierarchy',
          message: `Entity '${ent.name}' points to missing parentId '${ent.parentId}'.`,
          entityId: ent.id,
        });
      } else {
        const visited = new Set<string>([ent.id]);
        let cur: string | null = ent.parentId;
        while (cur) {
          if (visited.has(cur)) {
            issues.push({
              id: `cycle-parent-${ent.id}`,
              severity: 'Error',
              category: 'Hierarchy',
              message: `Parent cycle detected involving '${ent.name}'.`,
              entityId: ent.id,
            });
            break;
          }
          visited.add(cur);
          cur = entityMap.get(cur)?.parentId ?? null;
        }
      }
    }

    const nums = [
      ...ent.transform.position,
      ...ent.transform.rotation,
      ...ent.transform.scale,
    ];
    if (nums.some((n) => !Number.isFinite(n))) {
      issues.push({
        id: `nan-transform-${ent.id}`,
        severity: 'Error',
        category: 'Transform',
        message: `Entity '${ent.name}' has non-finite transform coordinates.`,
        entityId: ent.id,
      });
    }

    if (
      ent.meshRenderer?.meshType === 'ImportedMesh' &&
      ent.meshRenderer.meshAssetPath &&
      knownAssetPaths.size > 0
    ) {
      const key = ent.meshRenderer.meshAssetPath
        .replace(/\\/g, '/')
        .replace(/^Assets\//i, '')
        .toLowerCase();
      if (!knownAssetPaths.has(key) && !ent.meshRenderer.meshAssetPath.startsWith('/')) {
        issues.push({
          id: `missing-mesh-asset-${ent.id}`,
          severity: 'Error',
          category: 'Asset',
          message: `Entity '${ent.name}' references missing mesh '${ent.meshRenderer.meshAssetPath}'.`,
          entityId: ent.id,
        });
      }
    }

    if (
      ent.script?.enabled &&
      ent.script.className &&
      knownScriptClasses.size > 0 &&
      !knownScriptClasses.has(ent.script.className)
    ) {
      const builtIns = new Set(['SpinCube', 'OrbitLight', 'BouncePhysics', 'PlayerMover']);
      if (!builtIns.has(ent.script.className)) {
        issues.push({
          id: `missing-script-class-${ent.id}`,
          severity: 'Warning',
          category: 'Script',
          message: `Entity '${ent.name}' references C# class '${ent.script.className}' not found in Assets/Scripts.`,
          entityId: ent.id,
        });
      }
    }

    if (ent.collider?.enabled) {
      const shape = ent.collider.shape;
      let badCollider = false;
      if (shape === 'Sphere') {
        badCollider = !Number.isFinite(ent.collider.radius) || ent.collider.radius <= 0;
      } else if (shape === 'Capsule') {
        badCollider =
          !Number.isFinite(ent.collider.radius) ||
          ent.collider.radius <= 0 ||
          !Number.isFinite(ent.collider.height) ||
          ent.collider.height <= 0;
      } else {
        const s = ent.collider.size;
        badCollider =
          !Array.isArray(s) ||
          !Number.isFinite(s[0]) ||
          !Number.isFinite(s[1]) ||
          !Number.isFinite(s[2]) ||
          s[0] <= 0 ||
          s[1] <= 0 ||
          s[2] <= 0;
      }
      if (badCollider) {
        issues.push({
          id: `zero-collider-${ent.id}`,
          severity: 'Warning',
          category: 'Physics',
          message: `Entity '${ent.name}' has non-positive ${shape} collider dimensions.`,
          entityId: ent.id,
        });
      }
    }

    if (ent.aiBrain?.enabled && !ent.navMeshAgent) {
      issues.push({
        id: `ai-missing-nav-${ent.id}`,
        severity: 'Warning',
        category: 'Script',
        message: `Entity '${ent.name}' has AI Brain enabled without a NavMeshAgent component.`,
        entityId: ent.id,
      });
    }
  }

  return issues;
}

export function diffScenes(
  baseScene: SceneDocument,
  currentScene: SceneDocument,
): SceneDiffReport {
  const baseById = new Map(baseScene.entities.map((e) => [e.id, e]));
  const curById = new Map(currentScene.entities.map((e) => [e.id, e]));

  const added: Array<{ id: string; name: string }> = [];
  const removed: Array<{ id: string; name: string }> = [];
  const modified: SceneDiffEntityChange[] = [];

  for (const cur of currentScene.entities) {
    const prev = baseById.get(cur.id);
    if (!prev) {
      added.push({ id: cur.id, name: cur.name });
      continue;
    }

    const keys = new Set([
      ...Object.keys(prev),
      ...Object.keys(cur),
    ]) as Set<keyof EntityData>;
    const changedKeys: string[] = [];
    for (const k of keys) {
      if (stableStringify(prev[k]) !== stableStringify(cur[k])) {
        changedKeys.push(String(k));
      }
    }
    if (changedKeys.length > 0) {
      modified.push({
        entityId: cur.id,
        entityName: cur.name,
        changedKeys,
      });
    }
  }

  for (const prev of baseScene.entities) {
    if (!curById.has(prev.id)) {
      removed.push({ id: prev.id, name: prev.name });
    }
  }

  const environmentChanged =
    stableStringify(clampEnvironmentSettings(baseScene.environment)) !==
    stableStringify(clampEnvironmentSettings(currentScene.environment));

  return {
    hasChanges:
      added.length > 0 ||
      removed.length > 0 ||
      modified.length > 0 ||
      environmentChanged,
    added,
    removed,
    modified,
    environmentChanged,
  };
}
