import * as THREE from 'three';
import type { ViewportDebugMode } from '../../engine/core/types';

interface ProjectedTri {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  depth: number;
  fillStyle: string;
  strokeStyle: string | null;
  opacity: number;
}

interface ProjectedLine {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  depth: number;
  color: string;
  opacity: number;
  overlayTop: boolean;
}

interface ProjectedPoint {
  x: number;
  y: number;
  r: number;
  depth: number;
  color: string;
  opacity: number;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function rgbStr(r: number, g: number, b: number): string {
  return `rgb(${clampByte(r * 255)},${clampByte(g * 255)},${clampByte(b * 255)})`;
}

/**
 * Pure CPU Canvas2D 3D software rasterizer used automatically when neither
 * WebGPU nor WebGL2 contexts are available in the host browser.
 */
export class CpuSoftwareRenderer {
  readonly domElement: HTMLCanvasElement;
  readonly shadowMap = {
    enabled: false,
    autoUpdate: false,
    needsUpdate: false,
    type: THREE.PCFSoftShadowMap as THREE.ShadowMapType,
  };
  toneMapping: THREE.ToneMapping = THREE.ACESFilmicToneMapping;
  toneMappingExposure = 1.12;
  outputColorSpace: THREE.ColorSpace = THREE.SRGBColorSpace;
  readonly info = {
    render: {
      calls: 0,
      triangles: 0,
      frame: 0,
      lines: 0,
      points: 0,
    },
    memory: {
      geometries: 0,
      textures: 0,
    },
    programs: [] as unknown[],
  };

  private ctx: CanvasRenderingContext2D | null;
  private cssWidth: number;
  private cssHeight: number;
  private pixelRatio: number;

  private readonly viewProj = new THREE.Matrix4();
  private readonly mvp = new THREE.Matrix4();
  private readonly normalMat = new THREE.Matrix3();
  private readonly frustum = new THREE.Frustum();
  private readonly worldSphere = new THREE.Sphere();
  private readonly vA = new THREE.Vector3();
  private readonly vB = new THREE.Vector3();
  private readonly vC = new THREE.Vector3();
  private readonly edge1 = new THREE.Vector3();
  private readonly edge2 = new THREE.Vector3();
  private readonly faceNormal = new THREE.Vector3();
  private readonly clipA = new THREE.Vector4();
  private readonly clipB = new THREE.Vector4();
  private readonly clipC = new THREE.Vector4();
  private readonly sunDir = new THREE.Vector3(0.45, 0.82, 0.35).normalize();
  private readonly sunColor = new THREE.Color(1, 0.96, 0.9);
  private readonly ambientColor = new THREE.Color(0.32, 0.38, 0.48);
  private readonly defaultLineColor = new THREE.Color(0x64748b);
  private readonly defaultPointColor = new THREE.Color(0x93c5fd);
  private readonly defaultMeshColor = new THREE.Color(0xcbd5e1);
  private readonly zeroColor = new THREE.Color(0x000000);

  constructor(width = 800, height = 600, pixelRatio = 1) {
    this.cssWidth = Math.max(1, width);
    this.cssHeight = Math.max(1, height);
    this.pixelRatio = Math.max(0.5, Math.min(2, pixelRatio || 1));

    const canvas =
      typeof document !== 'undefined'
        ? document.createElement('canvas')
        : ({
            width: this.cssWidth,
            height: this.cssHeight,
            style: {},
            getContext: () => null,
            addEventListener: () => {},
            removeEventListener: () => {},
            getBoundingClientRect: () => ({
              left: 0,
              top: 0,
              width: this.cssWidth,
              height: this.cssHeight,
            }),
            toDataURL: () => '',
          } as unknown as HTMLCanvasElement);

    this.domElement = canvas;
    this.ctx =
      typeof canvas.getContext === 'function' ? canvas.getContext('2d', { alpha: false }) : null;
    this.setSize(this.cssWidth, this.cssHeight);
  }

  getContext(): WebGL2RenderingContext | null {
    return null;
  }

  getSize(target: THREE.Vector2): THREE.Vector2 {
    return target.set(this.cssWidth, this.cssHeight);
  }

