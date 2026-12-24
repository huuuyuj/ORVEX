import * as THREE from 'three';
import { applyMeshSculptStroke, type MeshSculptMode as SculptBrushKind, type SculptSymmetryAxis } from '../../engine/systems/nextWave/nextWaveWorldUX';
import { buildSplineRibbonMesh } from '../../engine/systems/packs/studioUpgradePack';
import type { EntityData, SplineComponent, Vec3 } from '../../engine/core/types';

// ============================================================================
// #21 In-Viewport 3D Mesh Sculpting Controller + Brush Ring Cursor
// ============================================================================

export class MeshSculptController {
  readonly cursorMesh: THREE.Mesh;
  private isStroking = false;
  private activeMesh: THREE.Mesh | null = null;
  private readonly tmpLocalCenter = new THREE.Vector3();
  private readonly tmpLocalNormal = new THREE.Vector3();

  constructor() {
    const geo = new THREE.RingGeometry(0.45, 0.52, 32);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xf06a35,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthTest: false,
    });
    this.cursorMesh = new THREE.Mesh(geo, mat);
    this.cursorMesh.visible = false;
    this.cursorMesh.renderOrder = 999;
  }

  updateCursor(
    worldPoint: Vec3 | null,
    worldNormal: Vec3 | null,
    radius: number,
    visible: boolean,
  ): void {
    if (!visible || !worldPoint) {
      this.cursorMesh.visible = false;
      return;
    }
    this.cursorMesh.visible = true;
    this.cursorMesh.position.set(worldPoint[0], worldPoint[1], worldPoint[2]);
    this.cursorMesh.scale.setScalar(Math.max(0.1, radius * 2));
    if (worldNormal) {
      const target = new THREE.Vector3(
        worldPoint[0] + worldNormal[0],
        worldPoint[1] + worldNormal[1],
        worldPoint[2] + worldNormal[2],
      );
      this.cursorMesh.lookAt(target);
      this.cursorMesh.rotateX(Math.PI / 2);
    }
  }

  beginStroke(mesh: THREE.Mesh | null): void {
    this.isStroking = Boolean(mesh);
    this.activeMesh = mesh;
  }

  endStroke(): void {
    this.isStroking = false;
    this.activeMesh = null;
  }

  isActiveStroke(): boolean {
    return this.isStroking;
  }

  applyPointerStroke(params: {
    targetMesh: THREE.Mesh;
    worldHitPoint: THREE.Vector3;
    worldHitNormal: THREE.Vector3;
    brush: SculptBrushKind;
    symmetry: SculptSymmetryAxis;
    radius: number;
    strength: number;
  }): number {
    const mesh = this.activeMesh ?? params.targetMesh;
    const posAttr = mesh.geometry?.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!posAttr || !(posAttr.array instanceof Float32Array)) return 0;

    mesh.updateMatrixWorld();
    this.tmpLocalCenter.copy(params.worldHitPoint);
    mesh.worldToLocal(this.tmpLocalCenter);

    const invMat = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld).invert();
    this.tmpLocalNormal.copy(params.worldHitNormal).applyMatrix3(invMat).normalize();

    const normAttr = mesh.geometry?.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const normalsArr = normAttr && normAttr.array instanceof Float32Array ? normAttr.array : [];

    const scaleApprox = Math.max(
      0.01,
      (mesh.scale.x + mesh.scale.y + mesh.scale.z) / 3,
    );
    const res = applyMeshSculptStroke(posAttr.array, normalsArr, {
      mode: params.brush,
      center: [this.tmpLocalCenter.x, this.tmpLocalCenter.y, this.tmpLocalCenter.z],
      brushNormal: [this.tmpLocalNormal.x, this.tmpLocalNormal.y, this.tmpLocalNormal.z],
      radius: params.radius / scaleApprox,
      strength: params.strength,
      symmetry: params.symmetry,
    });
    if (res.modifiedVertices > 0) {
      posAttr.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    }
    return res.modifiedVertices;
  }

  dispose(): void {
    this.cursorMesh.geometry.dispose();
    (this.cursorMesh.material as THREE.Material).dispose();
  }
}

// ============================================================================
// #22 Interactive 3D Bezier Spline Editor & Mesh Builder
// ============================================================================

export function addSplineControlPoint(
  spline: SplineComponent,
  worldPoint: Vec3,
): SplineComponent {
  const pts = [...spline.controlPoints];
  const last = pts[pts.length - 1];
  const dx = last ? (worldPoint[0] - last.position[0]) * 0.25 : 1;
  const dz = last ? (worldPoint[2] - last.position[2]) * 0.25 : 0;
  pts.push({
    position: [...worldPoint] as Vec3,
    handleIn: [worldPoint[0] - dx, worldPoint[1], worldPoint[2] - dz],
    handleOut: [worldPoint[0] + dx, worldPoint[1], worldPoint[2] + dz],
  });
  return { ...spline, controlPoints: pts };
}

export function buildThreeSplineRibbonGeometry(
  spline: SplineComponent,
): THREE.BufferGeometry {
  const data = buildSplineRibbonMesh(spline);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(data.positions), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(data.uvs), 2));
  geo.setIndex(data.indices);
  geo.computeVertexNormals();
  return geo;
}

// ============================================================================
// #23 Greybox Face Extrude & Inset Mesh Operation
// ============================================================================

export function applyGreyboxFaceExtrude(
  entity: EntityData,
  extrudeDeltaY: number,
  insetScale = 0,
): EntityData {
  const prevScale = entity.transform.scale;
  const nextScaleY = Math.max(0.2, Number((prevScale[1] + extrudeDeltaY).toFixed(3)));
  const scaleFactor = Math.max(0.25, 1 - insetScale * 0.25);
  return {
    ...entity,
    transform: {
      ...entity.transform,
      position: [
        entity.transform.position[0],
        Number((entity.transform.position[1] + extrudeDeltaY * 0.5).toFixed(3)),
        entity.transform.position[2],
      ],
      scale: [
        Number((prevScale[0] * scaleFactor).toFixed(3)),
        nextScaleY,
        Number((prevScale[2] * scaleFactor).toFixed(3)),
      ],
    },
    greybox: entity.greybox
      ? {
          ...entity.greybox,
          faceExtrudeDepth: Number(((entity.greybox.faceExtrudeDepth ?? 0) + extrudeDeltaY).toFixed(3)),
          insetAmount: Number(((entity.greybox.insetAmount ?? 0) + insetScale).toFixed(3)),
        }
      : {
          enabled: true,
          faceExtrudeDepth: extrudeDeltaY,
          insetAmount: insetScale,
          bevelAmount: 0,
          booleanOp: 'Union',
        },
  };
}

// ============================================================================
// #24 Viewport Drag-and-Drop Asset Raycast Helper
// ============================================================================

export interface ViewportDropPayload {
  type: string;
  path: string;
  name: string;
}

export function parseViewportDragPayload(
  dataTransfer: DataTransfer,
): ViewportDropPayload | null {
  const rawJson = dataTransfer.getData('application/x-orvex-asset');
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as ViewportDropPayload;
      if (parsed && parsed.path) return parsed;
    } catch {
      // ignore
    }
  }
  const fallbackText = dataTransfer.getData('text/plain')?.trim();
  if (fallbackText) {
    return {
      type: fallbackText.endsWith('.orvexprefab')
        ? 'prefab'
        : fallbackText.endsWith('.orvexmat')
        ? 'material'
        : 'asset',
      path: fallbackText,
      name: fallbackText.split('/').pop() || fallbackText,
    };
  }
  return null;
}
