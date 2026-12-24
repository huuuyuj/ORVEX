import { CollaboratorPeer, EntityData, SceneDocument, Vec3 } from '../core/types';

export type LiveSyncStatus = 'disconnected' | 'connecting' | 'connected';

export interface EntityLockRecord {
  clientId: string;
  displayName: string;
  lockedAt: number;
}

export interface LiveSyncNotice {
  kind: 'lock:denied' | 'sync:conflict';
  entityId?: string;
  lockedBy?: string;
  message: string;
}

export interface LiveSyncAssetChangeEvent {
  assetPath: string;
  relPath: string;
  eventKind: 'changed' | 'added' | 'removed';
  category: string;
  timestamp: number;
  sizeBytes?: number;
  uuid?: string;
}

export interface LiveSyncMessage {
  type:
    | 'sync:hello'
    | 'presence:state'
    | 'presence:update'
    | 'scene:full'
    | 'scene:delta'
    | 'scene:entityPatch'
    | 'play:state'
    | 'entity:lock'
    | 'entity:unlock'
    | 'lock:denied'
    | 'sync:conflict'
    | 'sync:requestFull'
    | 'script:hotReload'
    | 'asset:changed'
    | 'asset:added'
    | 'asset:removed'
    | 'asset:bundleUpdated'
    | 'native:telemetry'
    | 'cpp:ping';
  clientId: string;
  assignedClientId?: string;
  clientKind?: 'web' | 'native-cpp';
  projectRoot?: string;
  projectName?: string;
  sceneName?: string;
  scene?: SceneDocument;
  entityId?: string;
  patch?: Partial<EntityData>;
  playState?: 'edit' | 'play' | 'paused';
  filename?: string;
  className?: string;
  content?: string;
  assetChange?: LiveSyncAssetChangeEvent;
  bundleName?: string;
  telemetry?: { fps: number; frameTimeMs: number; entityCount: number };
  displayName?: string;
  color?: string;
  selectedEntityId?: string | null;
  cursorWorldPos?: Vec3 | null;
  peerCount?: number;
  peers?: CollaboratorPeer[];
  locks?: Record<string, EntityLockRecord>;
  revision?: number;
  baseRevision?: number;
  lockedBy?: string;
  reason?: string;
  timestamp?: number;
}

const PEER_PALETTE = [
  '#F97316',
  '#38BDF8',
  '#34D399',
  '#A78BFA',
  '#F43F5E',
  '#FBBF24',
];

export class OrvexLiveSyncClient {
  private ws: WebSocket | null = null;
  private clientId: string;
  private displayName: string;
  private readonly peerColor: string;
  private status: LiveSyncStatus = 'disconnected';
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private hasConnectedOnce = false;
  private debounceTimer: number | null = null;
  private cursorThrottleAt = 0;
  private pendingScenePayload: LiveSyncMessage | null = null;
  private disposed = false;
  private locks: Record<string, EntityLockRecord> = {};
  private revision = 0;
  private localPresence: {
    projectRoot: string;
    projectName: string;
    sceneName: string;
    selectedEntityId: string | null;
    cursorWorldPos: Vec3 | null;
  } = {
    projectRoot: '',
    projectName: '',
    sceneName: 'MainScene.orvexscene',
    selectedEntityId: null,
    cursorWorldPos: null,
  };

  private onStatus?: (status: LiveSyncStatus, peerCount?: number) => void;
  private onPeersChange?: (peers: CollaboratorPeer[]) => void;
  private onLocksChange?: (locks: Record<string, EntityLockRecord>) => void;
  private onSyncNotice?: (notice: LiveSyncNotice) => void;
  private onRemoteScene?: (scene: SceneDocument, sceneName: string) => void;
  private onRemoteEntityPatch?: (entityId: string, patch: Partial<EntityData>, sceneName: string) => void;
  private onRemotePlayState?: (state: 'edit' | 'play' | 'paused') => void;
  private onScriptHotReload?: (filename: string, className: string, content: string) => void;
  private onAssetChanged?: (event: LiveSyncAssetChangeEvent) => void;
  private onNativeTelemetry?: (telemetry: { clientId: string; fps: number; frameTimeMs: number; entityCount: number; sceneName?: string }) => void;