  setSize(width: number, height: number, updateStyle = true): void {
    this.cssWidth = Math.max(1, Math.round(width));
    this.cssHeight = Math.max(1, Math.round(height));
    this.domElement.width = Math.max(1, Math.round(this.cssWidth * this.pixelRatio));
    this.domElement.height = Math.max(1, Math.round(this.cssHeight * this.pixelRatio));
    if (updateStyle && this.domElement.style) {
      this.domElement.style.width = `${this.cssWidth}px`;
      this.domElement.style.height = `${this.cssHeight}px`;
    }
  }

  getPixelRatio(): number {
    return this.pixelRatio;
  }

  setPixelRatio(ratio: number): void {
    this.pixelRatio = Math.max(0.5, Math.min(2, ratio || 1));
    this.setSize(this.cssWidth, this.cssHeight, false);
  }

  compile(_scene: THREE.Object3D, _camera: THREE.Camera): void {
    // No-op in CPU mode
  }

  readRenderTargetPixels(): void {
    // No-op in CPU mode
  }

  render(
    scene: THREE.Scene,
    camera: THREE.Camera,
    debugMode: ViewportDebugMode = 'Lit',
  ): void {
    const ctx = this.ctx;
    const w = this.domElement.width;
    const h = this.domElement.height;
    if (!ctx || w <= 0 || h <= 0) return;

    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    if ('updateProjectionMatrix' in camera && typeof camera.updateProjectionMatrix === 'function') {
      // keep caller matrix intact
    }

    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProj);

    // Clear / Sky gradient background (read sky dome uniforms if present)
    let skyZenith: THREE.Color | null = null;
    let skyHorizon: THREE.Color | null = null;
    for (const child of scene.children) {
      if (
        child.visible &&
        child instanceof THREE.Mesh &&
        child.material instanceof THREE.ShaderMaterial &&
        child.material.side === THREE.BackSide &&
        child.material.uniforms?.uSkyZenith?.value instanceof THREE.Color &&
        child.material.uniforms?.uSkyHorizon?.value instanceof THREE.Color
      ) {
        skyZenith = child.material.uniforms.uSkyZenith.value;
        skyHorizon = child.material.uniforms.uSkyHorizon.value;
        break;
      }
    }

    if (skyZenith && skyHorizon) {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, rgbStr(skyZenith.r, skyZenith.g, skyZenith.b));
      grad.addColorStop(0.62, rgbStr(skyHorizon.r, skyHorizon.g, skyHorizon.b));
      grad.addColorStop(1, rgbStr(skyHorizon.r * 0.28, skyHorizon.g * 0.3, skyHorizon.b * 0.34));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else if (scene.background instanceof THREE.Color) {
      const c = scene.background;
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, rgbStr(c.r * 0.82, c.g * 0.9, c.b * 1.05));
      grad.addColorStop(1, rgbStr(c.r * 0.52, c.g * 0.56, c.b * 0.62));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#182436');
      grad.addColorStop(0.55, '#253347');
      grad.addColorStop(1, '#12151c');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Gather light info
    this.sunDir.set(0.45, 0.82, 0.35).normalize();
    this.sunColor.setRGB(1.0, 0.96, 0.9);
    this.ambientColor.setRGB(0.28, 0.34, 0.44);
    let sunIntensity = 1.2;
    let foundSun = false;

    const tris: ProjectedTri[] = [];
    const lines: ProjectedLine[] = [];
    const points: ProjectedPoint[] = [];
    let drawCalls = 0;
    const geomSet = new Set<string>();
    const matSet = new Set<string>();

    const projectVec = (v: THREE.Vector3, mat: THREE.Matrix4, out: THREE.Vector4): boolean => {
      out.set(v.x, v.y, v.z, 1).applyMatrix4(mat);
      return out.w > 1e-4;
    };

    const toScreenX = (clip: THREE.Vector4) => ((clip.x / clip.w) * 0.5 + 0.5) * w;
    const toScreenY = (clip: THREE.Vector4) => (-(clip.y / clip.w) * 0.5 + 0.5) * h;

