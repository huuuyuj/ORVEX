import { sharedEngineCore } from '../core/coreEngine';

export type InputActionId =
  | 'moveForward'
  | 'moveBackward'
  | 'moveLeft'
  | 'moveRight'
  | 'jump'
  | 'sprint'
  | 'crouch'
  | 'interact'
  | 'flashlight'
  | 'fire';

export type InputActionMapName = 'Gameplay' | 'UI' | 'Vehicle' | 'Custom';

export interface InputActionBinding {
  action: InputActionId;
  label: string;
  primaryCode: string;
  secondaryCode?: string;
  actionMap?: InputActionMapName;
  gamepadButtonIndex?: number;
}

export interface InputActionConfig {
  bindings: Record<InputActionId, InputActionBinding>;
  mouseSensitivity: number;
  invertY: boolean;
  gamepadDeadzone?: number;
  inputBufferWindowMs?: number;
}

export interface InputComboDefinition {
  id: string;
  sequence: InputActionId[];
  windowMs: number;
}

const STORAGE_KEY = 'orvex.inputBindings.v1';

export const DEFAULT_INPUT_BINDINGS: Record<InputActionId, InputActionBinding> = {
  moveForward: { action: 'moveForward', label: 'Move Forward', primaryCode: 'KeyW', secondaryCode: 'ArrowUp', actionMap: 'Gameplay', gamepadButtonIndex: 12 },
  moveBackward: { action: 'moveBackward', label: 'Move Backward', primaryCode: 'KeyS', secondaryCode: 'ArrowDown', actionMap: 'Gameplay', gamepadButtonIndex: 13 },
  moveLeft: { action: 'moveLeft', label: 'Strafe Left', primaryCode: 'KeyA', secondaryCode: 'ArrowLeft', actionMap: 'Gameplay', gamepadButtonIndex: 14 },
  moveRight: { action: 'moveRight', label: 'Strafe Right', primaryCode: 'KeyD', secondaryCode: 'ArrowRight', actionMap: 'Gameplay', gamepadButtonIndex: 15 },
  jump: { action: 'jump', label: 'Jump', primaryCode: 'Space', actionMap: 'Gameplay', gamepadButtonIndex: 0 },
  sprint: { action: 'sprint', label: 'Sprint', primaryCode: 'ShiftLeft', secondaryCode: 'ShiftRight', actionMap: 'Gameplay', gamepadButtonIndex: 10 },
  crouch: { action: 'crouch', label: 'Crouch / Down', primaryCode: 'KeyQ', secondaryCode: 'ControlLeft', actionMap: 'Gameplay', gamepadButtonIndex: 1 },
  interact: { action: 'interact', label: 'Interact / Grab', primaryCode: 'KeyE', actionMap: 'Gameplay', gamepadButtonIndex: 2 },
  flashlight: { action: 'flashlight', label: 'Toggle Flashlight', primaryCode: 'KeyF', actionMap: 'Gameplay', gamepadButtonIndex: 3 },
  fire: { action: 'fire', label: 'Primary Fire / Throw', primaryCode: 'Mouse0', actionMap: 'Gameplay', gamepadButtonIndex: 7 },
};

export function createDefaultInputConfig(): InputActionConfig {
  return {
    bindings: structuredClone(DEFAULT_INPUT_BINDINGS),
    mouseSensitivity: 1.0,
    invertY: false,
    gamepadDeadzone: 0.16,
    inputBufferWindowMs: 140,
  };
}

export function formatKeyCodeLabel(code?: string): string {
  if (!code) return 'None';
  if (code === 'Space') return 'Space';
  if (code === 'Mouse0') return 'LMB';
  if (code === 'Mouse1') return 'MMB';
  if (code === 'Mouse2') return 'RMB';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Shift')) return 'Shift';
  if (code.startsWith('Control')) return 'Ctrl';
  if (code.startsWith('Arrow')) return code.slice(5);
  return code;
}

export class InputActionManager {
  private config: InputActionConfig;
  private activeActionMap: InputActionMapName = 'Gameplay';
  private heldCodes = new Set<string>();
  private justPressedCodes = new Set<string>();
  private justReleasedCodes = new Set<string>();
  private bufferedPressTimestamps = new Map<InputActionId, number>();
  private combos = new Map<string, InputComboDefinition>();
  private recentActionHistory: Array<{ action: InputActionId; atMs: number }> = [];
  private triggeredCombos = new Set<string>();
  private syntheticGamepadAxes: [number, number] = [0, 0];

  constructor(initialConfig?: InputActionConfig) {
    this.config = initialConfig ?? this.loadPersisted();
  }

