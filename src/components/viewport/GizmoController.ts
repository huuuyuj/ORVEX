import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { computeSurfaceMagnetPose } from '../../engine/world/csgBuilder';
import { GizmoOperation, GizmoSpace, TransformComponent, Vec3 } from '../../engine/core/types';

export type TransformData = TransformComponent;

const RAD_TO_DEG = 180 / Math.PI;

export interface GizmoControllerCallbacks {
  getSelectedId: () => string | null;
  getGizmoOp: () => GizmoOperation;
  getGizmoSpace: () => GizmoSpace;
  getSnapSettings: () =>
    | { enabled: boolean; translate: number; rotateDeg: number; scale: number }
    | undefined;
  getNodeGroup: (entityId: string) => THREE.Group | undefined;
  updateNodeSelectionBox: (entityId: string) => void;
  getOtherPickables: (excludeEntityId: string) => THREE.Object3D[];
  isShiftHeld: () => boolean;
  isVertexSnapHeld?: () => boolean;
  canOrbit: () => boolean;
  onTransformStart?: (entityId: string, before: TransformData) => void;
  onTransformCommit: (entityId: string, pos: Vec3, rot: Vec3, scale: Vec3, before?: TransformData) => void;
  onRequestRender: () => void;
}

export class GizmoController {
  readonly transformControls: TransformControls;
  readonly helper: THREE.Object3D;
  isDragging = false;
  draggingEntityId: string | null = null;
  private dragStartTransform: TransformData | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly _rayOrigin = new THREE.Vector3();
  private readonly _rayDir = new THREE.Vector3(0, -1, 0);
  private readonly _surfaceNormal = new THREE.Vector3();
  private readonly _normalMat = new THREE.Matrix3();
  private readonly _vtxCandidate = new THREE.Vector3();
  private readonly _vtxBest = new THREE.Vector3();
  private readonly orbit: OrbitControls;
  private readonly callbacks: GizmoControllerCallbacks;

  private readonly handleAxisChanged = () => {
    this.updateOrbitEnabled();
  };

  private readonly handleDraggingChanged = (event: { value?: unknown }) => {
    const active = Boolean(event.value);
    if (active) {
      this.isDragging = true;
      this.draggingEntityId = this.callbacks.getSelectedId();
      if (this.draggingEntityId) {
        const g = this.callbacks.getNodeGroup(this.draggingEntityId);
        if (g) {
          this.dragStartTransform = {
            position: [
              Number(g.position.x.toFixed(3)),
              Number(g.position.y.toFixed(3)),
              Number(g.position.z.toFixed(3)),
            ],
            rotation: [
              Number((g.rotation.x * RAD_TO_DEG).toFixed(2)),
              Number((g.rotation.y * RAD_TO_DEG).toFixed(2)),
              Number((g.rotation.z * RAD_TO_DEG).toFixed(2)),
            ],
            scale: [
              Number(Math.max(0.01, g.scale.x).toFixed(3)),
              Number(Math.max(0.01, g.scale.y).toFixed(3)),
              Number(Math.max(0.01, g.scale.z).toFixed(3)),
            ],
          };
          this.callbacks.onTransformStart?.(this.draggingEntityId, this.dragStartTransform);
        }
      }
      this.updateOrbitEnabled();
    } else {
      const targetId = this.draggingEntityId ?? this.callbacks.getSelectedId();
      if (targetId) {
        const g = this.callbacks.getNodeGroup(targetId);
        if (g) {
          this.callbacks.updateNodeSelectionBox(targetId);
          let pos: Vec3 = [
            Number(g.position.x.toFixed(3)),
            Number(g.position.y.toFixed(3)),
            Number(g.position.z.toFixed(3)),
          ];
          let rot: Vec3 = [
            Number((g.rotation.x * RAD_TO_DEG).toFixed(2)),
            Number((g.rotation.y * RAD_TO_DEG).toFixed(2)),
            Number((g.rotation.z * RAD_TO_DEG).toFixed(2)),
          ];
          const scl: Vec3 = [
            Number(Math.max(0.01, g.scale.x).toFixed(3)),
            Number(Math.max(0.01, g.scale.y).toFixed(3)),
            Number(Math.max(0.01, g.scale.z).toFixed(3)),
          ];
          if (this.callbacks.isShiftHeld()) {
            const otherPickables = this.callbacks.getOtherPickables(targetId);
            this._rayOrigin.set(pos[0], pos[1] + 2.5, pos[2]);
            this._rayDir.set(0, -1, 0);
            this.raycaster.set(this._rayOrigin, this._rayDir);
            const hits = this.raycaster.intersectObjects(otherPickables, false);
            if (hits.length > 0 && hits[0].face) {
              hits[0].object.updateWorldMatrix(true, false);
              this._normalMat.getNormalMatrix(hits[0].object.matrixWorld);
              this._surfaceNormal.copy(hits[0].face.normal).applyMatrix3(this._normalMat).normalize();
              const snapped = computeSurfaceMagnetPose(
                [hits[0].point.x, hits[0].point.y, hits[0].point.z],
                [this._surfaceNormal.x, this._surfaceNormal.y, this._surfaceNormal.z],
                scl,
              );
              pos = snapped.position;
              rot = snapped.rotation;
            }
          }
          this.callbacks.onTransformCommit(targetId, pos, rot, scl, this.dragStartTransform ?? undefined);
        }
      }
      this.isDragging = false;
      this.draggingEntityId = null;
      this.dragStartTransform = null;
      this.updateOrbitEnabled();
      this.callbacks.onRequestRender();
    }
  };

