import { computeAdaptiveMusicMix } from '../systems/packs/engineSystems80';
import {
  AudioMixerGroup,
  AudioReverbZoneComponent,
  EntityData,
  ReverbPreset,
  SceneDocument,
  Vec3,
} from '../core/types';

export type AudioOcclusionRaycastFn = (
  origin: Vec3,
  direction: Vec3,
  maxDistance: number,
) => { distance: number; entityId?: string } | null;

export interface AudioBusConfig {
  group: AudioMixerGroup;
  volume: number; // 0..1
  muted: boolean;
  solo: boolean;
}

export interface AudioVoiceTelemetry {
  entityId: string;
  clipPath: string;
  group: AudioMixerGroup;
  spatial3D: boolean;
  occluded: boolean;
}

export interface AudioRuntimeTelemetry {
  initialized: boolean;
  paused: boolean;
  activeVoices: number;
  voices: AudioVoiceTelemetry[];
  rmsLevel: number;
  peakDb: number;
  reverbPreset: ReverbPreset;
  reverbWetLevel: number;
  adaptiveIntensity: number;
  buses: AudioBusConfig[];
}

interface ActiveVoice {
  entityId: string;
  group: AudioMixerGroup;
  gain: GainNode;
  occlusionFilter?: BiquadFilterNode;
  panner?: PannerNode;
  oscillator?: OscillatorNode;
  bufferSource?: AudioBufferSourceNode;
  clipPath?: string;
  spatial3D: boolean;
  occluded: boolean;
}

export const AUDIO_MIXER_GROUPS: readonly AudioMixerGroup[] = [
  'Master',
  'BGM',
  'SFX',
  'UI',
  'Music',
  'Voice',
  'Ambient',
] as const;

export const REVERB_PRESET_DEFAULTS: Record<
  ReverbPreset,
  { decaySeconds: number; wetLevel: number; dampingHz: number }
> = {
  SmallRoom: { decaySeconds: 0.65, wetLevel: 0.25, dampingHz: 4200 },
  Hallway: { decaySeconds: 1.65, wetLevel: 0.45, dampingHz: 3200 },
  Cave: { decaySeconds: 2.85, wetLevel: 0.68, dampingHz: 2100 },
  Cathedral: { decaySeconds: 4.4, wetLevel: 0.78, dampingHz: 2600 },
  Outdoor: { decaySeconds: 0.4, wetLevel: 0.12, dampingHz: 5400 },
};

export interface ReverbMixSample {
  wetLevel: number;
  decaySeconds: number;
  preset: ReverbPreset;
  activeZoneId: string | null;
  activeZoneCount: number;
}

export function evaluateReverbMixAtPoint(
  listenerPos: Vec3,
  entities: EntityData[],
): ReverbMixSample {
  let weightedWetSum = 0;
  let weightedDecaySum = 0;
  let weightTotal = 0;
  let bestWet = 0;
  let bestPreset: ReverbPreset = 'SmallRoom';
  let activeZoneId: string | null = null;
  let activeZoneCount = 0;

  for (const entity of entities) {
    if (!entity.active || !entity.audioReverbZone || !entity.audioReverbZone.enabled) continue;
    const rz: AudioReverbZoneComponent = entity.audioReverbZone;
    const dx = listenerPos[0] - entity.transform.position[0];
    const dy = listenerPos[1] - entity.transform.position[1];
    const dz = listenerPos[2] - entity.transform.position[2];
    const dist = Math.hypot(dx, dy, dz);
    const minD = Math.max(0.1, rz.minDistance);
    const maxD = Math.max(minD + 0.1, rz.maxDistance);
    if (dist > maxD) continue;

    const factor = dist <= minD ? 1 : 1 - (dist - minD) / (maxD - minD);
    const wet = Math.max(0, Math.min(1, rz.wetLevel * factor));
    activeZoneCount += 1;
    weightedWetSum += wet * factor;
    weightedDecaySum += rz.decaySeconds * factor;
    weightTotal += factor;

    if (wet > bestWet) {
      bestWet = wet;
      bestPreset = rz.preset;
      activeZoneId = entity.id;
    }
  }

  return {
    wetLevel: weightTotal > 1e-4 ? Math.max(bestWet, Math.min(1, weightedWetSum / Math.max(1, weightTotal * 0.75))) : 0,
    decaySeconds: weightTotal > 1e-4 ? weightedDecaySum / weightTotal : 1.2,
    preset: bestPreset,
    activeZoneId,
    activeZoneCount,
  };
}

