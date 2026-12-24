import { CSharpRuntime } from '../scripting/csharpRuntime';
import { compileShaderGraph } from '../graphics/shaderGraph';
import { AssetEntry, SceneDocument, ScriptAssetFile } from '../core/types';

export type HealthSeverity = 'Critical' | 'Error' | 'Warning' | 'Info';

export interface ProjectHealthIssue {
  id: string;
  severity: HealthSeverity;
  category: 'Scene' | 'Camera' | 'Rendering' | 'Assets' | 'C# Script' | 'Physics' | 'Animation';
  title: string;
  detail: string;
  entityId?: string;
  scriptFilename?: string;
  fixable?: boolean;
  fixAction?: 'enablePrimaryCamera' | 'fixCameraClip' | 'clampMaterial' | 'enableShadows' | 'fixRigSetup';
}

export interface ProjectHealthReport {
  checkedAt: string;
  score: number;
  criticalCount: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  issues: ProjectHealthIssue[];
}

function normalizeAssetKey(p: string): string {
  return p.replace(/\\/g, '/').replace(/^Assets\//i, '').toLowerCase();
}

export function analyzeProjectHealth(
  scene: SceneDocument,
  assetsList: AssetEntry[],
  scripts: ScriptAssetFile[],
  csharpRuntime?: CSharpRuntime,
): ProjectHealthReport {
  const issues: ProjectHealthIssue[] = [];
  const knownAssetKeys = new Set<string>(assetsList.map((a) => normalizeAssetKey(a.path || a.name)));
  const knownScriptClasses = new Set<string>(scripts.map((s) => s.className));

  // 1. Primary camera check
  const activePrimaryCams = scene.entities.filter(
    (e) => e.active && e.camera?.enabled && e.camera.primary,
  );
  if (activePrimaryCams.length === 0) {
    const anyCamera = scene.entities.find((e) => e.camera);
    issues.push({
      id: 'missing-primary-camera',
      severity: 'Warning',
      category: 'Camera',
      title: 'No Active Primary Camera',
      detail: 'Game Preview and standalone exports expect an active primary Camera entity.',
      entityId: anyCamera?.id,
      fixable: Boolean(anyCamera),
      fixAction: anyCamera ? 'enablePrimaryCamera' : undefined,
    });
  }

  // 2. Duplicate entity names
  const seenNames = new Map<string, string>();
  for (const ent of scene.entities) {
    const existingId = seenNames.get(ent.name);
    if (existingId) {
      issues.push({
        id: `dup-name-${ent.id}`,
        severity: 'Info',
        category: 'Scene',
        title: `Duplicate Entity Name '${ent.name}'`,
        detail: 'Duplicate names can make FindByName queries ambiguous in C# scripts.',
        entityId: ent.id,
      });
    } else {
      seenNames.set(ent.name, ent.id);
    }
  }

  // 3. Per-entity checks
  for (const ent of scene.entities) {
    if (ent.camera) {
      if (ent.camera.nearClip <= 0 || ent.camera.nearClip >= ent.camera.farClip) {
        issues.push({
          id: `cam-clip-${ent.id}`,
          severity: 'Error',
          category: 'Camera',
          title: `Invalid Camera Clip Planes on '${ent.name}'`,
          detail: `nearClip (${ent.camera.nearClip}) must be > 0 and < farClip (${ent.camera.farClip}).`,
          entityId: ent.id,
          fixable: true,
          fixAction: 'fixCameraClip',
        });
      }
    }

    if (ent.meshRenderer) {
      const mr = ent.meshRenderer;
      if (
        mr.roughness < 0 ||
        mr.roughness > 1 ||
        mr.metallic < 0 ||
        mr.metallic > 1 ||
        !Number.isFinite(mr.emissiveStrength)
      ) {
        issues.push({
          id: `pbr-bounds-${ent.id}`,
          severity: 'Warning',
          category: 'Rendering',
          title: `Out-of-Range PBR Parameters on '${ent.name}'`,
          detail: 'Metallic and roughness should remain within [0.0, 1.0].',
          entityId: ent.id,
          fixable: true,
          fixAction: 'clampMaterial',
        });
      }

      if (mr.meshType === 'ImportedMesh' && mr.meshAssetPath && knownAssetKeys.size > 0) {
        const key = normalizeAssetKey(mr.meshAssetPath);
        if (!knownAssetKeys.has(key) && !mr.meshAssetPath.startsWith('/')) {
          issues.push({
            id: `missing-mesh-${ent.id}`,
            severity: 'Error',
            category: 'Assets',
            title: `Missing Mesh Asset on '${ent.name}'`,
            detail: `Asset '${mr.meshAssetPath}' was not found in the project Assets directory.`,
            entityId: ent.id,
          });
        }
      }

      if (mr.shaderGraph) {
        const compiled = compileShaderGraph(mr.shaderGraph);
        if (!compiled.valid) {
          issues.push({
            id: `shader-err-${ent.id}`,
            severity: 'Error',
            category: 'Rendering',
            title: `Shader Graph Error on '${ent.name}'`,
            detail: compiled.errors[0] || 'Shader graph failed compilation.',
            entityId: ent.id,
          });
        }
      }
    }

    if (ent.script?.enabled && ent.script.className) {
      const cls = ent.script.className;
      const inScripts = knownScriptClasses.has(cls);
      const compiledInVm = csharpRuntime ? csharpRuntime.hasClass(cls) : inScripts;
      if (!inScripts && !compiledInVm) {
        issues.push({
          id: `missing-script-${ent.id}`,
          severity: 'Error',
          category: 'C# Script',
          title: `Missing C# Class '${cls}' on '${ent.name}'`,
          detail: 'Attached C# OrvexBehaviour class is not loaded or compiled in Scripts/.',
          entityId: ent.id,
        });
      }
    }

    if (ent.rigidbody && !ent.collider) {
      issues.push({
        id: `rb-no-col-${ent.id}`,
        severity: 'Info',
        category: 'Physics',
        title: `Rigidbody Without Collider on '${ent.name}'`,
        detail: 'Dynamic or Kinematic rigidbodies generally need a Collider for surface contact.',
        entityId: ent.id,
      });
    }

    if (ent.animator?.enabled) {
      const anim = ent.animator;
      const hasAnyClip = Boolean(
        (anim.clipNames && anim.clipNames.length > 0) ||
          (anim.keyframes && anim.keyframes.length > 0) ||
          anim.activeSkeletalClip,
      );
      if (anim.playing && !hasAnyClip) {
        issues.push({
          id: `rig-missing-clip-${ent.id}`,
          severity: 'Warning',
          category: 'Animation',
          title: `Animator Playing Without Clips on '${ent.name}'`,
          detail: 'Assign a default animation clip or keyframes so Play Mode animates cleanly.',
          entityId: ent.id,
          fixable: true,
          fixAction: 'fixRigSetup',
        });
      }
      if (anim.retargetingEnabled && (!anim.retargetBoneMap?.Hips || !anim.retargetBoneMap?.Head)) {
        issues.push({
          id: `rig-missing-alias-${ent.id}`,
          severity: 'Warning',
          category: 'Animation',
          title: `Incomplete Retarget Bone Aliases on '${ent.name}'`,
          detail: 'Humanoid retargeting needs Hips and Head bone aliases for consistent limb mapping.',
          entityId: ent.id,
          fixable: true,
          fixAction: 'fixRigSetup',
        });
      }
      if (anim.rootMotion && !ent.collider && !ent.characterController) {
        issues.push({
          id: `rig-rootmotion-col-${ent.id}`,
          severity: 'Warning',
          category: 'Animation',
          title: `Root Motion Without Collider on '${ent.name}'`,
          detail: 'Root motion entities need a Capsule Collider or CharacterController for floor grounding.',
          entityId: ent.id,
          fixable: true,
          fixAction: 'fixRigSetup',
        });
      }
    }
  }

  // 4. C# Script diagnostics check
  if (csharpRuntime) {
    for (const sc of scripts) {
      const res = csharpRuntime.compileScriptSource(sc.filename, sc.content);
      if (!res.success) {
        issues.push({
          id: `cs-diag-${sc.filename}`,
          severity: 'Critical',
          category: 'C# Script',
          title: `C# Compile Error in ${sc.filename}`,
          detail: res.diagnostics[0]?.message ?? 'Compilation failed.',
          scriptFilename: sc.filename,
        });
      }
    }
  }

  // 5. Shadows off in Advanced HDR check
  if (scene.environment?.postProcess?.lightingMode === 'AdvancedHDR' && !scene.environment.shadows?.enabled) {
    issues.push({
      id: 'hdr-shadows-off',
      severity: 'Warning',
      category: 'Rendering',
      title: 'Advanced HDR Running With Shadows Disabled',
      detail: 'Enable Real-Time Shadows to get full depth and contact grounding in Advanced HDR.',
      fixable: true,
      fixAction: 'enableShadows',
    });
  }

  const criticalCount = issues.filter((i) => i.severity === 'Critical').length;
  const errorCount = issues.filter((i) => i.severity === 'Error').length;
  const warningCount = issues.filter((i) => i.severity === 'Warning').length;
  const infoCount = issues.filter((i) => i.severity === 'Info').length;

  const penalty = criticalCount * 28 + errorCount * 15 + warningCount * 6 + infoCount * 2;
  const score = Math.max(0, Math.min(100, 100 - penalty));

  return {
    checkedAt: new Date().toTimeString().slice(0, 8),
    score,
    criticalCount,
    errorCount,
    warningCount,
    infoCount,
    issues,
  };
}

export function applyHealthFix(
  scene: SceneDocument,
  issue: ProjectHealthIssue,
): SceneDocument {
  if (!issue.fixable || !issue.fixAction) return scene;

  if (issue.fixAction === 'enableShadows' && scene.environment) {
    const isCore = scene.environment.renderMode === '3DCore';
    return {
      ...scene,
      environment: {
        ...scene.environment,
        shadows: {
          ...scene.environment.shadows,
          enabled: true,
          preset:
            scene.environment.shadows.preset === 'Off'
              ? isCore
                ? 'Medium'
                : 'High'
              : scene.environment.shadows.preset,
        },
      },
    };
  }

  if (!issue.entityId) return scene;

  return {
    ...scene,
    entities: scene.entities.map((ent) => {
      if (ent.id !== issue.entityId) return ent;
      if (issue.fixAction === 'enablePrimaryCamera' && ent.camera) {
        return {
          ...ent,
          active: true,
          camera: { ...ent.camera, enabled: true, primary: true },
        };
      }
      if (issue.fixAction === 'fixCameraClip' && ent.camera) {
        const nearClip = Math.max(0.05, ent.camera.nearClip > 0 ? ent.camera.nearClip : 0.1);
        const farClip = Math.max(nearClip + 25, ent.camera.farClip);
        return {
          ...ent,
          camera: { ...ent.camera, nearClip, farClip },
        };
      }
      if (issue.fixAction === 'clampMaterial' && ent.meshRenderer) {
        return {
          ...ent,
          meshRenderer: {
            ...ent.meshRenderer,
            roughness: Math.max(0, Math.min(1, ent.meshRenderer.roughness)),
            metallic: Math.max(0, Math.min(1, ent.meshRenderer.metallic)),
            emissiveStrength: Number.isFinite(ent.meshRenderer.emissiveStrength)
              ? Math.max(0, ent.meshRenderer.emissiveStrength)
              : 0,
          },
        };
      }
      if (issue.fixAction === 'fixRigSetup' && ent.animator) {
        const boneNames = (ent.animator.skeletonBones ?? []).map((b) => b.name);
        const findBone = (pattern: RegExp, fallback: string) =>
          boneNames.find((n) => pattern.test(n)) ?? fallback;
        const nextAnim = {
          ...ent.animator,
          activeSkeletalClip:
            ent.animator.activeSkeletalClip || ent.animator.clipNames?.[0] || ent.animator.currentState || 'Idle',
          clipNames:
            ent.animator.clipNames && ent.animator.clipNames.length > 0
              ? ent.animator.clipNames
              : ['Idle', 'Walk', 'Run'],
          ...(ent.animator.retargetingEnabled
            ? {
                retargetBoneMap: {
                  Hips: ent.animator.retargetBoneMap?.Hips || findBone(/hips|pelvis|root/i, 'Hips'),
                  Head: ent.animator.retargetBoneMap?.Head || findBone(/head/i, 'Head'),
                  RightUpperArm:
                    ent.animator.retargetBoneMap?.RightUpperArm || findBone(/right.*arm|r_upperarm/i, 'RightUpperArm'),
                  LeftFoot: ent.animator.retargetBoneMap?.LeftFoot || findBone(/left.*foot|l_foot/i, 'LeftFoot'),
                  ...ent.animator.retargetBoneMap,
                },
              }
            : {}),
        };
        const needsCollider = ent.animator.rootMotion && !ent.collider && !ent.characterController;
        return {
          ...ent,
          animator: nextAnim,
          ...(needsCollider
            ? {
                collider: {
                  enabled: true,
                  shape: 'Capsule' as const,
                  center: [0, 0.9, 0] as [number, number, number],
                  size: [0.6, 1.8, 0.6] as [number, number, number],
                  radius: 0.35,
                  height: 1.8,
                  isTrigger: false,
                  friction: 0.5,
                  bounciness: 0.0,
                },
              }
            : {}),
        };
      }
      return ent;
    }),
  };
}
