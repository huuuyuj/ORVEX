import * as THREE from 'three';
import {
  buildSplineRibbonMesh,
  createVerletRopeState,
  evaluateLightCookieAndIes,
  stepVerletRopeSimulation,
  VerletRopeSimState,
} from '../../engine/systems/packs/studioUpgradePack';
import { EntityData, LightCookiePattern, LightIesProfile, Vec3 } from '../../engine/core/types';

export function createLightCookieTexture(
  cookie: LightCookiePattern = 'None',
  ies: LightIesProfile = 'None',
): THREE.DataTexture | null {
  if (cookie === 'None' && ies === 'None') return null;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const v = y / (size - 1);
      const w = Math.max(0, Math.min(1, evaluateLightCookieAndIes([u, v], cookie, ies)));
      const val = Math.round(w * 255);
      const idx = (y * size + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

export class StudioViewportExtrasManager {
  private readonly root = new THREE.Group();
  private readonly splineMeshes = new Map<string, THREE.Mesh>();
  private readonly ropeLines = new Map<string, { line: THREE.Line; state: VerletRopeSimState }>();
  private readonly volumeHelpers = new Map<string, THREE.LineSegments>();
  private clearanceGaugeGroup: THREE.Group | null = null;
  private cloudLayerMesh: THREE.Mesh | null = null;
  private rulerGroup: THREE.Group | null = null;

  constructor(parentScene: THREE.Scene) {
    this.root.name = '__orvex_studio_extras__';
    parentScene.add(this.root);
  }

  sync(
    entities: EntityData[],
    options: {
      dt: number;
      isPlaying: boolean;
      showVolumes: boolean;
      showClearanceGauge: boolean;
      cloudCoverage: number;
      cloudSpeed: number;
      elapsedTime: number;
      windVec: Vec3;
      rulerPoints?: Vec3[];
    },
  ): void {
    const activeSplineIds = new Set<string>();
    const activeRopeIds = new Set<string>();
    const activeVolIds = new Set<string>();
    const entityById = new Map(entities.map((e) => [e.id, e]));

    for (const ent of entities) {
      if (!ent.active) continue;

      // 1. Spline Mesh (Road / Fence / River / Pipe)
      if (ent.spline && ent.spline.enabled && ent.spline.controlPoints.length >= 2) {
        activeSplineIds.add(ent.id);
        let mesh = this.splineMeshes.get(ent.id);
        const built = buildSplineRibbonMesh(ent.spline);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(built.positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(built.normals, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(built.uvs, 2));
        geo.setIndex(built.indices);
        geo.computeBoundingSphere();

        const colorHex =
          ent.spline.kind === 'River'
            ? 0x2299dd
            : ent.spline.kind === 'Fence'
            ? 0xb6864c
            : ent.spline.kind === 'Pipe'
            ? 0x7c8a99
            : 0x383e46;
        if (!mesh) {
          const mat = new THREE.MeshStandardMaterial({
            color: colorHex,
            roughness: ent.spline.kind === 'River' ? 0.14 : 0.72,
            metalness: ent.spline.kind === 'Pipe' ? 0.65 : 0.08,
            side: THREE.DoubleSide,
          });
          mesh = new THREE.Mesh(geo, mat);
          mesh.receiveShadow = true;
          mesh.castShadow = ent.spline.kind !== 'River';
          this.splineMeshes.set(ent.id, mesh);
          this.root.add(mesh);
        } else {
          mesh.geometry.dispose();
          mesh.geometry = geo;
          (mesh.material as THREE.MeshStandardMaterial).color.setHex(colorHex);
        }
        mesh.position.set(ent.transform.position[0], ent.transform.position[1], ent.transform.position[2]);
      }

      // 2. Verlet Rope / Cable / Chain
      if (ent.ropeVerlet && ent.ropeVerlet.enabled) {
        activeRopeIds.add(ent.id);
        const startAnchor: Vec3 = [...ent.transform.position];
        const targetEnt = ent.ropeVerlet.endEntityId ? entityById.get(ent.ropeVerlet.endEntityId) : null;
        const endAnchor: Vec3 = targetEnt
          ? [...targetEnt.transform.position]
          : [
              startAnchor[0] + ent.ropeVerlet.endOffset[0],
              startAnchor[1] + ent.ropeVerlet.endOffset[1],
              startAnchor[2] + ent.ropeVerlet.endOffset[2],
            ];
        let entry = this.ropeLines.get(ent.id);
        if (!entry || entry.state.points.length !== ent.ropeVerlet.segmentCount + 1) {
          if (entry) {
            entry.line.geometry.dispose();
            (entry.line.material as THREE.Material).dispose();
            this.root.remove(entry.line);
          }
          const state = createVerletRopeState(startAnchor, endAnchor, ent.ropeVerlet.segmentCount);
          const geo = new THREE.BufferGeometry().setFromPoints(
            state.points.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
          );
          const mat = new THREE.LineBasicMaterial({
            color: new THREE.Color(ent.ropeVerlet.color[0], ent.ropeVerlet.color[1], ent.ropeVerlet.color[2]),
          });
          const line = new THREE.Line(geo, mat);
          entry = { line, state };
          this.ropeLines.set(ent.id, entry);
          this.root.add(line);
        }
        const simDt = options.isPlaying ? Math.min(0.033, Math.max(0.004, options.dt)) : 0.016;
        stepVerletRopeSimulation(entry.state, startAnchor, endAnchor, ent.ropeVerlet, simDt, options.windVec);
        const posAttr = entry.line.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < entry.state.points.length; i++) {
          const pt = entry.state.points[i];
          posAttr.setXYZ(i, pt[0], pt[1], pt[2]);
        }
        posAttr.needsUpdate = true;
      }

      // 3. ReflectionProbe & FogVolume Wireframes
      if (options.showVolumes && (ent.reflectionProbe?.enabled || ent.fogVolume?.enabled)) {
        activeVolIds.add(ent.id);
        let helper = this.volumeHelpers.get(ent.id);
        const sz: Vec3 = ent.reflectionProbe?.boxSize ?? ent.fogVolume?.size ?? [4, 4, 4];
        const colorHex = ent.reflectionProbe ? 0x38bdf8 : 0xa78bfa;
        if (!helper) {
          const box = new THREE.BoxGeometry(1, 1, 1);
          const edges = new THREE.EdgesGeometry(box);
          box.dispose();
          helper = new THREE.LineSegments(
            edges,
            new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.65 }),
          );
          this.volumeHelpers.set(ent.id, helper);
          this.root.add(helper);
        }
        helper.position.set(ent.transform.position[0], ent.transform.position[1], ent.transform.position[2]);
        helper.scale.set(sz[0], sz[1], sz[2]);
      }
    }

    // Cleanup removed splines, ropes, volumes
    for (const [id, m] of this.splineMeshes.entries()) {
      if (!activeSplineIds.has(id)) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
        this.root.remove(m);
        this.splineMeshes.delete(id);
      }
    }
    for (const [id, entry] of this.ropeLines.entries()) {
      if (!activeRopeIds.has(id)) {
        entry.line.geometry.dispose();
        (entry.line.material as THREE.Material).dispose();
        this.root.remove(entry.line);
        this.ropeLines.delete(id);
      }
    }
    for (const [id, h] of this.volumeHelpers.entries()) {
      if (!activeVolIds.has(id)) {
        h.geometry.dispose();
        (h.material as THREE.Material).dispose();
        this.root.remove(h);
        this.volumeHelpers.delete(id);
      }
    }

    // 4. Character Clearance Gauge (1.8m tall, 0.75m shoulder width)
    if (options.showClearanceGauge) {
      if (!this.clearanceGaugeGroup) {
        const g = new THREE.Group();
        const bodyMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true, transparent: true, opacity: 0.75 });
        const capsule = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 1.08, 4, 8), bodyMat);
        capsule.position.y = 0.9;
        const doorFrame = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(0.95, 2.05, 0.18)),
          new THREE.LineBasicMaterial({ color: 0x34d399 }),
        );
        doorFrame.position.y = 1.025;
        g.add(capsule, doorFrame);
        this.clearanceGaugeGroup = g;
        this.root.add(g);
      }
      this.clearanceGaugeGroup.visible = true;
    } else if (this.clearanceGaugeGroup) {
      this.clearanceGaugeGroup.visible = false;
    }

    // 5. Volumetric Cloud Canopy Layer
    if (options.cloudCoverage > 0.05) {
      if (!this.cloudLayerMesh) {
        const geo = new THREE.PlaneGeometry(420, 420, 24, 24);
        geo.rotateX(Math.PI * 0.5);
        const mat = new THREE.MeshBasicMaterial({
          color: 0xe2e8f0,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        this.cloudLayerMesh = new THREE.Mesh(geo, mat);
        this.cloudLayerMesh.position.y = 68;
        this.root.add(this.cloudLayerMesh);
      }
      this.cloudLayerMesh.visible = true;
      (this.cloudLayerMesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.32, options.cloudCoverage * 0.22);
      this.cloudLayerMesh.position.x = Math.sin(options.elapsedTime * options.cloudSpeed * 0.08) * 14;
      this.cloudLayerMesh.position.z = Math.cos(options.elapsedTime * options.cloudSpeed * 0.06) * 14;
    } else if (this.cloudLayerMesh) {
      this.cloudLayerMesh.visible = false;
    }

    // 6. Ruler Line Overlay
    if (options.rulerPoints && options.rulerPoints.length >= 2) {
      if (!this.rulerGroup) {
        this.rulerGroup = new THREE.Group();
        this.root.add(this.rulerGroup);
      }
      while (this.rulerGroup.children.length > 0) {
        const ch = this.rulerGroup.children[0] as THREE.Line;
        ch.geometry?.dispose();
        (ch.material as THREE.Material)?.dispose();
        this.rulerGroup.remove(ch);
      }
      const pts = options.rulerPoints.map((p) => new THREE.Vector3(p[0], p[1] + 0.05, p[2]));
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0xf59e0b }),
      );
      this.rulerGroup.add(line);
      this.rulerGroup.visible = true;
    } else if (this.rulerGroup) {
      this.rulerGroup.visible = false;
    }
  }

  dispose(): void {
    for (const m of this.splineMeshes.values()) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    for (const entry of this.ropeLines.values()) {
      entry.line.geometry.dispose();
      (entry.line.material as THREE.Material).dispose();
    }
    for (const h of this.volumeHelpers.values()) {
      h.geometry.dispose();
      (h.material as THREE.Material).dispose();
    }
    this.splineMeshes.clear();
    this.ropeLines.clear();
    this.volumeHelpers.clear();
    this.root.parent?.remove(this.root);
  }
}