    scene.traverseVisible((obj) => {
      if (obj instanceof THREE.DirectionalLight && !foundSun && obj.intensity > 0.01) {
        this.sunDir.copy(obj.position).sub(obj.target.position).normalize();
        this.sunColor.copy(obj.color);
        sunIntensity = Math.min(2.2, Math.max(0.25, obj.intensity * 0.75));
        foundSun = true;
        return;
      }
      if (obj instanceof THREE.HemisphereLight) {
        this.ambientColor
          .copy(obj.color)
          .lerp(obj.groundColor, 0.35)
          .multiplyScalar(Math.min(1.0, obj.intensity * 0.65));
        return;
      }

      if (obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
        const geom = obj.geometry as THREE.BufferGeometry | undefined;
        const pos = geom?.getAttribute('position');
        if (!pos || pos.count < 2) return;
        const mat = (Array.isArray(obj.material) ? obj.material[0] : obj.material) as
          | THREE.LineBasicMaterial
          | undefined;
        if (mat?.visible === false || (mat?.transparent && mat.opacity <= 0.01)) return;
        geomSet.add(geom!.uuid);
        if (mat) matSet.add(mat.uuid);
        const col = mat?.color ?? this.defaultLineColor;
        const colorCss = rgbStr(col.r, col.g, col.b);
        const opacity = mat?.transparent ? Math.max(0.08, mat.opacity) : 1;
        const overlayTop = mat?.depthTest === false;
        this.mvp.multiplyMatrices(this.viewProj, obj.matrixWorld);
        drawCalls++;

        const isSegs = obj instanceof THREE.LineSegments;
        const step = isSegs ? 2 : 1;
        const limit = isSegs ? pos.count - 1 : pos.count - 1;
        const maxVerts = Math.min(limit, 4000);
        for (let i = 0; i < maxVerts; i += step) {
          this.vA.fromBufferAttribute(pos, i);
          this.vB.fromBufferAttribute(pos, i + 1);
          if (!projectVec(this.vA, this.mvp, this.clipA)) continue;
          if (!projectVec(this.vB, this.mvp, this.clipB)) continue;
          const za = this.clipA.z / this.clipA.w;
          const zb = this.clipB.z / this.clipB.w;
          if (za > 1.05 && zb > 1.05) continue;
          lines.push({
            x0: toScreenX(this.clipA),
            y0: toScreenY(this.clipA),
            x1: toScreenX(this.clipB),
            y1: toScreenY(this.clipB),
            depth: (za + zb) * 0.5,
            color: colorCss,
            opacity,
            overlayTop,
          });
        }
        return;
      }

      if (obj instanceof THREE.Points) {
        const geom = obj.geometry as THREE.BufferGeometry | undefined;
        const pos = geom?.getAttribute('position');
        if (!pos || pos.count === 0) return;
        const mat = (Array.isArray(obj.material) ? obj.material[0] : obj.material) as
          | THREE.PointsMaterial
          | undefined;
        if (mat?.visible === false || (mat?.transparent && mat.opacity <= 0.01)) return;
        geomSet.add(geom!.uuid);
        if (mat) matSet.add(mat.uuid);
        const col = mat?.color ?? this.defaultPointColor;
        const colorCss = rgbStr(col.r, col.g, col.b);
        const opacity = mat?.transparent ? Math.max(0.1, mat.opacity) : 1;
        this.mvp.multiplyMatrices(this.viewProj, obj.matrixWorld);
        drawCalls++;
        const maxPts = Math.min(pos.count, 1200);
        for (let i = 0; i < maxPts; i++) {
          this.vA.fromBufferAttribute(pos, i);
          if (!projectVec(this.vA, this.mvp, this.clipA)) continue;
          const z = this.clipA.z / this.clipA.w;
          if (z < -1 || z > 1) continue;
          points.push({
            x: toScreenX(this.clipA),
            y: toScreenY(this.clipA),
            r: Math.max(1.5, Math.min(6, (mat?.size ?? 2) * (4 / Math.max(1, this.clipA.w)))),
            depth: z,
            color: colorCss,
            opacity,
          });
        }
        return;
      }

      if (obj instanceof THREE.Mesh) {
        const geom = obj.geometry as THREE.BufferGeometry | undefined;
        const pos = geom?.getAttribute('position');
        if (!pos || pos.count < 3) return;
        const mat = (Array.isArray(obj.material) ? obj.material[0] : obj.material) as
          | THREE.MeshStandardMaterial
          | THREE.MeshBasicMaterial
          | undefined;
        // Skip BackSide sky dome sphere AND invisible raycast picker meshes (e.g. TransformControls pickers)
        if (
          mat?.side === THREE.BackSide ||
          obj.name === '__SkyDome' ||
          mat?.visible === false ||
          (mat?.transparent && mat.opacity <= 0.01)
        ) {
          return;
        }

        if (obj.frustumCulled) {
          if (!geom!.boundingSphere) geom!.computeBoundingSphere();
          if (geom!.boundingSphere) {
            this.worldSphere.copy(geom!.boundingSphere).applyMatrix4(obj.matrixWorld);
            if (!this.frustum.intersectsSphere(this.worldSphere)) return;
          }
        }

        geomSet.add(geom!.uuid);
        if (mat) matSet.add(mat.uuid);
        drawCalls++;

        const baseColor =
          mat && 'color' in mat && mat.color ? mat.color : this.defaultMeshColor;
        const emissive =
          mat && 'emissive' in mat && mat.emissive ? mat.emissive : this.zeroColor;
        const emissiveInt =
          mat && 'emissiveIntensity' in mat ? Number(mat.emissiveIntensity ?? 1) : 0;
        const isWireframe = Boolean(mat?.wireframe) || debugMode === 'Wireframe';
        const isUnlit = mat instanceof THREE.MeshBasicMaterial || debugMode === 'Diffuse';
        const doubleSided = mat?.side === THREE.DoubleSide;
        const opacity = mat?.transparent ? Math.max(0.08, mat.opacity) : 1;
        const overlayTop = mat?.depthTest === false;

        this.mvp.multiplyMatrices(this.viewProj, obj.matrixWorld);
        this.normalMat.getNormalMatrix(obj.matrixWorld);

        const index = geom!.getIndex();
        const totalTris = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
        const maxTris = Math.min(totalTris, 3200);
        const stride = totalTris > maxTris ? Math.ceil(totalTris / maxTris) : 1;

        for (let t = 0; t < totalTris; t += stride) {
          const i0 = index ? index.getX(t * 3) : t * 3;
          const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
          const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

          this.vA.fromBufferAttribute(pos, i0);
          this.vB.fromBufferAttribute(pos, i1);
          this.vC.fromBufferAttribute(pos, i2);

          if (
            !projectVec(this.vA, this.mvp, this.clipA) ||
            !projectVec(this.vB, this.mvp, this.clipB) ||
            !projectVec(this.vC, this.mvp, this.clipC)
          ) {
            continue;
          }

          const za = this.clipA.z / this.clipA.w;
          const zb = this.clipB.z / this.clipB.w;
          const zc = this.clipC.z / this.clipC.w;
          const avgZ = (za + zb + zc) / 3;
          if (avgZ < -1.0 || avgZ > 1.0) continue;

          const x0 = toScreenX(this.clipA);
          const y0 = toScreenY(this.clipA);
          const x1 = toScreenX(this.clipB);
          const y1 = toScreenY(this.clipB);
          const x2 = toScreenX(this.clipC);
          const y2 = toScreenY(this.clipC);

          // Viewport bounds reject if all 3 vertices lie completely outside the same screen edge
          if (
            (x0 < 0 && x1 < 0 && x2 < 0) ||
            (x0 > w && x1 > w && x2 > w) ||
            (y0 < 0 && y1 < 0 && y2 < 0) ||
            (y0 > h && y1 > h && y2 > h)
          ) {
            continue;
          }

          // Screen-space signed area (note Y-down: CCW front face has negative area)
          const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
          if (!doubleSided && !isWireframe && area >= 0) continue;
          if (Math.abs(area) < 0.55) continue;

          let fillStyle: string;
          if (debugMode === 'Normal') {
            this.edge1.subVectors(this.vB, this.vA);
            this.edge2.subVectors(this.vC, this.vA);
            this.faceNormal.crossVectors(this.edge1, this.edge2).applyMatrix3(this.normalMat).normalize();
            fillStyle = rgbStr(
              this.faceNormal.x * 0.5 + 0.5,
              this.faceNormal.y * 0.5 + 0.5,
              this.faceNormal.z * 0.5 + 0.5,
            );
          } else if (debugMode === 'Depth') {
            const d = Math.max(0, Math.min(1, 1 - (avgZ * 0.5 + 0.5)));
            fillStyle = rgbStr(d, d, d);
          } else if (isUnlit) {
            fillStyle = rgbStr(
              baseColor.r + emissive.r * emissiveInt,
              baseColor.g + emissive.g * emissiveInt,
              baseColor.b + emissive.b * emissiveInt,
            );
          } else {
            this.edge1.subVectors(this.vB, this.vA);
            this.edge2.subVectors(this.vC, this.vA);
            this.faceNormal.crossVectors(this.edge1, this.edge2).applyMatrix3(this.normalMat).normalize();
            const ndotl = Math.max(0, this.faceNormal.dot(this.sunDir));
            const halfWrap = Math.max(0, this.faceNormal.dot(this.sunDir) * 0.5 + 0.5);
            const r =
              baseColor.r * (this.ambientColor.r + 0.12 * halfWrap + this.sunColor.r * ndotl * sunIntensity) +
              emissive.r * emissiveInt;
            const g =
              baseColor.g * (this.ambientColor.g + 0.12 * halfWrap + this.sunColor.g * ndotl * sunIntensity) +
              emissive.g * emissiveInt;
            const b =
              baseColor.b * (this.ambientColor.b + 0.12 * halfWrap + this.sunColor.b * ndotl * sunIntensity) +
              emissive.b * emissiveInt;
            fillStyle = rgbStr(r, g, b);
          }

          tris.push({
            x0,
            y0,
            x1,
            y1,
            x2,
            y2,
            depth: overlayTop ? avgZ - 2.0 : avgZ,
            fillStyle,
            strokeStyle: isWireframe ? fillStyle : null,
            opacity,
          });
        }
      }
    });