  constructor(callbacks?: {
    displayName?: string;
    onStatus?: (status: LiveSyncStatus, peerCount?: number) => void;
    onPeersChange?: (peers: CollaboratorPeer[]) => void;
    onLocksChange?: (locks: Record<string, EntityLockRecord>) => void;
    onSyncNotice?: (notice: LiveSyncNotice) => void;
    onRemoteScene?: (scene: SceneDocument, sceneName: string) => void;
    onRemoteEntityPatch?: (entityId: string, patch: Partial<EntityData>, sceneName: string) => void;
    onRemotePlayState?: (state: 'edit' | 'play' | 'paused') => void;
    onScriptHotReload?: (filename: string, className: string, content: string) => void;
    onAssetChanged?: (event: LiveSyncAssetChangeEvent) => void;
    onNativeTelemetry?: (telemetry: { clientId: string; fps: number; frameTimeMs: number; entityCount: number; sceneName?: string }) => void;
  }) {
    this.clientId = `web-${Math.random().toString(16).slice(2, 10)}`;
    const hash = this.clientId.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    this.peerColor = PEER_PALETTE[hash % PEER_PALETTE.length];
    this.displayName =
      callbacks?.displayName?.trim() || `Creator-${this.clientId.slice(-4).toUpperCase()}`;
    this.onStatus = callbacks?.onStatus;
    this.onPeersChange = callbacks?.onPeersChange;
    this.onLocksChange = callbacks?.onLocksChange;
    this.onSyncNotice = callbacks?.onSyncNotice;
    this.onRemoteScene = callbacks?.onRemoteScene;
    this.onRemoteEntityPatch = callbacks?.onRemoteEntityPatch;
    this.onRemotePlayState = callbacks?.onRemotePlayState;
    this.onScriptHotReload = callbacks?.onScriptHotReload;
    this.onAssetChanged = callbacks?.onAssetChanged;
    this.onNativeTelemetry = callbacks?.onNativeTelemetry;
  }

  public getClientId(): string {
    return this.clientId;
  }

  public getDisplayName(): string {
    return this.displayName;
  }

  public getPeerColor(): string {
    return this.peerColor;
  }

  public getLocks(): Record<string, EntityLockRecord> {
    return this.locks;
  }

  public getRevision(): number {
    return this.revision;
  }

  public isLockedByOther(entityId: string): EntityLockRecord | null {
    const lock = this.locks[entityId];
    if (!lock || lock.clientId === this.clientId) return null;
    return lock;
  }

  public setDisplayName(name: string): void {
    const clean = name.trim().slice(0, 24);
    if (!clean) return;
    this.displayName = clean;
    this.sendPresence({});
  }

  public getStatus(): LiveSyncStatus {
    return this.status;
  }

