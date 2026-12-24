import * as THREE from 'three';
import {
  TERRAIN_SEG_X,
  TERRAIN_SEG_Z,
  TerrainBrushSettings,
  applyBiomeScatterBrush,
  applyFoliageBrush,
  applySplineRoadStamp,
  applyTerrainBrush,
  applyTerrainHoleBrush,
  applyTerrainSplatBrush8,
  createInitialTerrainExtraSplatmap,
  createInitialTerrainHeightmap,
  createInitialTerrainHoles,
  createInitialTerrainSplatmap,
} from '../../engine/world/terrainBrush';
import { EntityData, PlayState, TerrainFoliageInstance, ViewMode } from '../../engine/core/types';
import { TerrainFoliageRenderer, updateTerrainGeometryHeights } from '../../renderer/features/waterTerrainWeather';

export interface TerrainTargetNode {
  entity: EntityData;
  group: THREE.Group;
  mesh: THREE.Object3D;
  terrainGeo: THREE.BufferGeometry;
  foliageRenderer?: TerrainFoliageRenderer;
  setHeightRef: (hm: number[]) => void;
  setSplatRef: (s: number[]) => void;
  setExtraSplatRef: (s: number[]) => void;
  setHolesRef: (h: number[]) => void;
}

export interface TerrainControllerCallbacks {
  getSelectedTerrain: () => TerrainTargetNode | null;
  getBrush: () => TerrainBrushSettings | undefined;
  getPlayState: () => PlayState;
  getViewMode: () => ViewMode;
  getDomElement: () => HTMLCanvasElement;
  getEditorCamera: () => THREE.Camera;
  onTerrainHeightmapChange?: (entityId: string, heightmap: number[], commitUndo?: boolean) => void;
  onTerrainSplatChange?: (entityId: string, splat: number[], commitUndo?: boolean) => void;
  onTerrainExtraSplatChange?: (entityId: string, splatExtra: number[], commitUndo?: boolean) => void;
  onTerrainHolesChange?: (entityId: string, holes: number[], commitUndo?: boolean) => void;
  onTerrainFoliageChange?: (entityId: string, foliage: TerrainFoliageInstance[], commitUndo?: boolean) => void;
  onRequestRender: () => void;
}

export class TerrainToolController {
  readonly brushRingMesh: THREE.Mesh;
  private readonly brushRingGeo: THREE.RingGeometry;
  private readonly brushRingMat: THREE.MeshBasicMaterial;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly callbacks: TerrainControllerCallbacks;

  isSculpting = false;
  private activeTerrainId: string | null = null;
  private workingHeightmap: number[] | null = null;
  private workingSplatmap: number[] | null = null;
  private workingExtraSplatmap: number[] | null = null;
  private workingHoles: number[] | null = null;
  private workingFoliage: TerrainFoliageInstance[] | null = null;
  private lastSplineUv: [number, number] | null = null;

  constructor(scene: THREE.Scene, callbacks: TerrainControllerCallbacks) {
    this.callbacks = callbacks;
    this.brushRingGeo = new THREE.RingGeometry(0.86, 1.0, 36);
    this.brushRingGeo.rotateX(-Math.PI / 2);
    this.brushRingMat = new THREE.MeshBasicMaterial({
      color: 0xf06a35,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthTest: false,
    });
    this.brushRingMesh = new THREE.Mesh(this.brushRingGeo, this.brushRingMat);
    this.brushRingMesh.visible = false;
    this.brushRingMesh.renderOrder = 25;
    scene.add(this.brushRingMesh);
  }

  hideRing(): boolean {
    if (!this.brushRingMesh.visible) return false;
    this.brushRingMesh.visible = false;
    return true;
  }

