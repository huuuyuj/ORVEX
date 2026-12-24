import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface AssetThumbnail3DOptions {
  assetPath: string;
  extension: string;
  size?: number;
  materialParams?: {
    albedo?: [number, number, number];
    metallic?: number;
    roughness?: number;
  };
}

const thumbnailCache = new Map<string, string>();

/**
 * #25 Real Offscreen 3D WebGL Thumbnail Renderer for .glb/.gltf/.orvexmat/.orvexprefab assets.
 * Falls back cleanly to null in headless Node/no-WebGL environments so existing SVG generators take over.
 */
export async function render3DAssetThumbnail(
  opts: AssetThumbnail3DOptions,
): Promise<string | null> {
  const key = `${opts.assetPath}:${opts.size ?? 128}:${JSON.stringify(opts.materialParams ?? {})}`;
  const cached = thumbnailCache.get(key);
  if (cached) return cached;
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;

  const size = Math.max(64, Math.min(256, opts.size ?? 128));
  let renderer: THREE.WebGLRenderer | null = null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    renderer.setSize(size, size, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x11141c);
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 50);
    camera.position.set(1.9, 1.45, 2.2);
    camera.lookAt(0, 0, 0);

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.85);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 2.1);
    dir.position.set(3, 5, 4);
    scene.add(dir);

    const ext = opts.extension.toLowerCase();
    let rootObj: THREE.Object3D | null = null;
    const disposables: Array<{ dispose: () => void }> = [];

    if (ext === '.glb' || ext === '.gltf') {
      const clean = opts.assetPath.replace(/^Assets\//i, '');
      const url = `/project-assets/${clean.split('/').map(encodeURIComponent).join('/')}`;
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(url);
      rootObj = gltf.scene;
    } else if (ext === '.orvexmat') {
      const geo = new THREE.SphereGeometry(0.75, 28, 20);
      const col = opts.materialParams?.albedo ?? [0.22, 0.58, 0.96];
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(col[0], col[1], col[2]),
        metalness: opts.materialParams?.metallic ?? 0.55,
        roughness: opts.materialParams?.roughness ?? 0.28,
      });
      disposables.push(geo, mat);
      rootObj = new THREE.Mesh(geo, mat);
    } else {
      const geo = new THREE.BoxGeometry(1.05, 1.05, 1.05);
      const mat = new THREE.MeshStandardMaterial({
        color: ext === '.orvexprefab' ? 0x38bdf8 : 0xf08a5d,
        metalness: 0.25,
        roughness: 0.42,
      });
      disposables.push(geo, mat);
      rootObj = new THREE.Mesh(geo, mat);
    }

    if (rootObj) {
      const box = new THREE.Box3().setFromObject(rootObj);
      const center = box.getCenter(new THREE.Vector3());
      const boxSize = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(0.01, boxSize.x, boxSize.y, boxSize.z);
      const scaleFactor = 1.45 / maxDim;
      rootObj.position.sub(center);
      const pivot = new THREE.Group();
      pivot.add(rootObj);
      pivot.scale.setScalar(scaleFactor);
      pivot.rotation.y = 0.55;
      scene.add(pivot);
    }

    renderer.render(scene, camera);
    const dataUrl = canvas.toDataURL('image/png');
    for (const d of disposables) d.dispose();
    thumbnailCache.set(key, dataUrl);
    return dataUrl;
  } catch {
    return null;
  } finally {
    renderer?.dispose();
  }
}

export function clear3DThumbnailCache(): void {
  thumbnailCache.clear();
}
