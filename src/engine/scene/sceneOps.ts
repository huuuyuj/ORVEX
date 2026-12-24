import { clampEnvironmentSettings, createDefaultEnvironmentSettings } from '../graphics/environment';
import { terrainHeightAt } from '../physics/physicsWorld';
import {
  CURRENT_SCENE_SCHEMA_VERSION,
  migrateSceneDocument,
} from './sceneSerialization';
import { clampUiElement } from './uiLayout';
import {
  ComponentKey,
  EntityData,
  MeshRendererComponent,
  PrimitiveMeshType,
  ProjectRenderMode,
  SceneDocument,
} from '../core/types';

let uuidCounter = 0x200;

export function generateUuidHex(): string {
  uuidCounter += 1;
  const rand = Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, '0');
  const seq = uuidCounter.toString(16).padStart(8, '0');
  return `${seq}${rand}`;
}

export function createDefaultMeshRenderer(
  meshType: PrimitiveMeshType = 'Cube',
): MeshRendererComponent {
  return {
    enabled: true,
    meshType,
    meshAssetPath: '',
    materialAssetPath: '',
    albedoTexturePath: '',
    normalMapPath: '',
    roughnessMapPath: '',
    metallicMapPath: '',
    aoMapPath: '',
    emissiveMapPath: '',
    videoTexturePath: '',
    skeletonBoneCount: 0,
    albedoColor:
      meshType === 'WaterPlane'
        ? [0.08, 0.42, 0.48, 0.92]
        : meshType === 'Terrain'
        ? [0.27, 0.39, 0.25, 1.0]
        : meshType === 'ClothBanner'
        ? [0.85, 0.24, 0.2, 1.0]
        : [0.82, 0.84, 0.88, 1.0],
    metallic: meshType === 'Terrain' ? 0.02 : 0.15,
    roughness: meshType === 'WaterPlane' ? 0.12 : meshType === 'Terrain' ? 0.88 : 0.42,
    clearcoat: meshType === 'WaterPlane' ? 0.8 : 0.0,
    normalStrength: 1.0,
    textureTiling: meshType === 'Terrain' ? [6, 6] : [1, 1],
    emissiveColor: [0, 0, 0],
    emissiveStrength: 0,
    castShadows: meshType !== 'WaterPlane',
    receiveShadows: true,
    doubleSided: meshType === 'Plane' || meshType === 'ClothBanner',
  };
}

