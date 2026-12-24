import * as THREE from 'three';
import { LODGroupComponent, LODLevel, PrimitiveMeshType } from '../core/types';

export interface SimplifiedMeshResult {
  geometry: THREE.BufferGeometry;
  originalTriangles: number;
  simplifiedTriangles: number;
  originalVertices: number;
  simplifiedVertices: number;
  reductionPct: number;
}

export interface AutoLodChainEntry {
  levelIndex: number;
  maxDistance: number;
  screenHeightRatio: number;
  triangleRatio: number;
  triangleCount: number;
  vertexCount: number;
  geometry: THREE.BufferGeometry;
}

/**
 * Creates a clean baseline primitive BufferGeometry matching Viewport3D mesh types,
 * with enough subdivisions on curved primitives to demonstrate true LOD simplification.
 */
export function buildBasePrimitiveGeometry(meshType: PrimitiveMeshType): THREE.BufferGeometry {
  switch (meshType) {
    case 'Sphere':
      return new THREE.SphereGeometry(0.5, 32, 24);
    case 'Cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1.0, 28, 4);
    case 'Capsule':
      return new THREE.CapsuleGeometry(0.35, 0.7, 12, 24);
    case 'Plane':
      return new THREE.PlaneGeometry(1, 1, 8, 8);
    case 'ClothBanner':
      return new THREE.PlaneGeometry(2.0, 1.4, 10, 8);
    case 'Cube':
    default:
      return new THREE.BoxGeometry(1, 1, 1, 3, 3, 3);
  }
}

export function countGeometryStats(geo: THREE.BufferGeometry): {
  triangles: number;
  vertices: number;
} {
  const posAttr = geo.getAttribute('position');
  const vertices = posAttr ? posAttr.count : 0;
  const idx = geo.getIndex();
  const triangles = idx ? Math.floor(idx.count / 3) : Math.floor(vertices / 3);
  return { triangles, vertices };
}

/**
 * Simplifies a THREE.BufferGeometry using 3D spatial vertex clustering + degenerate triangle
 * elimination + welded UV/position averaging + normal recomputation.
 */
export function simplifyGeometry(
  sourceGeo: THREE.BufferGeometry,
  targetRatio: number,
): SimplifiedMeshResult {
  const ratio = Math.max(0.08, Math.min(1.0, targetRatio));
  const srcStats = countGeometryStats(sourceGeo);

  if (ratio >= 0.98 || srcStats.triangles <= 12) {
    const cloned = sourceGeo.clone();
    return {
      geometry: cloned,
      originalTriangles: srcStats.triangles,
      simplifiedTriangles: srcStats.triangles,
      originalVertices: srcStats.vertices,
      simplifiedVertices: srcStats.vertices,
      reductionPct: 0,
    };
  }

  const posAttr = sourceGeo.getAttribute('position');
  if (!posAttr) {
    return {
      geometry: sourceGeo.clone(),
      originalTriangles: 0,
      simplifiedTriangles: 0,
      originalVertices: 0,
      simplifiedVertices: 0,
      reductionPct: 0,
    };
  }

  const uvAttr = sourceGeo.getAttribute('uv');
  const indexAttr = sourceGeo.getIndex();
  const vCount = posAttr.count;

  // Compute bounding box for spatial grid cell quantization
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < vCount; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const spanX = Math.max(1e-4, maxX - minX);
  const spanY = Math.max(1e-4, maxY - minY);
  const spanZ = Math.max(1e-4, maxZ - minZ);
  // Grid cells along max axis scales with sqrt(targetRatio)
  const gridDim = Math.max(2, Math.round(3 + Math.sqrt(ratio) * 14));

  const clusterMap = new Map<
    string,
    {
      newIdx: number;
      sumX: number;
      sumY: number;
      sumZ: number;
      sumU: number;
      sumV: number;
      count: number;
    }
  >();
  const vertToCluster = new Int32Array(vCount);
  const clusters: Array<{
    newIdx: number;
    sumX: number;
    sumY: number;
    sumZ: number;
    sumU: number;
    sumV: number;
    count: number;
  }> = [];

  for (let i = 0; i < vCount; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const gx = Math.min(gridDim, Math.floor(((x - minX) / spanX) * gridDim));
    const gy = Math.min(gridDim, Math.floor(((y - minY) / spanY) * gridDim));
    const gz = Math.min(gridDim, Math.floor(((z - minZ) / spanZ) * gridDim));
    const key = `${gx}_${gy}_${gz}`;
    let cluster = clusterMap.get(key);
    if (!cluster) {
      cluster = {
        newIdx: clusters.length,
        sumX: 0,
        sumY: 0,
        sumZ: 0,
        sumU: 0,
        sumV: 0,
        count: 0,
      };
      clusterMap.set(key, cluster);
      clusters.push(cluster);
    }
    cluster.sumX += x;
    cluster.sumY += y;
    cluster.sumZ += z;
    if (uvAttr) {
      cluster.sumU += uvAttr.getX(i);
      cluster.sumV += uvAttr.getY(i);
    }
    cluster.count += 1;
    vertToCluster[i] = cluster.newIdx;
  }

  const triIndices: number[] = [];
  const seenTriKeys = new Set<string>();
  const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(vCount / 3);

  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

    const c0 = vertToCluster[i0];
    const c1 = vertToCluster[i1];
    const c2 = vertToCluster[i2];
    if (c0 === c1 || c1 === c2 || c0 === c2) continue;

    // Deduplicate collapsed triangles with identical cluster tuple
    const minC = Math.min(c0, c1, c2);
    const maxC = Math.max(c0, c1, c2);
    const midC = c0 + c1 + c2 - minC - maxC;
    const triKey = `${minC}_${midC}_${maxC}`;
    if (seenTriKeys.has(triKey)) continue;
    seenTriKeys.add(triKey);

    triIndices.push(c0, c1, c2);
  }

  const outGeo = new THREE.BufferGeometry();
  const outPositions = new Float32Array(clusters.length * 3);
  const outUvs = uvAttr ? new Float32Array(clusters.length * 2) : null;

  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[i];
    const inv = 1 / Math.max(1, c.count);
    outPositions[i * 3] = c.sumX * inv;
    outPositions[i * 3 + 1] = c.sumY * inv;
    outPositions[i * 3 + 2] = c.sumZ * inv;
    if (outUvs) {
      outUvs[i * 2] = c.sumU * inv;
      outUvs[i * 2 + 1] = c.sumV * inv;
    }
  }

  outGeo.setAttribute('position', new THREE.BufferAttribute(outPositions, 3));
  if (outUvs) {
    outGeo.setAttribute('uv', new THREE.BufferAttribute(outUvs, 2));
  }
  outGeo.setIndex(triIndices);
  outGeo.computeVertexNormals();
  outGeo.computeBoundingBox();
  outGeo.computeBoundingSphere();

  const outStats = countGeometryStats(outGeo);
  const reductionPct =
    srcStats.triangles > 0
      ? Number(
          (
            ((srcStats.triangles - outStats.triangles) / srcStats.triangles) *
            100
          ).toFixed(1),
        )
      : 0;

  return {
    geometry: outGeo,
    originalTriangles: srcStats.triangles,
    simplifiedTriangles: outStats.triangles,
    originalVertices: srcStats.vertices,
    simplifiedVertices: outStats.vertices,
    reductionPct: Math.max(0, reductionPct),
  };
}