  raycastAndSculpt(clientX: number, clientY: number, applyStroke: boolean): boolean {
    const brush = this.callbacks.getBrush();
    if (!brush?.enabled || this.callbacks.getPlayState() !== 'edit' || this.callbacks.getViewMode() !== 'scene') {
      this.brushRingMesh.visible = false;
      return false;
    }
    const target = this.callbacks.getSelectedTerrain();
    if (!target) {
      this.brushRingMesh.visible = false;
      return false;
    }

    const rect = this.callbacks.getDomElement().getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) return false;

    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.callbacks.getEditorCamera());
    const hits = this.raycaster.intersectObject(target.mesh, true);
    if (hits.length === 0) {
      this.brushRingMesh.visible = false;
      return false;
    }

    const hitPoint = hits[0].point;
    const ringRadiusWorld = Math.max(
      0.35,
      brush.radius * Math.max(target.entity.transform.scale[0], target.entity.transform.scale[2]),
    );
    this.brushRingMesh.visible = true;
    this.brushRingMesh.position.set(hitPoint.x, hitPoint.y + 0.05, hitPoint.z);
    this.brushRingMesh.scale.set(ringRadiusWorld, 1, ringRadiusWorld);

    if (applyStroke) {
      const localPt = target.group.worldToLocal(hitPoint.clone());
      const normU = localPt.x + 0.5;
      const normV = localPt.z + 0.5;
      const currentHeights =
        this.workingHeightmap ??
        target.entity.meshRenderer?.heightmapData ??
        createInitialTerrainHeightmap(TERRAIN_SEG_X, TERRAIN_SEG_Z);

      this.activeTerrainId = target.entity.id;

      const currentHoles =
        this.workingHoles ??
        target.entity.meshRenderer?.terrainHoles ??
        createInitialTerrainHoles(TERRAIN_SEG_X, TERRAIN_SEG_Z);
      const currentExtraSplat =
        this.workingExtraSplatmap ??
        target.entity.meshRenderer?.splatmapWeightsExtra ??
        createInitialTerrainExtraSplatmap(TERRAIN_SEG_X, TERRAIN_SEG_Z);

      if (brush.mode === 'PaintSplat') {
        const baseSplat =
          this.workingSplatmap ??
          target.entity.meshRenderer?.splatmapWeights ??
          createInitialTerrainSplatmap(currentHeights, TERRAIN_SEG_X, TERRAIN_SEG_Z);
        const next8 = applyTerrainSplatBrush8(
          baseSplat,
          currentExtraSplat,
          currentHeights,
          TERRAIN_SEG_X,
          TERRAIN_SEG_Z,
          normU,
          normV,
          brush.splatLayer ?? 0,
          brush.radius,
          brush.strength,
        );
        this.workingSplatmap = next8.primary;
        this.workingExtraSplatmap = next8.extra;
        updateTerrainGeometryHeights(
          target.terrainGeo,
          currentHeights,
          this.workingSplatmap,
          this.workingExtraSplatmap,
          currentHoles,
        );
        target.setSplatRef(this.workingSplatmap);
        target.setExtraSplatRef(this.workingExtraSplatmap);
        this.callbacks.onTerrainSplatChange?.(target.entity.id, this.workingSplatmap, false);
        this.callbacks.onTerrainExtraSplatChange?.(target.entity.id, this.workingExtraSplatmap, false);
      } else if (brush.mode === 'PaintHole' || brush.mode === 'FillHole') {
        this.workingHoles = applyTerrainHoleBrush(
          currentHoles,
          TERRAIN_SEG_X,
          TERRAIN_SEG_Z,
          normU,
          normV,
          brush.mode,
          brush.radius,
        );
        updateTerrainGeometryHeights(
          target.terrainGeo,
          currentHeights,
          this.workingSplatmap ?? target.entity.meshRenderer?.splatmapWeights,
          currentExtraSplat,
          this.workingHoles,
        );
        target.setHolesRef(this.workingHoles);
        this.callbacks.onTerrainHolesChange?.(target.entity.id, this.workingHoles, false);
      } else if (brush.mode === 'ScatterFoliage' || brush.mode === 'EraseFoliage') {
        const baseFoliage =
          this.workingFoliage ?? target.entity.meshRenderer?.foliageInstances ?? [];
        this.workingFoliage = applyFoliageBrush(
          baseFoliage,
          currentHeights,
          TERRAIN_SEG_X,
          TERRAIN_SEG_Z,
          normU,
          normV,
          brush.radius,
          brush.mode,
          brush.foliageKind ?? 'PineTree',
          brush.foliageDensity ?? 3,
        );
        target.foliageRenderer?.sync(this.workingFoliage, target.entity.transform);
        this.callbacks.onTerrainFoliageChange?.(target.entity.id, this.workingFoliage, false);
      } else if (brush.mode === 'BiomeScatter') {
        const baseFoliage =
          this.workingFoliage ?? target.entity.meshRenderer?.foliageInstances ?? [];
        this.workingFoliage = applyBiomeScatterBrush(
          baseFoliage,
          currentHeights,
          TERRAIN_SEG_X,
          TERRAIN_SEG_Z,
          normU,
          normV,
          brush.radius,
          brush.foliageDensity ?? 3,
        );
        target.foliageRenderer?.sync(this.workingFoliage, target.entity.transform);
        this.callbacks.onTerrainFoliageChange?.(target.entity.id, this.workingFoliage, false);
      } else if (brush.mode === 'SplineRoad') {
        const baseSplat =
          this.workingSplatmap ??
          target.entity.meshRenderer?.splatmapWeights ??
          createInitialTerrainSplatmap(currentHeights, TERRAIN_SEG_X, TERRAIN_SEG_Z);
        const uvStart = this.lastSplineUv ?? [normU, normV];
        const stamped = applySplineRoadStamp(
          currentHeights,
          baseSplat,
          currentExtraSplat,
          TERRAIN_SEG_X,
          TERRAIN_SEG_Z,
          uvStart,
          [normU, normV],
          brush.radius,
          brush.strength,
          6,
        );
        this.lastSplineUv = [normU, normV];
        this.workingHeightmap = stamped.heights;
        this.workingSplatmap = stamped.primary;
        this.workingExtraSplatmap = stamped.extra;
        updateTerrainGeometryHeights(
          target.terrainGeo,
          this.workingHeightmap,
          this.workingSplatmap,
          this.workingExtraSplatmap,
          currentHoles,
        );
        target.setHeightRef(this.workingHeightmap);
        target.setSplatRef(this.workingSplatmap);
        target.setExtraSplatRef(this.workingExtraSplatmap);
        this.callbacks.onTerrainHeightmapChange?.(target.entity.id, this.workingHeightmap, false);
        this.callbacks.onTerrainSplatChange?.(target.entity.id, this.workingSplatmap, false);
        this.callbacks.onTerrainExtraSplatChange?.(target.entity.id, this.workingExtraSplatmap, false);
      } else {
        this.workingHeightmap = applyTerrainBrush(
          currentHeights,
          TERRAIN_SEG_X,
          TERRAIN_SEG_Z,
          normU,
          normV,
          brush.mode,
          brush.radius,
          brush.strength * 0.25,
          brush.flattenHeight,
        );
        updateTerrainGeometryHeights(
          target.terrainGeo,
          this.workingHeightmap,
          target.entity.meshRenderer?.splatmapWeights,
          currentExtraSplat,
          currentHoles,
        );
        target.setHeightRef(this.workingHeightmap);
        this.callbacks.onTerrainHeightmapChange?.(target.entity.id, this.workingHeightmap, false);
      }
    }

    this.callbacks.onRequestRender();
    return true;
  }

  finishStroke(): void {
    if (!this.isSculpting) return;
    this.isSculpting = false;
    if (this.activeTerrainId) {
      if (this.workingHeightmap) {
        this.callbacks.onTerrainHeightmapChange?.(this.activeTerrainId, this.workingHeightmap, true);
      }
      if (this.workingSplatmap) {
        this.callbacks.onTerrainSplatChange?.(this.activeTerrainId, this.workingSplatmap, true);
      }
      if (this.workingExtraSplatmap) {
        this.callbacks.onTerrainExtraSplatChange?.(this.activeTerrainId, this.workingExtraSplatmap, true);
      }
      if (this.workingHoles) {
        this.callbacks.onTerrainHolesChange?.(this.activeTerrainId, this.workingHoles, true);
      }
      if (this.workingFoliage) {
        this.callbacks.onTerrainFoliageChange?.(this.activeTerrainId, this.workingFoliage, true);
      }
    }
    this.activeTerrainId = null;
    this.workingHeightmap = null;
    this.workingSplatmap = null;
    this.workingExtraSplatmap = null;
    this.workingHoles = null;
    this.workingFoliage = null;
    this.lastSplineUv = null;
  }

  dispose(): void {
    this.brushRingGeo.dispose();
    this.brushRingMat.dispose();
  }
}
