import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultScene, createEntityInScene } from '../../scene/sceneOps';
import {
  clampUiElement,
  computeContainerChildRects,
  computeUiAnchorPinPoint,
  createUiAnimationPreset,
  evaluateUiAnimationClip,
  snapUiRectToGuides,
} from '../../scene/uiLayout';
import { CSharpRuntime } from '../../scripting/csharpRuntime';
import { PhysicsWorld } from '../../physics/physicsWorld';
import { evaluateAnimationLayers, isBoneInAvatarMask, solveTwoBoneIK } from '../../animation/animation';
import { solveFabrikIk } from '../../systems/packs/engineSystems80';
import { compileShaderGraph, createDefaultShaderGraph } from '../../graphics/shaderGraph';
import { AssetDatabase, generatePbrMaterialFromAssetSet } from '../../assets/assetPipeline';
import { buildKtx2Container, parseKtx2Mip0 } from '../../assets/assetOptimizer';
import { packOrvexBundle, unpackOrvexBundle } from '../../assets/assetBundles';
import { computeRenderingStatsSummary } from '../../editor/profilerTelemetry';
import {
  clearDirtyRecoverySession,
  hasDirtyRecoverySession,
  markDirtyRecoverySession,
} from '../../editor/sceneRecovery';
import { AssetEntry, EntityData } from '../../core/types';
import * as THREE from 'three';
import { createUnifiedWebGpuOrWebGl2Renderer } from '../../../renderer/backends/webgpuAdapter';

test('UI 2D / HUD layout alignment, childForceExpand, animations, snapping, and C# UI API', () => {
  const container = clampUiElement({
    enabled: true,
    kind: 'FlexContainer',
    anchor: 'TopLeft',
    offset: [0, 0],
    size: [400, 120],
    text: 'HUD_Stack',
    fontSize: 14,
    layoutPadding: [10, 10, 10, 10],
    layoutGap: 8,
    layoutDirection: 'Row',
    layoutAlignment: 'Center',
    childForceExpand: true,
    color: [1, 1, 1, 1],
    bgColor: [0.1, 0.1, 0.1, 0.8],
    opacity: 1,
    progress: 0,
    interactive: false,
  });

  const makeBtn = (id: string, text: string): EntityData => ({
    id,
    name: text,
    tag: 'UI',
    active: true,
    parentId: null,
    transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    uiElement: clampUiElement({
      enabled: true,
      kind: 'Button',
      anchor: 'TopLeft',
      offset: [0, 0],
      size: [80, 40],
      text,
      fontSize: 14,
      color: [1, 1, 1, 1],
      bgColor: [0.2, 0.4, 0.9, 1],
      opacity: 1,
      progress: 0,
      interactive: true,
    }),
  });

  const rects = computeContainerChildRects(
    container,
    { left: 0, top: 0, width: 400, height: 120, scale: 1 },
    [makeBtn('a', 'BtnA'), makeBtn('b', 'BtnB')],
  );
  assert.equal(rects.size, 2);
  const ra = rects.get('a')!;
  const rb = rects.get('b')!;
  // Expanded equally to fill (400 - 20 - 8) / 2 = 186px each
  assert.ok(Math.abs(ra.width - 186) < 0.01);
  assert.ok(Math.abs(rb.width - 186) < 0.01);
  // Force-expanded vertically inside 120 - 20 = 100px inner height
  assert.ok(Math.abs(ra.height - 100) < 0.01);

  // Anchor pin & guide snapping
  const pin = computeUiAnchorPinPoint('BottomRight', 1920, 1080);
  assert.deepEqual(pin, [1920, 1080]);
  const snapped = snapUiRectToGuides(
    { left: 957, top: 98, width: 120, height: 40 },
    [{ left: 100, top: 100, width: 80, height: 40 }],
    1920,
    1080,
    6,
  );
  assert.equal(snapped.top, 100);
  assert.equal(snapped.guideY, 100);

  // UI Animation Clip evaluation
  const clip = createUiAnimationPreset('SlideUpIn', 'anim-slide');
  const startPose = evaluateUiAnimationClip(clip, 0);
  const endPose = evaluateUiAnimationClip(clip, 0.5);
  assert.equal(startPose.opacity, 0);
  assert.equal(endPose.opacity, 1);

  // C# UI API integration
  let doc = createDefaultScene();
  const canvasRes = createEntityInScene(doc, { name: 'HUDCanvas', preset: 'Empty' });
  doc = canvasRes.scene;
  const sliderRes = createEntityInScene(doc, { name: 'VolumeSlider', preset: 'Empty' });
  doc = sliderRes.scene;
  const ctrlRes = createEntityInScene(doc, { name: 'HudCtrl', preset: 'Empty' });
  doc = ctrlRes.scene;

  const sliderEl = clampUiElement({
    enabled: true,
    kind: 'Slider',
    anchor: 'Center',
    offset: [0, 0],
    size: [200, 28],
    text: 'Volume',
    fontSize: 14,
    progress: 0.25,
    sliderValue: 0.25,
    sliderMin: 0,
    sliderMax: 1,
    color: [1, 1, 1, 1],
    bgColor: [0.2, 0.6, 0.9, 1],
    opacity: 1,
    interactive: true,
    animations: [createUiAnimationPreset('PulseScale', 'pulse')],
  });
  doc = {
    ...doc,
    entities: doc.entities.map((e) => {
      if (e.id === canvasRes.createdId) {
        return {
          ...e,
          uiCanvas: {
            enabled: true,
            renderMode: 'ScreenSpaceOverlay',
            referenceResolution: [1920, 1080],
            worldScale: 0.01,
            sortOrder: 0,
          },
        };
      }
      if (e.id === sliderRes.createdId) return { ...e, uiElement: sliderEl };
      if (e.id === ctrlRes.createdId) {
        return {
          ...e,
          script: {
            enabled: true,
            className: 'HudCtrlScript',
            scriptAssetPath: 'Assets/Scripts/HudCtrlScript.cs',
            speed: 1,
            amplitude: 0,
            phaseOffset: 0,
          },
        };
      }
      return e;
    }),
  };

  const rt = new CSharpRuntime();
  const comp = rt.compileScriptSource(
    'HudCtrlScript.cs',
    `
using Orvex.Engine;
public class HudCtrlScript : OrvexBehaviour {
  public void OnVolumeChanged(float v) {
    UI.SetSliderValue("VolumeSlider", v);
    UI.SetOpacity("VolumeSlider", 0.75f);
    UI.PlayAnimation("VolumeSlider", "PulseScale");
  }
}
`,
  );
  assert.equal(comp.success, true);

  const physics = new PhysicsWorld();
  const emptyInput = { w: false, a: false, s: false, d: false, space: false, shift: false };
  const invoked = rt.invokeUiCallback(doc, 'OnVolumeChanged', emptyInput, physics, 0.2, 0.85);
  assert.equal(invoked, 1);
  const updatedSlider = doc.entities.find((e) => e.id === sliderRes.createdId)!;
  assert.ok(Math.abs((updatedSlider.uiElement?.sliderValue ?? 0) - 0.85) < 1e-4);
  assert.ok(Math.abs((updatedSlider.uiElement?.opacity ?? 0) - 0.75) < 1e-4);
  assert.equal(updatedSlider.uiElement?.activeAnimationName, 'PulseScale');
  assert.equal(updatedSlider.uiElement?.activeAnimationPlaying, true);
});