export function createDefaultComponent(key: ComponentKey): Partial<EntityData> {
  switch (key) {
    case 'meshRenderer':
      return { meshRenderer: createDefaultMeshRenderer('Cube') };
    case 'camera':
      return {
        camera: {
          enabled: true,
          primary: false,
          fov: 60,
          nearClip: 0.1,
          farClip: 500,
          clearColor: [0.08, 0.09, 0.12, 1.0],
          followTargetId: null,
          followOffset: [0, 2.8, 6.2],
          followDamping: 6.5,
          lookAtTarget: true,
        },
      };
    case 'directionalLight':
      return {
        directionalLight: {
          enabled: true,
          color: [1.0, 0.97, 0.93],
          intensity: 2.0,
          castShadows: true,
          useKelvin: true,
          kelvin: 5600,
          shadowSoftness: 0.16,
          shadowBias: 0.00018,
        },
      };
    case 'pointLight':
      return {
        pointLight: {
          enabled: true,
          color: [0.35, 0.72, 1.0],
          intensity: 3.5,
          range: 12,
          castShadows: false,
          useKelvin: false,
          kelvin: 4200,
          shadowSoftness: 0.5,
          shadowBias: 0.0005,
          staticShadow: false,
        },
      };
    case 'spotLight':
      return {
        spotLight: {
          enabled: true,
          color: [1.0, 0.88, 0.72],
          intensity: 5.5,
          range: 18,
          innerConeDeg: 18,
          outerConeDeg: 38,
          castShadows: true,
          useKelvin: true,
          kelvin: 4800,
          shadowSoftness: 0.65,
          shadowBias: 0.0005,
          staticShadow: false,
        },
      };
    case 'lightProbe':
      return {
        lightProbe: {
          enabled: true,
          intensity: 1.0,
          range: 14,
          skyTint: [0.45, 0.65, 0.95],
          groundTint: [0.28, 0.24, 0.2],
          probeResolution: 64,
        },
      };
    case 'reflectionProbe':
      return {
        reflectionProbe: {
          enabled: true,
          mode: 'LocalCubemap',
          boxSize: [10, 6, 10],
          resolution: 128,
          intensity: 1.0,
          blendDistance: 1.5,
          updateEveryFrame: false,
        },
      };
    case 'fogVolume':
      return {
        fogVolume: {
          enabled: true,
          shape: 'Box',
          size: [10, 5, 10],
          density: 0.22,
          scatterColor: [0.64, 0.78, 0.94],
          lightAbsorption: 0.45,
          anisotropy: 0.52,
        },
      };
    case 'spline':
      return {
        spline: {
          enabled: true,
          kind: 'Road',
          closed: false,
          width: 2.6,
          segmentsPerSpan: 12,
          snapToTerrain: true,
          controlPoints: [
            { position: [-6, 0, -4], handleIn: [-7.5, 0, -4], handleOut: [-3.5, 0, -2] },
            { position: [0, 0, 0], handleIn: [-2.5, 0, -1], handleOut: [2.5, 0, 1] },
            { position: [6, 0, 4], handleIn: [3.5, 0, 2], handleOut: [7.5, 0, 4] },
          ],
        },
      };
    case 'greybox':
      return {
        greybox: {
          enabled: true,
          faceExtrudeDepth: 0.5,
          insetAmount: 0.12,
          bevelAmount: 0.06,
          booleanOp: 'Union',
          targetBooleanEntityId: null,
        },
      };
    case 'ropeVerlet':
      return {
        ropeVerlet: {
          enabled: true,
          endEntityId: null,
          endOffset: [4, 0, 0],
          segmentCount: 14,
          slack: 0.45,
          gravityScale: 1.0,
          windSensitivity: 0.35,
          thickness: 0.06,
          color: [0.68, 0.52, 0.34],
        },
      };
    case 'rigidbody':
      return {
        rigidbody: {
          enabled: true,
          bodyType: 'Dynamic',
          mass: 1.0,
          drag: 0.05,
          angularDrag: 0.25,
          useGravity: true,
          useBuoyancy: false,
          buoyancyDensity: 0.55,
          applyWind: false,
          freezeRotation: [false, false, false],
          velocity: [0, 0, 0],
          angularVelocity: [0, 0, 0],
        },
      };
    case 'collider':
      return {
        collider: {
          enabled: true,
          shape: 'Box',
          size: [1, 1, 1],
          center: [0, 0, 0],
          radius: 0.5,
          height: 1.0,
          isTrigger: false,
          layer: 0,
          collisionMask: 0xffff,
          material: {
            dynamicFriction: 0.45,
            staticFriction: 0.55,
            restitution: 0.35,
          },
        },
      };
    case 'joint':
      return {
        joint: {
          enabled: true,
          jointType: 'Spring',
          connectedEntityId: null,
          restLength: 2.5,
          stiffness: 45,
          damping: 4,
        },
      };
    case 'cloth':
      return {
        cloth: {
          enabled: true,
          gridWidth: 8,
          gridHeight: 6,
          spacing: 0.24,
          stiffness: 0.88,
          damping: 0.04,
          windScale: 1.0,
        },
      };
    case 'softBody':
      return {
        softBody: {
          enabled: true,
          stiffness: 0.72,
          damping: 0.08,
          pressure: 1.25,
          volumeConservation: 0.9,
          vertexResolution: 12,
        },
      };
    case 'vehicle':
      return {
        vehicle: {
          enabled: true,
          engineForce: 1850,
          brakeForce: 95,
          maxSteerDeg: 32,
          suspensionStiffness: 42,
          suspensionDamping: 5.5,
          suspensionRestLength: 0.45,
          wheelRadius: 0.38,
          gearRatio: 3.4,
          currentSpeedKmh: 0,
        },
      };
    case 'decal':
      return {
        decal: {
          enabled: true,
          albedoTexturePath: '',
          tint: [0.94, 0.42, 0.21, 0.92],
          projectionDepth: 0.35,
          opacity: 0.92,
          fadeDistance: 35,
        },
      };
    case 'lodGroup':
      return {
        lodGroup: {
          enabled: true,
          fadeMode: 'CrossFade',
          levels: [
            { maxDistance: 14, screenHeightRatio: 0.6, triangleRatio: 1.0 },
            { maxDistance: 32, screenHeightRatio: 0.28, triangleRatio: 0.5 },
            { maxDistance: 72, screenHeightRatio: 0.1, triangleRatio: 0.22 },
          ],
          activeLevel: 0,
        },
      };
    case 'postProcessVolume':
      return {
        postProcessVolume: {
          enabled: true,
          isGlobal: false,
          shape: 'Box',
          size: [8, 5, 8],
          blendDistance: 2.0,
          priority: 1,
          weight: 1.0,
          bloomIntensity: 0.22,
          ssrIntensity: 0.45,
          ssaoIntensity: 0.65,
          vignetteIntensity: 0.28,
          chromaticAberration: 0.16,
          colorSaturation: 1.15,
          colorContrast: 1.12,
          colorTemperature: 0.08,
          exposureCompensation: 0.15,
        },
      };
    case 'fluidEmitter':
      return {
        fluidEmitter: {
          enabled: true,
          maxParticles: 180,
          emissionRate: 36,
          particleRadius: 0.14,
          restDensity: 1.0,
          viscosity: 0.08,
          surfaceTension: 0.4,
          fluidColor: [0.16, 0.68, 0.96, 0.85],
          gravityScale: 1.0,
        },
      };
    case 'hitbox':
      return {
        hitbox: {
          enabled: true,
          role: 'Hitbox',
          shape: 'Box',
          offset: [0, 0, 0],
          size: [1.1, 1.1, 1.1],
          radius: 0.6,
          damage: 25,
          armorRating: 12,
          teamId: 1,
          activeFramesOnly: false,
          active: true,
        },
      };
    case 'netReplication':
      return {
        netReplication: {
          enabled: true,
          netId: Math.floor(1000 + Math.random() * 8999),
          ownerPeerId: 'server',
          priority: 2.0,
          updateRateHz: 20,
          relevancyRadius: 32,
          interpolate: true,
          clientPredicted: true,
          syncTransform: true,
          syncPhysics: true,
        },
      };
    case 'particleEmitter':
      return {
        particleEmitter: {
          enabled: true,
          maxParticles: 140,
          emissionRate: 32,
          burstCount: 0,
          lifetime: 1.8,
          startSpeed: 2.8,
          startSize: 0.14,
          endSize: 0.03,
          gravityScale: 0.35,
          spreadDeg: 28,
          shape: 'Cone',
          blendMode: 'Additive',
          loop: true,
          playing: true,
          startColor: [1.0, 0.62, 0.22, 1.0],
          endColor: [0.95, 0.2, 0.08, 0.0],
        },
      };
    case 'animator':
      return {
        animator: {
          enabled: true,
          playing: true,
          controllerName: 'DefaultStateMachine',
          currentState: 'Idle',
          speed: 1.0,
          blendWeight: 0.0,
          rootMotion: false,
          normalizedTime: 0.0,
          curveMode: 'Linear',
          blendTreeMode: 'Blend1D',
          blendParamX: 0.0,
          blendParamY: 0.0,
          additiveLayerClip: '',
          additiveWeight: 0.0,
          ikEnabled: false,
          ikTargetEntityId: null,
          ikWeight: 0.75,
          springMotionEnabled: false,
          springStiffness: 120,
          springDamping: 14,
          showSkeleton: false,
          clipNames: ['Idle', 'Walk', 'Run', 'Jump', 'Attack'],
          activeSkeletalClip: 'Idle',
          crossFadeDuration: 0.25,
          parameterDefs: [
            { name: 'Speed', type: 'float', defaultValue: 0 },
            { name: 'IsGrounded', type: 'bool', defaultValue: true },
            { name: 'Attack', type: 'trigger', defaultValue: false },
          ],
          parameters: { Speed: 0, IsGrounded: true, Attack: false },
          states: [
            { id: 'st_idle', name: 'Idle', clipName: 'Idle', speed: 1, loop: true, x: 90, y: 110, isDefault: true },
            { id: 'st_walk', name: 'Walk', clipName: 'Walk', speed: 1, loop: true, x: 320, y: 70 },
            { id: 'st_run', name: 'Run', clipName: 'Run', speed: 1.25, loop: true, x: 560, y: 70 },
            { id: 'st_jump', name: 'Jump', clipName: 'Jump', speed: 1, loop: false, x: 320, y: 220 },
          ],
          transitions: [
            { id: 'tr_1', fromState: 'Idle', toState: 'Walk', conditionParam: 'Speed', operator: '>', threshold: 0.2, duration: 0.2 },
            { id: 'tr_2', fromState: 'Walk', toState: 'Idle', conditionParam: 'Speed', operator: '<', threshold: 0.15, duration: 0.2 },
            { id: 'tr_3', fromState: 'Walk', toState: 'Run', conditionParam: 'Speed', operator: '>', threshold: 3.5, duration: 0.18 },
            { id: 'tr_4', fromState: 'Run', toState: 'Walk', conditionParam: 'Speed', operator: '<', threshold: 3.4, duration: 0.2 },
            { id: 'tr_5', fromState: '*', toState: 'Jump', conditionParam: 'IsGrounded', operator: '==', threshold: 0, duration: 0.12 },
            { id: 'tr_6', fromState: 'Jump', toState: 'Idle', conditionParam: 'IsGrounded', operator: '==', threshold: 1, duration: 0.18 },
          ],
          events: [],
          keyframes: [],
        },
      };
    case 'characterController':
      return {
        characterController: {
          enabled: true,
          moveSpeed: 5.5,
          sprintMultiplier: 1.65,
          jumpForce: 6.2,
          slopeLimitDeg: 45,
          stepOffset: 0.35,
          radius: 0.4,
          height: 1.8,
          grounded: false,
          moveVelocity: [0, 0, 0],
        },
      };
    case 'audioSource':
      return {
        audioSource: {
          enabled: true,
          clipPath: '',
          volume: 0.8,
          pitch: 1.0,
          loop: false,
          playOnAwake: true,
          spatial3D: true,
          minDistance: 1.0,
          maxDistance: 28.0,
        },
      };
    case 'audioReverbZone':
      return {
        audioReverbZone: {
          enabled: true,
          preset: 'Hallway',
          minDistance: 3.0,
          maxDistance: 14.0,
          wetLevel: 0.45,
          decaySeconds: 1.65,
        },
      };
    case 'videoPlayer':
      return {
        videoPlayer: {
          enabled: true,
          videoPath: '',
          playOnAwake: true,
          loop: true,
          volume: 0.8,
          playbackSpeed: 1.0,
          muted: false,
        },
      };
    case 'script':
      return {
        script: {
          enabled: true,
          className: 'HeroController',
          scriptAssetPath: '',
          speed: 45,
          amplitude: 0.5,
          phaseOffset: 0,
          serializedValues: {},
        },
      };
    case 'uiCanvas':
      return {
        uiCanvas: {
          enabled: true,
          renderMode: 'ScreenSpaceOverlay',
          scaleMode: 'ScaleWithScreenSize',
          referenceResolution: [1280, 720],
          sortOrder: 0,
          worldScale: 1.0,
        },
      };
    case 'uiElement':
      return {
        uiElement: {
          enabled: true,
          kind: 'Panel',
          anchor: 'TopLeft',
          offset: [24, 56],
          size: [220, 48],
          text: 'HUD Element',
          fontSize: 14,
          color: [0.95, 0.97, 1.0, 1.0],
          bgColor: [0.07, 0.09, 0.12, 0.82],
          borderColor: [1.0, 1.0, 1.0, 0.14],
          borderRadius: 6,
          opacity: 1.0,
          zIndex: 0,
          progress: 0.75,
          onClickScriptMethod: '',
          interactive: false,
          worldOffsetY: 1.6,
        },
      };
    case 'navMeshAgent':
      return {
        navMeshAgent: {
          enabled: true,
          speed: 3.6,
          angularSpeed: 240,
          stoppingDistance: 0.65,
          autoBraking: true,
          destination: null,
          currentPath: [],
          remainingDistance: 0,
          avoidanceEnabled: true,
          avoidanceRadius: 0.6,
          maxAvoidanceForce: 4.5,
        },
      };
    case 'navObstacle':
      return {
        navObstacle: {
          enabled: true,
          shape: 'Box',
          size: [1.5, 2.0, 1.5],
          radius: 0.9,
          carveOnlyWhenStationary: false,
        },
      };
    case 'health':
      return {
        health: {
          enabled: true,
          maxHp: 100,
          currentHp: 100,
          armor: 10,
          shield: 0,
          maxShield: 50,
          regenPerSec: 0,
          teamId: 0,
          invulnerable: false,
          onDeathAction: 'Deactivate',
          respawnDelaySec: 4.0,
        },
      };
    case 'inventory':
      return {
        inventory: {
          enabled: true,
          capacity: 12,
          currency: 0,
          items: [],
        },
      };
    case 'interactable':
      return {
        interactable: {
          enabled: true,
          kind: 'Pickup',
          promptText: '[E] Interact',
          range: 2.8,
          cooldownSec: 0.8,
          oneShot: true,
          triggered: false,
          grantItemId: 'medkit_01',
          grantItemName: 'Field Medkit',
          grantQty: 1,
          healAmount: 25,
          currencyReward: 10,
        },
      };
    case 'aiBrain':
      return {
        aiBrain: {
          enabled: true,
          behaviorMode: 'ChaseAndAttack',
          targetTag: 'Player',
          sightRange: 14,
          sightFovDeg: 110,
          hearingRadius: 7.5,
          patrolWaypoints: [
            [-4, 0, 0],
            [4, 0, 0],
            [4, 0, 4],
          ],
          attackRange: 2.1,
          attackDamage: 12,
          attackCooldownSec: 1.4,
          alertState: 'Patrol',
          activeWaypointIdx: 0,
          lastKnownTargetPos: null,
          attackTimerSec: 0,
        },
      };
    case 'visualScript':
      return {
        visualScript: {
          enabled: true,
          graphName: 'SpinTurretGraph',
          presetId: 'SpinTurret',
          variables: {},
          lastActiveNodeIds: [],
        },
      };
    case 'combatActor':
      return {
        combatActor: {
          enabled: true,
          factionId: 'Player',
          inputBufferWindowMs: 180,
          comboChain: [
            {
              id: 'atk_1',
              name: 'Light Slash I',
              startupMs: 90,
              activeMs: 140,
              recoveryMs: 210,
              cancelWindowStartMs: 170,
              damage: 22,
              hitStopMs: 45,
              cameraTrauma: 0.22,
            },
            {
              id: 'atk_2',
              name: 'Cross Cleave II',
              startupMs: 110,
              activeMs: 160,
              recoveryMs: 250,
              cancelWindowStartMs: 210,
              damage: 34,
              hitStopMs: 65,
              cameraTrauma: 0.38,
            },
            {
              id: 'atk_3',
              name: 'Heavy Finisher III',
              startupMs: 150,
              activeMs: 190,
              recoveryMs: 360,
              cancelWindowStartMs: 320,
              damage: 58,
              hitStopMs: 95,
              cameraTrauma: 0.65,
            },
          ],
          activeStatuses: [],
        },
      };
    case 'dialogueGraph':
      return {
        dialogueGraph: {
          enabled: true,
          startNodeId: 'dlg_start',
          nodes: [
            {
              id: 'dlg_start',
              speaker: 'Watchman',
              text: 'The ridge road is flooded. Need supplies or intel?',
              x: 40,
              y: 60,
              choices: [
                { id: 'c_intel', label: 'Ask about the ridge', nextNodeId: 'dlg_intel' },
                { id: 'c_leave', label: 'Leave', nextNodeId: null },
              ],
            },
            {
              id: 'dlg_intel',
              speaker: 'Watchman',
              text: 'Signal beacons north of the ruins are still active.',
              x: 320,
              y: 40,
              choices: [
                { id: 'c_done', label: 'Understood', nextNodeId: null },
              ],
            },
          ],
        },
      };
    case 'windZone':
      return {
        windZone: {
          enabled: true,
          mode: 'Directional',
          strength: 4.5,
          turbulence: 0.35,
          radius: 12,
          direction: [1, 0.1, 0.4],
        },
      };
    case 'smartObject':
      return {
        smartObject: {
          enabled: true,
          interactionType: 'Campfire',
          maxSlots: 3,
          occupiedByEntityIds: [],
          utilityGain: 0.45,
          durationSec: 4.0,
        },
      };
  }
}