  public connect(): void {
    if (this.disposed || typeof window === 'undefined') return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/sync`;
    this.setStatus('connecting');

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        if (this.disposed) {
          ws.close();
          return;
        }
        const isReconnect = this.hasConnectedOnce;
        this.hasConnectedOnce = true;
        this.reconnectAttempt = 0;
        this.setStatus('connected');
        this.send({
          type: 'sync:hello',
          clientId: this.clientId,
          displayName: this.displayName,
          color: this.peerColor,
          projectRoot: this.localPresence.projectRoot || undefined,
          projectName: this.localPresence.projectName || undefined,
          sceneName: this.localPresence.sceneName,
          selectedEntityId: this.localPresence.selectedEntityId,
          cursorWorldPos: this.localPresence.cursorWorldPos,
          timestamp: Date.now(),
        });
        if (this.pendingScenePayload) {
          this.flushPending();
        } else if (isReconnect) {
          this.requestFullSync();
        }
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as LiveSyncMessage;
          if (msg.type === 'sync:hello' && typeof msg.assignedClientId === 'string' && msg.assignedClientId.trim()) {
            this.clientId = msg.assignedClientId.trim();
          }
          if (typeof msg.revision === 'number' && msg.revision > this.revision) {
            this.revision = msg.revision;
          }
          if (typeof msg.peerCount === 'number') {
            this.onStatus?.(this.status, msg.peerCount);
          }
          if (msg.locks && typeof msg.locks === 'object') {
            this.locks = msg.locks;
            this.onLocksChange?.(msg.locks);
          }
          if (msg.type === 'presence:update' && Array.isArray(msg.peers)) {
            this.onPeersChange?.(msg.peers);
            this.onStatus?.(this.status, msg.peers.length);
            return;
          }
          if (msg.type === 'lock:denied' || msg.type === 'sync:conflict') {
            this.onSyncNotice?.({
              kind: msg.type,
              entityId: msg.entityId,
              lockedBy: msg.lockedBy,
              message: msg.reason || `Sync warning (${msg.type})`,
            });
            return;
          }
          if (
            (msg.type === 'asset:changed' ||
              msg.type === 'asset:added' ||
              msg.type === 'asset:removed') &&
            msg.assetChange
          ) {
            this.onAssetChanged?.(msg.assetChange);
            return;
          }
          if (msg.clientId === this.clientId) return; // Origin guard
          if ((msg.type === 'scene:delta' || msg.type === 'scene:full') && msg.scene) {
            this.onRemoteScene?.(msg.scene, msg.sceneName || msg.scene.sceneName || 'MainScene.orvexscene');
          } else if (msg.type === 'scene:entityPatch' && msg.entityId && msg.patch) {
            this.onRemoteEntityPatch?.(msg.entityId, msg.patch, msg.sceneName || 'MainScene.orvexscene');
          } else if (msg.type === 'play:state' && msg.playState) {
            this.onRemotePlayState?.(msg.playState);
          } else if (msg.type === 'script:hotReload' && msg.filename && typeof msg.content === 'string') {
            this.onScriptHotReload?.(msg.filename, msg.className || msg.filename.replace(/\.cs$/i, ''), msg.content);
          } else if (msg.type === 'native:telemetry' && msg.telemetry) {
            this.onNativeTelemetry?.({
              clientId: msg.clientId,
              fps: msg.telemetry.fps,
              frameTimeMs: msg.telemetry.frameTimeMs,
              entityCount: msg.telemetry.entityCount,
              sceneName: msg.sceneName,
            });
          }
        } catch {
          // ignore malformed sync frame
        }
      };

      ws.onclose = () => {
        this.ws = null;
        this.locks = {};
        if (!this.disposed) {
          this.setStatus('disconnected');
          this.onPeersChange?.([]);
          this.onLocksChange?.({});
          this.scheduleReconnect();
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      this.setStatus('disconnected');
      this.scheduleReconnect();
    }
  }

  public setProjectScope(projectRoot: string, projectName?: string): void {
    const cleanRoot = projectRoot.trim();
    const cleanName = (projectName ?? '').trim();
    if (cleanRoot === this.localPresence.projectRoot && cleanName === this.localPresence.projectName) {
      return;
    }
    this.localPresence.projectRoot = cleanRoot;
    this.localPresence.projectName = cleanName;
    this.clearPendingScenePayload();
    this.revision = 0;
    this.locks = {};
    this.onLocksChange?.({});
    this.sendPresence({});
  }

  public sendPresence(patch: {
    projectRoot?: string;
    projectName?: string;
    sceneName?: string;
    selectedEntityId?: string | null;
    cursorWorldPos?: Vec3 | null;
  }): void {
    let scopeChanged = false;
    if (patch.projectRoot !== undefined && patch.projectRoot !== this.localPresence.projectRoot) {
      this.localPresence.projectRoot = patch.projectRoot;
      scopeChanged = true;
    }
    if (patch.projectName !== undefined && patch.projectName !== this.localPresence.projectName) {
      this.localPresence.projectName = patch.projectName;
      scopeChanged = true;
    }
    if (patch.sceneName !== undefined && patch.sceneName !== this.localPresence.sceneName) {
      this.localPresence.sceneName = patch.sceneName;
      scopeChanged = true;
    }
    if (scopeChanged) {
      this.clearPendingScenePayload();
      this.revision = 0;
      this.locks = {};
      this.onLocksChange?.({});
    }
    if (patch.selectedEntityId !== undefined) this.localPresence.selectedEntityId = patch.selectedEntityId;
    if (patch.cursorWorldPos !== undefined) {
      this.localPresence.cursorWorldPos = patch.cursorWorldPos;
      const now = Date.now();
      if (!scopeChanged && patch.selectedEntityId === undefined && patch.sceneName === undefined && now - this.cursorThrottleAt < 65) {
        return;
      }
      this.cursorThrottleAt = now;
    }

    this.send({
      type: 'presence:state',
      clientId: this.clientId,
      displayName: this.displayName,
      color: this.peerColor,
      projectRoot: this.localPresence.projectRoot || undefined,
      projectName: this.localPresence.projectName || undefined,
      sceneName: this.localPresence.sceneName,
      selectedEntityId: this.localPresence.selectedEntityId,
      cursorWorldPos: this.localPresence.cursorWorldPos,
      timestamp: Date.now(),
    });
  }

  public broadcastScene(scene: SceneDocument, sceneName: string, projectName?: string): void {
    this.pendingScenePayload = {
      type: 'scene:delta',
      clientId: this.clientId,
      projectRoot: this.localPresence.projectRoot || undefined,
      projectName: projectName ?? (this.localPresence.projectName || undefined),
      sceneName,
      scene,
      baseRevision: this.revision,
      timestamp: Date.now(),
    };
    if (typeof window === 'undefined') {
      this.flushPending();
      return;
    }
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = window.setTimeout(() => {
      this.debounceTimer = null;
      this.flushPending();
    }, 120);
  }

  public broadcastSceneImmediate(scene: SceneDocument, sceneName: string, projectName?: string): void {
    if (this.debounceTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    const payload: LiveSyncMessage = {
      type: 'scene:delta',
      clientId: this.clientId,
      projectRoot: this.localPresence.projectRoot || undefined,
      projectName: projectName ?? (this.localPresence.projectName || undefined),
      sceneName,
      scene,
      baseRevision: this.revision,
      timestamp: Date.now(),
    };
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.pendingScenePayload = payload;
      return;
    }
    this.pendingScenePayload = null;
    this.send(payload);
  }

  public broadcastEntityPatch(
    entityId: string,
    patch: Partial<EntityData>,
    sceneName: string,
    projectName?: string,
  ): void {
    this.send({
      type: 'scene:entityPatch',
      clientId: this.clientId,
      projectRoot: this.localPresence.projectRoot || undefined,
      projectName: projectName ?? (this.localPresence.projectName || undefined),
      sceneName,
      entityId,
      patch,
      baseRevision: this.revision,
      timestamp: Date.now(),
    });
  }

  public requestFullSync(sceneName?: string): void {
    this.send({
      type: 'sync:requestFull',
      clientId: this.clientId,
      projectRoot: this.localPresence.projectRoot || undefined,
      projectName: this.localPresence.projectName || undefined,
      sceneName: sceneName || this.localPresence.sceneName,
      timestamp: Date.now(),
    });
  }

  public broadcastPlayState(playState: 'edit' | 'play' | 'paused'): void {
    this.flushPending();
    this.send({
      type: 'play:state',
      clientId: this.clientId,
      projectRoot: this.localPresence.projectRoot || undefined,
      projectName: this.localPresence.projectName || undefined,
      sceneName: this.localPresence.sceneName,
      playState,
      timestamp: Date.now(),
    });
  }

  public broadcastScriptHotReload(filename: string, className: string, content: string): void {
    this.send({
      type: 'script:hotReload',
      clientId: this.clientId,
      projectRoot: this.localPresence.projectRoot || undefined,
      projectName: this.localPresence.projectName || undefined,
      sceneName: this.localPresence.sceneName,
      filename,
      className,
      content,
      timestamp: Date.now(),
    });
  }

  public sendEntityLock(entityId: string, lock: boolean): void {
    this.send({
      type: lock ? 'entity:lock' : 'entity:unlock',
      clientId: this.clientId,
      projectRoot: this.localPresence.projectRoot || undefined,
      projectName: this.localPresence.projectName || undefined,
      sceneName: this.localPresence.sceneName,
      entityId,
      timestamp: Date.now(),
    });
  }

  public flushPending(): void {
    if (!this.pendingScenePayload) return;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    const payload = {
      ...this.pendingScenePayload,
      clientId: this.clientId,
      projectRoot: this.localPresence.projectRoot || undefined,
      baseRevision: this.revision,
    };
    this.pendingScenePayload = null;
    this.send(payload);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.debounceTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.pendingScenePayload = null;
    if (this.reconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  private clearPendingScenePayload(): void {
    if (this.debounceTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.pendingScenePayload = null;
  }

  private send(payload: LiveSyncMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private setStatus(next: LiveSyncStatus): void {
    this.status = next;
    this.onStatus?.(next);
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer !== null || typeof window === 'undefined') return;
    const baseDelay = Math.min(20_000, 1000 * Math.pow(2, this.reconnectAttempt));
    const jitter = baseDelay * (0.75 + Math.random() * 0.5);
    const delayMs = Math.round(Math.min(20_000, Math.max(750, jitter)));
    this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 6);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delayMs);
  }
}