test('Animation IK TwoBone, FABRIK, AvatarMask, and Layered Animation', () => {
  const twoBone = solveTwoBoneIK([0, 2, 0], [0, 1, 0], [0, 0, 0], [0, 1.1, 0.9], [0, 0, 1]);
  assert.ok(Math.hypot(twoBone.endPos[0], twoBone.endPos[1] - 1.1, twoBone.endPos[2] - 0.9) < 0.15);
  assert.ok(Number.isFinite(twoBone.elbowAngleDeg));

  const fabrik = solveFabrikIk(
    [
      [0, 0, 0],
      [0, 1, 0],
      [0, 2, 0],
      [0, 3, 0],
    ],
    [1.2, 1.8, 0.4],
    12,
    0.02,
  );
  assert.equal(fabrik.converged, true);
  assert.ok(fabrik.endDistance < 0.05);

  const skel = [
    { name: 'Root', parentIndex: -1 },
    { name: 'Spine', parentIndex: 0 },
    { name: 'RightArm', parentIndex: 1 },
    { name: 'LeftLeg', parentIndex: 0 },
  ];
  assert.equal(isBoneInAvatarMask('RightArm', ['Spine'], skel), true);
  assert.equal(isBoneInAvatarMask('LeftLeg', ['Spine'], skel), false);

  const blended = evaluateAnimationLayers(
    {
      Spine: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      LeftLeg: { position: [0, 0, 0], rotation: [10, 0, 0], scale: [1, 1, 1] },
    },
    [
      {
        id: 'upper',
        name: 'UpperAim',
        clipName: 'Aim',
        weight: 0.5,
        speed: 1,
        blendMode: 'Additive',
        avatarMaskBones: ['Spine'],
        enabled: true,
      },
    ],
    {
      upper: {
        Spine: { position: [0, 0, 0], rotation: [0, 40, 0], scale: [1, 1, 1] },
        LeftLeg: { position: [0, 0, 0], rotation: [90, 0, 0], scale: [1, 1, 1] },
      },
    },
    skel,
  );
  assert.equal(blended.Spine.rotation[1], 20);
  // LeftLeg masked out -> untouched
  assert.equal(blended.LeftLeg.rotation[0], 10);
});