export function sanitizeEntityData(entity: EntityData): EntityData {
  const fin = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  const rawPos = Array.isArray(entity.transform?.position) ? entity.transform.position : [0, 0, 0];
  const rawRot = Array.isArray(entity.transform?.rotation) ? entity.transform.rotation : [0, 0, 0];
  const rawScl = Array.isArray(entity.transform?.scale) ? entity.transform.scale : [1, 1, 1];
  const next: EntityData = {
    ...entity,
    id: typeof entity.id === 'string' && entity.id.trim() ? entity.id : generateUuidHex(),
    name: typeof entity.name === 'string' && entity.name.trim() ? entity.name : 'Entity',
    active: entity.active !== false,
    transform: {
      position: [fin(rawPos[0], 0), fin(rawPos[1], 0), fin(rawPos[2], 0)],
      rotation: [fin(rawRot[0], 0), fin(rawRot[1], 0), fin(rawRot[2], 0)],
      scale: [
        Math.max(0.01, fin(rawScl[0], 1)),
        Math.max(0.01, fin(rawScl[1], 1)),
        Math.max(0.01, fin(rawScl[2], 1)),
      ],
    },
  };

  if (next.meshRenderer) {
    const tileRaw = next.meshRenderer.textureTiling;
    const tileX = Array.isArray(tileRaw) && Number.isFinite(tileRaw[0]) ? Math.max(0.1, Math.min(32, tileRaw[0])) : 1;
    const tileY = Array.isArray(tileRaw) && Number.isFinite(tileRaw[1]) ? Math.max(0.1, Math.min(32, tileRaw[1])) : 1;
    next.meshRenderer = {
      ...next.meshRenderer,
      materialPresetId: next.meshRenderer.materialPresetId || undefined,
      albedoTexturePath: next.meshRenderer.albedoTexturePath ?? '',
      normalMapPath: next.meshRenderer.normalMapPath ?? '',
      roughnessMapPath: next.meshRenderer.roughnessMapPath ?? '',
      metallicMapPath: next.meshRenderer.metallicMapPath ?? '',
      aoMapPath: next.meshRenderer.aoMapPath ?? '',
      emissiveMapPath: next.meshRenderer.emissiveMapPath ?? '',
      videoTexturePath: next.meshRenderer.videoTexturePath ?? '',
      metallic: Math.max(0, Math.min(1, next.meshRenderer.metallic ?? 0.15)),
      roughness: Math.max(0.06, Math.min(1, next.meshRenderer.roughness ?? 0.42)),
      clearcoat: Math.max(0, Math.min(1, next.meshRenderer.clearcoat ?? 0)),
      normalStrength: Math.max(0, Math.min(3, next.meshRenderer.normalStrength ?? 1)),
      textureTiling: [tileX, tileY],
      emissiveStrength: Math.max(0, Math.min(20, next.meshRenderer.emissiveStrength ?? 0)),
      doubleSided: Boolean(next.meshRenderer.doubleSided),
    };
  }

  if (next.camera) {
    const near = Math.max(0.01, Math.min(50, fin(next.camera.nearClip, 0.1)));
    const far = Math.max(near + 0.5, Math.min(10000, fin(next.camera.farClip, 500)));
    next.camera = {
      ...next.camera,
      fov: Math.max(15, Math.min(130, fin(next.camera.fov, 60))),
      nearClip: near,
      farClip: far,
    };
  }

  if (next.rigidbody) {
    next.rigidbody = {
      ...next.rigidbody,
      mass: Math.max(0.01, fin(next.rigidbody.mass, 1)),
      drag: Math.max(0, fin(next.rigidbody.drag, 0.05)),
      angularDrag: Math.max(0, fin(next.rigidbody.angularDrag, 0.25)),
      buoyancyDensity: Math.max(0.1, Math.min(3.0, fin(next.rigidbody.buoyancyDensity, 0.55))),
      applyWind: Boolean(next.rigidbody.applyWind),
      freezeRotation: Array.isArray(next.rigidbody.freezeRotation)
        ? [
            Boolean(next.rigidbody.freezeRotation[0]),
            Boolean(next.rigidbody.freezeRotation[1]),
            Boolean(next.rigidbody.freezeRotation[2]),
          ]
        : [false, false, false],
    };
  }

  if (next.collider) {
    const rawSize = Array.isArray(next.collider.size) ? next.collider.size : [1, 1, 1];
    next.collider = {
      ...next.collider,
      size: [
        Math.max(0.01, fin(rawSize[0], 1)),
        Math.max(0.01, fin(rawSize[1], 1)),
        Math.max(0.01, fin(rawSize[2], 1)),
      ],
      radius: Math.max(0.01, fin(next.collider.radius, 0.5)),
      height: Math.max(0.02, fin(next.collider.height, 1.0)),
      layer: Math.max(0, Math.min(15, Math.round(fin(next.collider.layer, 0)))),
      collisionMask: Math.max(0, Math.min(0xffff, Math.round(fin(next.collider.collisionMask, 0xffff)))),
      material: next.collider.material ?? {
        dynamicFriction: 0.45,
        staticFriction: 0.55,
        restitution: 0.35,
      },
    };
  }

  if (next.pointLight) {
    next.pointLight = {
      ...next.pointLight,
      intensity: Math.max(0, next.pointLight.intensity),
      range: Math.max(0.25, next.pointLight.range),
      kelvin: Math.max(1500, Math.min(15000, next.pointLight.kelvin ?? 4200)),
      shadowSoftness: Math.max(0, Math.min(1, next.pointLight.shadowSoftness ?? 0.5)),
      shadowBias: Math.max(0.00001, Math.min(0.02, next.pointLight.shadowBias ?? 0.0005)),
    };
  }

  if (next.spotLight) {
    const inner = Math.max(1, Math.min(80, next.spotLight.innerConeDeg ?? 18));
    const outer = Math.max(inner + 1, Math.min(88, next.spotLight.outerConeDeg ?? 38));
    next.spotLight = {
      ...next.spotLight,
      intensity: Math.max(0, next.spotLight.intensity),
      range: Math.max(0.5, next.spotLight.range),
      innerConeDeg: inner,
      outerConeDeg: outer,
      kelvin: Math.max(1500, Math.min(15000, next.spotLight.kelvin ?? 4800)),
      shadowSoftness: Math.max(0, Math.min(1, next.spotLight.shadowSoftness ?? 0.65)),
      shadowBias: Math.max(0.00001, Math.min(0.02, next.spotLight.shadowBias ?? 0.0005)),
    };
  }

  if (next.lightProbe) {
    next.lightProbe = {
      ...next.lightProbe,
      intensity: Math.max(0, Math.min(5, next.lightProbe.intensity ?? 1)),
      range: Math.max(1, Math.min(120, next.lightProbe.range ?? 14)),
      probeResolution: Math.max(16, Math.min(256, next.lightProbe.probeResolution ?? 64)),
    };
  }

  if (next.directionalLight) {
    next.directionalLight = {
      ...next.directionalLight,
      intensity: Math.max(0, next.directionalLight.intensity),
      kelvin: Math.max(1500, Math.min(15000, next.directionalLight.kelvin ?? 5800)),
      shadowSoftness: Math.max(0, Math.min(1, next.directionalLight.shadowSoftness ?? 0.62)),
      shadowBias: Math.max(0.00001, Math.min(0.02, next.directionalLight.shadowBias ?? 0.0004)),
    };
  }

  if (next.animator) {
    next.animator = {
      ...next.animator,
      speed: Math.max(0, Math.min(10, next.animator.speed ?? 1)),
      blendWeight: Math.max(0, Math.min(1, next.animator.blendWeight ?? 0)),
      blendParamX: Math.max(-2, Math.min(2, next.animator.blendParamX ?? 0)),
      blendParamY: Math.max(-2, Math.min(2, next.animator.blendParamY ?? 0)),
      additiveWeight: Math.max(0, Math.min(1, next.animator.additiveWeight ?? 0)),
      ikWeight: Math.max(0, Math.min(1, next.animator.ikWeight ?? 0.75)),
      springStiffness: Math.max(5, Math.min(600, next.animator.springStiffness ?? 120)),
      springDamping: Math.max(0.5, Math.min(80, next.animator.springDamping ?? 14)),
    };
  }

  if (next.particleEmitter) {
    next.particleEmitter = {
      ...next.particleEmitter,
      maxParticles: Math.max(4, Math.min(2000, Math.round(next.particleEmitter.maxParticles ?? 120))),
      emissionRate: Math.max(0, Math.min(500, next.particleEmitter.emissionRate ?? 24)),
      burstCount: Math.max(0, Math.min(500, Math.round(next.particleEmitter.burstCount ?? 0))),
      lifetime: Math.max(0.1, Math.min(20, next.particleEmitter.lifetime ?? 1.7)),
      startSpeed: Math.max(0, Math.min(50, next.particleEmitter.startSpeed ?? 2.6)),
      startSize: Math.max(0.02, Math.min(5, next.particleEmitter.startSize ?? 0.14)),
      endSize: Math.max(0.01, Math.min(5, next.particleEmitter.endSize ?? 0.03)),
      gravityScale: Math.max(-5, Math.min(5, next.particleEmitter.gravityScale ?? 0.35)),
      spreadDeg: Math.max(0, Math.min(180, next.particleEmitter.spreadDeg ?? 28)),
      shape: next.particleEmitter.shape ?? 'Cone',
      blendMode: next.particleEmitter.blendMode ?? 'Additive',
      loop: next.particleEmitter.loop ?? true,
      playing: next.particleEmitter.playing ?? true,
      startColor: Array.isArray(next.particleEmitter.startColor)
        ? [
            fin(next.particleEmitter.startColor[0], 1),
            fin(next.particleEmitter.startColor[1], 0.7),
            fin(next.particleEmitter.startColor[2], 0.3),
            fin(next.particleEmitter.startColor[3], 1),
          ]
        : [1, 0.7, 0.3, 1],
      endColor: Array.isArray(next.particleEmitter.endColor)
        ? next.particleEmitter.endColor
        : [
            fin(next.particleEmitter.startColor?.[0], 1),
            fin(next.particleEmitter.startColor?.[1], 0.7) * 0.45,
            fin(next.particleEmitter.startColor?.[2], 0.3) * 0.25,
            0,
          ],
    };
  }

  if (next.audioSource) {
    const minDist = Math.max(0.1, next.audioSource.minDistance ?? 1);
    const maxDist = Math.max(minDist + 0.5, next.audioSource.maxDistance ?? 28);
    next.audioSource = {
      ...next.audioSource,
      volume: Math.max(0, Math.min(1, next.audioSource.volume ?? 0.8)),
      pitch: Math.max(0.25, Math.min(3, next.audioSource.pitch ?? 1)),
      minDistance: minDist,
      maxDistance: maxDist,
    };
  }

  if (next.audioReverbZone) {
    const minDist = Math.max(0.25, next.audioReverbZone.minDistance ?? 3);
    const maxDist = Math.max(minDist + 0.5, next.audioReverbZone.maxDistance ?? 14);
    next.audioReverbZone = {
      ...next.audioReverbZone,
      preset: next.audioReverbZone.preset ?? 'Hallway',
      minDistance: minDist,
      maxDistance: maxDist,
      wetLevel: Math.max(0, Math.min(1, next.audioReverbZone.wetLevel ?? 0.45)),
      decaySeconds: Math.max(0.2, Math.min(8, next.audioReverbZone.decaySeconds ?? 1.65)),
    };
  }

  if (next.videoPlayer) {
    next.videoPlayer = {
      ...next.videoPlayer,
      volume: Math.max(0, Math.min(1, next.videoPlayer.volume ?? 0.8)),
      playbackSpeed: Math.max(0, Math.min(4, next.videoPlayer.playbackSpeed ?? 1)),
    };
  }

  if (next.navMeshAgent) {
    next.navMeshAgent = {
      ...next.navMeshAgent,
      speed: Math.max(0.1, Math.min(30, next.navMeshAgent.speed ?? 3.6)),
      angularSpeed: Math.max(15, Math.min(720, next.navMeshAgent.angularSpeed ?? 240)),
      stoppingDistance: Math.max(0.05, Math.min(20, next.navMeshAgent.stoppingDistance ?? 0.65)),
      avoidanceEnabled: next.navMeshAgent.avoidanceEnabled ?? true,
      avoidanceRadius: Math.max(0.2, Math.min(5, next.navMeshAgent.avoidanceRadius ?? 0.6)),
      maxAvoidanceForce: Math.max(0.5, Math.min(20, next.navMeshAgent.maxAvoidanceForce ?? 4.5)),
    };
  }

  if (next.navObstacle) {
    next.navObstacle = {
      ...next.navObstacle,
      shape: next.navObstacle.shape === 'Cylinder' ? 'Cylinder' : 'Box',
      size: [
        Math.max(0.2, next.navObstacle.size?.[0] ?? 1.5),
        Math.max(0.2, next.navObstacle.size?.[1] ?? 2.0),
        Math.max(0.2, next.navObstacle.size?.[2] ?? 1.5),
      ],
      radius: Math.max(0.2, Math.min(20, next.navObstacle.radius ?? 0.9)),
    };
  }

  if (next.uiElement) {
    next.uiElement = clampUiElement(next.uiElement);
  }

  if (next.softBody) {
    next.softBody = {
      ...next.softBody,
      stiffness: Math.max(0.05, Math.min(1, next.softBody.stiffness ?? 0.72)),
      damping: Math.max(0, Math.min(1, next.softBody.damping ?? 0.08)),
      pressure: Math.max(0.1, Math.min(5, next.softBody.pressure ?? 1.25)),
      volumeConservation: Math.max(0, Math.min(1, next.softBody.volumeConservation ?? 0.9)),
      vertexResolution: Math.max(4, Math.min(32, Math.round(next.softBody.vertexResolution ?? 12))),
    };
  }

  if (next.vehicle) {
    next.vehicle = {
      ...next.vehicle,
      engineForce: Math.max(100, Math.min(20000, next.vehicle.engineForce ?? 1850)),
      brakeForce: Math.max(10, Math.min(5000, next.vehicle.brakeForce ?? 95)),
      maxSteerDeg: Math.max(5, Math.min(60, next.vehicle.maxSteerDeg ?? 32)),
      suspensionStiffness: Math.max(5, Math.min(200, next.vehicle.suspensionStiffness ?? 42)),
      suspensionDamping: Math.max(0.5, Math.min(40, next.vehicle.suspensionDamping ?? 5.5)),
      suspensionRestLength: Math.max(0.1, Math.min(2, next.vehicle.suspensionRestLength ?? 0.45)),
      wheelRadius: Math.max(0.15, Math.min(1.5, next.vehicle.wheelRadius ?? 0.38)),
      gearRatio: Math.max(0.5, Math.min(10, next.vehicle.gearRatio ?? 3.4)),
    };
  }

  if (next.decal) {
    next.decal = {
      ...next.decal,
      projectionDepth: Math.max(0.05, Math.min(5, next.decal.projectionDepth ?? 0.35)),
      opacity: Math.max(0, Math.min(1, next.decal.opacity ?? 0.92)),
      fadeDistance: Math.max(2, Math.min(200, next.decal.fadeDistance ?? 35)),
    };
  }

  if (next.postProcessVolume) {
    next.postProcessVolume = {
      ...next.postProcessVolume,
      blendDistance: Math.max(0.05, Math.min(30, next.postProcessVolume.blendDistance ?? 2.0)),
      weight: Math.max(0, Math.min(1, next.postProcessVolume.weight ?? 1.0)),
      priority: Math.round(Math.max(-100, Math.min(100, next.postProcessVolume.priority ?? 1))),
      size: [
        Math.max(0.5, next.postProcessVolume.size[0] ?? 8),
        Math.max(0.5, next.postProcessVolume.size[1] ?? 5),
        Math.max(0.5, next.postProcessVolume.size[2] ?? 8),
      ],
    };
  }

  if (next.fluidEmitter) {
    next.fluidEmitter = {
      ...next.fluidEmitter,
      maxParticles: Math.max(16, Math.min(600, Math.round(next.fluidEmitter.maxParticles ?? 180))),
      emissionRate: Math.max(1, Math.min(240, next.fluidEmitter.emissionRate ?? 36)),
      particleRadius: Math.max(0.05, Math.min(0.6, next.fluidEmitter.particleRadius ?? 0.14)),
      restDensity: Math.max(0.2, Math.min(4.0, next.fluidEmitter.restDensity ?? 1.0)),
      viscosity: Math.max(0.0, Math.min(1.0, next.fluidEmitter.viscosity ?? 0.08)),
    };
  }

  if (next.hitbox) {
    next.hitbox = {
      ...next.hitbox,
      radius: Math.max(0.1, Math.min(10, next.hitbox.radius ?? 0.6)),
      damage: Math.max(0, Math.min(5000, next.hitbox.damage ?? 25)),
      armorRating: Math.max(0, Math.min(500, next.hitbox.armorRating ?? 12)),
      teamId: Math.max(0, Math.min(16, Math.round(next.hitbox.teamId ?? 1))),
    };
  }

  if (next.netReplication) {
    next.netReplication = {
      ...next.netReplication,
      priority: Math.max(0.1, Math.min(10, next.netReplication.priority ?? 2)),
      updateRateHz: Math.max(1, Math.min(60, Math.round(next.netReplication.updateRateHz ?? 20))),
      relevancyRadius: Math.max(2, Math.min(250, next.netReplication.relevancyRadius ?? 32)),
    };
  }

  if (next.health) {
    const maxHp = Math.max(1, Math.min(100000, next.health.maxHp ?? 100));
    const maxShield = Math.max(0, Math.min(100000, next.health.maxShield ?? 50));
    next.health = {
      ...next.health,
      maxHp,
      currentHp: Math.max(0, Math.min(maxHp, next.health.currentHp ?? maxHp)),
      armor: Math.max(0, Math.min(500, next.health.armor ?? 0)),
      maxShield,
      shield: Math.max(0, Math.min(maxShield, next.health.shield ?? 0)),
      regenPerSec: Math.max(0, Math.min(100, next.health.regenPerSec ?? 0)),
      teamId: Math.max(0, Math.min(16, Math.round(next.health.teamId ?? 0))),
      respawnDelaySec: Math.max(0.2, Math.min(60, next.health.respawnDelaySec ?? 4)),
    };
  }

  if (next.inventory) {
    next.inventory = {
      ...next.inventory,
      capacity: Math.max(1, Math.min(200, Math.round(next.inventory.capacity ?? 12))),
      currency: Math.max(0, Math.round(next.inventory.currency ?? 0)),
      items: Array.isArray(next.inventory.items) ? next.inventory.items : [],
    };
  }

  if (next.interactable) {
    next.interactable = {
      ...next.interactable,
      range: Math.max(0.5, Math.min(25, next.interactable.range ?? 2.8)),
      cooldownSec: Math.max(0, Math.min(60, next.interactable.cooldownSec ?? 0.8)),
      promptText: (next.interactable.promptText || '[E] Interact').slice(0, 80),
      grantQty: Math.max(1, Math.round(next.interactable.grantQty ?? 1)),
      healAmount: Math.max(0, next.interactable.healAmount ?? 25),
      currencyReward: Math.max(0, Math.round(next.interactable.currencyReward ?? 0)),
    };
  }

  if (next.aiBrain) {
    next.aiBrain = {
      ...next.aiBrain,
      sightRange: Math.max(1, Math.min(120, next.aiBrain.sightRange ?? 14)),
      sightFovDeg: Math.max(15, Math.min(360, next.aiBrain.sightFovDeg ?? 110)),
      hearingRadius: Math.max(0, Math.min(80, next.aiBrain.hearingRadius ?? 7.5)),
      attackRange: Math.max(0.5, Math.min(50, next.aiBrain.attackRange ?? 2.1)),
      attackDamage: Math.max(0, Math.min(1000, next.aiBrain.attackDamage ?? 12)),
      attackCooldownSec: Math.max(0.1, Math.min(30, next.aiBrain.attackCooldownSec ?? 1.4)),
      patrolWaypoints: Array.isArray(next.aiBrain.patrolWaypoints)
        ? next.aiBrain.patrolWaypoints
        : [],
    };
  }

  if (next.visualScript) {
    next.visualScript = {
      ...next.visualScript,
      graphName: next.visualScript.graphName || 'VisualGraph',
      variables: next.visualScript.variables ?? {},
    };
  }

  return next;
}