    // Painter's sort back-to-front
    tris.sort((a, b) => b.depth - a.depth);
    lines.sort((a, b) => {
      if (a.overlayTop !== b.overlayTop) return a.overlayTop ? 1 : -1;
      return b.depth - a.depth;
    });

    // Draw background lines (grid, wireframes) before opaque meshes or interleaved conservatively
    ctx.lineWidth = 1;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.overlayTop) continue;
      ctx.globalAlpha = l.opacity;
      ctx.strokeStyle = l.color;
      ctx.beginPath();
      ctx.moveTo(l.x0, l.y0);
      ctx.lineTo(l.x1, l.y1);
      ctx.stroke();
    }

    for (let i = 0; i < tris.length; i++) {
      const tri = tris[i];
      ctx.globalAlpha = tri.opacity;
      ctx.beginPath();
      ctx.moveTo(tri.x0, tri.y0);
      ctx.lineTo(tri.x1, tri.y1);
      ctx.lineTo(tri.x2, tri.y2);
      ctx.closePath();
      if (tri.strokeStyle) {
        ctx.strokeStyle = tri.strokeStyle;
        ctx.stroke();
      } else {
        ctx.fillStyle = tri.fillStyle;
        ctx.fill();
      }
    }

    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      ctx.globalAlpha = pt.opacity;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw depthTest=false overlay lines (gizmos, selection outlines) on top
    ctx.lineWidth = 1.5;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!l.overlayTop) continue;
      ctx.globalAlpha = l.opacity;
      ctx.strokeStyle = l.color;
      ctx.beginPath();
      ctx.moveTo(l.x0, l.y0);
      ctx.lineTo(l.x1, l.y1);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    this.info.render.frame += 1;
    this.info.render.calls = drawCalls;
    this.info.render.triangles = tris.length;
    this.info.render.lines = lines.length;
    this.info.render.points = points.length;
    this.info.memory.geometries = geomSet.size;
    this.info.memory.textures = matSet.size;
  }

  dispose(): void {
    this.ctx = null;
  }
}