test('Shader Graph 2.0 compiles Triplanar, POM, Subsurface, VertexDisplacement, and SubGraph', () => {
  const graph = createDefaultShaderGraph('PbrAdvancedTest');
  const subGraph = createDefaultShaderGraph('RimSubGraph');
  graph.subGraphs = { rim_sub: subGraph };

  const outNode = graph.nodes.find((n) => n.kind === 'SurfaceOutput')!;
  graph.nodes.push(
    {
      id: 'tri1',
      kind: 'TriplanarMapping',
      title: 'Triplanar',
      x: 100,
      y: 100,
      params: { scale: 1.5, color: [0.8, 0.53, 0.27] },
    },
    {
      id: 'pom1',
      kind: 'ParallaxOcclusion',
      title: 'POM',
      x: 100,
      y: 200,
      params: { pomDepth: 0.05, value: 0.5 },
    },
    {
      id: 'tex1',
      kind: 'Texture2D',
      title: 'BrickTex',
      x: 240,
      y: 200,
      params: { scale: 4, color: [0.9, 0.85, 0.8] },
    },
    {
      id: 'sss1',
      kind: 'Subsurface',
      title: 'SSS',
      x: 100,
      y: 300,
      params: { sssTint: [1.0, 0.4, 0.27], sssTranslucency: 0.7 },
    },
    {
      id: 'disp1',
      kind: 'VertexDisplacement',
      title: 'VDisp',
      x: 100,
      y: 400,
      params: { displacementAmp: 0.08, speed: 1.0 },
    },
    {
      id: 'sub1',
      kind: 'SubGraph',
      title: 'RimSub',
      x: 100,
      y: 500,
      params: { subGraphId: 'rim_sub', blend: 0.5 },
    },
  );
  graph.edges = [
    { id: 'e1', fromNodeId: 'tri1', fromPort: 'rgb', toNodeId: outNode.id, toPort: 'albedo' },
    { id: 'e2', fromNodeId: 'pom1', fromPort: 'uv', toNodeId: 'tex1', toPort: 'uv' },
    { id: 'e2b', fromNodeId: 'tex1', fromPort: 'alpha', toNodeId: outNode.id, toPort: 'alphaClip' },
    { id: 'e3', fromNodeId: 'sss1', fromPort: 'rgb', toNodeId: outNode.id, toPort: 'subsurface' },
    { id: 'e4', fromNodeId: 'disp1', fromPort: 'offset', toNodeId: outNode.id, toPort: 'vertexOffset' },
    { id: 'e5', fromNodeId: 'sub1', fromPort: 'rgb', toNodeId: outNode.id, toPort: 'emissive' },
  ];

  const compiled = compileShaderGraph(graph);
  assert.equal(compiled.valid, true);
  assert.ok(compiled.glslFragment.includes('vWorldPosW'));
  assert.ok(compiled.glslFragment.includes('POM_STEPS'));
  assert.ok(compiled.glslFragment.includes('orvexSubGraphRgb_rim_sub'));
  assert.ok(compiled.vertexDisplacementGlsl.includes('orvexVertexOffset'));
  assert.equal(compiled.usesVertexDisplacement, true);
});