/**
 * Generates a full LOD0..LODN chain of real simplified BufferGeometries with exact triangle/vertex stats.
 */
export function generateAutoLodChain(
  sourceGeo: THREE.BufferGeometry,
  levels: LODLevel[] = [
    { maxDistance: 12, screenHeightRatio: 0.65, triangleRatio: 1.0 },
    { maxDistance: 28, screenHeightRatio: 0.32, triangleRatio: 0.5 },
    { maxDistance: 64, screenHeightRatio: 0.12, triangleRatio: 0.22 },
  ],
): {
  chain: AutoLodChainEntry[];
  sourceTriangleCount: number;
  levelsMeta: LODLevel[];
} {
  const srcStats = countGeometryStats(sourceGeo);
  const chain: AutoLodChainEntry[] = [];
  const levelsMeta: LODLevel[] = [];

  for (let i = 0; i < levels.length; i++) {
    const lvl = levels[i];
    const simplified = simplifyGeometry(sourceGeo, lvl.triangleRatio);
    chain.push({
      levelIndex: i,
      maxDistance: lvl.maxDistance,
      screenHeightRatio: lvl.screenHeightRatio,
      triangleRatio: lvl.triangleRatio,
      triangleCount: simplified.simplifiedTriangles,
      vertexCount: simplified.simplifiedVertices,
      geometry: simplified.geometry,
    });
    levelsMeta.push({
      maxDistance: lvl.maxDistance,
      screenHeightRatio: lvl.screenHeightRatio,
      triangleRatio: lvl.triangleRatio,
      triangleCount: simplified.simplifiedTriangles,
      vertexCount: simplified.simplifiedVertices,
    });
  }

  return {
    chain,
    sourceTriangleCount: srcStats.triangles,
    levelsMeta,
  };
}

/**
 * Generates an Auto-LOD LODGroupComponent (and disposes intermediate simplified geometries).
 */
export function buildAutoLodGroupComponent(
  sourceGeo: THREE.BufferGeometry,
  ratios: number[] = [1.0, 0.5, 0.22],
  maxDistances: number[] = [18, 42, 95],
): LODGroupComponent {
  const levelsInput: LODLevel[] = ratios.map((ratio, idx) => ({
    maxDistance: maxDistances[idx] ?? 18 * Math.pow(2.2, idx),
    screenHeightRatio: Number(Math.max(0.05, 0.65 - idx * 0.25).toFixed(2)),
    triangleRatio: ratio,
  }));
  const res = generateAutoLodChain(sourceGeo, levelsInput);
  for (const entry of res.chain) {
    entry.geometry.dispose();
  }
  return {
    enabled: true,
    fadeMode: 'CrossFade',
    autoGenerated: true,
    sourceTriangleCount: res.sourceTriangleCount,
    levels: res.levelsMeta,
  };
}
