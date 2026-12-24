import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import {
  AnimLodStats,
  hasExplicitTangents,
  sampleChannelAtTime,
} from '../../engine/animation/animationStudioWave1';
import { sampleEntityKeyframes } from '../../engine/animation/animation';
import type { EntityData } from '../../engine/core/types';

// ============================================================================
// Wave 1 Viewport 3D Tools: Motion Paths (#19), Shading Diagnostics (#55),
// GLB/GLTF Export (#56), Playblast WebM Recorder (#48), GPU Inspector (#90)
// ============================================================================

const DEG_TO_RAD = Math.PI / 180;
const _tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _tmpQuat = new THREE.Quaternion();
const _tmpColor = new THREE.Color();
const _tmpColorTarget = new THREE.Color();

export type ShadingDiagnosticMode =
  | 'Default'
  | 'Silhouette'
  | 'Clay'
  | 'WireframeOverlay'
  | 'UVChecker'
  | 'Backface';

export const SHADING_DIAGNOSTIC_OPTIONS: ReadonlyArray<{
  id: ShadingDiagnosticMode;
  label: string;
}> = [
  { id: 'Default', label: 'Default' },
  { id: 'Silhouette', label: 'Silhouette' },
  { id: 'Clay', label: 'Clay' },
  { id: 'WireframeOverlay', label: 'Wire Overlay' },
  { id: 'UVChecker', label: 'UV Checker' },
  { id: 'Backface', label: 'Backface' },
];

// ----------------------------------------------------------------------------
// 1. 3D Motion Path Overlay (#19)
// ----------------------------------------------------------------------------

export class MotionPathOverlayManager {
  public readonly group = new THREE.Group();
  private line: THREE.Line;
  private dots: THREE.Points;
  private keyDots: THREE.Points;
  private readonly lineMat: THREE.LineBasicMaterial;
  private readonly dotMat: THREE.PointsMaterial;
  private readonly keyDotMat: THREE.PointsMaterial;
  private lastSignature = '';