export function createDefaultScene(renderMode: ProjectRenderMode = '3DHDR'): SceneDocument {
  const isCore = renderMode === '3DCore';
  return {
    version: CURRENT_SCENE_SCHEMA_VERSION,
    sceneName: 'MainScene',
    environment: createDefaultEnvironmentSettings(renderMode),
    entities: [
      {
        id: '0000000000000101',
        name: 'Main Camera',
        tag: 'MainCamera',
        active: true,
        parentId: null,
        transform: {
          position: [0, 3.2, 8.5],
          rotation: [-16, 0, 0],
          scale: [1, 1, 1],
        },
        camera: {
          enabled: true,
          primary: true,
          fov: 55,
          nearClip: 0.1,
          farClip: 500,
          clearColor: [0.08, 0.09, 0.12, 1.0],
          followTargetId: null,
          followOffset: [0, 3.2, 7.6],
          followDamping: 6.5,
          lookAtTarget: true,
        },
      },
      {
        id: '0000000000000102',
        name: 'Directional Light',
        tag: 'Light',
        active: true,
        parentId: null,
        transform: {
          position: [4, 10, 4],
          rotation: [-48, 35, 0],
          scale: [1, 1, 1],
        },
        directionalLight: {
          enabled: true,
          color: [1.0, 0.97, 0.93],
          intensity: isCore ? 1.7 : 2.15,
          castShadows: true,
          useKelvin: true,
          kelvin: 5600,
          shadowSoftness: isCore ? 0.22 : 0.16,
          shadowBias: isCore ? 0.00024 : 0.00018,
        },
      },
    ],
  };
}