export interface AudioOcclusionSample {
  occluded: boolean;
  occluderCount: number;
  attenuationFactor: number; // 1.0 = clear, ~0.18 = heavily occluded
  lowpassCutoffHz: number;
}

/**
 * Computes fractional occlusion attenuation and low-pass cutoff across all static colliders
 * intersecting the segment between listener and source.
 */
export function evaluateAudioOcclusionFactor(
  listenerPos: Vec3,
  sourcePos: Vec3,
  entities: EntityData[],
  sourceEntityId?: string,
): AudioOcclusionSample {
  const dx = sourcePos[0] - listenerPos[0];
  const dy = sourcePos[1] - listenerPos[1];
  const dz = sourcePos[2] - listenerPos[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.2) {
    return { occluded: false, occluderCount: 0, attenuationFactor: 1.0, lowpassCutoffHz: 18000 };
  }

  const invX = Math.abs(dx) > 1e-6 ? 1 / dx : 1e6;
  const invY = Math.abs(dy) > 1e-6 ? 1 / dy : 1e6;
  const invZ = Math.abs(dz) > 1e-6 ? 1 / dz : 1e6;

  let occluderCount = 0;
  for (const ent of entities) {
    if (!ent.active || ent.id === sourceEntityId || !ent.collider?.enabled || ent.collider.isTrigger) {
      continue;
    }
    if (ent.rigidbody?.enabled && ent.rigidbody.bodyType === 'Dynamic') continue;
    const p = ent.transform.position;
    const s = ent.transform.scale;
    const hx = Math.max(0.05, ent.collider.size[0] * 0.5 * s[0]);
    const hy = Math.max(0.05, ent.collider.size[1] * 0.5 * s[1]);
    const hz = Math.max(0.05, ent.collider.size[2] * 0.5 * s[2]);
    const minX = p[0] + ent.collider.center[0] * s[0] - hx;
    const maxX = p[0] + ent.collider.center[0] * s[0] + hx;
    const minY = p[1] + ent.collider.center[1] * s[1] - hy;
    const maxY = p[1] + ent.collider.center[1] * s[1] + hy;
    const minZ = p[2] + ent.collider.center[2] * s[2] - hz;
    const maxZ = p[2] + ent.collider.center[2] * s[2] + hz;

    const tx1 = (minX - listenerPos[0]) * invX;
    const tx2 = (maxX - listenerPos[0]) * invX;
    let tmin = Math.min(tx1, tx2);
    let tmax = Math.max(tx1, tx2);

    const ty1 = (minY - listenerPos[1]) * invY;
    const ty2 = (maxY - listenerPos[1]) * invY;
    tmin = Math.max(tmin, Math.min(ty1, ty2));
    tmax = Math.min(tmax, Math.max(ty1, ty2));

    const tz1 = (minZ - listenerPos[2]) * invZ;
    const tz2 = (maxZ - listenerPos[2]) * invZ;
    tmin = Math.max(tmin, Math.min(tz1, tz2));
    tmax = Math.min(tmax, Math.max(tz1, tz2));

    if (tmax >= Math.max(0.02, tmin) && tmin < 0.96 && tmax > 0.02) {
      occluderCount += 1;
    }
  }

  if (occluderCount === 0) {
    return { occluded: false, occluderCount: 0, attenuationFactor: 1.0, lowpassCutoffHz: 18000 };
  }
  const attenuationFactor = Number(Math.max(0.18, Math.pow(0.48, occluderCount)).toFixed(3));
  const lowpassCutoffHz = Math.max(320, Math.round(18000 * Math.pow(0.18, Math.min(3, occluderCount))));
  return {
    occluded: true,
    occluderCount,
    attenuationFactor,
    lowpassCutoffHz,
  };
}

/**
 * Checks if any static non-trigger collider AABB blocks the segment between listener and source.
 */
export function evaluateAudioOcclusion(
  listenerPos: Vec3,
  sourcePos: Vec3,
  entities: EntityData[],
  sourceEntityId?: string,
): boolean {
  return evaluateAudioOcclusionFactor(listenerPos, sourcePos, entities, sourceEntityId).occluded;
}

export function computeDopplerPitchScale(
  listenerPos: Vec3,
  listenerVel: Vec3,
  sourcePos: Vec3,
  sourceVel: Vec3,
  speedOfSound = 343,
  dopplerFactor = 1.0,
): number {
  const dx = listenerPos[0] - sourcePos[0];
  const dy = listenerPos[1] - sourcePos[1];
  const dz = listenerPos[2] - sourcePos[2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-4) return 1.0;

  const nx = dx / dist;
  const ny = dy / dist;
  const nz = dz / dist;

  // Positive radial speed means approaching listener
  const vSourceAlong = sourceVel[0] * nx + sourceVel[1] * ny + sourceVel[2] * nz;
  const vListenerAlong = listenerVel[0] * nx + listenerVel[1] * ny + listenerVel[2] * nz;
  const c = Math.max(50, speedOfSound);
  const ratio = (c - vListenerAlong * dopplerFactor) / Math.max(20, c - vSourceAlong * dopplerFactor);
  return Math.max(0.5, Math.min(2.0, ratio));
}