  private applyVertexSnapIfHeld(targetId: string, group: THREE.Group): void {
    if (!this.callbacks.isVertexSnapHeld?.() || this.callbacks.getGizmoOp() !== 'translate') return;
    const others = this.callbacks.getOtherPickables(targetId);
    let bestDistSq = 1.6 * 1.6;
    let found = false;
    for (const root of others) {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        const posAttr = mesh.geometry.getAttribute('position');
        if (!posAttr) return;
        mesh.updateWorldMatrix(true, false);
        const step = Math.max(1, Math.floor(posAttr.count / 300));
        for (let i = 0; i < posAttr.count; i += step) {
          this._vtxCandidate.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
          const dSq = this._vtxCandidate.distanceToSquared(group.position);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            this._vtxBest.copy(this._vtxCandidate);
            found = true;
          }
        }
      });
    }
    if (found) {
      group.position.copy(this._vtxBest);
    }
  }

  private readonly handleObjectChange = () => {
    const activeId = this.draggingEntityId ?? this.callbacks.getSelectedId();
    if (activeId) {
      const g = this.callbacks.getNodeGroup(activeId);
      if (g) {
        this.applyVertexSnapIfHeld(activeId, g);
      }
      this.callbacks.updateNodeSelectionBox(activeId);
    }
    this.callbacks.onRequestRender();
  };

  private readonly handleChange = () => {
    this.callbacks.onRequestRender();
  };

  constructor(
    camera: THREE.Camera,
    domElement: HTMLElement,
    scene: THREE.Scene,
    orbit: OrbitControls,
    callbacks: GizmoControllerCallbacks,
  ) {
    this.orbit = orbit;
    this.callbacks = callbacks;
    this.transformControls = new TransformControls(camera, domElement);
    this.helper = this.transformControls.getHelper();
    scene.add(this.helper);

    this.transformControls.addEventListener('axis-changed', this.handleAxisChanged);
    this.transformControls.addEventListener('dragging-changed', this.handleDraggingChanged);
    this.transformControls.addEventListener('objectChange', this.handleObjectChange);
    this.transformControls.addEventListener('change', this.handleChange);
  }

  updateOrbitEnabled(): void {
    this.orbit.enabled =
      this.callbacks.canOrbit() &&
      !this.isDragging &&
      this.transformControls.axis === null;
  }

  setCamera(camera: THREE.Camera): void {
    (this.transformControls as unknown as { camera: THREE.Camera }).camera = camera;
  }

  syncSelection(selId: string | null, group?: THREE.Group): void {
    if (selId && group) {
      const op = this.callbacks.getGizmoOp();
      const snap = this.callbacks.getSnapSettings();
      if (snap?.enabled) {
        this.transformControls.setTranslationSnap(Math.max(0.05, snap.translate));
        this.transformControls.setRotationSnap((Math.max(1, snap.rotateDeg) * Math.PI) / 180);
        this.transformControls.setScaleSnap(Math.max(0.05, snap.scale));
      } else {
        this.transformControls.setTranslationSnap(null);
        this.transformControls.setRotationSnap(null);
        this.transformControls.setScaleSnap(null);
      }

      if (op !== 'select') {
        this.helper.visible = true;
        if (this.transformControls.getMode() !== op) {
          this.transformControls.setMode(op);
        }
        const space = this.callbacks.getGizmoSpace();
        if (this.transformControls.space !== space) {
          this.transformControls.setSpace(space);
        }
        if (!this.isDragging && this.transformControls.object !== group) {
          this.transformControls.attach(group);
        }
      } else if (!this.isDragging) {
        this.helper.visible = false;
        this.transformControls.detach();
      }
    } else if (!this.isDragging) {
      this.helper.visible = false;
      this.transformControls.detach();
    }
  }

  detachIfMatches(group: THREE.Group): void {
    if (this.transformControls.object === group) {
      this.transformControls.detach();
    }
  }

  dispose(): void {
    this.transformControls.removeEventListener('axis-changed', this.handleAxisChanged);
    this.transformControls.removeEventListener('dragging-changed', this.handleDraggingChanged);
    this.transformControls.removeEventListener('objectChange', this.handleObjectChange);
    this.transformControls.removeEventListener('change', this.handleChange);
    this.transformControls.dispose();
  }
}