  constructor() {
    this.group.name = '__OrvexMotionPathOverlay';
    this.group.visible = false;
    this.group.renderOrder = 32;

    this.lineMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthTest: true,
    });
    this.dotMat = new THREE.PointsMaterial({
      size: 4,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthTest: true,
    });
    this.keyDotMat = new THREE.PointsMaterial({
      size: 8,
      sizeAttenuation: false,
      color: 0xf59e0b,
      depthTest: false,
    });

    this.line = new THREE.Line(new THREE.BufferGeometry(), this.lineMat);
    this.line.frustumCulled = false;
    this.dots = new THREE.Points(new THREE.BufferGeometry(), this.dotMat);
    this.dots.frustumCulled = false;
    this.keyDots = new THREE.Points(new THREE.BufferGeometry(), this.keyDotMat);
    this.keyDots.frustumCulled = false;
    this.keyDots.renderOrder = 33;

    this.group.add(this.line, this.dots, this.keyDots);
  }

  public sync(
    entity: EntityData | undefined,
    visible: boolean,
    fps = 30,
  ): void {
    const keyframes = entity?.animator?.keyframes;
    if (!visible || !entity || !keyframes || keyframes.length < 2) {
      this.group.visible = false;
      return;
    }

    const sorted = [...keyframes].sort((a, b) => a.time - b.time);
    const curveMode = entity.animator?.curveMode ?? 'Smooth';
    const useTangents = hasExplicitTangents(sorted);
    const safeFps = Math.max(12, Math.min(60, Math.round(fps)));
    const sig = `${entity.id}|${curveMode}|${safeFps}|${useTangents}|${sorted
      .map((k) => `${k.time.toFixed(3)}:${k.position.map((v) => v.toFixed(2)).join(',')}:${JSON.stringify(k.tangents ?? {})}`)
      .join(';')}`;

    if (sig === this.lastSignature) {
      this.group.visible = true;
      return;
    }
    this.lastSignature = sig;

    const startT = sorted[0].time;
    const endT = sorted[sorted.length - 1].time;
    const span = Math.max(0.05, endT - startT);
    const steps = Math.max(12, Math.min(240, Math.ceil(span * safeFps)));

    const positions = new Float32Array((steps + 1) * 3);
    const speeds = new Float32Array(steps + 1);
    let maxSpeed = 0.001;

    for (let i = 0; i <= steps; i++) {
      const t = startT + (span * i) / steps;
      let px = 0;
      let py = 0;
      let pz = 0;
      if (useTangents) {
        px = sampleChannelAtTime(sorted, 'posX', t, curveMode);
        py = sampleChannelAtTime(sorted, 'posY', t, curveMode);
        pz = sampleChannelAtTime(sorted, 'posZ', t, curveMode);
      } else {
        const s = sampleEntityKeyframes(sorted, t, curveMode, false);
        if (s) {
          px = s.position[0];
          py = s.position[1];
          pz = s.position[2];
        }
      }
      positions[i * 3] = px;
      positions[i * 3 + 1] = py;
      positions[i * 3 + 2] = pz;
      if (i > 0) {
        const dx = px - positions[(i - 1) * 3];
        const dy = py - positions[(i - 1) * 3 + 1];
        const dz = pz - positions[(i - 1) * 3 + 2];
        const spd = Math.hypot(dx, dy, dz) / (span / steps);
        speeds[i] = spd;
        if (spd > maxSpeed) maxSpeed = spd;
      }
    }
    speeds[0] = speeds[1] ?? 0;

    const colors = new Float32Array((steps + 1) * 3);
    for (let i = 0; i <= steps; i++) {
      const norm = Math.max(0, Math.min(1, speeds[i] / maxSpeed));
      // Cool cyan (slow) -> emerald -> amber -> crimson (fast)
      if (norm < 0.33) {
        _tmpColor.setHex(0x38bdf8).lerp(_tmpColorTarget.setHex(0x34d399), norm / 0.33);
      } else if (norm < 0.66) {
        _tmpColor.setHex(0x34d399).lerp(_tmpColorTarget.setHex(0xf59e0b), (norm - 0.33) / 0.33);
      } else {
        _tmpColor.setHex(0xf59e0b).lerp(_tmpColorTarget.setHex(0xef4444), (norm - 0.66) / 0.34);
      }
      colors[i * 3] = _tmpColor.r;
      colors[i * 3 + 1] = _tmpColor.g;
      colors[i * 3 + 2] = _tmpColor.b;
    }

    this.line.geometry.dispose();
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    lineGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.line.geometry = lineGeo;

    this.dots.geometry.dispose();
    const dotGeo = new THREE.BufferGeometry();
    dotGeo.setAttribute('position', new THREE.BufferAttribute(positions.slice(), 3));
    dotGeo.setAttribute('color', new THREE.BufferAttribute(colors.slice(), 3));
    this.dots.geometry = dotGeo;

    const keyPositions = new Float32Array(sorted.length * 3);
    for (let i = 0; i < sorted.length; i++) {
      keyPositions[i * 3] = sorted[i].position[0];
      keyPositions[i * 3 + 1] = sorted[i].position[1];
      keyPositions[i * 3 + 2] = sorted[i].position[2];
    }
    this.keyDots.geometry.dispose();
    const keyGeo = new THREE.BufferGeometry();
    keyGeo.setAttribute('position', new THREE.BufferAttribute(keyPositions, 3));
    this.keyDots.geometry = keyGeo;

    this.group.visible = true;
  }

  public dispose(): void {
    this.line.geometry.dispose();
    this.dots.geometry.dispose();
    this.keyDots.geometry.dispose();
    this.lineMat.dispose();
    this.dotMat.dispose();
    this.keyDotMat.dispose();
  }
}

// ----------------------------------------------------------------------------
// 2. Diagnostic Shading Modes (#55)
// ----------------------------------------------------------------------------

function createUvCheckerTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const cells = 8;
  const cellPx = size / cells;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const palette = ['#27272a', '#d4d4d8', '#1d4ed8', '#0f766e', '#b45309', '#be123c'];
    const cols = 'ABCDEFGH';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let r = 0; r < cells; r++) {
      for (let c = 0; c < cells; c++) {
        const isDark = (r + c) % 2 === 0;
        const accentBand = r === 0 ? palette[2] : c === 0 ? palette[3] : r === 7 ? palette[4] : c === 7 ? palette[5] : null;
        ctx.fillStyle = accentBand && isDark ? accentBand : isDark ? palette[0] : palette[1];
        ctx.fillRect(c * cellPx, r * cellPx, cellPx, cellPx);
        ctx.strokeStyle = 'rgba(0,0,0,0.22)';
        ctx.strokeRect(c * cellPx + 0.5, r * cellPx + 0.5, cellPx - 1, cellPx - 1);
        ctx.fillStyle = isDark ? '#f4f4f5' : '#18181b';
        ctx.fillText(`${cols[c]}${cells - r}`, c * cellPx + cellPx / 2, r * cellPx + cellPx / 2);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export class ShadingDiagnosticManager {
  private readonly maxAnisotropy: number;
  private silhouetteMat: THREE.MeshBasicMaterial | null = null;
  private clayMat: THREE.MeshStandardMaterial | null = null;
  private uvTex: THREE.CanvasTexture | null = null;
  private uvMat: THREE.MeshStandardMaterial | null = null;
  private backfaceMat: THREE.ShaderMaterial | null = null;
  private wireOverlayMat: THREE.MeshBasicMaterial | null = null;
  private readonly silhouetteBg = new THREE.Color(0xd4d4d8);

  private savedMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private wireOverlays: THREE.Mesh[] = [];
  private savedBackground: THREE.Color | THREE.Texture | THREE.CubeTexture | null = null;
  private hadSavedBackground = false;
  private savedSkyVisible: boolean | null = null;
  private activeMode: ShadingDiagnosticMode = 'Default';

  constructor(maxAnisotropy = 4) {
    this.maxAnisotropy = maxAnisotropy;
  }

  private getSilhouetteMat(): THREE.MeshBasicMaterial {
    if (!this.silhouetteMat) {
      this.silhouetteMat = new THREE.MeshBasicMaterial({ color: 0x09090b });
    }
    return this.silhouetteMat;
  }

  private getClayMat(): THREE.MeshStandardMaterial {
    if (!this.clayMat) {
      this.clayMat = new THREE.MeshStandardMaterial({
        color: 0xcab6a3,
        roughness: 0.88,
        metalness: 0.0,
      });
    }
    return this.clayMat;
  }

  private getUvMat(): THREE.MeshStandardMaterial {
    if (!this.uvTex) this.uvTex = createUvCheckerTexture(this.maxAnisotropy);
    if (!this.uvMat) {
      this.uvMat = new THREE.MeshStandardMaterial({
        map: this.uvTex,
        roughness: 0.65,
        metalness: 0.0,
      });
    }
    return this.uvMat;
  }

  private getBackfaceMat(): THREE.ShaderMaterial {
    if (!this.backfaceMat) {
      this.backfaceMat = new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        vertexShader: `
          varying vec3 vNormalView;
          void main() {
            vNormalView = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec3 vNormalView;
          void main() {
            float ndl = abs(normalize(vNormalView).z) * 0.55 + 0.45;
            vec3 frontCol = vec3(0.28, 0.37, 0.50);
            vec3 backCol = vec3(0.92, 0.22, 0.25);
            vec3 col = (gl_FrontFacing ? frontCol : backCol) * ndl;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      });
    }
    return this.backfaceMat;
  }

  private getWireOverlayMat(): THREE.MeshBasicMaterial {
    if (!this.wireOverlayMat) {
      this.wireOverlayMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        wireframe: true,
        transparent: true,
        opacity: 0.38,
        depthTest: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
    }
    return this.wireOverlayMat;
  }

  public apply(
    scene: THREE.Scene,
    skyDome: THREE.Object3D,
    mode: ShadingDiagnosticMode,
    nodeMap: Map<string, { mesh?: THREE.Object3D }>,
  ): void {
    this.restore(scene, skyDome);
    this.activeMode = mode;
    if (mode === 'Default') return;

    if (mode === 'Silhouette') {
      this.savedSkyVisible = skyDome.visible;
      skyDome.visible = false;
      this.savedBackground = scene.background;
      this.hadSavedBackground = true;
      scene.background = this.silhouetteBg;
    }

    const overrideMat =
      mode === 'Silhouette'
        ? this.getSilhouetteMat()
        : mode === 'Clay'
          ? this.getClayMat()
          : mode === 'UVChecker'
            ? this.getUvMat()
            : mode === 'Backface'
              ? this.getBackfaceMat()
              : null;

    for (const rec of nodeMap.values()) {
      if (!rec.mesh) continue;
      rec.mesh.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material || mesh.userData.__orvexWireOverlay) return;
        if (overrideMat) {
          this.savedMaterials.set(mesh, mesh.material);
          mesh.material = overrideMat;
        } else if (mode === 'WireframeOverlay') {
          const overlay = new THREE.Mesh(mesh.geometry, this.getWireOverlayMat());
          overlay.userData.__orvexWireOverlay = true;
          overlay.raycast = () => {};
          overlay.renderOrder = 2;
          mesh.add(overlay);
          this.wireOverlays.push(overlay);
        }
      });
    }
  }

  public restore(scene: THREE.Scene, skyDome: THREE.Object3D): void {
    if (this.savedMaterials.size > 0) {
      for (const [mesh, orig] of this.savedMaterials.entries()) {
        mesh.material = orig;
      }
      this.savedMaterials.clear();
    }
    while (this.wireOverlays.length > 0) {
      const ov = this.wireOverlays.pop();
      ov?.parent?.remove(ov);
    }
    if (this.hadSavedBackground) {
      scene.background = this.savedBackground;
      this.savedBackground = null;
      this.hadSavedBackground = false;
    }
    if (this.savedSkyVisible !== null) {
      skyDome.visible = this.savedSkyVisible;
      this.savedSkyVisible = null;
    }
    this.activeMode = 'Default';
  }

  /** Dispose cached diagnostic materials that are not currently active. */
  public purgeUnusedCache(): number {
    let freed = 0;
    if (this.activeMode !== 'Silhouette' && this.silhouetteMat) {
      this.silhouetteMat.dispose();
      this.silhouetteMat = null;
      freed += 1;
    }
    if (this.activeMode !== 'Clay' && this.clayMat) {
      this.clayMat.dispose();
      this.clayMat = null;
      freed += 1;
    }
    if (this.activeMode !== 'UVChecker' && (this.uvMat || this.uvTex)) {
      this.uvMat?.dispose();
      this.uvTex?.dispose();
      this.uvMat = null;
      this.uvTex = null;
      freed += 2;
    }
    if (this.activeMode !== 'Backface' && this.backfaceMat) {
      this.backfaceMat.dispose();
      this.backfaceMat = null;
      freed += 1;
    }
    if (this.activeMode !== 'WireframeOverlay' && this.wireOverlayMat) {
      this.wireOverlayMat.dispose();
      this.wireOverlayMat = null;
      freed += 1;
    }
    return freed;
  }

  public dispose(): void {
    this.savedMaterials.clear();
    this.wireOverlays.length = 0;
    this.silhouetteMat?.dispose();
    this.clayMat?.dispose();
    this.uvMat?.dispose();
    this.uvTex?.dispose();
    this.backfaceMat?.dispose();
    this.wireOverlayMat?.dispose();
    this.silhouetteMat = null;
    this.clayMat = null;
    this.uvMat = null;
    this.uvTex = null;
    this.backfaceMat = null;
    this.wireOverlayMat = null;
  }
}

// ----------------------------------------------------------------------------
// 3. GLB / GLTF Exporter with Baked Animation Clips (#56)
// ----------------------------------------------------------------------------

function buildAnimationClipFromEntity(entity: EntityData, fps: number): THREE.AnimationClip | null {
  const keyframes = entity.animator?.keyframes;
  if (!keyframes || keyframes.length < 2) return null;
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  const curveMode = entity.animator?.curveMode ?? 'Smooth';
  const useTangents = hasExplicitTangents(sorted);
  const safeNodeName = entity.name.replace(/[^\w-]/g, '_') || entity.id;

  const times: number[] = [];
  const posValues: number[] = [];
  const rotValues: number[] = [];
  const scaleValues: number[] = [];

  if (useTangents || curveMode === 'Smooth' || curveMode === 'Bezier') {
    const startT = sorted[0].time;
    const endT = sorted[sorted.length - 1].time;
    const span = Math.max(0.05, endT - startT);
    const stepCount = Math.max(2, Math.min(300, Math.ceil(span * Math.max(12, Math.min(60, fps)))));
    for (let i = 0; i <= stepCount; i++) {
      const t = startT + (span * i) / stepCount;
      times.push(t);
      const px = sampleChannelAtTime(sorted, 'posX', t, curveMode);
      const py = sampleChannelAtTime(sorted, 'posY', t, curveMode);
      const pz = sampleChannelAtTime(sorted, 'posZ', t, curveMode);
      const rx = sampleChannelAtTime(sorted, 'rotX', t, curveMode);
      const ry = sampleChannelAtTime(sorted, 'rotY', t, curveMode);
      const rz = sampleChannelAtTime(sorted, 'rotZ', t, curveMode);
      const sx = Math.max(0.01, sampleChannelAtTime(sorted, 'scaleX', t, curveMode));
      const sy = Math.max(0.01, sampleChannelAtTime(sorted, 'scaleY', t, curveMode));
      const sz = Math.max(0.01, sampleChannelAtTime(sorted, 'scaleZ', t, curveMode));
      posValues.push(px, py, pz);
      _tmpEuler.set(rx * DEG_TO_RAD, ry * DEG_TO_RAD, rz * DEG_TO_RAD, 'XYZ');
      _tmpQuat.setFromEuler(_tmpEuler);
      rotValues.push(_tmpQuat.x, _tmpQuat.y, _tmpQuat.z, _tmpQuat.w);
      scaleValues.push(sx, sy, sz);
    }
  } else {
    for (const kf of sorted) {
      times.push(kf.time);
      posValues.push(kf.position[0], kf.position[1], kf.position[2]);
      _tmpEuler.set(kf.rotation[0] * DEG_TO_RAD, kf.rotation[1] * DEG_TO_RAD, kf.rotation[2] * DEG_TO_RAD, 'XYZ');
      _tmpQuat.setFromEuler(_tmpEuler);
      rotValues.push(_tmpQuat.x, _tmpQuat.y, _tmpQuat.z, _tmpQuat.w);
      scaleValues.push(
        Math.max(0.01, kf.scale[0]),
        Math.max(0.01, kf.scale[1]),
        Math.max(0.01, kf.scale[2]),
      );
    }
  }

  const interp = curveMode === 'Step' ? THREE.InterpolateDiscrete : THREE.InterpolateLinear;
  const tracks: THREE.KeyframeTrack[] = [
    new THREE.VectorKeyframeTrack(`${safeNodeName}.position`, times, posValues, interp),
    new THREE.QuaternionKeyframeTrack(`${safeNodeName}.quaternion`, times, rotValues, interp),
    new THREE.VectorKeyframeTrack(`${safeNodeName}.scale`, times, scaleValues, interp),
  ];
  return new THREE.AnimationClip(`${safeNodeName}_Track`, -1, tracks);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function exportEntitiesToGlb(params: {
  entities: EntityData[];
  nodeMap: Map<string, { group: THREE.Group; clips?: THREE.AnimationClip[] }>;
  filename: string;
  fps?: number;
}): Promise<{ byteLength: number; clipCount: number; nodeCount: number }> {
  const exportRoot = new THREE.Group();
  exportRoot.name = 'ORVEX_ExportRoot';
  const clips: THREE.AnimationClip[] = [];
  const fps = params.fps ?? 30;
  let nodeCount = 0;

  for (const entity of params.entities) {
    const rec = params.nodeMap.get(entity.id);
    if (!rec?.group) continue;
    const cloned = rec.group.clone(true);
    cloned.name = entity.name.replace(/[^\w-]/g, '_') || entity.id;
    // Strip editor-only helper overlays before exporting
    const toRemove: THREE.Object3D[] = [];
    cloned.traverse((child) => {
      if (child.userData?.__orvexWireOverlay || child.name.startsWith('__Orvex')) {
        toRemove.push(child);
      }
    });
    for (const r of toRemove) r.parent?.remove(r);
    exportRoot.add(cloned);
    nodeCount += 1;

    const kfClip = buildAnimationClipFromEntity(entity, fps);
    if (kfClip) clips.push(kfClip);
    if (rec.clips && rec.clips.length > 0) {
      for (const c of rec.clips) clips.push(c.clone());
    }
  }

  if (nodeCount === 0) {
    throw new Error('No 3D meshes available to export.');
  }

  const exporter = new GLTFExporter();
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    exporter.parse(
      exportRoot,
      (res) => {
        if (res instanceof ArrayBuffer) {
          resolve(res);
        } else {
          const json = JSON.stringify(res);
          resolve(new TextEncoder().encode(json).buffer);
        }
      },
      (err) => reject(err instanceof Error ? err : new Error(String(err))),
      { binary: true, animations: clips },
    );
  });

  const blob = new Blob([buffer], { type: 'model/gltf-binary' });
  const finalName = params.filename.endsWith('.glb') ? params.filename : `${params.filename}.glb`;
  downloadBlob(blob, finalName);
  return { byteLength: buffer.byteLength, clipCount: clips.length, nodeCount };
}

// ----------------------------------------------------------------------------
// 4. Playblast WebM Recorder (#48)
// ----------------------------------------------------------------------------

function pickSupportedWebmMime(): string | null {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return null;
}

export class PlayblastRecorder {
  private recorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private stream: MediaStream | null = null;

  public get isRecording(): boolean {
    return this.recorder !== null && this.recorder.state === 'recording';
  }

  public start(canvas: HTMLCanvasElement, fps = 30): { ok: true; mime: string } | { ok: false; error: string } {
    if (typeof canvas.captureStream !== 'function') {
      return { ok: false, error: 'Canvas captureStream is not supported in this browser.' };
    }
    const mime = pickSupportedWebmMime();
    if (!mime) {
      return { ok: false, error: 'WebM MediaRecorder is not supported in this browser.' };
    }
    try {
      this.chunks = [];
      this.stream = canvas.captureStream(Math.max(12, Math.min(60, Math.round(fps))));
      this.recorder = new MediaRecorder(this.stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
      this.recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
      };
      this.recorder.start(100);
      return { ok: true, mime };
    } catch (err) {
      this.cleanup();
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to start Playblast recording.' };
    }
  }

  public stop(): Promise<Blob | null> {
    return new Promise((resolve) => {
      if (!this.recorder || this.recorder.state === 'inactive') {
        this.cleanup();
        resolve(null);
        return;
      }
      const rec = this.recorder;
      rec.onstop = () => {
        const blob = this.chunks.length > 0 ? new Blob(this.chunks, { type: rec.mimeType || 'video/webm' }) : null;
        this.cleanup();
        resolve(blob);
      };
      rec.stop();
    });
  }

  public cleanup(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    this.recorder = null;
    this.chunks = [];
  }
}

// ----------------------------------------------------------------------------
// 5. GPU Memory Snapshot (#90)
// ----------------------------------------------------------------------------

export interface GpuMemorySnapshot {
  geometries: number;
  textures: number;
  programs: number;
  drawCalls: number;
  triangles: number;
  lines: number;
  points: number;
  animLod: AnimLodStats;
  timestampMs: number;
}

export function readGpuMemorySnapshot(
  renderer: THREE.WebGLRenderer | null | undefined,
  animLod: AnimLodStats,
): GpuMemorySnapshot {
  const info = renderer?.info;
  return {
    geometries: info?.memory?.geometries ?? 0,
    textures: info?.memory?.textures ?? 0,
    programs: info?.programs?.length ?? 0,
    drawCalls: info?.render?.calls ?? 0,
    triangles: info?.render?.triangles ?? 0,
    lines: info?.render?.lines ?? 0,
    points: info?.render?.points ?? 0,
    animLod: { ...animLod },
    timestampMs: Date.now(),
  };
}