export function cloneScene(scene: SceneDocument): SceneDocument {
  return structuredClone(scene);
}

export function isDescendantOf(
  entities: EntityData[],
  candidateId: string,
  ancestorId: string,
): boolean {
  let cursor: string | null = candidateId;
  const visited = new Set<string>();
  while (cursor) {
    if (cursor === ancestorId) return true;
    if (visited.has(cursor)) break;
    visited.add(cursor);
    const node = entities.find((e) => e.id === cursor);
    cursor = node ? node.parentId : null;
  }
  return false;
}

export type EntityCreationPreset =
  | 'Empty'
  | 'Cube'
  | 'Sphere'
  | 'Plane'
  | 'Cylinder'
  | 'Capsule'
  | 'Terrain'
  | 'WaterPlane'
  | 'ClothBanner'
  | 'PointLight'
  | 'SpotLight'
  | 'LightProbe'
  | 'DirectionalLight'
  | 'Camera'
  | 'ParticleSystem'
  | 'ReverbZone'
  | 'UICanvas'
  | 'UIButton'
  | 'UIText'
  | 'UIProgressBar'
  | 'UIRadialProgress'
  | 'UIDialogueBox'
  | 'NavAgent'
  | 'SoftBody'
  | 'Vehicle'
  | 'Decal'
  | 'PostProcessVolume'
  | 'FluidEmitter'
  | 'Hitbox'
  | 'NetEntity'
  | 'GuardNPC'
  | 'HealthPickup'
  | 'ChestTrigger'
  | 'ReflectionProbe'
  | 'FogVolume'
  | 'SplineRoad'
  | 'GreyboxBlock'
  | 'VerletRope';

