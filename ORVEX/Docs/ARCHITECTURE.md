# ORVEX Engine Architecture

## 1. Web Runtime & Editor Architecture (`src/engine` & `src/components`)

ORVEX runs a dual-mode React 19 + Three.js WebGL2/Rapier3D runtime (`Viewport3D`) shared between the full Editor (`App.tsx`) and the Standalone Player (`playerMain.tsx`).

### Core Infrastructure (`src/engine/core/coreEngine.ts`)
- **`EngineEventBus`**: Multi-channel typed event bus (`global`, `scene`, `entity`, `component`, `collision`, `input`, `animation`, `audio`, `ai`, `network`, `visualScript`, `custom`) with wildcard subscriptions (`*`), `once` listeners, listener isolation, and bounded replay history (200 entries).
- **`ComponentRegistry`**: Registry of all 33 entity components organized into 9 categories (`Rendering`, `Lighting`, `Physics`, `Gameplay`, `AI & Nav`, `Audio & Video`, `UI & HUD`, `Scripting`, `Network`), enforcing dependency validation (`requires`, `recommendedWith`) and gameplay configuration diagnostics via `validateEntity` and `validateScene`.
- **`ResourceManager`**: Reference-counted asset & GPU resource tracker (`mesh`, `texture`, `audio`, `script`, `shader`, `prefab`) with pinning, byte budget enforcement, and LRU `evictUnused()` reclamation.
- **`TimeSystem`**: Deterministic fixed-timestep accumulator (`fixedDt = 1/60`, clamped raw `dt`, max substeps, `timeScale`, pause/resume) tracking `frameCount`, `fixedTickCount`, `simTimeSec`, and `unscaledTimeSec`.
- **`PluginRegistry`**: Plugin manifest & dependency lifecycle manager (`orvex.core.rendering`, `orvex.core.physics`, `orvex.core.gameplay-ai`, `orvex.core.world-partition`).

### Gameplay, AI & Input Subsystems
- **Gameplay & Combat (`src/engine/gameplay/gameplaySystems.ts`)**:
  - `applyDamageToEntity`, `healEntity`, `stepHealthAndCombat`: Armor mitigation (`100 / (100 + armor)`), shield absorption, passive HP regeneration, `Deactivate` / `Destroy` / `Respawn` death actions, and Hitbox/Hurtbox overlap resolution.
  - `addInventoryItem` / `consumeInventoryItem`: Capacity-limited stacked item management and consumable healing.
  - `findNearestInteractable` / `triggerInteractable`: Proximity triggers for `Heal`, `Pickup`, `Dialogue`, `Door`, `TriggerScene`, and `Checkpoint` (`oneShot` & cooldown support).
  - `evaluateAIPerception` & `stepAIBrains`: Sight cone FOV + raycast collider obstruction + hearing radius / noise-event detection driving `Patrol`, `Suspicious`, `ChaseAndAttack`, and `Flee` states via `navMeshAgent`.
  - **Save / Load Slot Manager**: Atomic JSON persistence (`localStorage` + in-memory fallback) with FNV-1a checksum verification rejecting tampered/corrupt save payloads.
- **Rebindable Input (`src/engine/gameplay/inputSystem.ts`)**: `InputActionManager` (`sharedInputManager`) supporting `localStorage` binding persistence (`orvex.inputBindings.v1`), mouse sensitivity, invert-Y, held state, and single-frame edge triggers (`isActionJustPressed`).
- **World Partition (`src/engine/world/worldPartition.ts`)**: Spatial grid cell streaming with `cellSize`, `loadRadius`, and `unloadRadius` hysteresis plus `alwaysLoaded` overrides for cameras, terrain, directional lights, UI, and tagged `Player` actors.
- **Visual Scripting (`src/engine/scripting/visualScripting.ts`)**: Supports both C# `OrvexBehaviour` code generation (`compileVisualScriptToCSharp`) and direct zero-codegen graph execution (`stepVisualScriptGraph`) with variables (`VariableGet`/`VariableSet`), `Delay`, `DealDamage`, `GiveItem`, and `NavMoveTo`.
- **Asset Import Metadata (`src/engine/assets/assetPipeline.ts`)**: Per-asset `.meta` settings (`filterMode`, `srgb`, `compression`, `generateColliders`, `scaleFactor`) persisted alongside dependency graph resolution.

---

## 2. Scene Serialization & Backward Compatibility (`src/engine/scene/sceneSerialization.ts`)

- Current schema version is **v4** (`CURRENT_SCENE_SCHEMA_VERSION = 4`).
- `migrateSceneDocument(raw)` upgrades legacy v1, v2, and v3 `.orvexscene` documents deterministically without breaking older files:
  - Repairs orphan `parentId` links and normalizes missing transforms, lights, audio mixer groups (`SFX`), and optional `worldPartition` settings.
  - Preserves all legacy component payloads while letting newer components (`health`, `inventory`, `interactable`, `aiBrain`, `visualScript`) remain optional on entities.
- `serializeSceneDeterministic(scene)` and `computeSceneChecksum(scene)` guarantee canonical JSON formatting for diffing (`diffScenes`) and sync integrity.

---

## 3. LiveSync WebSocket Protocol & Conflict Locking (`server.ts` & `src/engine/network/liveSync.ts`)

- **Endpoint**: `/ws/sync` (room-scoped per `(projectRoot, sceneName)`).
- **Entity Locking (`LOCK_TTL_MS = 90_000`)**:
  - Peers acquire soft/hard entity locks before mutating shared entities (`entity:lock` / `entity:unlock`), using server-assigned immutable `clientId` values returned via `assignedClientId` on `sync:hello`.
  - Stale locks older than 90 seconds are automatically evicted on the server.
  - Lock requests on an entity held by a different active peer in the same room are rejected with `lock:denied`.
- **Revision & Conflict Guard**:
  - Server tracks monotonic per-room `sceneRevisions` and `latestSceneSnapshots`.
  - Incoming `scene:entityPatch`, `scene:delta`, and `scene:full` mutations targeting or modifying an entity locked by another peer are rejected with `sync:conflict` and a `sync:requestFull` recovery signal.
  - Client `OrvexLiveSyncClient` exposes `isLockedByOther(entityId)`, `requestFullSync()`, and `onLocksChange` / `onSyncNotice` callbacks wired into `App.tsx` and `Toolbar.tsx`, with exponential-backoff reconnect and queued scene flush.

---

## 4. WebGL2 TypeScript Runtime vs Native C++ Core (`/ORVEX`) Parity Status

| Subsystem | Web TypeScript Runtime (`src/engine/*`) | Native C++ Source (`ORVEX/Engine/*`) |
| --- | --- | --- |
| Core Bus, Registry, Time, Resources, Plugins | Implemented & active in Editor/Player | Reference C++ headers/sources present |
| Scene Graph & v1–v4 Serialization | Implemented & active | Reference C++ scene structs present |
| PBR Forward+, CSM Shadows, Post-Processing | Implemented via Three.js WebGL2 (`Viewport3D`) | Reference C++ renderer interfaces present |
| Physics & Collision Matrix | Implemented via Rapier3D (`physicsWorld.ts`) | Reference C++ physics wrapper present |
| Gameplay Combat, AI Perception, World Partition | Implemented & wired in Play Mode | Web runtime is primary verified target |
| Build/Test Execution Scope | Tested via `tsx --test`, `tsc`, `vite build`, headless Chromium | Native CMake / .NET 10 toolchains are not installed in this Linux web container and were not compiled here |