export function resolveAudioAssetUrl(clipPath: string): string {
  const clean = clipPath.trim();
  if (!clean) return '';
  if (/^(https?:|data:|blob:|\/project-assets\/)/i.test(clean)) {
    return clean;
  }
  return `/project-assets/${clean.replace(/^\/+/, '')}`;
}

export class OrvexAudioRuntime {
  private ctx: AudioContext | null = null;
  private voices = new Map<string, ActiveVoice>();
  private bufferCache = new Map<string, AudioBuffer>();
  private pendingLoads = new Map<string, Promise<AudioBuffer | null>>();
  private paused = false;
  private dryBus: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private analyserSamples: Float32Array<ArrayBuffer> | null = null;
  private busNodes = new Map<AudioMixerGroup, GainNode>();
  private busConfigs = new Map<AudioMixerGroup, AudioBusConfig>(
    AUDIO_MIXER_GROUPS.map((group) => [
      group,
      { group, volume: group === 'Master' ? 0.9 : 0.85, muted: false, solo: false },
    ]),
  );
  private convolver: ConvolverNode | null = null;
  private reverbFilter: BiquadFilterNode | null = null;
  private lastListenerPos: Vec3 = [0, 0, 0];
  private activeReverbKey = '';
  private currentReverbPreset: ReverbPreset = 'SmallRoom';
  private currentReverbWet = 0;
  private adaptiveIntensity = 0;
  private adaptiveStems: {
    ambientGain: GainNode;
    explorationGain: GainNode;
    combatGain: GainNode;
    brassGain: GainNode;
    oscs: OscillatorNode[];
  } | null = null;

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!AudioCtx) return null;
    try {
      this.ctx = new AudioCtx();
      this.setupMasterBuses(this.ctx);
      return this.ctx;
    } catch {
      this.ctx = null;
      return null;
    }
  }

  private setupMasterBuses(ctx: AudioContext): void {
    this.masterGain = ctx.createGain();
    this.masterCompressor =
      typeof ctx.createDynamicsCompressor === 'function' ? ctx.createDynamicsCompressor() : null;
    this.masterAnalyser =
      typeof ctx.createAnalyser === 'function' ? ctx.createAnalyser() : null;

    if (this.masterAnalyser) {
      this.masterAnalyser.fftSize = 256;
      this.analyserSamples = new Float32Array(new ArrayBuffer(this.masterAnalyser.fftSize * 4));
    }

    if (this.masterCompressor) {
      this.masterCompressor.threshold.value = -8;
      this.masterCompressor.knee.value = 12;
      this.masterCompressor.ratio.value = 4;
      this.masterGain.connect(this.masterCompressor);
      if (this.masterAnalyser) {
        this.masterCompressor.connect(this.masterAnalyser);
        this.masterAnalyser.connect(ctx.destination);
      } else {
        this.masterCompressor.connect(ctx.destination);
      }
    } else if (this.masterAnalyser) {
      this.masterGain.connect(this.masterAnalyser);
      this.masterAnalyser.connect(ctx.destination);
    } else {
      this.masterGain.connect(ctx.destination);
    }

    this.dryBus = ctx.createGain();
    this.dryBus.gain.value = 1.0;
    this.dryBus.connect(this.masterGain);

    for (const group of AUDIO_MIXER_GROUPS) {
      if (group === 'Master') {
        this.busNodes.set('Master', this.masterGain);
        continue;
      }
      const g = ctx.createGain();
      g.connect(this.dryBus);
      this.busNodes.set(group, g);
    }

    if (typeof ctx.createConvolver === 'function') {
      this.wetBus = ctx.createGain();
      this.wetBus.gain.value = 0.0;
      this.convolver = ctx.createConvolver();
      this.reverbFilter = ctx.createBiquadFilter();
      this.reverbFilter.type = 'lowpass';
      this.reverbFilter.frequency.value = 3200;

      this.reverbFilter.connect(this.convolver);
      this.convolver.connect(this.wetBus);
      this.wetBus.connect(this.masterGain);
      this.applyReverbProfile('Hallway', 1.65);
    }

    this.syncMixerBusGains();
  }

  private syncMixerBusGains(): void {
    const anySolo = Array.from(this.busConfigs.values()).some(
      (b) => b.group !== 'Master' && b.solo,
    );
    for (const [group, cfg] of this.busConfigs.entries()) {
      const node = this.busNodes.get(group);
      if (!node || !this.ctx) continue;
      let targetGain = cfg.muted ? 0 : cfg.volume;
      if (group !== 'Master' && anySolo && !cfg.solo) {
        targetGain = 0;
      }
      node.gain.setTargetAtTime(Math.max(0, Math.min(1.5, targetGain)), this.ctx.currentTime, 0.02);
    }
  }

  public setBusConfig(
    group: AudioMixerGroup,
    patch: Partial<Omit<AudioBusConfig, 'group'>>,
  ): AudioBusConfig {
    const prev = this.busConfigs.get(group) ?? {
      group,
      volume: 0.85,
      muted: false,
      solo: false,
    };
    const next: AudioBusConfig = {
      group,
      volume:
        patch.volume !== undefined
          ? Math.max(0, Math.min(1.5, patch.volume))
          : prev.volume,
      muted: patch.muted ?? prev.muted,
      solo: patch.solo ?? prev.solo,
    };
    this.busConfigs.set(group, next);
    if (group === 'BGM' || group === 'Music') {
      const alias: AudioMixerGroup = group === 'BGM' ? 'Music' : 'BGM';
      this.busConfigs.set(alias, { ...next, group: alias });
    }
    this.syncMixerBusGains();
    return next;
  }

  public getBusConfigs(): AudioBusConfig[] {
    return AUDIO_MIXER_GROUPS.map((g) => ({
      ...(this.busConfigs.get(g) ?? { group: g, volume: 0.85, muted: false, solo: false }),
    }));
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  private applyReverbProfile(preset: ReverbPreset, decaySeconds: number): void {
    if (!this.ctx || !this.convolver) return;
    const roundedDecay = Math.round(decaySeconds * 10) / 10;
    const key = `${preset}:${roundedDecay}`;
    if (this.activeReverbKey === key) return;
    this.activeReverbKey = key;
    this.currentReverbPreset = preset;

    const profile = REVERB_PRESET_DEFAULTS[preset] ?? REVERB_PRESET_DEFAULTS.Hallway;
    if (this.reverbFilter) {
      this.reverbFilter.frequency.setTargetAtTime(profile.dampingHz, this.ctx.currentTime, 0.05);
    }

    const sampleRate = this.ctx.sampleRate;
    const length = Math.max(
      1024,
      Math.floor(sampleRate * Math.max(0.25, Math.min(6.0, decaySeconds))),
    );
    const impulse = this.ctx.createBuffer(2, length, sampleRate);
    let seed = 1337;
    const nextRand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647) * 2 - 1;
    };

    for (let ch = 0; ch < 2; ch++) {
      const channelData = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, 2.2 + (preset === 'Cathedral' ? 0.5 : 1.0));
        channelData[i] = nextRand() * env * 0.45;
      }
    }
    this.convolver.buffer = impulse;
  }

  private async loadAudioBuffer(clipPath: string): Promise<AudioBuffer | null> {
    const url = resolveAudioAssetUrl(clipPath);
    if (!url || typeof fetch === 'undefined') return null;

    const cached = this.bufferCache.get(url);
    if (cached) return cached;

    const existing = this.pendingLoads.get(url);
    if (existing) return existing;

    const promise = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const arrayBuf = await res.arrayBuffer();
        const ctx = this.ensureContext();
        if (!ctx) return null;
        const decoded = await ctx.decodeAudioData(arrayBuf);
        this.bufferCache.set(url, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.pendingLoads.delete(url);
      }
    })();

    this.pendingLoads.set(url, promise);
    return promise;
  }

  private createVoiceRouting(
    ctx: AudioContext,
    group: AudioMixerGroup,
    spatial3D: boolean,
    position: Vec3,
    minDistance: number,
    maxDistance: number,
  ): {
    input: AudioNode;
    gain: GainNode;
    occlusionFilter?: BiquadFilterNode;
    panner?: PannerNode;
  } {
    const gain = ctx.createGain();
    const targetBus =
      this.busNodes.get(group === 'Master' ? 'SFX' : group) ?? this.dryBus ?? ctx.destination;
    gain.connect(targetBus);
    if (this.reverbFilter) {
      gain.connect(this.reverbFilter);
    }

    let tail: AudioNode = gain;
    let occlusionFilter: BiquadFilterNode | undefined;
    if (typeof ctx.createBiquadFilter === 'function') {
      occlusionFilter = ctx.createBiquadFilter();
      occlusionFilter.type = 'lowpass';
      occlusionFilter.frequency.value = 18000;
      occlusionFilter.connect(gain);
      tail = occlusionFilter;
    }

    if (spatial3D && typeof ctx.createPanner === 'function') {
      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = Math.max(0.5, minDistance || 1);
      panner.maxDistance = Math.max(panner.refDistance + 1, maxDistance || 40);
      panner.rolloffFactor = 1.0;
      const now = ctx.currentTime;
      if (panner.positionX) {
        panner.positionX.setValueAtTime(position[0], now);
        panner.positionY.setValueAtTime(position[1], now);
        panner.positionZ.setValueAtTime(position[2], now);
      } else {
        panner.setPosition(position[0], position[1], position[2]);
      }
      panner.connect(tail);
      return { input: panner, gain, occlusionFilter, panner };
    }

    return { input: tail, gain, occlusionFilter };
  }

  public start(scene: SceneDocument): void {
    this.stopVoicesOnly();
    this.paused = false;

    const audibleSources = scene.entities.filter(
      (e) =>
        e.active &&
        e.audioSource &&
        e.audioSource.enabled &&
        e.audioSource.playOnAwake &&
        e.audioSource.volume > 0.001,
    );
    if (audibleSources.length === 0) return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    for (const entity of audibleSources) {
      const src = entity.audioSource!;
      void this.spawnVoice({
        entityId: entity.id,
        clipPath: src.clipPath,
        group: src.mixerGroup ?? 'SFX',
        volume: src.volume,
        pitch: src.pitch,
        loop: src.loop,
        spatial3D: src.spatial3D,
        position: entity.transform.position,
        minDistance: src.minDistance,
        maxDistance: src.maxDistance,
      });
    }
  }

  public startAdaptiveMusic(): void {
    const ctx = this.ensureContext();
    if (!ctx || this.adaptiveStems) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    try {
      const musicBus = this.busNodes.get('Music') ?? this.dryBus ?? ctx.destination;
      const masterMusicFilter = ctx.createBiquadFilter();
      masterMusicFilter.type = 'lowpass';
      masterMusicFilter.frequency.value = 1800;
      masterMusicFilter.connect(musicBus);

      const mkStem = (freq: number, wave: OscillatorType, initialGain: number): { gain: GainNode; osc: OscillatorNode } => {
        const gain = ctx.createGain();
        gain.gain.value = initialGain;
        const osc = ctx.createOscillator();
        osc.type = wave;
        osc.frequency.value = freq;
        osc.connect(gain);
        gain.connect(masterMusicFilter);
        osc.start();
        return { gain, osc };
      };

      const mix = computeAdaptiveMusicMix(this.adaptiveIntensity);
      const ambient = mkStem(110, 'sine', mix.ambientStem * 0.035);
      const exploration = mkStem(164.81, 'triangle', mix.explorationStem * 0.03);
      const combat = mkStem(82.41, 'sawtooth', mix.combatPercussionStem * 0.025);
      const brass = mkStem(220, 'sawtooth', mix.orchestraBrassStem * 0.02);

      this.adaptiveStems = {
        ambientGain: ambient.gain,
        explorationGain: exploration.gain,
        combatGain: combat.gain,
        brassGain: brass.gain,
        oscs: [ambient.osc, exploration.osc, combat.osc, brass.osc],
      };
    } catch {
      this.adaptiveStems = null;
    }
  }

  public updateAdaptiveMusic(intensity01: number): {
    ambientStem: number;
    explorationStem: number;
    combatPercussionStem: number;
    orchestraBrassStem: number;
  } {
    const clamped = Math.max(0, Math.min(1, intensity01));
    this.adaptiveIntensity = clamped;
    const mix = computeAdaptiveMusicMix(clamped);
    if (this.ctx && this.adaptiveStems && !this.paused) {
      const now = this.ctx.currentTime;
      this.adaptiveStems.ambientGain.gain.setTargetAtTime(mix.ambientStem * 0.035, now, 0.18);
      this.adaptiveStems.explorationGain.gain.setTargetAtTime(mix.explorationStem * 0.03, now, 0.18);
      this.adaptiveStems.combatGain.gain.setTargetAtTime(mix.combatPercussionStem * 0.025, now, 0.12);
      this.adaptiveStems.brassGain.gain.setTargetAtTime(mix.orchestraBrassStem * 0.02, now, 0.12);
    }
    return mix;
  }

  public stopAdaptiveMusic(): void {
    if (!this.adaptiveStems) return;
    try {
      for (const osc of this.adaptiveStems.oscs) {
        osc.stop();
        osc.disconnect();
      }
      this.adaptiveStems.ambientGain.disconnect();
      this.adaptiveStems.explorationGain.disconnect();
      this.adaptiveStems.combatGain.disconnect();
      this.adaptiveStems.brassGain.disconnect();
    } catch {
      // ignore
    }
    this.adaptiveStems = null;
    this.adaptiveIntensity = 0;
  }

  private async spawnVoice(opts: {
    entityId: string;
    clipPath?: string;
    group?: AudioMixerGroup;
    volume: number;
    pitch: number;
    loop: boolean;
    spatial3D?: boolean;
    position?: Vec3;
    minDistance?: number;
    maxDistance?: number;
  }): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const group: AudioMixerGroup = opts.group ?? 'SFX';
    const pitch = Math.max(0.25, Math.min(3.0, opts.pitch || 1.0));
    const position: Vec3 = opts.position ?? [0, 0, 0];

    let buffer: AudioBuffer | null = null;
    if (opts.clipPath && opts.clipPath.trim()) {
      buffer = await this.loadAudioBuffer(opts.clipPath);
    }

    if (!this.ctx || this.paused) return;

    try {
      const now = ctx.currentTime;
      const routing = this.createVoiceRouting(
        ctx,
        group,
        Boolean(opts.spatial3D),
        position,
        opts.minDistance ?? 1,
        opts.maxDistance ?? 40,
      );

      if (buffer) {
        const bufSrc = ctx.createBufferSource();
        bufSrc.buffer = buffer;
        bufSrc.loop = opts.loop;
        bufSrc.playbackRate.value = pitch;
        const clampedVol = Math.max(0.0001, Math.min(1.0, opts.volume));
        routing.gain.gain.setValueAtTime(0.0001, now);
        routing.gain.gain.exponentialRampToValueAtTime(clampedVol, now + 0.03);
        bufSrc.connect(routing.input);
        bufSrc.start(now);

        if (opts.loop) {
          this.stopVoice(opts.entityId);
          this.voices.set(opts.entityId, {
            entityId: opts.entityId,
            group,
            bufferSource: bufSrc,
            gain: routing.gain,
            occlusionFilter: routing.occlusionFilter,
            panner: routing.panner,
            clipPath: opts.clipPath,
            spatial3D: Boolean(opts.spatial3D),
            occluded: false,
          });
        } else {
          bufSrc.onended = () => {
            try {
              bufSrc.disconnect();
              routing.panner?.disconnect();
              routing.occlusionFilter?.disconnect();
              routing.gain.disconnect();
            } catch {
              // ignore
            }
          };
        }
        return;
      }

      // Graceful synthesized WebAudio fallback when clipPath is empty or asset cannot be decoded
      const osc = ctx.createOscillator();
      osc.type = opts.loop ? 'triangle' : 'sine';
      osc.frequency.value = Math.max(80, 220 * pitch);
      const clampedVol = Math.max(0, Math.min(0.25, opts.volume * 0.12));
      routing.gain.gain.setValueAtTime(0.0001, now);
      routing.gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, clampedVol), now + 0.04);
      if (!opts.loop) {
        routing.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      }
      osc.connect(routing.input);
      osc.start(now);
      if (!opts.loop) {
        osc.stop(now + 0.3);
      } else {
        this.stopVoice(opts.entityId);
        this.voices.set(opts.entityId, {
          entityId: opts.entityId,
          group,
          oscillator: osc,
          gain: routing.gain,
          occlusionFilter: routing.occlusionFilter,
          panner: routing.panner,
          clipPath: opts.clipPath,
          spatial3D: Boolean(opts.spatial3D),
          occluded: false,
        });
      }
    } catch {
      // Ignore browser autoplay restrictions cleanly
    }
  }

  public updateListener(position: Vec3, forward: Vec3, up: Vec3 = [0, 1, 0]): void {
    this.lastListenerPos = [position[0], position[1], position[2]];
    if (!this.ctx || this.paused) return;
    const listener = this.ctx.listener;
    const now = this.ctx.currentTime;
    try {
      if (listener.positionX) {
        listener.positionX.setTargetAtTime(position[0], now, 0.02);
        listener.positionY.setTargetAtTime(position[1], now, 0.02);
        listener.positionZ.setTargetAtTime(position[2], now, 0.02);
        listener.forwardX.setTargetAtTime(forward[0], now, 0.02);
        listener.forwardY.setTargetAtTime(forward[1], now, 0.02);
        listener.forwardZ.setTargetAtTime(forward[2], now, 0.02);
        listener.upX.setTargetAtTime(up[0], now, 0.02);
        listener.upY.setTargetAtTime(up[1], now, 0.02);
        listener.upZ.setTargetAtTime(up[2], now, 0.02);
      } else if (typeof listener.setPosition === 'function') {
        listener.setPosition(position[0], position[1], position[2]);
        listener.setOrientation(forward[0], forward[1], forward[2], up[0], up[1], up[2]);
      }
    } catch {
      // Ignore unsupported listener property changes
    }
  }

  public update(
    scene: SceneDocument,
    listenerVel: Vec3 = [0, 0, 0],
    raycastFn?: AudioOcclusionRaycastFn,
  ): void {
    if (!this.ctx || this.paused) return;
    const now = this.ctx.currentTime;

    if (this.wetBus && this.convolver) {
      const mix = evaluateReverbMixAtPoint(this.lastListenerPos, scene.entities);
      this.currentReverbWet = mix.wetLevel;
      if (mix.wetLevel > 0.005) {
        this.applyReverbProfile(mix.preset, mix.decaySeconds);
      }
      this.wetBus.gain.setTargetAtTime(mix.wetLevel, now, 0.08);
      if (this.dryBus) {
        this.dryBus.gain.setTargetAtTime(1.0 - mix.wetLevel * 0.35, now, 0.08);
      }
    }

    for (const [id, voice] of this.voices.entries()) {
      const entity = scene.entities.find((e) => e.id === id);
      if (!entity || !entity.active || !entity.audioSource?.enabled) {
        this.stopVoice(id);
        continue;
      }

      const src = entity.audioSource;
      const basePitch = Math.max(0.25, Math.min(3.0, src.pitch));
      const dopplerScale = src.spatial3D
        ? computeDopplerPitchScale(
            this.lastListenerPos,
            listenerVel,
            entity.transform.position,
            entity.rigidbody?.velocity ?? [0, 0, 0],
          )
        : 1.0;
      const pitch = Math.max(0.25, Math.min(3.0, basePitch * dopplerScale));

      let occSample =
        Boolean(src.spatial3D) && Boolean(src.occlusionEnabled)
          ? evaluateAudioOcclusionFactor(
              this.lastListenerPos,
              entity.transform.position,
              scene.entities,
              entity.id,
            )
          : { occluded: false, occluderCount: 0, attenuationFactor: 1.0, lowpassCutoffHz: 18000 };

      if (Boolean(src.spatial3D) && Boolean(src.occlusionEnabled) && raycastFn) {
        const dx = entity.transform.position[0] - this.lastListenerPos[0];
        const dy = entity.transform.position[1] - this.lastListenerPos[1];
        const dz = entity.transform.position[2] - this.lastListenerPos[2];
        const dist = Math.hypot(dx, dy, dz);
        if (dist > 0.35) {
          const hit = raycastFn(
            this.lastListenerPos,
            [dx / dist, dy / dist, dz / dist],
            dist * 0.94,
          );
          if (hit && hit.entityId !== entity.id && hit.distance < dist * 0.94) {
            occSample = {
              occluded: true,
              occluderCount: Math.max(1, occSample.occluderCount),
              attenuationFactor: Math.min(occSample.attenuationFactor, 0.34),
              lowpassCutoffHz: Math.min(occSample.lowpassCutoffHz, 1500),
            };
          }
        }
      }
      voice.occluded = occSample.occluded;

      if (voice.occlusionFilter) {
        voice.occlusionFilter.frequency.setTargetAtTime(
          occSample.lowpassCutoffHz,
          now,
          0.06,
        );
      }

      const occGainScale = occSample.attenuationFactor;
      if (voice.bufferSource) {
        const vol = Math.max(0.0001, Math.min(1.0, src.volume * occGainScale));
        voice.gain.gain.setTargetAtTime(vol, now, 0.03);
        voice.bufferSource.playbackRate.setTargetAtTime(pitch, now, 0.03);
      } else if (voice.oscillator) {
        const vol = Math.max(0.0001, Math.min(0.25, src.volume * 0.12 * occGainScale));
        const freq = Math.max(80, 220 * pitch);
        voice.gain.gain.setTargetAtTime(vol, now, 0.03);
        voice.oscillator.frequency.setTargetAtTime(freq, now, 0.03);
      }

      if (voice.panner) {
        const p = entity.transform.position;
        if (voice.panner.positionX) {
          voice.panner.positionX.setTargetAtTime(p[0], now, 0.03);
          voice.panner.positionY.setTargetAtTime(p[1], now, 0.03);
          voice.panner.positionZ.setTargetAtTime(p[2], now, 0.03);
        } else {
          voice.panner.setPosition(p[0], p[1], p[2]);
        }
        voice.panner.refDistance = Math.max(0.5, src.minDistance || 1);
        voice.panner.maxDistance = Math.max(voice.panner.refDistance + 1, src.maxDistance || 40);
      }
    }
  }

  public getAudioTelemetry(): AudioRuntimeTelemetry {
    let rmsLevel = 0;
    let peakDb = -60;
    if (this.masterAnalyser && this.analyserSamples) {
      try {
        this.masterAnalyser.getFloatTimeDomainData(this.analyserSamples);
        let sumSq = 0;
        let peak = 0;
        for (let i = 0; i < this.analyserSamples.length; i++) {
          const v = Math.abs(this.analyserSamples[i]);
          sumSq += v * v;
          if (v > peak) peak = v;
        }
        rmsLevel = Math.min(1, Math.sqrt(sumSq / this.analyserSamples.length));
        peakDb = peak > 1e-4 ? Math.max(-60, Math.round(20 * Math.log10(peak) * 10) / 10) : -60;
      } catch {
        // ignore
      }
    }

    return {
      initialized: Boolean(this.ctx),
      paused: this.paused,
      activeVoices: this.voices.size,
      voices: Array.from(this.voices.values()).map((v) => ({
        entityId: v.entityId,
        clipPath: v.clipPath || 'SynthOscillator',
        group: v.group,
        spatial3D: v.spatial3D,
        occluded: v.occluded,
      })),
      rmsLevel,
      peakDb,
      reverbPreset: this.currentReverbPreset,
      reverbWetLevel: this.currentReverbWet,
      adaptiveIntensity: this.adaptiveIntensity,
      buses: this.getBusConfigs(),
    };
  }

  public playOneShot(
    clipPathOrVolume: string | number = 0.8,
    volumeOrPitch = 1.0,
    pitchArg = 1.0,
  ): void {
    if (this.paused) return;
    const clipPath = typeof clipPathOrVolume === 'string' ? clipPathOrVolume : '';
    const volume = typeof clipPathOrVolume === 'string' ? volumeOrPitch : clipPathOrVolume;
    const pitch = typeof clipPathOrVolume === 'string' ? pitchArg : volumeOrPitch;

    void this.spawnVoice({
      entityId: `oneshot-${Date.now()}`,
      clipPath,
      group: 'SFX',
      volume,
      pitch,
      loop: false,
      spatial3D: false,
    });
  }

  public previewClip(clipPath: string, volume = 0.8, pitch = 1.0): void {
    const wasPaused = this.paused;
    this.paused = false;
    void this.spawnVoice({
      entityId: `preview-${Date.now()}`,
      clipPath,
      group: 'SFX',
      volume,
      pitch,
      loop: false,
      spatial3D: false,
    }).finally(() => {
      this.paused = wasPaused;
    });
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (!this.ctx) return;
    if (paused && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    } else if (!paused && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  private stopVoice(id: string): void {
    const voice = this.voices.get(id);
    if (!voice) return;
    try {
      voice.oscillator?.stop();
      voice.oscillator?.disconnect();
      voice.bufferSource?.stop();
      voice.bufferSource?.disconnect();
      voice.panner?.disconnect();
      voice.occlusionFilter?.disconnect();
      voice.gain.disconnect();
    } catch {
      // ignore
    }
    this.voices.delete(id);
  }

  private stopVoicesOnly(): void {
    for (const id of Array.from(this.voices.keys())) {
      this.stopVoice(id);
    }
    this.voices.clear();
  }

  public stop(): void {
    this.stopAdaptiveMusic();
    this.stopVoicesOnly();
    try {
      this.reverbFilter?.disconnect();
      this.convolver?.disconnect();
      this.wetBus?.disconnect();
      this.dryBus?.disconnect();
      for (const [group, node] of this.busNodes.entries()) {
        if (group !== 'Master') node.disconnect();
      }
      this.masterGain?.disconnect();
      this.masterCompressor?.disconnect();
      this.masterAnalyser?.disconnect();
    } catch {
      // ignore
    }
    this.busNodes.clear();
    this.reverbFilter = null;
    this.convolver = null;
    this.wetBus = null;
    this.dryBus = null;
    this.masterGain = null;
    this.masterCompressor = null;
    this.masterAnalyser = null;
    this.analyserSamples = null;
    this.activeReverbKey = '';
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.paused = false;
  }
}