export function createEntityInScene(
  scene: SceneDocument,
  options: {
    name: string;
    parentId?: string | null;
    preset?: EntityCreationPreset;
  },
): { scene: SceneDocument; createdId: string } {
  const id = generateUuidHex();
  const parentId =
    options.parentId && scene.entities.some((e) => e.id === options.parentId)
      ? options.parentId
      : null;

  const spawnOffset = ((scene.entities.length % 5) - 2) * 1.4;
  const preset = options.preset ?? 'Empty';
  const spawnX =
    preset === 'Empty' ||
    preset === 'Camera' ||
    preset === 'Plane' ||
    preset === 'WaterPlane' ||
    preset === 'Terrain'
      ? 0
      : spawnOffset;
  const baseGroundY = terrainHeightAt(spawnX, 0, scene);
  const entity: EntityData = {
    id,
    name: options.name,
    tag: 'Default',
    active: true,
    parentId,
    transform: {
      position: [
        spawnX,
        preset === 'PointLight' || preset === 'SpotLight'
          ? baseGroundY + 2.8
          : preset === 'LightProbe'
          ? baseGroundY + 1.8
          : preset === 'Camera'
          ? baseGroundY + 2.4
          : preset === 'ClothBanner'
          ? baseGroundY + 2.2
          : preset === 'WaterPlane'
          ? -0.35
          : preset === 'Plane' || preset === 'Terrain'
          ? 0
          : preset === 'Capsule'
          ? baseGroundY + 0.9
          : baseGroundY + 0.5,
        0,
      ],
      rotation: preset === 'SpotLight' ? [-45, 0, 0] : [0, 0, 0],
      scale:
        preset === 'WaterPlane'
          ? [120, 1, 120]
          : preset === 'Terrain'
          ? [24, 1, 24]
          : preset === 'Plane'
          ? [12, 1, 12]
          : [1, 1, 1],
    },
  };

  if (
    preset === 'Cube' ||
    preset === 'Sphere' ||
    preset === 'Plane' ||
    preset === 'Cylinder' ||
    preset === 'Capsule' ||
    preset === 'Terrain' ||
    preset === 'WaterPlane' ||
    preset === 'ClothBanner'
  ) {
    entity.meshRenderer = createDefaultMeshRenderer(preset);
    if (preset === 'Plane') {
      entity.meshRenderer.albedoColor = [0.24, 0.27, 0.32, 1.0];
      entity.meshRenderer.roughness = 0.78;
      entity.meshRenderer.castShadows = false;
    }
    if (preset === 'ClothBanner') {
      entity.cloth = createDefaultComponent('cloth').cloth;
    } else if (preset !== 'WaterPlane') {
      entity.collider = {
        enabled: true,
        shape: preset === 'Sphere' ? 'Sphere' : preset === 'Capsule' ? 'Capsule' : 'Box',
        size: preset === 'Plane' ? [1, 0.08, 1] : [1, 1, 1],
        center: preset === 'Plane' ? [0, -0.04, 0] : [0, 0, 0],
        radius: 0.5,
        height: preset === 'Capsule' ? 1.8 : 1.0,
        isTrigger: false,
        material: { dynamicFriction: 0.45, staticFriction: 0.55, restitution: 0.35 },
      };
    }
  } else if (preset === 'PointLight') {
    entity.pointLight = createDefaultComponent('pointLight').pointLight;
  } else if (preset === 'SpotLight') {
    entity.spotLight = createDefaultComponent('spotLight').spotLight;
  } else if (preset === 'LightProbe') {
    entity.lightProbe = createDefaultComponent('lightProbe').lightProbe;
  } else if (preset === 'DirectionalLight') {
    entity.transform.rotation = [-45, 30, 0];
    entity.directionalLight = createDefaultComponent('directionalLight').directionalLight;
  } else if (preset === 'Camera') {
    entity.transform.position = [0, 2.5, 6];
    entity.camera = createDefaultComponent('camera').camera;
  } else if (preset === 'UICanvas') {
    entity.tag = 'UI';
    entity.transform.position = [0, 0, 0];
    entity.uiCanvas = createDefaultComponent('uiCanvas').uiCanvas;
  } else if (
    preset === 'UIButton' ||
    preset === 'UIText' ||
    preset === 'UIProgressBar' ||
    preset === 'UIRadialProgress' ||
    preset === 'UIDialogueBox'
  ) {
    entity.tag = 'UI';
    entity.transform.position = [0, 0, 0];
    const baseUi = createDefaultComponent('uiElement').uiElement!;
    if (preset === 'UIButton') {
      baseUi.kind = 'Button';
      baseUi.text = 'Start Action';
      baseUi.interactive = true;
      baseUi.bgColor = [0.18, 0.48, 0.94, 0.94];
      baseUi.offset = [24, 108];
      baseUi.size = [168, 40];
    } else if (preset === 'UIText') {
      baseUi.kind = 'Text';
      baseUi.text = 'SCORE: 0000';
      baseUi.bgColor = [0.06, 0.08, 0.11, 0.68];
      baseUi.offset = [24, 56];
      baseUi.size = [190, 36];
    } else if (preset === 'UIRadialProgress') {
      baseUi.kind = 'RadialProgress';
      baseUi.text = 'STM';
      baseUi.progress = 0.78;
      baseUi.anchor = 'BottomRight';
      baseUi.offset = [28, 28];
      baseUi.size = [76, 76];
      baseUi.color = [0.22, 0.86, 0.62, 1.0];
    } else if (preset === 'UIDialogueBox') {
      baseUi.kind = 'DialogueBox';
      baseUi.speakerName = 'ORVEX Commander';
      baseUi.text = 'Ready for interactive play! Press E to grab crates or Click to fire.';
      baseUi.anchor = 'BottomCenter';
      baseUi.offset = [0, 28];
      baseUi.size = [480, 104];
    } else {
      baseUi.kind = 'ProgressBar';
      baseUi.text = 'HP 75%';
      baseUi.progress = 0.75;
      baseUi.bgColor = [0.08, 0.1, 0.14, 0.85];
      baseUi.color = [0.22, 0.78, 0.54, 1.0];
      baseUi.offset = [24, 160];
      baseUi.size = [220, 26];
    }
    entity.uiElement = clampUiElement(baseUi);
  } else if (preset === 'ParticleSystem') {
    entity.tag = 'VFX';
    entity.transform.position[1] = baseGroundY + 0.6;
    entity.particleEmitter = createDefaultComponent('particleEmitter').particleEmitter;
  } else if (preset === 'ReverbZone') {
    entity.tag = 'Audio';
    entity.transform.position[1] = baseGroundY + 1.5;
    entity.audioReverbZone = createDefaultComponent('audioReverbZone').audioReverbZone;
  } else if (preset === 'NavAgent') {
    entity.tag = 'AI';
    entity.meshRenderer = createDefaultMeshRenderer('Capsule');
    entity.meshRenderer.albedoColor = [0.22, 0.74, 0.92, 1.0];
    entity.collider = createDefaultComponent('collider').collider;
    entity.collider!.shape = 'Capsule';
    entity.collider!.height = 1.8;
    entity.navMeshAgent = createDefaultComponent('navMeshAgent').navMeshAgent;
    entity.navMeshAgent!.destination = [4, 0, 4];
  } else if (preset === 'SoftBody') {
    entity.tag = 'Physics';
    entity.transform.position[1] = baseGroundY + 2.2;
    entity.meshRenderer = createDefaultMeshRenderer('Sphere');
    entity.meshRenderer.albedoColor = [0.32, 0.84, 0.68, 1.0];
    entity.meshRenderer.roughness = 0.25;
    entity.softBody = createDefaultComponent('softBody').softBody;
    entity.rigidbody = createDefaultComponent('rigidbody').rigidbody;
    entity.collider = createDefaultComponent('collider').collider;
    entity.collider!.shape = 'Sphere';
  } else if (preset === 'Vehicle') {
    entity.tag = 'Vehicle';
    entity.transform.position[1] = baseGroundY + 0.9;
    entity.transform.scale = [1.8, 0.75, 3.2];
    entity.meshRenderer = createDefaultMeshRenderer('Cube');
    entity.meshRenderer.albedoColor = [0.94, 0.42, 0.21, 1.0];
    entity.meshRenderer.metallic = 0.45;
    entity.meshRenderer.roughness = 0.28;
    entity.meshRenderer.clearcoat = 0.65;
    entity.vehicle = createDefaultComponent('vehicle').vehicle;
    entity.rigidbody = createDefaultComponent('rigidbody').rigidbody;
    entity.rigidbody!.mass = 1200;
    entity.collider = createDefaultComponent('collider').collider;
  } else if (preset === 'Decal') {
    entity.tag = 'Decal';
    entity.transform.position[1] = baseGroundY + 0.04;
    entity.transform.scale = [1.6, 0.1, 1.6];
    entity.decal = createDefaultComponent('decal').decal;
  } else if (preset === 'PostProcessVolume') {
    entity.tag = 'PostProcess';
    entity.transform.position[1] = baseGroundY + 2.0;
    entity.postProcessVolume = createDefaultComponent('postProcessVolume').postProcessVolume;
  } else if (preset === 'FluidEmitter') {
    entity.tag = 'Fluid';
    entity.transform.position[1] = baseGroundY + 3.2;
    entity.fluidEmitter = createDefaultComponent('fluidEmitter').fluidEmitter;
  } else if (preset === 'Hitbox') {
    entity.tag = 'Combat';
    entity.transform.position[1] = baseGroundY + 1.0;
    entity.hitbox = createDefaultComponent('hitbox').hitbox;
  } else if (preset === 'NetEntity') {
    entity.tag = 'Networked';
    entity.transform.position[1] = baseGroundY + 0.6;
    entity.meshRenderer = createDefaultMeshRenderer('Capsule');
    entity.meshRenderer.albedoColor = [0.22, 0.8, 0.96, 1.0];
    entity.rigidbody = createDefaultComponent('rigidbody').rigidbody;
    entity.collider = createDefaultComponent('collider').collider;
    entity.collider!.shape = 'Capsule';
    entity.collider!.height = 1.6;
    entity.netReplication = createDefaultComponent('netReplication').netReplication;
  } else if (preset === 'GuardNPC') {
    entity.tag = 'Enemy';
    entity.transform.position[1] = baseGroundY + 0.9;
    entity.meshRenderer = createDefaultMeshRenderer('Capsule');
    entity.meshRenderer.albedoColor = [0.88, 0.28, 0.24, 1.0];
    entity.meshRenderer.roughness = 0.36;
    entity.collider = createDefaultComponent('collider').collider;
    entity.collider!.shape = 'Capsule';
    entity.collider!.height = 1.8;
    entity.navMeshAgent = createDefaultComponent('navMeshAgent').navMeshAgent;
    entity.navMeshAgent!.speed = 3.2;
    entity.health = {
      ...createDefaultComponent('health').health!,
      maxHp: 120,
      currentHp: 120,
      armor: 15,
      teamId: 2,
      onDeathAction: 'Deactivate',
    };
    entity.hitbox = {
      ...createDefaultComponent('hitbox').hitbox!,
      role: 'Hurtbox',
      shape: 'Capsule',
      teamId: 2,
      armorRating: 15,
    };
    entity.aiBrain = {
      ...createDefaultComponent('aiBrain').aiBrain!,
      behaviorMode: 'ChaseAndAttack',
      targetTag: 'Player',
      patrolWaypoints: [
        [spawnX - 3, baseGroundY, -3],
        [spawnX + 3, baseGroundY, -3],
        [spawnX + 3, baseGroundY, 3],
      ],
    };
  } else if (preset === 'HealthPickup') {
    entity.tag = 'Pickup';
    entity.transform.position[1] = baseGroundY + 0.55;
    entity.transform.scale = [0.55, 0.55, 0.55];
    entity.meshRenderer = createDefaultMeshRenderer('Cube');
    entity.meshRenderer.albedoColor = [0.2, 0.88, 0.48, 1.0];
    entity.meshRenderer.emissiveColor = [0.1, 0.7, 0.35];
    entity.meshRenderer.emissiveStrength = 0.8;
    entity.collider = createDefaultComponent('collider').collider;
    entity.collider!.isTrigger = true;
    entity.interactable = {
      ...createDefaultComponent('interactable').interactable!,
      kind: 'Heal',
      promptText: '[E] Restore +35 HP',
      healAmount: 35,
      oneShot: true,
    };
  } else if (preset === 'ChestTrigger') {
    entity.tag = 'Interactable';
    entity.transform.position[1] = baseGroundY + 0.45;
    entity.transform.scale = [1.1, 0.75, 0.8];
    entity.meshRenderer = createDefaultMeshRenderer('Cube');
    entity.meshRenderer.albedoColor = [0.85, 0.65, 0.22, 1.0];
    entity.meshRenderer.metallic = 0.65;
    entity.collider = createDefaultComponent('collider').collider;
    entity.interactable = {
      ...createDefaultComponent('interactable').interactable!,
      kind: 'Pickup',
      promptText: '[E] Open Supply Chest',
      grantItemId: 'supply_key',
      grantItemName: 'Reactor Access Key',
      grantQty: 1,
      currencyReward: 50,
      oneShot: true,
    };
  } else if (preset === 'ReflectionProbe') {
    entity.tag = 'Probe';
    entity.transform.position[1] = baseGroundY + 1.8;
    entity.reflectionProbe = createDefaultComponent('reflectionProbe').reflectionProbe;
  } else if (preset === 'FogVolume') {
    entity.tag = 'Volume';
    entity.transform.position[1] = baseGroundY + 1.5;
    entity.fogVolume = createDefaultComponent('fogVolume').fogVolume;
  } else if (preset === 'SplineRoad') {
    entity.tag = 'Spline';
    entity.transform.position = [0, baseGroundY + 0.06, 0];
    entity.spline = createDefaultComponent('spline').spline;
  } else if (preset === 'GreyboxBlock') {
    entity.tag = 'Greybox';
    entity.transform.position[1] = baseGroundY + 0.75;
    entity.transform.scale = [2.2, 1.5, 2.2];
    entity.meshRenderer = createDefaultMeshRenderer('Cube');
    entity.meshRenderer.albedoColor = [0.62, 0.65, 0.7, 1.0];
    entity.meshRenderer.roughness = 0.72;
    entity.collider = createDefaultComponent('collider').collider;
    entity.greybox = createDefaultComponent('greybox').greybox;
  } else if (preset === 'VerletRope') {
    entity.tag = 'Rope';
    entity.transform.position = [-2, baseGroundY + 2.4, 0];
    entity.ropeVerlet = createDefaultComponent('ropeVerlet').ropeVerlet;
  }

  return {
    scene: {
      ...scene,
      entities: [...scene.entities, entity],
    },
    createdId: id,
  };
}