  public loadPersisted(): InputActionConfig {
    if (typeof window === 'undefined' || !window.localStorage) {
      return createDefaultInputConfig();
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultInputConfig();
      const parsed = JSON.parse(raw) as Partial<InputActionConfig>;
      const base = createDefaultInputConfig();
      if (parsed.bindings) {
        for (const key of Object.keys(base.bindings) as InputActionId[]) {
          if (parsed.bindings[key]?.primaryCode) {
            base.bindings[key] = { ...base.bindings[key], ...parsed.bindings[key] };
          }
        }
      }
      if (typeof parsed.mouseSensitivity === 'number' && Number.isFinite(parsed.mouseSensitivity)) {
        base.mouseSensitivity = Math.max(0.1, Math.min(5, parsed.mouseSensitivity));
      }
      base.invertY = Boolean(parsed.invertY);
      return base;
    } catch {
      return createDefaultInputConfig();
    }
  }

  public savePersisted(): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.config));
    } catch {
      // ignore storage quota
    }
  }

  public getConfig(): InputActionConfig {
    return this.config;
  }

  public setActiveActionMap(mapName: InputActionMapName): void {
    this.activeActionMap = mapName;
  }

  public getActiveActionMap(): InputActionMapName {
    return this.activeActionMap;
  }

  public setActionMapForBinding(action: InputActionId, mapName: InputActionMapName): void {
    if (this.config.bindings[action]) {
      this.config.bindings[action].actionMap = mapName;
    }
  }

  public rebindAction(action: InputActionId, primaryCode: string): void {
    const clean = primaryCode.trim();
    if (!clean) return;
    this.config.bindings[action] = {
      ...this.config.bindings[action],
      primaryCode: clean,
    };
    this.savePersisted();
    sharedEngineCore.eventBus.emit('input', 'input:rebound', { action, primaryCode: clean }, 'InputActionManager');
  }

  public setSensitivity(sens: number, invertY?: boolean): void {
    this.config.mouseSensitivity = Math.max(0.1, Math.min(5.0, sens));
    if (invertY !== undefined) this.config.invertY = invertY;
    this.savePersisted();
  }

  public resetToDefaults(): void {
    this.config = createDefaultInputConfig();
    this.savePersisted();
    sharedEngineCore.eventBus.emit('input', 'input:reset', {}, 'InputActionManager');
  }

  public handleKeyDown(code: string, isRepeat = false, nowMs = Date.now()): void {
    if (!code) return;
    if (!this.heldCodes.has(code) && !isRepeat) {
      this.justPressedCodes.add(code);
      const matchedAction = this.getCodeForEvent(code);
      if (matchedAction) {
        this.bufferedPressTimestamps.set(matchedAction, nowMs);
        this.recordComboAction(matchedAction, nowMs);
      }
    }
    this.heldCodes.add(code);
  }

  public handleKeyUp(code: string): void {
    if (!code) return;
    if (this.heldCodes.delete(code)) {
      this.justReleasedCodes.add(code);
    }
  }

  public clearAll(): void {
    this.heldCodes.clear();
    this.justPressedCodes.clear();
    this.justReleasedCodes.clear();
    this.bufferedPressTimestamps.clear();
    this.recentActionHistory = [];
    this.triggeredCombos.clear();
  }

  public beginFrame(): void {
    this.justPressedCodes.clear();
    this.justReleasedCodes.clear();
  }

  private isBindingActiveInCurrentMap(binding: InputActionBinding): boolean {
    if (!binding.actionMap || this.activeActionMap === 'Custom') return true;
    return binding.actionMap === this.activeActionMap;
  }

  public isActionDown(action: InputActionId): boolean {
    const b = this.config.bindings[action];
    if (!b || !this.isBindingActiveInCurrentMap(b)) return false;
    return (
      this.heldCodes.has(b.primaryCode) ||
      (Boolean(b.secondaryCode) && this.heldCodes.has(b.secondaryCode!))
    );
  }

  public isActionJustPressed(action: InputActionId): boolean {
    const b = this.config.bindings[action];
    if (!b || !this.isBindingActiveInCurrentMap(b)) return false;
    return (
      this.justPressedCodes.has(b.primaryCode) ||
      (Boolean(b.secondaryCode) && this.justPressedCodes.has(b.secondaryCode!))
    );
  }

  /**
   * Consumes an action press within the input buffer window (e.g. jump pressed 100ms before landing).
   */
  public consumeBufferedPress(
    action: InputActionId,
    windowMs = this.config.inputBufferWindowMs ?? 140,
    nowMs = Date.now(),
  ): boolean {
    const b = this.config.bindings[action];
    if (!b || !this.isBindingActiveInCurrentMap(b)) return false;
    const pressedAt = this.bufferedPressTimestamps.get(action);
    if (pressedAt === undefined) return false;
    if (nowMs - pressedAt <= Math.max(0, windowMs)) {
      this.bufferedPressTimestamps.delete(action);
      return true;
    }
    return false;
  }

  public registerCombo(id: string, sequence: InputActionId[], windowMs = 650): void {
    if (!id || sequence.length === 0) return;
    this.combos.set(id, { id, sequence: [...sequence], windowMs: Math.max(100, windowMs) });
  }

  public consumeTriggeredCombo(id: string): boolean {
    return this.triggeredCombos.delete(id);
  }

  private recordComboAction(action: InputActionId, nowMs: number): void {
    this.recentActionHistory.push({ action, atMs: nowMs });
    if (this.recentActionHistory.length > 24) {
      this.recentActionHistory.shift();
    }
    for (const combo of this.combos.values()) {
      const seqLen = combo.sequence.length;
      if (this.recentActionHistory.length < seqLen) continue;
      const tail = this.recentActionHistory.slice(-seqLen);
      const spanOk = tail[tail.length - 1].atMs - tail[0].atMs <= combo.windowMs;
      const seqMatch = tail.every((item, idx) => item.action === combo.sequence[idx]);
      if (spanOk && seqMatch) {
        this.triggeredCombos.add(combo.id);
      }
    }
  }

  public setSyntheticGamepadAxes(x: number, y: number): void {
    this.syntheticGamepadAxes = [
      Math.max(-1, Math.min(1, x)),
      Math.max(-1, Math.min(1, y)),
    ];
  }

  private readGamepadLeftStick(): [number, number] {
    const deadzone = this.config.gamepadDeadzone ?? 0.16;
    let gx = this.syntheticGamepadAxes[0];
    let gy = this.syntheticGamepadAxes[1];
    if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
      const pads = navigator.getGamepads();
      const pad = pads?.[0];
      if (pad && pad.axes && pad.axes.length >= 2) {
        if (Math.abs(pad.axes[0]) > Math.abs(gx)) gx = pad.axes[0];
        if (Math.abs(-pad.axes[1]) > Math.abs(gy)) gy = -pad.axes[1];
      }
    }
    const ax = Math.abs(gx) < deadzone ? 0 : gx;
    const ay = Math.abs(gy) < deadzone ? 0 : gy;
    return [ax, ay];
  }

  public getAxis1D(negativeAction: InputActionId, positiveAction: InputActionId): number {
    const neg = this.isActionDown(negativeAction) ? 1 : 0;
    const pos = this.isActionDown(positiveAction) ? 1 : 0;
    return pos - neg;
  }

  public getAxis2D(
    leftAction: InputActionId = 'moveLeft',
    rightAction: InputActionId = 'moveRight',
    backwardAction: InputActionId = 'moveBackward',
    forwardAction: InputActionId = 'moveForward',
  ): [number, number] {
    const kx = this.getAxis1D(leftAction, rightAction);
    const ky = this.getAxis1D(backwardAction, forwardAction);
    const [gx, gy] = this.readGamepadLeftStick();
    const x = Math.abs(kx) >= Math.abs(gx) ? kx : gx;
    const y = Math.abs(ky) >= Math.abs(gy) ? ky : gy;
    const mag = Math.hypot(x, y);
    if (mag > 1) return [x / mag, y / mag];
    return [Number(x.toFixed(3)), Number(y.toFixed(3))];
  }

  public async triggerGamepadRumble(
    weakMagnitude = 0.4,
    strongMagnitude = 0.6,
    durationMs = 180,
  ): Promise<boolean> {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return false;
    }
    try {
      const pad = navigator.getGamepads()?.[0];
      const actuator = (pad as Gamepad & {
        vibrationActuator?: {
          playEffect?: (type: string, params: Record<string, number>) => Promise<string>;
        };
      } | null)?.vibrationActuator;
      if (!actuator || typeof actuator.playEffect !== 'function') return false;
      await actuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: Math.max(20, Math.min(2000, durationMs)),
        weakMagnitude: Math.max(0, Math.min(1, weakMagnitude)),
        strongMagnitude: Math.max(0, Math.min(1, strongMagnitude)),
      });
      return true;
    } catch {
      return false;
    }
  }

  public getCodeForEvent(code: string): InputActionId | null {
    for (const binding of Object.values(this.config.bindings)) {
      if (binding.primaryCode === code || binding.secondaryCode === code) {
        return binding.action;
      }
    }
    return null;
  }

  public toScriptInputSnapshot(): {
    w: boolean;
    a: boolean;
    s: boolean;
    d: boolean;
    space: boolean;
    shift: boolean;
  } {
    return {
      w: this.isActionDown('moveForward'),
      a: this.isActionDown('moveLeft'),
      s: this.isActionDown('moveBackward'),
      d: this.isActionDown('moveRight'),
      space: this.isActionDown('jump'),
      shift: this.isActionDown('sprint'),
    };
  }
}

export const sharedInputManager = new InputActionManager();