test('Asset Pipeline 2.0 auto-material pairing, GUID relink, KTX2 roundtrip, and bundle pack/unpack', () => {
  const assets: AssetEntry[] = [
    {
      uuid: 'guid-albedo',
      name: 'Stone_albedo.png',
      path: 'Assets/Textures/Stone_albedo.png',
      assetPath: 'Assets/Textures/Stone_albedo.png',
      url: '/project-assets/Textures/Stone_albedo.png',
      size: 100,
      sizeBytes: 100,
      ext: '.png',
      extension: '.png',
      category: 'Texture',
    },
    {
      uuid: 'guid-nrm',
      name: 'Stone_normal.png',
      path: 'Assets/Textures/Stone_normal.png',
      assetPath: 'Assets/Textures/Stone_normal.png',
      url: '/project-assets/Textures/Stone_normal.png',
      size: 100,
      sizeBytes: 100,
      ext: '.png',
      extension: '.png',
      category: 'Texture',
    },
    {
      uuid: 'guid-rgh',
      name: 'Stone_roughness.png',
      path: 'Assets/Textures/Stone_roughness.png',
      assetPath: 'Assets/Textures/Stone_roughness.png',
      url: '/project-assets/Textures/Stone_roughness.png',
      size: 100,
      sizeBytes: 100,
      ext: '.png',
      extension: '.png',
      category: 'Texture',
    },
  ];

  const gen = generatePbrMaterialFromAssetSet('Assets/Textures/Stone_albedo.png', assets);
  assert.equal(gen.materialAssetPath, 'Assets/Materials/Stone.orvexmat');
  assert.equal(gen.material.albedoTexturePath, 'Assets/Textures/Stone_albedo.png');
  assert.equal(gen.material.normalMapPath, 'Assets/Textures/Stone_normal.png');
  assert.equal(gen.material.roughnessMapPath, 'Assets/Textures/Stone_roughness.png');

  // GUID Relink when asset moves path
  const db = new AssetDatabase([
    { ...assets[0], path: 'Assets/Textures/Env/Stone_albedo.png', assetPath: 'Assets/Textures/Env/Stone_albedo.png' },
  ]);
  const created = createEntityInScene(createDefaultScene(), { name: 'StoneBox', preset: 'Cube' });
  const scene = created.scene;
  const boxEnt = scene.entities.find((e) => e.id === created.createdId)!;
  boxEnt.meshRenderer!.albedoTexturePath = 'Assets/Old/Stone_albedo.png';
  boxEnt.meshRenderer!.albedoTextureGuid = 'guid-albedo';
  const relinked = db.relinkSceneReferences(scene);
  assert.equal(relinked.relinkedCount, 1);
  const relinkedBox = relinked.scene.entities.find((e) => e.id === created.createdId)!;
  assert.equal(relinkedBox.meshRenderer!.albedoTexturePath, 'Assets/Textures/Env/Stone_albedo.png');

  // KTX2 roundtrip
  const ktx = buildKtx2Container(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), 64, 64, 3);
  const parsedKtx = parseKtx2Mip0(ktx.buffer);
  assert.ok(parsedKtx);
  assert.equal(parsedKtx.width, 64);
  assert.equal(parsedKtx.mipLevels, 3);
  assert.deepEqual(Array.from(parsedKtx.mip0), [1, 2, 3, 4, 5, 6, 7, 8]);

  // OrvexBundle pack/unpack
  const packed = packOrvexBundle('test.orvexbundle', [
    {
      address: 'Textures/Stone_albedo',
      assetPath: 'Assets/Textures/Stone_albedo.png',
      uuid: 'guid-albedo',
      category: 'Texture',
      labels: ['texture'],
      dependencies: [],
      bytes: new Uint8Array([9, 8, 7, 6]),
    },
  ]);
  const unpacked = unpackOrvexBundle(packed.buffer);
  assert.ok(unpacked);
  assert.equal(unpacked.manifest.entries.length, 1);
  assert.deepEqual(Array.from(unpacked.files.get('Textures/Stone_albedo')!), [9, 8, 7, 6]);
});

test('Profiler rendering stats percentiles and Crash Recovery dirty-session tracking', () => {
  const stats = computeRenderingStatsSummary([
    { fps: 120, frameMs: 8.3 },
    { fps: 60, frameMs: 16.6 },
    { fps: 30, frameMs: 33.3 },
    { fps: 90, frameMs: 11.1 },
  ]);
  assert.equal(stats.sampleCount, 4);
  assert.ok(stats.p95Ms >= stats.p50Ms);
  assert.ok(stats.onePercentLowFps <= stats.avgFps);

  const mem = new Map<string, string>();
  const adapter = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  assert.equal(hasDirtyRecoverySession('proj', 'Main.orvexscene', adapter), false);
  markDirtyRecoverySession('proj', 'Main.orvexscene', adapter);
  assert.equal(hasDirtyRecoverySession('proj', 'Main.orvexscene', adapter), true);
  clearDirtyRecoverySession('proj', 'Main.orvexscene', adapter);
  assert.equal(hasDirtyRecoverySession('proj', 'Main.orvexscene', adapter), false);
});

test('Renderer auto-falls back to CPU Software Renderer when WebGPU & WebGL2 are unavailable', async () => {
  const unified = await createUnifiedWebGpuOrWebGl2Renderer({
    preferredBackend: 'Auto',
    width: 640,
    height: 360,
    pixelRatio: 1,
  });
  assert.equal(unified.backend, 'CPU');
  assert.ok(unified.cpuRenderer);
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
  const cam = new THREE.PerspectiveCamera(60, 640 / 360, 0.1, 100);
  cam.position.set(0, 1, 4);
  cam.lookAt(0, 0, 0);
  unified.cpuRenderer.render(scene, cam, 'Lit');
  unified.cpuRenderer.dispose();
});