export function duplicateEntityInScene(
  scene: SceneDocument,
  sourceId: string,
): { scene: SceneDocument; duplicatedRootId: string | null } {
  const source = scene.entities.find((e) => e.id === sourceId);
  if (!source) return { scene, duplicatedRootId: null };

  const idMap = new Map<string, string>();
  const toClone: EntityData[] = [];

  const collectSubtree = (id: string) => {
    const item = scene.entities.find((e) => e.id === id);
    if (!item) return;
    idMap.set(id, generateUuidHex());
    toClone.push(item);
    for (const child of scene.entities) {
      if (child.parentId === id) {
        collectSubtree(child.id);
      }
    }
  };

  collectSubtree(sourceId);

  const clones = toClone.map((orig) => {
    const cloned = structuredClone(orig);
    cloned.id = idMap.get(orig.id)!;
    if (orig.id === sourceId) {
      cloned.name = `${orig.name} (Copy)`;
      cloned.parentId = orig.parentId;
    } else {
      cloned.parentId = orig.parentId ? idMap.get(orig.parentId) ?? null : null;
    }
    return cloned;
  });

  return {
    scene: {
      ...scene,
      entities: [...scene.entities, ...clones],
    },
    duplicatedRootId: idMap.get(sourceId) ?? null,
  };
}

export function destroyEntityInScene(scene: SceneDocument, targetId: string): SceneDocument {
  const removeIds = new Set<string>();
  const collect = (id: string) => {
    removeIds.add(id);
    for (const entity of scene.entities) {
      if (entity.parentId === id && !removeIds.has(entity.id)) {
        collect(entity.id);
      }
    }
  };
  collect(targetId);

  return {
    ...scene,
    entities: scene.entities.filter((e) => !removeIds.has(e.id)),
  };
}

export function setEntityParentInScene(
  scene: SceneDocument,
  childId: string,
  newParentId: string | null,
): SceneDocument {
  if (childId === newParentId) return scene;
  if (newParentId && !scene.entities.some((e) => e.id === newParentId)) return scene;
  if (newParentId && isDescendantOf(scene.entities, newParentId, childId)) return scene;

  return {
    ...scene,
    entities: scene.entities.map((e) => (e.id === childId ? { ...e, parentId: newParentId } : e)),
  };
}

export function serializeSceneJson(scene: SceneDocument): string {
  return JSON.stringify(
    {
      ...scene,
      version: Math.max(CURRENT_SCENE_SCHEMA_VERSION, scene.version ?? CURRENT_SCENE_SCHEMA_VERSION),
      environment: clampEnvironmentSettings(scene.environment),
    },
    null,
    2,
  );
}

export function deserializeSceneJson(raw: string): SceneDocument | null {
  try {
    const parsed = JSON.parse(raw) as Partial<SceneDocument>;
    if (!parsed || !Array.isArray(parsed.entities)) return null;
    const { scene } = migrateSceneDocument(parsed);
    return scene;
  } catch {
    return null;
  }
}

export interface InputSnapshot {
  w: boolean;
  a: boolean;
  s: boolean;
  d: boolean;
  space?: boolean;
  shift?: boolean;
}

export class FixedTimeAccumulator {
  private accumulator = 0;

  public reset(): void {
    this.accumulator = 0;
  }

  public advance(
    scaledDt: number,
    fixedDt: number,
    onStep: (dt: number) => void,
    maxSubsteps = 8,
  ): number {
    if (scaledDt <= 0 || fixedDt <= 0) return 0;
    this.accumulator = Math.min(this.accumulator + scaledDt, fixedDt * maxSubsteps);
    let steps = 0;
    while (this.accumulator >= fixedDt && steps < maxSubsteps) {
      this.accumulator -= fixedDt;
      onStep(fixedDt);
      steps += 1;
    }
    return steps;
  }
}

export function stepScripts(
  scene: SceneDocument,
  dt: number,
  elapsed: number,
  input: InputSnapshot,
): void {
  if (dt <= 0) return;

  for (const entity of scene.entities) {
    if (!entity.active || !entity.script || !entity.script.enabled) continue;
    const sc = entity.script;
    if (sc.className === 'SpinCube') {
      entity.transform.rotation[1] += sc.speed * dt;
      entity.transform.rotation[0] += sc.speed * 0.35 * dt;
    } else if (sc.className === 'OrbitLight') {
      const angle = elapsed * (sc.speed * 0.03) + sc.phaseOffset;
      const radius = Math.max(0.5, sc.amplitude * 6.0);
      entity.transform.position[0] = Math.cos(angle) * radius;
      entity.transform.position[2] = Math.sin(angle) * radius;
    } else if (sc.className === 'BouncePhysics') {
      const wave = Math.abs(Math.sin(elapsed * (sc.speed * 0.05) + sc.phaseOffset));
      entity.transform.position[1] = 0.5 + wave * sc.amplitude * 2.0;
    } else if (sc.className === 'PlayerMover') {
      const moveSpeed = Math.max(1.0, sc.speed * 0.1);
      if (input.w) entity.transform.position[2] -= moveSpeed * dt;
      if (input.s) entity.transform.position[2] += moveSpeed * dt;
      if (input.a) entity.transform.position[0] -= moveSpeed * dt;
      if (input.d) entity.transform.position[0] += moveSpeed * dt;
    }
  }
}

export function stepPhysicsFixed(
  scene: SceneDocument,
  fixedDt: number,
  gravity = -9.81,
): void {
  if (fixedDt <= 0) return;

  for (const entity of scene.entities) {
    if (!entity.active || !entity.rigidbody || !entity.rigidbody.enabled) continue;
    const rb = entity.rigidbody;
    if (rb.bodyType !== 'Dynamic') continue;

    if (!rb.velocity) rb.velocity = [0, 0, 0];
    if (rb.useGravity) {
      rb.velocity[1] += gravity * fixedDt;
    }

    const damping = Math.exp(-Math.max(0, rb.drag) * fixedDt);
    rb.velocity[0] *= damping;
    rb.velocity[1] *= damping;
    rb.velocity[2] *= damping;

    entity.transform.position[0] += rb.velocity[0] * fixedDt;
    entity.transform.position[1] += rb.velocity[1] * fixedDt;
    entity.transform.position[2] += rb.velocity[2] * fixedDt;

    if (entity.collider && entity.collider.enabled && entity.collider.isTrigger) {
      continue;
    }

    let halfHeight = 0.5 * entity.transform.scale[1];
    let centerYOffset = 0;
    if (entity.collider && entity.collider.enabled) {
      centerYOffset = entity.collider.center[1] * entity.transform.scale[1];
      if (entity.collider.shape === 'Sphere') {
        halfHeight = entity.collider.radius * entity.transform.scale[1];
      } else if (entity.collider.shape === 'Capsule') {
        halfHeight =
          (entity.collider.height * 0.5 + entity.collider.radius) * entity.transform.scale[1];
      } else {
        halfHeight = 0.5 * entity.collider.size[1] * entity.transform.scale[1];
      }
    }

    const minY = halfHeight - centerYOffset;
    if (entity.transform.position[1] < minY) {
      entity.transform.position[1] = minY;
      if (rb.velocity[1] < 0) {
        const rest = entity.collider?.material?.restitution ?? 0.35;
        rb.velocity[1] = -rb.velocity[1] * rest;
        if (Math.abs(rb.velocity[1]) < 0.25) {
          rb.velocity[1] = 0;
        }
      }
    }
  }
}

export function stepPhysicsAndScripts(
  scene: SceneDocument,
  dt: number,
  elapsed: number,
  input: InputSnapshot,
  gravity = -9.81,
): void {
  if (dt <= 0) return;
  stepScripts(scene, dt, elapsed, input);
  stepPhysicsFixed(scene, dt, gravity);
}
