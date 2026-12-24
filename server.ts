import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI } from '@google/genai';
import JSZip from 'jszip';
import { DedicatedNetcodeHub } from './src/engine/network/netcodeServer';
import type { PlayerInputCommand, RpcKind, SyncVarPrimitive } from './src/engine/network/netcode';
import {
  buildKtx2Container,
  generateGlbLodBuffers,
  optimizeGlbBuffer,
} from './src/engine/assets/assetOptimizer';
import { inspectAssetBytes, packOrvexBundle } from './src/engine/assets/assetBundles';
import {
  buildAssetDependencyGraph,
  generatePbrMaterialFromAssetSet,
  refactorAssetReferencesInDocument,
} from './src/engine/assets/assetPipeline';
import {
  buildBinaryDeltaPatch,
  matchPlayersByEloAndPing,
} from './src/engine/systems/nextWave/nextWavePipeline';
import {
  analyzeExportAssetTreeShake,
  generateOrvexBrandIconPng,
} from './src/engine/systems/packs/pipelineUpgrade';
import { registerUpgradeRoutes } from './src/server/routes/upgradeRoutes';
import { registerWave1Routes } from './src/server/routes/wave1Routes';
import { registerHorizonRoutes } from './src/server/routes/horizonRoutes';
import {
  createAsyncMutex,
  ensureSafeChildPath,
  readJsonFileSafe,
  resolveSafeChildPath,
  sanitizeRelativeSubPath,
  sanitizeSingleSegment,
  writeFileAtomic,
} from './src/server/utils/safePaths';
import { ORVEX_ECS_SCHEMA_VERSION } from './src/engine/core/generatedSchema';
import { CURRENT_SCENE_SCHEMA_VERSION } from './src/engine/scene/sceneSerialization';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ORVEX_ROOT = path.resolve(__dirname, 'ORVEX');
const SANDBOX_ROOT = path.join(ORVEX_ROOT, 'SandboxProject');
const HUB_REGISTRY_PATH = path.join(ORVEX_ROOT, 'recent_projects.json');

type ProjectRenderMode = '3DCore' | '3DHDR';
type ProjectTemplate =
  | '3DCore'
  | '3DHDR'
  | 'Empty3D'
  | 'RealisticLighting'
  | 'CSharpStarter'
  | 'ActionHUDStarter';

function resolveProjectRenderMode(raw?: string | null): ProjectRenderMode {
  if (raw === '3DCore' || raw === 'Empty3D') return '3DCore';
  if (
    raw === '3DHDR' ||
    raw === 'RealisticLighting' ||
    raw === 'CSharpStarter' ||
    raw === 'ActionHUDStarter'
  ) {
    return '3DHDR';
  }
  return '3DHDR';
}

interface ProjectHubEntry {
  id: string;
  name: string;
  projectPath: string;
  orvexprojFile: string;
  template: ProjectTemplate;
  renderMode?: ProjectRenderMode;
  targetFramework: string;
  engineVersion: string;
  pinned: boolean;
  lastOpenedAt: string;
  createdAt: string;
}

interface HubRegistryFile {
  defaultProjectsDir: string;
  projects: ProjectHubEntry[];
}

let activeProjectRoot = SANDBOX_ROOT;
const withProjectLock = createAsyncMutex();

function resolveInsideWorkspace(candidatePath: string): string | null {
  const resolved = path.resolve(candidatePath);
  if (!resolved.startsWith(ORVEX_ROOT + path.sep) && resolved !== ORVEX_ROOT) {
    return null;
  }
  return resolved;
}

function collectFiles(dir: string, rootDir: string, out: Array<{ path: string; size: number }> = []) {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => {
    if (a.isDirectory() && !b.isDirectory()) return -1;
    if (!a.isDirectory() && b.isDirectory()) return 1;
    return a.name.localeCompare(b.name);
  });

  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'build' || entry.name === 'bin' || entry.name === 'obj') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, rootDir, out);
    } else {
      const stat = fs.statSync(full);
      out.push({
        path: path.relative(rootDir, full).replace(/\\/g, '/'),
        size: stat.size,
      });
    }
  }
  return out;
}

function classifyAssetCategory(relPath: string): string {
  const ext = path.extname(relPath).toLowerCase();
  if (['.gltf', '.glb', '.fbx', '.obj', '.dae', '.stl', '.ply'].includes(ext)) return 'Model3D';
  if (ext === '.blend') return 'BlenderSource';
  if (['.hdr', '.exr'].includes(ext)) return 'HDRI';
  if (['.png', '.jpg', '.jpeg', '.webp', '.tga', '.bmp', '.dds', '.ktx2'].includes(ext)) return 'Texture';
  if (['.wav', '.mp3', '.ogg', '.flac'].includes(ext)) return 'Audio';
  if (['.mp4', '.webm', '.mov'].includes(ext)) return 'Video';
  if (ext === '.cs') return 'Script';
  if (ext === '.orvexmat') return 'Material';
  if (ext === '.orvexshader') return 'Shader';
  if (ext === '.orvexprefab') return 'Prefab';
  if (ext === '.orvexscene') return 'Scene';
  return 'Asset';
}

function defaultSubfolderForFilename(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (['.gltf', '.glb', '.fbx', '.obj', '.dae', '.stl', '.ply', '.blend'].includes(ext)) return 'Models';
  if (['.png', '.jpg', '.jpeg', '.webp', '.tga', '.bmp', '.dds', '.ktx2', '.hdr', '.exr'].includes(ext)) return 'Textures';
  if (['.wav', '.mp3', '.ogg', '.flac'].includes(ext)) return 'Audio';
  if (['.mp4', '.webm', '.mov'].includes(ext)) return 'Video';
  if (ext === '.cs') return 'Scripts';
  if (ext === '.orvexmat') return 'Materials';
  if (ext === '.orvexshader') return 'Shaders';
  if (ext === '.orvexprefab') return 'Prefabs';
  return 'Misc';
}

interface ServerAssetMeta {
  uuid: string;
  category: string;
  importedAt: string;
  filterMode?: 'Point' | 'Bilinear' | 'Trilinear';
  srgb?: boolean;
  compression?: 'None' | 'DXT' | 'ASTC' | 'KTX2_Basis';
  generateMipmaps?: boolean;
  maxTextureSize?: number;
  generateColliders?: boolean;
  scaleFactor?: number;
  optimizeMesh?: boolean;
  generateLods?: boolean;
  lod1Ratio?: number;
  lod2Ratio?: number;
  addressableAddress?: string;
  addressableLabels?: string[];
  bundleName?: string;
  formatInfo?: Record<string, string | number>;
}

const suppressedWatchPaths = new Map<string, number>();
function suppressWatchPath(absPath: string, ttlMs = 800): void {
  suppressedWatchPaths.set(path.resolve(absPath), Date.now() + ttlMs);
}
function isWatchPathSuppressed(absPath: string): boolean {
  const key = path.resolve(absPath);
  const exp = suppressedWatchPaths.get(key);
  if (!exp) return false;
  if (Date.now() > exp) {
    suppressedWatchPaths.delete(key);
    return false;
  }
  return true;
}

function readInspectAssetFormatInfo(assetFullPath: string): Record<string, string | number> | undefined {
  try {
    if (!fs.existsSync(assetFullPath) || fs.statSync(assetFullPath).isDirectory()) return undefined;
    const ext = path.extname(assetFullPath).toLowerCase();
    if (!['.wav', '.png', '.hdr', '.obj', '.fbx', '.glb', '.gltf'].includes(ext)) return undefined;
    const raw = fs.readFileSync(assetFullPath);
    const inspected = inspectAssetBytes(assetFullPath, new Uint8Array(raw));
    return Object.keys(inspected.summary).length > 0 ? inspected.summary : undefined;
  } catch {
    return undefined;
  }
}

function ensureAssetMeta(assetFullPath: string, patch?: Partial<ServerAssetMeta>): ServerAssetMeta {
  const metaPath = `${assetFullPath}.meta`;
  const category = classifyAssetCategory(assetFullPath);
  const isModel = category === 'Model3D';
  const isNormal = /normal|_nrm|_n\./i.test(assetFullPath);
  const isAudio = category === 'Audio';
  const relFromAssets = assetFullPath.includes(`${path.sep}Assets${path.sep}`)
    ? assetFullPath.split(`${path.sep}Assets${path.sep}`).pop()!.replace(/\\/g, '/')
    : path.basename(assetFullPath);

  let current: Partial<ServerAssetMeta> = {};
  if (fs.existsSync(metaPath)) {
    try {
      current = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Partial<ServerAssetMeta>;
    } catch {
      current = {};
    }
  }

  const next: ServerAssetMeta = {
    uuid: current.uuid || crypto.randomUUID(),
    category: patch?.category || current.category || category,
    importedAt: current.importedAt || new Date().toISOString(),
    filterMode: patch?.filterMode ?? current.filterMode ?? 'Bilinear',
    srgb: patch?.srgb ?? current.srgb ?? (!isNormal && !isModel && !isAudio),
    compression: patch?.compression ?? current.compression ?? (isModel || isAudio ? 'None' : 'KTX2_Basis'),
    generateMipmaps: patch?.generateMipmaps ?? current.generateMipmaps ?? (!isModel && !isAudio),
    maxTextureSize: patch?.maxTextureSize ?? current.maxTextureSize ?? 2048,
    generateColliders: patch?.generateColliders ?? current.generateColliders ?? isModel,
    scaleFactor: patch?.scaleFactor ?? current.scaleFactor ?? 1.0,
    optimizeMesh: patch?.optimizeMesh ?? current.optimizeMesh ?? isModel,
    generateLods: patch?.generateLods ?? current.generateLods ?? isModel,
    lod1Ratio: patch?.lod1Ratio ?? current.lod1Ratio ?? 0.5,
    lod2Ratio: patch?.lod2Ratio ?? current.lod2Ratio ?? 0.25,
    addressableAddress:
      patch?.addressableAddress ??
      current.addressableAddress ??
      relFromAssets.replace(/\.[^.]+$/, ''),
    addressableLabels:
      patch?.addressableLabels ??
      current.addressableLabels ?? [category.toLowerCase()],
    bundleName: patch?.bundleName ?? current.bundleName ?? 'core-assets.orvexbundle',
    formatInfo: patch?.formatInfo ?? current.formatInfo ?? readInspectAssetFormatInfo(assetFullPath),
  };

  if (!fs.existsSync(metaPath) || patch || !current.formatInfo) {
    suppressWatchPath(metaPath);
    fs.writeFileSync(metaPath, JSON.stringify(next, null, 2));
  }
  return next;
}

function findOrvexprojInDir(dir: string): string | null {
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir);
  const found = files.find((f) => f.endsWith('.orvexproj'));
  return found ?? null;
}

function writeDotNet10ProjectFiles(projectDir: string, projectName: string) {
  const safeClassProject = projectName.replace(/[^a-zA-Z0-9_]/g, '_') || 'OrvexGameplay';
  const csprojPath = path.join(projectDir, `${safeClassProject}.csproj`);
  const slnPath = path.join(projectDir, `${safeClassProject}.sln`);

  if (!fs.existsSync(csprojPath)) {
    const csproj = `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
    <AllowUnsafeBlocks>true</AllowUnsafeBlocks>
    <AssemblyName>${safeClassProject}</AssemblyName>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="Assets/Scripts/**/*.cs" />
  </ItemGroup>
</Project>
`;
    fs.writeFileSync(csprojPath, csproj, 'utf8');
  }

  if (!fs.existsSync(slnPath)) {
    const projGuid = crypto.randomUUID().toUpperCase();
    const sln = `Microsoft Visual Studio Solution File, Format Version 12.00
# Visual Studio Version 17
VisualStudioVersion = 17.12.35506.116
MinimumVisualStudioVersion = 10.0.40219.1
Project("{FAE04EC0-301F-11D3-BF4B-00C04F79EFBC}") = "${safeClassProject}", "${safeClassProject}.csproj", "{${projGuid}}"
EndProject
Global
\tGlobalSection(SolutionConfigurationPlatforms) = preSolution
\t\tDebug|Any CPU = Debug|Any CPU
\t\tRelease|Any CPU = Release|Any CPU
\tEndGlobalSection
EndGlobal
`;
    fs.writeFileSync(slnPath, sln, 'utf8');
  }
}

function createCleanTemplateScene(template: ProjectTemplate) {
  const renderMode = resolveProjectRenderMode(template);
  const isCore = renderMode === '3DCore';
  const baseEntities: any[] = [
    {
      id: '0000000000000101',
      name: 'Main Camera',
      tag: 'MainCamera',
      active: true,
      parentId: null,
      transform: {
        position: [0, 3.8, 9.5],
        rotation: [-18, 0, 0],
        scale: [1, 1, 1],
      },
      camera: {
        enabled: true,
        primary: true,
        fov: 55,
        nearClip: 0.1,
        farClip: 500,
        clearColor: [0.06, 0.08, 0.11, 1],
        followTargetId: null,
        followOffset: [0, 3.2, 7.6],
        followDamping: 6.5,
        lookAtTarget: true,
      },
    },
    {
      id: '0000000000000102',
      name: 'Directional Light',
      tag: 'Light',
      active: true,
      parentId: null,
      transform: {
        position: [4, 10, 4],
        rotation: [-48, 35, 0],
        scale: [1, 1, 1],
      },
      directionalLight: {
        enabled: true,
        color: [1, 0.97, 0.93],
        intensity: isCore ? 1.7 : 2.15,
        castShadows: true,
        useKelvin: true,
        kelvin: 5600,
        shadowSoftness: isCore ? 0.22 : 0.16,
        shadowBias: isCore ? 0.00024 : 0.00018,
      },
    },
  ];

  return {
    version: CURRENT_SCENE_SCHEMA_VERSION,
    sceneName: 'MainScene',
    environment: {
      renderMode,
      qualityPreset: isCore ? 'Medium' : 'High',
      mode: 'DynamicDayNight',
      autoAdvanceTime: false,
      timeOfDayHours: 10.25,
      dayLengthSeconds: 120.0,
      timeScale: 1.0,
      sunAzimuthDeg: 38.0,
      skyboxRotationDeg: 0.0,
      skyboxIntensity: 1.0,
      environmentHdriPath: '',
      useCustomAmbientColors: false,
      ambientSkyColor: [0.18, 0.42, 0.82],
      ambientEquatorColor: [0.58, 0.74, 0.9],
      ambientGroundColor: [0.16, 0.17, 0.19],
      fogEnabled: true,
      fogDensity: isCore ? 0.008 : 0.006,
      fogHeightFalloff: 0.1,
      volumetricFogStrength: isCore ? 0.0 : 0.18,
      ambientIntensity: isCore ? 0.86 : 0.92,
      sunIntensityMultiplier: isCore ? 1.0 : 1.18,
      exposure: isCore ? 0.95 : 1.02,
      cloudCoverage: 0.3,
      cloudDensity: 0.62,
      cloudSpeed: 1.0,
      cloudAltitude: 1200.0,
      cloudTint: [1.0, 0.99, 0.97],
      weather: 'Clear',
      weatherIntensity: 0.0,
      windDirection: [1.0, 0.0, 0.35],
      windSpeed: 2.8,
      shadows: {
        enabled: true,
        preset: isCore ? 'Medium' : 'High',
        cascadeCount: isCore ? 2 : 4,
        resolution: isCore ? 1024 : 2048,
        maxDistance: isCore ? 65.0 : 95.0,
        fadeDistance: isCore ? 54.0 : 82.0,
        cascadeSplitLambda: isCore ? 0.72 : 0.78,
        softnessPCSS: isCore ? 0.22 : 0.16,
        bias: isCore ? 0.00024 : 0.00018,
        normalBias: isCore ? 0.015 : 0.012,
        crispMode: true,
        contactShadows: true,
        contactShadowLength: isCore ? 0.3 : 0.34,
        frustumCulling: true,
        staticCacheEnabled: true,
        staticCacheIntervalFrames: isCore ? 12 : 6,
        dynamicResolutionScale: false,
      },
      postProcess: isCore
        ? {
            lightingMode: 'Standard',
            hdrEnabled: false,
            toneMappingMode: 'Neutral',
            autoExposure: false,
            sharpness: 0.14,
            renderScale: 1.0,
            antiAliasing: 'FXAA',
            bloomEnabled: false,
            bloomIntensity: 0.0,
            bloomThreshold: 1.6,
            bloomRadius: 0.35,
            bloomScatter: 0.35,
            ssaoEnabled: false,
            ssaoIntensity: 0.0,
            ssaoRadius: 0.5,
            ssaoHalfRes: true,
            ssrEnabled: false,
            ssrIntensity: 0.0,
            giStrength: 0.28,
            volumetricHalfRes: true,
            lightShaftsIntensity: 0.0,
            colorSaturation: 1.03,
            colorContrast: 1.04,
            colorGamma: 1.0,
            colorTemperature: 0.0,
            ssgiEnabled: false,
            ssgiIntensity: 0.0,
            voxelGiEnabled: false,
          }
        : {
            lightingMode: 'AdvancedHDR',
            hdrEnabled: true,
            toneMappingMode: 'AgX',
            autoExposure: true,
            sharpness: 0.24,
            renderScale: 1.0,
            antiAliasing: 'FXAA',
            bloomEnabled: true,
            bloomIntensity: 0.07,
            bloomThreshold: 1.58,
            bloomRadius: 0.36,
            bloomScatter: 0.38,
            ssaoEnabled: true,
            ssaoIntensity: 0.52,
            ssaoRadius: 0.62,
            ssaoHalfRes: true,
            ssrEnabled: true,
            ssrIntensity: 0.22,
            giStrength: 0.44,
            volumetricHalfRes: true,
            lightShaftsIntensity: 0.08,
            colorSaturation: 1.06,
            colorContrast: 1.08,
            colorGamma: 1.0,
            colorTemperature: 0.02,
            ssgiEnabled: true,
            ssgiIntensity: 0.24,
            voxelGiEnabled: false,
          },
      water: {
        enabled: false,
        waterLevel: -0.35,
        waveAmplitude: 0.14,
        waveFrequency: 0.85,
        waveSpeed: 1.15,
        waterClarity: 0.72,
        foamStrength: 0.48,
        shallowColor: [0.08, 0.42, 0.48],
        deepColor: [0.02, 0.1, 0.2],
      },
    },
    entities: baseEntities,
  };
}

function scaffoldProjectDirectory(
  projectDir: string,
  name: string,
  template: ProjectTemplate,
  overwriteExisting = false,
) {
  const renderMode = resolveProjectRenderMode(template);
  const dirs = [
    projectDir,
    path.join(projectDir, 'Scenes'),
    path.join(projectDir, 'ProjectSettings'),
    path.join(projectDir, 'Assets'),
    path.join(projectDir, 'Assets', 'Models'),
    path.join(projectDir, 'Assets', 'Textures'),
    path.join(projectDir, 'Assets', 'Audio'),
    path.join(projectDir, 'Assets', 'Video'),
    path.join(projectDir, 'Assets', 'Materials'),
    path.join(projectDir, 'Assets', 'Prefabs'),
    path.join(projectDir, 'Assets', 'Scripts'),
  ];
  for (const d of dirs) {
    fs.mkdirSync(d, { recursive: true });
  }

  const safeFile = `${name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'OrvexProject'}.orvexproj`;
  const orvexprojPath = path.join(projectDir, safeFile);
  if (overwriteExisting || !fs.existsSync(orvexprojPath)) {
    fs.writeFileSync(
      orvexprojPath,
      JSON.stringify(
        {
          name,
          engineVersion: '0.4.0',
          targetFramework: 'net10.0',
          template,
          renderMode,
          assetDirectory: 'Assets',
          scenesDirectory: 'Scenes',
          startScene: 'Scenes/MainScene.orvexscene',
        },
        null,
        2,
      ),
      'utf8',
    );
  }

  writeDotNet10ProjectFiles(projectDir, name);

  const mainScenePath = path.join(projectDir, 'Scenes', 'MainScene.orvexscene');
  if (overwriteExisting || !fs.existsSync(mainScenePath)) {
    fs.writeFileSync(mainScenePath, JSON.stringify(createCleanTemplateScene(template), null, 2), 'utf8');
  }

  if (template === 'CSharpStarter') {
    const starterScriptPath = path.join(projectDir, 'Assets', 'Scripts', 'GameplayController.cs');
    if (!fs.existsSync(starterScriptPath)) {
      fs.writeFileSync(
        starterScriptPath,
        `using ORVEX;

public class GameplayController : OrvexBehaviour
{
    [SerializeField]
    public float MoveSpeed = 6.0f;

    [SerializeField]
    public float TurnSpeed = 90.0f;

    public override void OnAwake()
    {
        Debug.Log("GameplayController (.NET 10.0) awake.");
    }

    public override void OnStart()
    {
        Debug.Log("GameplayController started.");
    }

    public override void OnUpdate(float dt)
    {
        if (Input.GetKey("W")) Transform.Translate(0.0f, 0.0f, -MoveSpeed * dt);
        if (Input.GetKey("S")) Transform.Translate(0.0f, 0.0f, MoveSpeed * dt);
        if (Input.GetKey("A")) Transform.Rotate(0.0f, TurnSpeed * dt, 0.0f);
        if (Input.GetKey("D")) Transform.Rotate(0.0f, -TurnSpeed * dt, 0.0f);
    }
}
`,
        'utf8',
      );
    }
  }

  if (template === 'ActionHUDStarter') {
    const actionScriptPath = path.join(projectDir, 'Assets', 'Scripts', 'ActionStarterController.cs');
    if (!fs.existsSync(actionScriptPath)) {
      fs.writeFileSync(
        actionScriptPath,
        `using ORVEX;

public class ActionStarterController : OrvexBehaviour
{
    [SerializeField]
    public float MoveSpeed = 6.0f;

    [SerializeField]
    public float Score = 0.0f;

    public override void OnStart()
    {
        Debug.Log("ActionStarterController ready.");
        UI.SetText("ScoreText", "SCORE: 0");
        UI.SetProgress("HealthBar", 1.0f);
    }

    public void OnActionPulse()
    {
        Score += 10.0f;
        UI.SetText("ScoreText", "SCORE: " + Score);
        Audio.PlayOneShot(0.7f, 1.15f);
        Debug.Log("Pulse triggered! Score = " + Score);
    }

    public override void OnUpdate(float dt)
    {
        if (Input.GetKey("W")) Transform.Translate(0.0f, 0.0f, -MoveSpeed * dt);
        if (Input.GetKey("S")) Transform.Translate(0.0f, 0.0f, MoveSpeed * dt);
        if (Input.GetKey("A")) Transform.Translate(-MoveSpeed * dt, 0.0f, 0.0f);
        if (Input.GetKey("D")) Transform.Translate(MoveSpeed * dt, 0.0f, 0.0f);
    }
}
`,
        'utf8',
      );
    }
  }

  return safeFile;
}

function loadHubRegistry(): HubRegistryFile {
  const defaultProjectsDir = path.join(ORVEX_ROOT, 'Projects');
  fs.mkdirSync(ORVEX_ROOT, { recursive: true });
  let reg: HubRegistryFile = { defaultProjectsDir, projects: [] };
  if (fs.existsSync(HUB_REGISTRY_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(HUB_REGISTRY_PATH, 'utf8'));
      if (parsed && Array.isArray(parsed.projects)) {
        reg = {
          defaultProjectsDir:
            typeof parsed.defaultProjectsDir === 'string' && parsed.defaultProjectsDir.trim()
              ? parsed.defaultProjectsDir
              : defaultProjectsDir,
          projects: parsed.projects,
        };
      }
    } catch {
      // reset below
    }
  }

  // Ensure SandboxProject is seeded if registry is empty
  if (reg.projects.length === 0) {
    const now = new Date().toISOString();
    if (!fs.existsSync(SANDBOX_ROOT)) {
      scaffoldProjectDirectory(SANDBOX_ROOT, 'Sandbox', '3DCore');
    } else {
      writeDotNet10ProjectFiles(SANDBOX_ROOT, 'Sandbox');
    }
    const orvexproj = findOrvexprojInDir(SANDBOX_ROOT) ?? 'Sandbox.orvexproj';
    reg.projects.push({
      id: 'sandbox-default',
      name: 'Sandbox',
      projectPath: SANDBOX_ROOT,
      orvexprojFile: orvexproj,
      template: '3DCore',
      renderMode: '3DCore',
      targetFramework: 'net10.0',
      engineVersion: '0.4.0',
      pinned: true,
      lastOpenedAt: now,
      createdAt: now,
    });
    fs.writeFileSync(HUB_REGISTRY_PATH, JSON.stringify(reg, null, 2));
  }
  return reg;
}

function saveHubRegistry(reg: HubRegistryFile) {
  fs.mkdirSync(ORVEX_ROOT, { recursive: true });
  fs.writeFileSync(HUB_REGISTRY_PATH, JSON.stringify(reg, null, 2));
}

function resolveRequestProjectRoot(req?: express.Request): string {
  const headerRoot = typeof req?.headers?.['x-orvex-project-root'] === 'string'
    ? req.headers['x-orvex-project-root'].trim()
    : '';
  const queryRoot = typeof req?.query?.projectRoot === 'string'
    ? req.query.projectRoot.trim()
    : '';
  const candidate = headerRoot || queryRoot;
  if (candidate) {
    const safe = resolveInsideWorkspace(candidate);
    if (safe && fs.existsSync(safe)) {
      return safe;
    }
  }
  return activeProjectRoot;
}

function getActiveDirs(req?: express.Request) {
  const projectRoot = resolveRequestProjectRoot(req);
  const scenesDir = path.join(projectRoot, 'Scenes');
  const assetsDir = path.join(projectRoot, 'Assets');
  const scriptsDir = path.join(assetsDir, 'Scripts');
  const projFileName = findOrvexprojInDir(projectRoot) ?? 'Project.orvexproj';
  const projFile = path.join(projectRoot, projFileName);
  return { projectRoot, scenesDir, assetsDir, scriptsDir, projFile };
}

async function startServer() {
  loadHubRegistry();

  const app = express();
  const jsonDefault = express.json({ limit: '2mb' });
  const jsonMedium = express.json({ limit: '16mb' });
  const jsonUpload = express.json({ limit: '64mb' });
  const MEDIUM_JSON_PATHS = new Set([
    '/api/scene',
    '/api/prefab',
    '/api/export',
    '/api/export/wasm',
    '/api/export/patch',
    '/api/cloud/vault',
    '/api/cloud/save',
    '/api/netcode/replays',
    '/api/assets/bundle/build',
    '/api/horizon/ai/blockout-from-sketch',
  ]);
  app.use((req, res, next) => {
    const reqPath = req.path;
    if (reqPath === '/api/assets/upload') {
      jsonUpload(req, res, next);
      return;
    }
    if (MEDIUM_JSON_PATHS.has(reqPath)) {
      jsonMedium(req, res, next);
      return;
    }
    jsonDefault(req, res, next);
  });
  let broadcastLiveSyncRef: ((payload: Record<string, unknown>, projectRoot?: string) => void) | null = null;
  const projectWatchers = new Map<string, fs.FSWatcher[]>();
  const watchDebounceTimers = new Map<string, NodeJS.Timeout>();

  const closeProjectWatchers = (targetRoot: string) => {
    const key = path.resolve(targetRoot);
    const existing = projectWatchers.get(key);
    if (!existing) return;
    for (const w of existing) {
      try {
        w.close();
      } catch {
        // ignore close errors
      }
    }
    projectWatchers.delete(key);
  };

  const rearmProjectWatchers = (targetRoot = activeProjectRoot) => {
    const key = path.resolve(targetRoot);
    if (projectWatchers.has(key)) return;
    const watchers: fs.FSWatcher[] = [];

    const watchAssetsDir = path.join(key, 'Assets');
    const watchScenesDir = path.join(key, 'Scenes');
    fs.mkdirSync(watchAssetsDir, { recursive: true });
    fs.mkdirSync(watchScenesDir, { recursive: true });

    const attachWatcher = (dir: string, isAssetsRoot: boolean) => {
      try {
        const watcher = fs.watch(dir, { recursive: true }, (_eventType, rawFilename) => {
          if (!rawFilename) return;
          const relRaw = String(rawFilename).replace(/\\/g, '/');
          if (
            relRaw.endsWith('.meta') ||
            relRaw.endsWith('.tmp') ||
            relRaw.includes('.opt.tmp.') ||
            /\.(lod1|lod2)\.glb$/i.test(relRaw) ||
            relRaw.endsWith('.ktx2') ||
            relRaw.startsWith('.')
          ) {
            return;
          }
          const absPath = path.join(dir, relRaw);
          if (isWatchPathSuppressed(absPath)) return;

          const existingTimer = watchDebounceTimers.get(absPath);
          if (existingTimer) clearTimeout(existingTimer);
          watchDebounceTimers.set(
            absPath,
            setTimeout(() => {
              watchDebounceTimers.delete(absPath);
              const exists = fs.existsSync(absPath);
              if (exists && fs.statSync(absPath).isDirectory()) return;

              const eventKind: 'changed' | 'removed' = exists ? 'changed' : 'removed';
              const assetPath = isAssetsRoot ? `Assets/${relRaw}` : `Scenes/${relRaw}`;
              let uuid: string | undefined;
              let sizeBytes: number | undefined;
              const category = classifyAssetCategory(relRaw);
              if (exists && isAssetsRoot) {
                const stat = fs.statSync(absPath);
                sizeBytes = stat.size;
                const freshInfo = readInspectAssetFormatInfo(absPath);
                const meta = ensureAssetMeta(absPath, freshInfo ? { formatInfo: freshInfo } : undefined);
                uuid = meta.uuid;
              }
              if (exists && relRaw.endsWith('.cs')) {
                try {
                  const content = fs.readFileSync(absPath, 'utf8');
                  const classMatch = content.match(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)/);
                  broadcastLiveSyncRef?.(
                    {
                      type: 'script:hotReload',
                      clientId: 'server',
                      filename: path.basename(relRaw),
                      className: classMatch?.[1] || path.basename(relRaw, '.cs'),
                      content,
                      timestamp: Date.now(),
                    },
                    key,
                  );
                } catch {
                  // ignore partial script write
                }
              }
              broadcastLiveSyncRef?.(
                {
                  type: exists ? 'asset:changed' : 'asset:removed',
                  clientId: 'server',
                  assetChange: {
                    assetPath,
                    relPath: relRaw,
                    eventKind,
                    category,
                    timestamp: Date.now(),
                    sizeBytes,
                    uuid,
                  },
                  timestamp: Date.now(),
                },
                key,
              );
            }, 130),
          );
        });
        watcher.on('error', () => {
          closeProjectWatchers(key);
        });
        watchers.push(watcher);
      } catch {
        // Fallback silently on platforms without recursive fs.watch support
      }
    };

    attachWatcher(watchAssetsDir, true);
    attachWatcher(watchScenesDir, false);
    if (watchers.length > 0) {
      projectWatchers.set(key, watchers);
    }
  };

  rearmProjectWatchers(activeProjectRoot);

  app.get('/api/health', (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    res.json({
      ok: true,
      engine: 'ORVEX',
      cppStandard: 'C++20',
      dotnetTarget: 'net10.0',
      version: CURRENT_SCENE_SCHEMA_VERSION,
      sceneSchemaVersion: CURRENT_SCENE_SCHEMA_VERSION,
      ecsSchemaVersion: ORVEX_ECS_SCHEMA_VERSION,
      activeProjectRoot: projectRoot,
    });
  });

  // Dynamic static mount for the currently active project's Assets directory
  app.use('/project-assets', (req, res) => {
    const { assetsDir } = getActiveDirs(req);
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(req.path);
    } catch {
      res.status(400).json({ error: 'Malformed asset URL encoding' });
      return;
    }
    const rel = decodedPath.replace(/^\/+/, '');
    const full = resolveSafeChildPath(assetsDir, rel, { rejectHidden: true });
    if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.status(404).end();
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(full);
  });

  app.get('/project-bundles/:bundleName', (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    const safeName = path.basename(req.params.bundleName || '');
    const bundlePath = ensureSafeChildPath(path.join(projectRoot, 'Bundles'), safeName);
    if (!bundlePath || !fs.existsSync(bundlePath)) {
      res.status(404).json({ error: 'Bundle not found' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(bundlePath);
  });

  // ===========================================================================
  // Project Hub / Launcher Endpoints
  // ===========================================================================
  app.get('/api/hub/projects', (_req, res) => {
    const reg = loadHubRegistry();
    const enriched = reg.projects.map((p) => {
      const orvexprojPath = path.join(p.projectPath, p.orvexprojFile);
      const existsOnDisk = fs.existsSync(p.projectPath) && fs.existsSync(orvexprojPath);
      let sceneCount = 0;
      let scriptCount = 0;
      let assetCount = 0;
      let hasDotNet10 = false;
      let issueSummary: string | null = null;

      if (existsOnDisk) {
        const scenesDir = path.join(p.projectPath, 'Scenes');
        const assetsDir = path.join(p.projectPath, 'Assets');
        const scriptsDir = path.join(assetsDir, 'Scripts');
        sceneCount = fs.existsSync(scenesDir)
          ? fs.readdirSync(scenesDir).filter((f) => f.endsWith('.orvexscene')).length
          : 0;
        scriptCount = fs.existsSync(scriptsDir)
          ? collectFiles(scriptsDir, scriptsDir).filter((f) => f.path.endsWith('.cs')).length
          : 0;
        assetCount = fs.existsSync(assetsDir)
          ? collectFiles(assetsDir, assetsDir).filter((f) => !f.path.endsWith('.meta')).length
          : 0;
        hasDotNet10 = fs.readdirSync(p.projectPath).some((f) => f.endsWith('.csproj'));
        if (sceneCount === 0) issueSummary = 'No .orvexscene files found in Scenes/';
      } else {
        issueSummary = 'Project directory or .orvexproj missing on disk';
      }

      const renderMode = resolveProjectRenderMode(p.renderMode ?? p.template);
      return {
        ...p,
        renderMode,
        existsOnDisk,
        isActive: path.resolve(p.projectPath) === path.resolve(activeProjectRoot),
        sceneCount,
        scriptCount,
        assetCount,
        hasDotNet10,
        issueSummary,
      };
    });
    res.json({
      defaultProjectsDir: reg.defaultProjectsDir,
      activeProjectRoot,
      projects: enriched,
    });
  });

  app.post('/api/hub/projects', async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const template: ProjectTemplate =
      req.body?.template === '3DCore' ||
      req.body?.template === '3DHDR' ||
      req.body?.template === 'Empty3D' ||
      req.body?.template === 'RealisticLighting' ||
      req.body?.template === 'CSharpStarter' ||
      req.body?.template === 'ActionHUDStarter'
        ? req.body.template
        : req.body?.renderMode === '3DCore'
          ? '3DCore'
          : '3DHDR';
    const renderMode = resolveProjectRenderMode(
      typeof req.body?.renderMode === 'string' ? req.body.renderMode : template,
    );
    const customParent = typeof req.body?.parentDir === 'string' ? req.body.parentDir.trim() : '';

    if (!name) {
      res.status(400).json({ error: 'Project name is required' });
      return;
    }

    const reg = loadHubRegistry();
    const baseDir = customParent ? resolveInsideWorkspace(customParent) ?? reg.defaultProjectsDir : reg.defaultProjectsDir;
    const safeFolder = sanitizeSingleSegment(name, { allowDot: false, maxLength: 80 });
    const targetDir = safeFolder ? resolveSafeChildPath(baseDir, safeFolder, { rejectHidden: true }) : null;
    if (!safeFolder || !targetDir || !resolveInsideWorkspace(targetDir)) {
      res.status(400).json({ error: 'Invalid project name or target path outside ORVEX workspace' });
      return;
    }

    const entry = await withProjectLock(() => {
      const orvexprojFile = scaffoldProjectDirectory(targetDir, name, template, true);
      const now = new Date().toISOString();
      const id = `proj-${crypto.randomUUID().slice(0, 8)}`;

      const created: ProjectHubEntry = {
        id,
        name,
        projectPath: targetDir,
        orvexprojFile,
        template,
        renderMode,
        targetFramework: 'net10.0',
        engineVersion: '0.4.0',
        pinned: false,
        lastOpenedAt: now,
        createdAt: now,
      };

      const latestReg = loadHubRegistry();
      latestReg.projects = [created, ...latestReg.projects.filter((p) => path.resolve(p.projectPath) !== path.resolve(targetDir))];
      saveHubRegistry(latestReg);
      activeProjectRoot = targetDir;
      rearmProjectWatchers(activeProjectRoot);
      return created;
    });

    res.json({ ok: true, project: { ...entry, existsOnDisk: true, isActive: true } });
  });

  app.post('/api/hub/open', async (req, res) => {
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    const byName = typeof req.body?.name === 'string' ? req.body.name.trim().toLowerCase() : '';
    const rawPath = typeof req.body?.projectPath === 'string' ? req.body.projectPath.trim() : '';
    const reg = loadHubRegistry();

    let entry = reg.projects.find(
      (p) =>
        (id && p.id === id) ||
        (byName && p.name.toLowerCase() === byName),
    );
    if (!entry && rawPath) {
      const resolved = resolveInsideWorkspace(rawPath);
      if (!resolved || !fs.existsSync(resolved)) {
        res.status(404).json({ error: 'Project folder not found on disk' });
        return;
      }
      const orvexprojFile = findOrvexprojInDir(resolved);
      if (!orvexprojFile) {
        res.status(400).json({ error: 'Selected folder does not contain a .orvexproj file' });
        return;
      }
      let parsedName = path.basename(resolved);
      let parsedTemplate: ProjectTemplate = 'Empty3D';
      let parsedRenderMode: ProjectRenderMode | undefined;
      try {
        const cfg = JSON.parse(fs.readFileSync(path.join(resolved, orvexprojFile), 'utf8'));
        if (cfg?.name) parsedName = cfg.name;
        if (cfg?.template) parsedTemplate = cfg.template;
        if (cfg?.renderMode) parsedRenderMode = resolveProjectRenderMode(cfg.renderMode);
      } catch {
        // ignore
      }
      const now = new Date().toISOString();
      entry = {
        id: `proj-${crypto.randomUUID().slice(0, 8)}`,
        name: parsedName,
        projectPath: resolved,
        orvexprojFile,
        template: parsedTemplate,
        renderMode: parsedRenderMode ?? resolveProjectRenderMode(parsedTemplate),
        targetFramework: 'net10.0',
        engineVersion: '0.4.0',
        pinned: false,
        lastOpenedAt: now,
        createdAt: now,
      };
      reg.projects.unshift(entry);
    }

    if (!entry) {
      res.status(404).json({ error: 'Project entry not found' });
      return;
    }

    if (!fs.existsSync(entry.projectPath) || !fs.existsSync(path.join(entry.projectPath, entry.orvexprojFile))) {
      res.status(404).json({ error: 'Project folder missing on disk. Use Relocate to locate it.', missing: true });
      return;
    }

    await withProjectLock(() => {
      entry!.renderMode = resolveProjectRenderMode(entry!.renderMode ?? entry!.template);
      entry!.lastOpenedAt = new Date().toISOString();
      saveHubRegistry(reg);
      activeProjectRoot = entry!.projectPath;
      writeDotNet10ProjectFiles(activeProjectRoot, entry!.name);
      rearmProjectWatchers(activeProjectRoot);
    });

    res.json({ ok: true, project: { ...entry, existsOnDisk: true, isActive: true } });
  });

  app.patch('/api/hub/settings', (req, res) => {
    const defaultProjectsDir = typeof req.body?.defaultProjectsDir === 'string' ? req.body.defaultProjectsDir.trim() : '';
    const reg = loadHubRegistry();
    if (defaultProjectsDir) {
      const safe = resolveInsideWorkspace(defaultProjectsDir);
      if (!safe) {
        res.status(400).json({ error: 'Default projects folder must stay inside ORVEX workspace' });
        return;
      }
      fs.mkdirSync(safe, { recursive: true });
      reg.defaultProjectsDir = safe;
      saveHubRegistry(reg);
    }
    res.json({ ok: true, defaultProjectsDir: reg.defaultProjectsDir });
  });

  app.patch('/api/hub/projects/:id', (req, res) => {
    const reg = loadHubRegistry();
    const entry = reg.projects.find((p) => p.id === req.params.id);
    if (!entry) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    if (typeof req.body?.pinned === 'boolean') entry.pinned = req.body.pinned;
    if (typeof req.body?.name === 'string' && req.body.name.trim()) entry.name = req.body.name.trim();
    if (typeof req.body?.relocatePath === 'string' && req.body.relocatePath.trim()) {
      const safe = resolveInsideWorkspace(req.body.relocatePath.trim());
      if (!safe || !fs.existsSync(safe)) {
        res.status(400).json({ error: 'Relocated project folder not found' });
        return;
      }
      entry.projectPath = safe;
      entry.orvexprojFile = findOrvexprojInDir(safe) ?? entry.orvexprojFile;
    }
    saveHubRegistry(reg);
    res.json({ ok: true, project: entry });
  });

  app.delete('/api/hub/projects/:id', async (req, res) => {
    const reg = loadHubRegistry();
    const entry = reg.projects.find((p) => p.id === req.params.id);
    if (!entry) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const deleteFromDisk = req.query.deleteFromDisk === 'true';
    if (deleteFromDisk) {
      const resolved = path.resolve(entry.projectPath);
      const isCoreProtected =
        resolved === path.resolve(SANDBOX_ROOT) ||
        resolved === path.resolve(ORVEX_ROOT) ||
        resolved === path.resolve(ORVEX_ROOT, 'Engine') ||
        resolved === path.resolve(ORVEX_ROOT, 'Editor') ||
        resolved === path.resolve(ORVEX_ROOT, 'Runtime');
      if (isCoreProtected) {
        res.status(403).json({ error: 'Cannot delete protected engine/sandbox directory from disk' });
        return;
      }
      if (resolved.startsWith(ORVEX_ROOT + path.sep) && fs.existsSync(resolved)) {
        fs.rmSync(resolved, { recursive: true, force: true });
      }
    }
    await withProjectLock(() => {
      reg.projects = reg.projects.filter((p) => p.id !== req.params.id);
      saveHubRegistry(reg);
      closeProjectWatchers(entry.projectPath);
      if (path.resolve(activeProjectRoot) === path.resolve(entry.projectPath)) {
        activeProjectRoot = SANDBOX_ROOT;
        rearmProjectWatchers(activeProjectRoot);
      }
    });
    res.json({ ok: true });
  });

  app.post('/api/hub/projects/:id/backup', (req, res) => {
    const reg = loadHubRegistry();
    const entry = reg.projects.find((p) => p.id === req.params.id);
    if (!entry) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    if (!fs.existsSync(entry.projectPath)) {
      res.status(404).json({ error: 'Project folder missing on disk' });
      return;
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const safeName = sanitizeSingleSegment(entry.name, { allowDot: false, maxLength: 64 }) || 'Project';
    const backupRoot = path.join(ORVEX_ROOT, 'Backups');
    const dest = ensureSafeChildPath(backupRoot, `${safeName}_${stamp}`);
    if (!dest) {
      res.status(400).json({ error: 'Invalid backup destination' });
      return;
    }
    fs.mkdirSync(dest, { recursive: true });
    for (const sub of ['Scenes', 'Assets', 'ProjectSettings']) {
      const srcSub = path.join(entry.projectPath, sub);
      if (fs.existsSync(srcSub)) {
        fs.cpSync(srcSub, path.join(dest, sub), { recursive: true });
      }
    }
    const orvexprojSrc = path.join(entry.projectPath, entry.orvexprojFile);
    if (fs.existsSync(orvexprojSrc)) {
      fs.copyFileSync(orvexprojSrc, path.join(dest, entry.orvexprojFile));
    }
    res.json({
      ok: true,
      backupPath: path.relative(ORVEX_ROOT, dest).replace(/\\/g, '/'),
      createdAt: new Date().toISOString(),
    });
  });

  // ===========================================================================
  // C++ Engine Source Explorer Endpoints
  // ===========================================================================
  app.get('/api/cpp-files', (_req, res) => {
    const files = collectFiles(ORVEX_ROOT, ORVEX_ROOT);
    res.json({ files });
  });

  app.get('/api/cpp-file', (req, res) => {
    const rel = typeof req.query.path === 'string' ? req.query.path : '';
    const resolved = resolveSafeChildPath(ORVEX_ROOT, rel, { rejectHidden: true });
    if (!resolved || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    const content = fs.readFileSync(resolved, 'utf8');
    res.json({ path: rel, content });
  });

  // ===========================================================================
  // Active Project, Scene, Assets, Scripting, .NET 10 Build & Export Endpoints
  // ===========================================================================
  const sanitizeScriptRelPath = (raw: string): string | null => {
    const cleaned = sanitizeRelativeSubPath(raw, {
      stripPrefix: /^Assets\/Scripts\//i,
      maxSegmentLength: 100,
      maxSegments: 8,
    });
    if (!cleaned) return null;
    const segments = cleaned.split('/');
    const last = segments[segments.length - 1];
    segments[segments.length - 1] = last.endsWith('.cs') ? last : `${last}.cs`;
    return segments.join('/');
  };

  app.get('/api/scripts', (req, res) => {
    const { scriptsDir } = getActiveDirs(req);
    fs.mkdirSync(scriptsDir, { recursive: true });
    const entries = collectFiles(scriptsDir, scriptsDir)
      .filter((f) => f.path.endsWith('.cs'))
      .sort((a, b) => a.path.localeCompare(b.path));
    const scripts = entries.map((entry) => {
      const full = ensureSafeChildPath(scriptsDir, entry.path);
      const content = full && fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '';
      return {
        filename: entry.path,
        className: path.basename(entry.path).replace(/\.cs$/i, ''),
        assetPath: `Assets/Scripts/${entry.path}`,
        content,
      };
    });
    res.json({ scripts });
  });

  app.post('/api/script', (req, res) => {
    const { projectRoot, scriptsDir } = getActiveDirs(req);
    const rawName = typeof req.body?.filename === 'string' ? req.body.filename.trim() : '';
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const finalRel = sanitizeScriptRelPath(rawName);
    if (!finalRel || !content) {
      res.status(400).json({ error: 'Valid script filename and content required' });
      return;
    }
    const resolved = ensureSafeChildPath(scriptsDir, finalRel);
    if (!resolved) {
      res.status(400).json({ error: 'Invalid script filename' });
      return;
    }
    suppressWatchPath(resolved);
    writeFileAtomic(resolved, content);
    ensureAssetMeta(resolved);
    const className = path.basename(finalRel).replace(/\.cs$/i, '');
    broadcastLiveSyncRef?.(
      {
        type: 'script:hotReload',
        clientId: 'server',
        filename: finalRel,
        className,
        content,
        timestamp: Date.now(),
      },
      projectRoot,
    );
    res.json({
      ok: true,
      filename: finalRel,
      className,
      assetPath: `Assets/Scripts/${finalRel}`,
    });
  });

  app.post('/api/script/rename', (req, res) => {
    const { projectRoot, scriptsDir } = getActiveDirs(req);
    const oldRaw = typeof req.body?.oldFilename === 'string' ? req.body.oldFilename : '';
    const newRaw = typeof req.body?.newFilename === 'string' ? req.body.newFilename : '';
    const updateClassName = req.body?.updateClassName !== false;
    const oldRel = sanitizeScriptRelPath(oldRaw);
    const newRel = sanitizeScriptRelPath(newRaw);
    if (!oldRel || !newRel) {
      res.status(400).json({ error: 'Valid oldFilename and newFilename required' });
      return;
    }
    const oldPath = ensureSafeChildPath(scriptsDir, oldRel);
    const newPath = ensureSafeChildPath(scriptsDir, newRel);
    if (!oldPath || !newPath || !fs.existsSync(oldPath)) {
      res.status(404).json({ error: 'Source C# script not found' });
      return;
    }
    if (oldRel !== newRel && fs.existsSync(newPath)) {
      res.status(409).json({ error: `Target script '${newRel}' already exists` });
      return;
    }

    let content = fs.readFileSync(oldPath, 'utf8');
    const oldClass = path.basename(oldRel).replace(/\.cs$/i, '');
    const newClass = path.basename(newRel).replace(/\.cs$/i, '');
    if (updateClassName && oldClass !== newClass && /^[A-Za-z_][A-Za-z0-9_]*$/.test(newClass)) {
      const escapedOld = oldClass.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      content = content.replace(
        new RegExp(`(\\bclass\\s+)${escapedOld}(\\b)`, 'g'),
        `$1${newClass}$2`,
      );
    }

    suppressWatchPath(newPath);
    writeFileAtomic(newPath, content);
    if (oldPath !== newPath) {
      suppressWatchPath(oldPath);
      fs.unlinkSync(oldPath);
      const oldMeta = `${oldPath}.meta`;
      const newMeta = `${newPath}.meta`;
      if (fs.existsSync(oldMeta)) {
        try {
          suppressWatchPath(oldMeta);
          suppressWatchPath(newMeta);
          fs.renameSync(oldMeta, newMeta);
        } catch {
          fs.unlinkSync(oldMeta);
          ensureAssetMeta(newPath);
        }
      } else {
        ensureAssetMeta(newPath);
      }
    }

    broadcastLiveSyncRef?.(
      {
        type: 'script:hotReload',
        clientId: 'server',
        filename: newRel,
        className: newClass,
        content,
        timestamp: Date.now(),
      },
      projectRoot,
    );

    res.json({
      ok: true,
      oldFilename: oldRel,
      filename: newRel,
      className: newClass,
      assetPath: `Assets/Scripts/${newRel}`,
      content,
    });
  });

  app.delete('/api/script', (req, res) => {
    const { projectRoot, scriptsDir } = getActiveDirs(req);
    const rawName =
      typeof req.query?.filename === 'string'
        ? req.query.filename
        : typeof req.body?.filename === 'string'
        ? req.body.filename
        : '';
    const rel = sanitizeScriptRelPath(rawName);
    if (!rel) {
      res.status(400).json({ error: 'Valid script filename required' });
      return;
    }
    const resolved = ensureSafeChildPath(scriptsDir, rel);
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'C# script not found' });
      return;
    }
    suppressWatchPath(resolved);
    fs.unlinkSync(resolved);
    const metaPath = `${resolved}.meta`;
    if (fs.existsSync(metaPath)) {
      suppressWatchPath(metaPath);
      fs.unlinkSync(metaPath);
    }
    broadcastLiveSyncRef?.(
      {
        type: 'asset:removed',
        clientId: 'server',
        assetChange: {
          assetPath: `Assets/Scripts/${rel}`,
          relPath: `Scripts/${rel}`,
          eventKind: 'removed',
          category: 'Script',
          timestamp: Date.now(),
        },
      },
      projectRoot,
    );
    res.json({ ok: true, filename: rel, className: path.basename(rel).replace(/\.cs$/i, '') });
  });

  const parseRoslynDiagnostics = (outputText: string) => {
    const diagnostics: Array<{
      file: string;
      line: number;
      column: number;
      severity: 'error' | 'warning';
      code: string;
      message: string;
    }> = [];
    const rx = /^(.+?)\((\d+),(\d+)\):\s*(error|warning)\s+(CS\d+)\s*:\s*(.+)$/gim;
    let m: RegExpExecArray | null;
    while ((m = rx.exec(outputText)) !== null) {
      diagnostics.push({
        file: path.basename(m[1].trim()),
        line: Number(m[2]) || 1,
        column: Number(m[3]) || 1,
        severity: m[4].toLowerCase() === 'warning' ? 'warning' : 'error',
        code: m[5],
        message: m[6].replace(/\[.*\]\s*$/, '').trim(),
      });
    }
    return diagnostics;
  };

  app.post('/api/dotnet/build', async (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    const projFiles = fs.existsSync(projectRoot)
      ? fs.readdirSync(projectRoot).filter((f) => f.endsWith('.csproj'))
      : [];
    const csprojFile = projFiles[0] ? path.join(projectRoot, projFiles[0]) : null;
    try {
      const { stdout: verOut } = await execFileAsync('dotnet', ['--version'], { timeout: 5000 });
      const sdkVersion = verOut.trim();
      if (!csprojFile) {
        res.json({
          ok: false,
          sdkAvailable: true,
          sdkVersion,
          targetFramework: 'net10.0',
          fallbackMode: 'OrvexAstVM',
          diagnostics: [],
          message: 'No .csproj found in active project root.',
        });
        return;
      }
      const { stdout, stderr } = await execFileAsync('dotnet', ['build', csprojFile, '--nologo'], {
        cwd: projectRoot,
        timeout: 25000,
      });
      const combined = stdout + (stderr ? `\n${stderr}` : '');
      const diagnostics = parseRoslynDiagnostics(combined);
      res.json({
        ok: true,
        sdkAvailable: true,
        sdkVersion,
        targetFramework: 'net10.0',
        csproj: path.basename(csprojFile),
        diagnostics,
        output: combined,
      });
    } catch (err: unknown) {
      const e = err as { code?: string; stdout?: string; stderr?: string; message?: string };
      const notFound = e.code === 'ENOENT';
      const combined = `${e.stdout || ''}\n${e.stderr || ''}`.trim();
      const diagnostics = notFound ? [] : parseRoslynDiagnostics(combined);
      res.json({
        ok: false,
        sdkAvailable: !notFound,
        targetFramework: 'net10.0',
        fallbackMode: 'OrvexAstVM',
        diagnostics,
        message: notFound
          ? 'dotnet SDK (.NET 10.0+) binary not found in host PATH; C# scripts execute via ORVEX C# AST VM.'
          : combined || e.message || 'dotnet build failed',
      });
    }
  });

  app.post('/api/dotnet/diagnostics', async (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    const filename = typeof req.body?.filename === 'string' ? req.body.filename.trim() : '';
    const sourceText = typeof req.body?.content === 'string' ? req.body.content : '';
    const projFiles = fs.existsSync(projectRoot)
      ? fs.readdirSync(projectRoot).filter((f) => f.endsWith('.csproj'))
      : [];
    const csprojFile = projFiles[0] ? path.join(projectRoot, projFiles[0]) : null;
    try {
      const { stdout: verOut } = await execFileAsync('dotnet', ['--version'], { timeout: 4000 });
      const sdkVersion = verOut.trim();
      if (!csprojFile) {
        res.json({ ok: true, sdkAvailable: true, sdkVersion, diagnostics: [] });
        return;
      }
      const { stdout, stderr } = await execFileAsync(
        'dotnet',
        ['build', csprojFile, '--no-restore', '--nologo', '-v:q'],
        { cwd: projectRoot, timeout: 15000 },
      );
      const diagnostics = parseRoslynDiagnostics(`${stdout}\n${stderr || ''}`);
      res.json({ ok: true, sdkAvailable: true, sdkVersion, diagnostics });
    } catch (err: unknown) {
      const e = err as { code?: string; stdout?: string; stderr?: string };
      const notFound = e.code === 'ENOENT';
      if (notFound) {
        // Lightweight server-side static check fallback when dotnet SDK is absent
        const diagnostics: Array<{
          file: string;
          line: number;
          column: number;
          severity: 'error' | 'warning';
          code: string;
          message: string;
        }> = [];
        if (sourceText) {
          const lines = sourceText.split('\n');
          let braceDepth = 0;
          lines.forEach((ln: string, idx: number) => {
            for (const ch of ln) {
              if (ch === '{') braceDepth += 1;
              if (ch === '}') braceDepth -= 1;
            }
            if (braceDepth < 0) {
              diagnostics.push({
                file: filename || 'Script.cs',
                line: idx + 1,
                column: 1,
                severity: 'error',
                code: 'CS1513',
                message: 'Unexpected closing brace }',
              });
              braceDepth = 0;
            }
          });
          if (braceDepth > 0) {
            diagnostics.push({
              file: filename || 'Script.cs',
              line: lines.length,
              column: 1,
              severity: 'error',
              code: 'CS1513',
              message: '} expected',
            });
          }
        }
        res.json({ ok: true, sdkAvailable: false, fallbackMode: 'OrvexAstVM', diagnostics });
        return;
      }
      const diagnostics = parseRoslynDiagnostics(`${e.stdout || ''}\n${e.stderr || ''}`);
      res.json({ ok: false, sdkAvailable: true, diagnostics });
    }
  });

  app.get('/api/assets/list', (req, res) => {
    const { assetsDir } = getActiveDirs(req);
    fs.mkdirSync(assetsDir, { recursive: true });
    const raw = collectFiles(assetsDir, assetsDir).filter((f) => !f.path.endsWith('.meta'));
    const assets = raw.map((f) => {
      const full = path.join(assetsDir, f.path);
      const meta = ensureAssetMeta(full);
      const ext = path.extname(f.path).toLowerCase();
      const lod1Exists = ext === '.glb' && fs.existsSync(full.replace(/\.glb$/i, '.lod1.glb'));
      const lod2Exists = ext === '.glb' && fs.existsSync(full.replace(/\.glb$/i, '.lod2.glb'));
      return {
        uuid: meta.uuid,
        name: path.basename(f.path),
        path: `Assets/${f.path}`,
        assetPath: `Assets/${f.path}`,
        url: `/project-assets/${f.path.split('/').map(encodeURIComponent).join('/')}`,
        size: f.size,
        sizeBytes: f.size,
        ext,
        extension: ext,
        category: meta.category || classifyAssetCategory(f.path),
        addressableAddress: meta.addressableAddress,
        addressableLabels: meta.addressableLabels,
        bundleName: meta.bundleName,
        compression: meta.compression,
        lodCount: 1 + (lod1Exists ? 1 : 0) + (lod2Exists ? 1 : 0),
        formatInfo: meta.formatInfo,
      };
    });
    res.json({ assets });
  });

  app.get('/api/assets/meta', (req, res) => {
    const { assetsDir } = getActiveDirs(req);
    const rawPath = typeof req.query.path === 'string' ? req.query.path : '';
    const rel = rawPath.replace(/^Assets\//i, '').replace(/^\/+/, '');
    const full = ensureSafeChildPath(assetsDir, rel);
    if (!full || !fs.existsSync(full)) {
      res.status(404).json({ error: 'Asset not found' });
      return;
    }
    const meta = ensureAssetMeta(full);
    res.json({ ok: true, assetPath: `Assets/${rel}`, meta });
  });

  app.post('/api/assets/meta', async (req, res) => {
    const { projectRoot, assetsDir } = getActiveDirs(req);
    const rawPath = typeof req.body?.assetPath === 'string' ? req.body.assetPath : '';
    const rel = rawPath.replace(/^Assets\//i, '').replace(/^\/+/, '');
    const full = ensureSafeChildPath(assetsDir, rel);
    if (!full || !fs.existsSync(full)) {
      res.status(404).json({ error: 'Asset not found' });
      return;
    }
    const patch = (req.body?.meta && typeof req.body.meta === 'object' ? req.body.meta : {}) as Partial<ServerAssetMeta>;
    const updatedMeta = ensureAssetMeta(full, patch);

    let reprocessed = false;
    const ext = path.extname(full).toLowerCase();
    if (req.body?.reprocess) {
      if (ext === '.glb' && updatedMeta.optimizeMesh !== false) {
        const rawBuf = new Uint8Array(fs.readFileSync(full));
        const opt = optimizeGlbBuffer(rawBuf);
        if (opt.compressionMode !== 'passthrough') {
          suppressWatchPath(full);
          fs.writeFileSync(full, Buffer.from(opt.buffer));
          reprocessed = true;
        }
        if (updatedMeta.generateLods !== false) {
          const lods = generateGlbLodBuffers(new Uint8Array(fs.readFileSync(full)));
          for (const lod of lods) {
            const lodAbs = full.replace(/\.glb$/i, lod.suffix);
            suppressWatchPath(lodAbs);
            fs.writeFileSync(lodAbs, Buffer.from(lod.buffer));
          }
        }
      } else if (['.png', '.jpg', '.jpeg', '.webp', '.tga'].includes(ext) && updatedMeta.compression && updatedMeta.compression !== 'None') {
        const ktxAbs = full.replace(/\.(png|jpg|jpeg|webp|tga)$/i, '.ktx2');
        const rawBuf = new Uint8Array(fs.readFileSync(full));
        const ktx = buildKtx2Container(rawBuf, Number(updatedMeta.formatInfo?.width || 256), Number(updatedMeta.formatInfo?.height || 256));
        suppressWatchPath(ktxAbs);
        fs.writeFileSync(ktxAbs, Buffer.from(ktx.buffer));
        reprocessed = true;
      }
    }

    broadcastLiveSyncRef?.(
      {
        type: 'asset:changed',
        clientId: 'server',
        assetChange: {
          assetPath: `Assets/${rel}`,
          relPath: rel,
          eventKind: 'changed',
          category: updatedMeta.category,
          timestamp: Date.now(),
          uuid: updatedMeta.uuid,
        },
      },
      projectRoot,
    );

    res.json({
      ok: true,
      assetPath: `Assets/${rel}`,
      meta: updatedMeta,
      reprocessed,
      message: reprocessed ? 'Saved .meta and reprocessed asset' : 'Saved .meta settings',
    });
  });

  app.get('/api/assets/dependencies', (req, res) => {
    const { assetsDir, scenesDir, scriptsDir } = getActiveDirs(req);
    fs.mkdirSync(assetsDir, { recursive: true });
    const rawAssets = collectFiles(assetsDir, assetsDir).filter((f) => !f.path.endsWith('.meta'));
    const assets = rawAssets.map((f) => {
      const full = path.join(assetsDir, f.path);
      const meta = ensureAssetMeta(full);
      const ext = path.extname(f.path).toLowerCase();
      return {
        uuid: meta.uuid,
        name: path.basename(f.path),
        path: `Assets/${f.path}`,
        assetPath: `Assets/${f.path}`,
        url: `/project-assets/${f.path.split('/').map(encodeURIComponent).join('/')}`,
        size: f.size,
        sizeBytes: f.size,
        ext,
        extension: ext,
        category: meta.category || classifyAssetCategory(f.path),
        formatInfo: meta.formatInfo,
      };
    });

    const scripts = fs.existsSync(scriptsDir)
      ? collectFiles(scriptsDir, scriptsDir)
          .filter((f) => f.path.endsWith('.cs'))
          .map((entry) => ({
            filename: entry.path,
            className: path.basename(entry.path).replace(/\.cs$/i, ''),
            assetPath: `Assets/Scripts/${entry.path}`,
            content: fs.readFileSync(path.join(scriptsDir, entry.path), 'utf8'),
          }))
      : [];

    const combinedScene: any = { version: 2, sceneName: 'AllScenes', entities: [] };
    if (fs.existsSync(scenesDir)) {
      for (const sf of fs.readdirSync(scenesDir).filter((f) => f.endsWith('.orvexscene'))) {
        try {
          const parsed = JSON.parse(fs.readFileSync(path.join(scenesDir, sf), 'utf8'));
          if (Array.isArray(parsed.entities)) {
            combinedScene.entities.push(...parsed.entities);
          }
          if (!combinedScene.environment && parsed.environment) {
            combinedScene.environment = parsed.environment;
          }
        } catch {
          // ignore
        }
      }
    }

    const graph = buildAssetDependencyGraph(combinedScene, assets, scripts);
    res.json({ ok: true, graph });
  });

  app.get('/api/assets/bundles', (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    const catalogPath = path.join(projectRoot, 'Bundles', 'AddressablesCatalog.json');
    if (!fs.existsSync(catalogPath)) {
      res.json({
        ok: true,
        catalog: { version: 1, generatedAt: '', bundles: {}, addressMap: {} },
      });
      return;
    }
    try {
      const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
      res.json({ ok: true, catalog });
    } catch {
      res.json({
        ok: true,
        catalog: { version: 1, generatedAt: '', bundles: {}, addressMap: {} },
      });
    }
  });

  app.post('/api/assets/bundle/build', (req, res) => {
    const { projectRoot, assetsDir } = getActiveDirs(req);
    const bundlesDir = path.join(projectRoot, 'Bundles');
    fs.mkdirSync(bundlesDir, { recursive: true });
    fs.mkdirSync(assetsDir, { recursive: true });

    const rawBundle =
      typeof req.body?.bundleName === 'string' && req.body.bundleName.trim()
        ? req.body.bundleName.trim()
        : 'core-assets.orvexbundle';
    const requestedBundleName = sanitizeSingleSegment(rawBundle, { maxLength: 96 });
    if (!requestedBundleName) {
      res.status(400).json({ error: 'Invalid bundle name' });
      return;
    }
    const finalBundleName = requestedBundleName.endsWith('.orvexbundle')
      ? requestedBundleName
      : `${requestedBundleName}.orvexbundle`;

    const rawAssets = collectFiles(assetsDir, assetsDir).filter(
      (f) => !f.path.endsWith('.meta') && !/\.(lod1|lod2)\.glb$/i.test(f.path) && !f.path.endsWith('.ktx2'),
    );

    const bundleItems: Array<{
      address: string;
      assetPath: string;
      uuid: string;
      category: string;
      labels: string[];
      dependencies: string[];
      bytes: Uint8Array;
    }> = [];

    for (const f of rawAssets) {
      const full = path.join(assetsDir, f.path);
      const meta = ensureAssetMeta(full);
      const targetBundle = meta.bundleName || 'core-assets.orvexbundle';
      if (targetBundle !== finalBundleName && req.body?.onlyMatchingBundle) continue;
      const bytes = new Uint8Array(fs.readFileSync(full));
      bundleItems.push({
        address: meta.addressableAddress || f.path.replace(/\.[^.]+$/, ''),
        assetPath: `Assets/${f.path}`,
        uuid: meta.uuid,
        category: meta.category,
        labels: meta.addressableLabels || [meta.category.toLowerCase()],
        dependencies: [],
        bytes,
      });
    }

    const packed = packOrvexBundle(finalBundleName, bundleItems);
    const bundleOutPath = ensureSafeChildPath(bundlesDir, finalBundleName);
    if (!bundleOutPath) {
      res.status(400).json({ error: 'Invalid bundle output path' });
      return;
    }
    writeFileAtomic(bundleOutPath, Buffer.from(packed.buffer));

    const catalogPath = path.join(bundlesDir, 'AddressablesCatalog.json');
    let catalog: any = { version: 1, generatedAt: new Date().toISOString(), bundles: {}, addressMap: {} };
    if (fs.existsSync(catalogPath)) {
      try {
        catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
      } catch {
        // rebuild
      }
    }
    catalog.generatedAt = new Date().toISOString();
    catalog.bundles = catalog.bundles || {};
    catalog.addressMap = catalog.addressMap || {};
    catalog.bundles[finalBundleName] = packed.manifest;
    for (const entry of packed.manifest.entries) {
      catalog.addressMap[entry.address] = {
        address: entry.address,
        assetPath: entry.assetPath,
        uuid: entry.uuid,
        bundleName: finalBundleName,
        category: entry.category,
        labels: entry.labels,
        dependencies: entry.dependencies,
      };
    }
    writeFileAtomic(catalogPath, JSON.stringify(catalog, null, 2));

    broadcastLiveSyncRef?.(
      {
        type: 'asset:bundleUpdated',
        clientId: 'server',
        bundleName: finalBundleName,
        timestamp: Date.now(),
      },
      projectRoot,
    );

    res.json({
      ok: true,
      bundleName: finalBundleName,
      url: `/project-bundles/${encodeURIComponent(finalBundleName)}`,
      manifest: packed.manifest,
      catalog,
    });
  });

  app.post('/api/assets/upload', async (req, res) => {
    const { projectRoot, assetsDir } = getActiveDirs(req);
    const items: Array<{ filename: string; dataBase64?: string; textContent?: string; subfolder?: string }> =
      Array.isArray(req.body?.files)
        ? req.body.files
        : [
            {
              filename: typeof req.body?.filename === 'string' ? req.body.filename : '',
              dataBase64: typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64 : '',
              textContent: typeof req.body?.textContent === 'string' ? req.body.textContent : '',
              subfolder: typeof req.body?.subfolder === 'string' ? req.body.subfolder : undefined,
            },
          ];

    if (
      items.length === 0 ||
      items.every((it) => !it?.filename?.trim() || (!it.dataBase64 && !it.textContent))
    ) {
      res.status(400).json({ error: 'files array or filename + dataBase64/textContent required' });
      return;
    }

    const uploaded: Array<{
      uuid: string;
      name: string;
      path: string;
      assetPath: string;
      url: string;
      size: number;
      sizeBytes: number;
      ext: string;
      extension: string;
      category: string;
    }> = [];
    const warnings: string[] = [];
    const optimizationReport: Array<{
      assetPath: string;
      kind: 'glb' | 'texture';
      mode: string;
      originalBytes: number;
      optimizedBytes: number;
      sidecars: string[];
    }> = [];
    let lastSingleMeta: { uuid: string; category: string; importedAt: string } | null = null;
    let lastConvertedPath: string | null = null;

    const optimizeUploadedGlbAndLods = async (glbAbsPath: string, subfolderName: string, glbFileName: string) => {
      const rawBuf = fs.readFileSync(glbAbsPath);
      const sidecars: string[] = [];
      let mode = 'meshopt-binary';

      // Attempt native gltfpack Draco/Meshopt compression if installed
      const tmpOpt = `${glbAbsPath}.opt.tmp.glb`;
      try {
        await execFileAsync('gltfpack', ['-i', glbAbsPath, '-o', tmpOpt, '-cc'], { timeout: 20000 });
        if (fs.existsSync(tmpOpt)) {
          fs.renameSync(tmpOpt, glbAbsPath);
          mode = 'draco-gltfpack';
        }
      } catch {
        try {
          if (fs.existsSync(tmpOpt)) fs.unlinkSync(tmpOpt);
        } catch {
          // ignore temp cleanup failure
        }
        const opt = optimizeGlbBuffer(new Uint8Array(rawBuf));
        if (opt.compressionMode !== 'passthrough') {
          fs.writeFileSync(glbAbsPath, Buffer.from(opt.buffer));
          mode = opt.compressionMode;
        }
      }

      // Pre-compute LOD1 & LOD2 meshes to disk instead of runtime decimation
      const finalGlbBytes = new Uint8Array(fs.readFileSync(glbAbsPath));
      const lods = generateGlbLodBuffers(finalGlbBytes);
      for (const lod of lods) {
        const lodName = glbFileName.replace(/\.glb$/i, lod.suffix);
        const lodAbs = path.join(path.dirname(glbAbsPath), lodName);
        fs.writeFileSync(lodAbs, Buffer.from(lod.buffer));
        sidecars.push(`Assets/${subfolderName}/${lodName}`);
      }

      optimizationReport.push({
        assetPath: `Assets/${subfolderName}/${glbFileName}`,
        kind: 'glb',
        mode,
        originalBytes: rawBuf.byteLength,
        optimizedBytes: finalGlbBytes.byteLength,
        sidecars,
      });
    };

    const generateTextureKtx2Sidecar = async (texAbsPath: string, subfolderName: string, texFileName: string) => {
      const ktxName = texFileName.replace(/\.(png|jpg|jpeg|webp|tga)$/i, '.ktx2');
      const ktxAbs = path.join(path.dirname(texAbsPath), ktxName);
      const rawBuf = fs.readFileSync(texAbsPath);
      let mode = 'ktx2-mipmapped';
      try {
        await execFileAsync('toktx', ['--t2', '--bcmp', '--genmipmap', ktxAbs, texAbsPath], { timeout: 20000 });
        if (fs.existsSync(ktxAbs)) {
          mode = 'ktx2-basis-toktx';
        }
      } catch {
        const texInfo = readInspectAssetFormatInfo(texAbsPath);
        const texW = Number(texInfo?.width) || 256;
        const texH = Number(texInfo?.height) || 256;
        const ktx = buildKtx2Container(new Uint8Array(rawBuf), texW, texH);
        fs.writeFileSync(ktxAbs, Buffer.from(ktx.buffer));
      }
      if (fs.existsSync(ktxAbs)) {
        const ktxStat = fs.statSync(ktxAbs);
        optimizationReport.push({
          assetPath: `Assets/${subfolderName}/${texFileName}`,
          kind: 'texture',
          mode,
          originalBytes: rawBuf.byteLength,
          optimizedBytes: ktxStat.size,
          sidecars: [`Assets/${subfolderName}/${ktxName}`],
        });
      }
    };

    for (const item of items) {
      const rawName = typeof item.filename === 'string' ? path.basename(item.filename.trim()) : '';
      const dataBase64 = typeof item.dataBase64 === 'string' ? item.dataBase64 : '';
      const textContent = typeof item.textContent === 'string' ? item.textContent : '';
      if (!rawName || (!dataBase64 && !textContent)) continue;

      const cleanName = sanitizeSingleSegment(rawName, { maxLength: 140 });
      if (!cleanName) {
        warnings.push(`Skipped invalid asset filename for ${rawName}`);
        continue;
      }
      const subfolder =
        typeof item.subfolder === 'string' && item.subfolder.trim()
          ? sanitizeSingleSegment(item.subfolder.trim(), { allowDot: false, maxLength: 64 }) || defaultSubfolderForFilename(cleanName)
          : defaultSubfolderForFilename(cleanName);

      const destDir = resolveSafeChildPath(assetsDir, subfolder, { rejectHidden: true });
      const destFile = destDir ? resolveSafeChildPath(destDir, cleanName, { rejectHidden: true }) : null;
      if (!destDir || !destFile) {
        warnings.push(`Skipped invalid asset path for ${rawName}`);
        continue;
      }
      fs.mkdirSync(destDir, { recursive: true });
      suppressWatchPath(destFile);

      if (dataBase64) {
        const stripped = dataBase64.includes(',') ? dataBase64.split(',').pop() || '' : dataBase64;
        fs.writeFileSync(destFile, Buffer.from(stripped, 'base64'));
      } else {
        fs.writeFileSync(destFile, textContent, 'utf8');
      }

      const ext = path.extname(cleanName).toLowerCase();
      if (ext === '.glb') {
        await optimizeUploadedGlbAndLods(destFile, subfolder, cleanName);
      } else if (['.png', '.jpg', '.jpeg', '.webp', '.tga'].includes(ext)) {
        await generateTextureKtx2Sidecar(destFile, subfolder, cleanName);
      }

      const formatInfo = readInspectAssetFormatInfo(destFile);
      const meta = ensureAssetMeta(destFile, formatInfo ? { formatInfo } : undefined);
      lastSingleMeta = meta;
      const stat = fs.statSync(destFile);
      const relPath = `${subfolder}/${cleanName}`;
      uploaded.push({
        uuid: meta.uuid,
        name: cleanName,
        path: `Assets/${relPath}`,
        assetPath: `Assets/${relPath}`,
        url: `/project-assets/${relPath.split('/').map(encodeURIComponent).join('/')}`,
        size: stat.size,
        sizeBytes: stat.size,
        ext,
        extension: ext,
        category: meta.category || classifyAssetCategory(relPath),
      });

      broadcastLiveSyncRef?.(
        {
          type: 'asset:added',
          clientId: 'server',
          assetChange: {
            assetPath: `Assets/${relPath}`,
            relPath,
            eventKind: 'added',
            category: meta.category || classifyAssetCategory(relPath),
            timestamp: Date.now(),
            sizeBytes: stat.size,
            uuid: meta.uuid,
          },
        },
        projectRoot,
      );

      if (cleanName.toLowerCase().endsWith('.blend')) {
        const glbName = cleanName.replace(/\.blend$/i, '.glb');
        const glbDest = path.join(destDir, glbName);
        try {
          const pyExpr =
            "import os, bpy; bpy.ops.export_scene.gltf(filepath=os.environ['ORVEX_GLB_OUT'], export_format='GLB')";
          await execFileAsync('blender', ['-b', '--disable-autoexec', destFile, '--python-expr', pyExpr], {
            timeout: 30000,
            env: { ...process.env, ORVEX_GLB_OUT: glbDest },
          });
          if (fs.existsSync(glbDest)) {
            await optimizeUploadedGlbAndLods(glbDest, subfolder, glbName);
            const glbMeta = ensureAssetMeta(glbDest);
            const glbStat = fs.statSync(glbDest);
            const glbRel = `${subfolder}/${glbName}`;
            lastConvertedPath = `Assets/${glbRel}`;
            uploaded.push({
              uuid: glbMeta.uuid,
              name: glbName,
              path: `Assets/${glbRel}`,
              assetPath: `Assets/${glbRel}`,
              url: `/project-assets/${glbRel.split('/').map(encodeURIComponent).join('/')}`,
              size: glbStat.size,
              sizeBytes: glbStat.size,
              ext: '.glb',
              extension: '.glb',
              category: 'Model3D',
            });
          }
        } catch {
          warnings.push(
            `${cleanName}: Blender CLI binary is not installed in PATH on this host. Raw .blend saved with .meta sidecar; export .glb/.fbx from Blender or install Blender 3.6+/4.x for automatic .blend -> .glb conversion.`,
          );
        }
      }
    }

    const generatedMaterials: Array<{
      uuid: string;
      name: string;
      path: string;
      assetPath: string;
      url: string;
      matchedChannels: string[];
    }> = [];

    const hasPbrCandidate = uploaded.some((u) =>
      ['Model3D', 'Texture'].includes(u.category),
    );
    if (hasPbrCandidate) {
      const allNow = collectFiles(assetsDir, assetsDir)
        .filter((f) => !f.path.endsWith('.meta'))
        .map((f) => {
          const full = path.join(assetsDir, f.path);
          const meta = ensureAssetMeta(full);
          const ext = path.extname(f.path).toLowerCase();
          return {
            uuid: meta.uuid,
            name: path.basename(f.path),
            path: `Assets/${f.path}`,
            assetPath: `Assets/${f.path}`,
            url: `/project-assets/${f.path.split('/').map(encodeURIComponent).join('/')}`,
            size: f.size,
            sizeBytes: f.size,
            ext,
            extension: ext,
            category: meta.category || classifyAssetCategory(f.path),
          };
        });
      const seenMatPaths = new Set<string>();
      for (const u of uploaded) {
        if (!['Model3D', 'Texture'].includes(u.category)) continue;
        const gen = generatePbrMaterialFromAssetSet(u.assetPath, allNow as any);
        if (gen.matchedChannels.length === 0 && u.category !== 'Model3D') continue;
        if (seenMatPaths.has(gen.materialAssetPath)) continue;
        seenMatPaths.add(gen.materialAssetPath);
        const relMat = gen.materialAssetPath.replace(/^Assets\//i, '');
        const absMat = ensureSafeChildPath(assetsDir, relMat);
        if (!absMat) continue;
        fs.mkdirSync(path.dirname(absMat), { recursive: true });
        suppressWatchPath(absMat);
        fs.writeFileSync(absMat, JSON.stringify(gen.material, null, 2), 'utf8');
        const matMeta = ensureAssetMeta(absMat, { category: 'Material' });
        generatedMaterials.push({
          uuid: matMeta.uuid,
          name: path.basename(relMat),
          path: gen.materialAssetPath,
          assetPath: gen.materialAssetPath,
          url: `/project-assets/${relMat.split('/').map(encodeURIComponent).join('/')}`,
          matchedChannels: gen.matchedChannels.filter((c): c is NonNullable<typeof c> => Boolean(c)),
        });
        broadcastLiveSyncRef?.(
          {
            type: 'asset:added',
            clientId: 'server',
            assetChange: {
              assetPath: gen.materialAssetPath,
              relPath: relMat,
              eventKind: 'added',
              category: 'Material',
              timestamp: Date.now(),
              uuid: matMeta.uuid,
            },
          },
          projectRoot,
        );
      }
    }

    const first = uploaded[0];
    res.json({
      ok: true,
      uploaded,
      generatedMaterials,
      warnings,
      optimizationReport,
      assetPath: first?.assetPath ?? null,
      url: first?.url ?? null,
      convertedAssetPath: lastConvertedPath,
      warning: warnings[0] ?? null,
      meta: lastSingleMeta,
    });
  });

  app.post('/api/assets/generate-material', (req, res) => {
    const { projectRoot, assetsDir } = getActiveDirs(req);
    const rawPath = typeof req.body?.assetPath === 'string' ? req.body.assetPath.trim() : '';
    if (!rawPath) {
      res.status(400).json({ error: 'assetPath is required' });
      return;
    }
    fs.mkdirSync(assetsDir, { recursive: true });
    const allAssets = collectFiles(assetsDir, assetsDir)
      .filter((f) => !f.path.endsWith('.meta'))
      .map((f) => {
        const full = path.join(assetsDir, f.path);
        const meta = ensureAssetMeta(full);
        const ext = path.extname(f.path).toLowerCase();
        return {
          uuid: meta.uuid,
          name: path.basename(f.path),
          path: `Assets/${f.path}`,
          assetPath: `Assets/${f.path}`,
          url: `/project-assets/${f.path.split('/').map(encodeURIComponent).join('/')}`,
          size: f.size,
          sizeBytes: f.size,
          ext,
          extension: ext,
          category: meta.category || classifyAssetCategory(f.path),
        };
      });
    const gen = generatePbrMaterialFromAssetSet(rawPath, allAssets as any);
    const relMat = gen.materialAssetPath.replace(/^Assets\//i, '');
    const absMat = ensureSafeChildPath(assetsDir, relMat);
    if (!absMat) {
      res.status(400).json({ error: 'Invalid target material path' });
      return;
    }
    fs.mkdirSync(path.dirname(absMat), { recursive: true });
    suppressWatchPath(absMat);
    writeFileAtomic(absMat, JSON.stringify(gen.material, null, 2));
    const matMeta = ensureAssetMeta(absMat, { category: 'Material' });
    broadcastLiveSyncRef?.(
      {
        type: 'asset:added',
        clientId: 'server',
        assetChange: {
          assetPath: gen.materialAssetPath,
          relPath: relMat,
          eventKind: 'added',
          category: 'Material',
          timestamp: Date.now(),
          uuid: matMeta.uuid,
        },
      },
      projectRoot,
    );
    res.json({
      ok: true,
      uuid: matMeta.uuid,
      materialAssetPath: gen.materialAssetPath,
      material: gen.material,
      matchedChannels: gen.matchedChannels,
    });
  });

  const handleRenameOrMoveAsset = (req: express.Request, res: express.Response) => {
    const { projectRoot, assetsDir, scenesDir } = getActiveDirs(req);
    const oldRel = typeof req.body?.oldPath === 'string' ? req.body.oldPath.replace(/^Assets\//i, '') : '';
    const newRel = typeof req.body?.newPath === 'string' ? req.body.newPath.replace(/^Assets\//i, '') : '';
    if (!oldRel || !newRel) {
      res.status(400).json({ error: 'oldPath and newPath are required' });
      return;
    }
    const srcFile = resolveSafeChildPath(assetsDir, oldRel, { rejectHidden: true });
    const dstFile = resolveSafeChildPath(assetsDir, newRel, { rejectHidden: true });
    if (!srcFile || !dstFile || !fs.existsSync(srcFile)) {
      res.status(404).json({ error: 'Source asset not found or invalid target path' });
      return;
    }
    if (path.resolve(srcFile) === path.resolve(dstFile)) {
      const sameRel = path.relative(assetsDir, srcFile).replace(/\\/g, '/');
      const meta = ensureAssetMeta(srcFile);
      res.json({
        ok: true,
        uuid: meta.uuid,
        oldAssetPath: `Assets/${sameRel}`,
        assetPath: `Assets/${sameRel}`,
        url: `/project-assets/${sameRel.split('/').map(encodeURIComponent).join('/')}`,
        updatedScenes: [],
        updatedPrefabs: [],
        updatedMaterials: [],
        updatedReferenceCount: 0,
      });
      return;
    }
    if (fs.existsSync(dstFile)) {
      res.status(409).json({ error: `Target asset '${newRel}' already exists` });
      return;
    }
    fs.mkdirSync(path.dirname(dstFile), { recursive: true });
    const meta = ensureAssetMeta(srcFile);
    suppressWatchPath(srcFile);
    suppressWatchPath(dstFile);
    fs.renameSync(srcFile, dstFile);
    const srcMeta = `${srcFile}.meta`;
    const dstMeta = `${dstFile}.meta`;
    suppressWatchPath(srcMeta);
    suppressWatchPath(dstMeta);
    if (fs.existsSync(srcMeta)) {
      fs.renameSync(srcMeta, dstMeta);
    } else {
      writeFileAtomic(dstMeta, JSON.stringify(meta, null, 2));
    }

    // Move sidecar LODs and KTX2 textures if present
    const moveSidecar = (oldSuffix: string, newSuffix: string) => {
      if (fs.existsSync(oldSuffix)) {
        fs.mkdirSync(path.dirname(newSuffix), { recursive: true });
        suppressWatchPath(oldSuffix);
        suppressWatchPath(newSuffix);
        fs.renameSync(oldSuffix, newSuffix);
      }
    };
    if (/\.glb$/i.test(srcFile) && /\.glb$/i.test(dstFile)) {
      moveSidecar(srcFile.replace(/\.glb$/i, '.lod1.glb'), dstFile.replace(/\.glb$/i, '.lod1.glb'));
      moveSidecar(srcFile.replace(/\.glb$/i, '.lod2.glb'), dstFile.replace(/\.glb$/i, '.lod2.glb'));
    }
    if (/\.(png|jpg|jpeg|webp|tga)$/i.test(srcFile) && /\.(png|jpg|jpeg|webp|tga)$/i.test(dstFile)) {
      moveSidecar(
        srcFile.replace(/\.(png|jpg|jpeg|webp|tga)$/i, '.ktx2'),
        dstFile.replace(/\.(png|jpg|jpeg|webp|tga)$/i, '.ktx2'),
      );
    }

    const cleanOldRel = path.relative(assetsDir, srcFile).replace(/\\/g, '/');
    const oldAssetPath = `Assets/${cleanOldRel}`;
    const cleanRel = path.relative(assetsDir, dstFile).replace(/\\/g, '/');
    const newAssetPath = `Assets/${cleanRel}`;

    // Refactor references across all .orvexscene, .orvexprefab, and .orvexmat files on disk
    const updatedScenes: string[] = [];
    const updatedPrefabs: string[] = [];
    const updatedMaterials: string[] = [];
    let updatedReferenceCount = 0;

    if (fs.existsSync(scenesDir)) {
      for (const f of collectFiles(scenesDir, scenesDir)) {
        if (!f.path.endsWith('.orvexscene')) continue;
        const abs = path.join(scenesDir, f.path);
        const parsedRes = readJsonFileSafe(abs);
        if (!parsedRes.ok) continue;
        const refactored = refactorAssetReferencesInDocument(parsedRes.data, oldAssetPath, newAssetPath, meta.uuid);
        if (refactored.updatedReferenceCount > 0) {
          suppressWatchPath(abs);
          writeFileAtomic(abs, JSON.stringify(refactored.updatedDoc, null, 2));
          updatedScenes.push(f.path);
          updatedReferenceCount += refactored.updatedReferenceCount;
        }
      }
    }

    if (fs.existsSync(assetsDir)) {
      for (const f of collectFiles(assetsDir, assetsDir)) {
        if (!f.path.endsWith('.orvexprefab') && !f.path.endsWith('.orvexmat')) continue;
        const abs = path.join(assetsDir, f.path);
        const parsedRes = readJsonFileSafe(abs);
        if (!parsedRes.ok) continue;
        const refactored = refactorAssetReferencesInDocument(parsedRes.data, oldAssetPath, newAssetPath, meta.uuid);
        if (refactored.updatedReferenceCount > 0) {
          suppressWatchPath(abs);
          writeFileAtomic(abs, JSON.stringify(refactored.updatedDoc, null, 2));
          if (f.path.endsWith('.orvexmat')) {
            updatedMaterials.push(`Assets/${f.path}`);
          } else {
            updatedPrefabs.push(`Assets/${f.path}`);
          }
          updatedReferenceCount += refactored.updatedReferenceCount;
        }
      }
    }

    const now = Date.now();
    const category = meta.category || classifyAssetCategory(cleanRel);
    broadcastLiveSyncRef?.(
      {
        type: 'asset:removed',
        clientId: 'server',
        assetChange: { assetPath: oldAssetPath, relPath: cleanOldRel, eventKind: 'removed', category, timestamp: now },
      },
      projectRoot,
    );
    broadcastLiveSyncRef?.(
      {
        type: 'asset:added',
        clientId: 'server',
        assetChange: { assetPath: newAssetPath, relPath: cleanRel, eventKind: 'added', category, timestamp: now, uuid: meta.uuid },
      },
      projectRoot,
    );

    res.json({
      ok: true,
      uuid: meta.uuid,
      oldAssetPath,
      assetPath: newAssetPath,
      url: `/project-assets/${cleanRel.split('/').map(encodeURIComponent).join('/')}`,
      updatedScenes,
      updatedPrefabs,
      updatedMaterials,
      updatedReferenceCount,
    });
  };

  app.post('/api/assets/rename', handleRenameOrMoveAsset);
  app.post('/api/assets/move', handleRenameOrMoveAsset);

  app.get('/api/project', (req, res) => {
    const { projectRoot, scenesDir, assetsDir, scriptsDir, projFile } = getActiveDirs(req);
    fs.mkdirSync(scenesDir, { recursive: true });
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.mkdirSync(scriptsDir, { recursive: true });

    let config: Record<string, any> = {
      name: path.basename(projectRoot),
      engineVersion: '0.4.0',
      targetFramework: 'net10.0',
      template: 'Empty3D',
      assetDirectory: 'Assets',
      scenesDirectory: 'Scenes',
      startScene: 'Scenes/MainScene.orvexscene',
    };
    if (fs.existsSync(projFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(projFile, 'utf8'));
        config = { ...config, ...parsed };
      } catch {
        // keep defaults
      }
    }
    config.renderMode = resolveProjectRenderMode(config.renderMode ?? config.template);

    const scenes = fs.existsSync(scenesDir)
      ? fs.readdirSync(scenesDir).filter((f) => f.endsWith('.orvexscene')).sort()
      : [];
    const assets = collectFiles(assetsDir, assetsDir)
      .filter((f) => !f.path.endsWith('.meta'))
      .map((f) => f.path);

    res.json({ config, scenes, assets, projectRoot });
  });

  app.post('/api/project', (req, res) => {
    const { projectRoot, projFile } = getActiveDirs(req);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const startScene =
      typeof req.body?.startScene === 'string' ? req.body.startScene.trim() : 'Scenes/MainScene.orvexscene';
    if (!name) {
      res.status(400).json({ error: 'Project name is required' });
      return;
    }
    let existing: Record<string, any> = {};
    if (fs.existsSync(projFile)) {
      try {
        existing = JSON.parse(fs.readFileSync(projFile, 'utf8'));
      } catch {
        // ignore
      }
    }
    const template = req.body?.template ?? existing.template ?? '3DHDR';
    const renderMode = resolveProjectRenderMode(req.body?.renderMode ?? existing.renderMode ?? template);
    const updated = {
      ...existing,
      name,
      engineVersion: '0.4.0',
      targetFramework: 'net10.0',
      template,
      renderMode,
      assetDirectory: 'Assets',
      scenesDirectory: 'Scenes',
      startScene,
    };
    fs.mkdirSync(projectRoot, { recursive: true });
    writeFileAtomic(projFile, JSON.stringify(updated, null, 2));
    res.json({ ok: true, config: updated });
  });

  app.get('/api/scene', (req, res) => {
    const { scenesDir } = getActiveDirs(req);
    const rawQueryName = typeof req.query.name === 'string' ? req.query.name : typeof req.query.filename === 'string' ? req.query.filename : 'MainScene.orvexscene';
    const filename = rawQueryName.trim() || 'MainScene.orvexscene';
    const safeName = filename.endsWith('.orvexscene') ? filename : `${filename}.orvexscene`;
    const resolved = ensureSafeChildPath(scenesDir, path.basename(safeName));
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Scene not found' });
      return;
    }
    try {
      const data = JSON.parse(fs.readFileSync(resolved, 'utf8'));
      res.json({ filename: path.basename(resolved), scene: data });
    } catch {
      res.status(500).json({ error: 'Invalid scene JSON' });
    }
  });

  app.post('/api/scene', (req, res) => {
    const { scenesDir } = getActiveDirs(req);
    const rawName = typeof req.body?.filename === 'string' ? req.body.filename.trim() : '';
    const scenePayload = req.body?.scene;
    if (!rawName || !scenePayload || !Array.isArray(scenePayload.entities)) {
      res.status(400).json({ error: 'Valid filename and scene payload required' });
      return;
    }
    const cleanBase = sanitizeSingleSegment(path.basename(rawName), { maxLength: 96 });
    if (!cleanBase) {
      res.status(400).json({ error: 'Invalid scene filename' });
      return;
    }
    const finalName = cleanBase.endsWith('.orvexscene') ? cleanBase : `${cleanBase}.orvexscene`;
    const resolved = resolveSafeChildPath(scenesDir, finalName, { rejectHidden: true });
    if (!resolved) {
      res.status(400).json({ error: 'Invalid scene filename' });
      return;
    }
    fs.mkdirSync(scenesDir, { recursive: true });
    suppressWatchPath(resolved);
    writeFileAtomic(resolved, JSON.stringify(scenePayload, null, 2));
    res.json({ ok: true, filename: finalName });
  });

  app.get('/api/prefabs/list', (req, res) => {
    const { assetsDir } = getActiveDirs(req);
    const prefabsDir = path.join(assetsDir, 'Prefabs');
    fs.mkdirSync(prefabsDir, { recursive: true });
    const entries = collectFiles(prefabsDir, prefabsDir).filter((f) => f.path.endsWith('.orvexprefab'));
    const prefabs = entries.map((entry) => ({
      name: path.basename(entry.path, '.orvexprefab'),
      filename: entry.path,
      assetPath: `Assets/Prefabs/${entry.path}`,
      size: entry.size,
    }));
    res.json({ prefabs });
  });

  app.get('/api/prefab', (req, res) => {
    const { assetsDir } = getActiveDirs(req);
    const rawName = typeof req.query.path === 'string' ? req.query.path : typeof req.query.name === 'string' ? req.query.name : '';
    if (!rawName) {
      res.status(400).json({ error: 'Prefab path or name required' });
      return;
    }
    const cleanRel = rawName.replace(/^Assets\//i, '');
    const baseRel = cleanRel.includes('/') ? cleanRel : `Prefabs/${cleanRel}`;
    const withExt = baseRel.endsWith('.orvexprefab') ? baseRel : `${baseRel}.orvexprefab`;
    const resolved = ensureSafeChildPath(assetsDir, withExt);
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Prefab not found' });
      return;
    }
    try {
      const prefab = JSON.parse(fs.readFileSync(resolved, 'utf8'));
      res.json({ ok: true, assetPath: `Assets/${withExt.replace(/\\/g, '/')}`, prefab });
    } catch {
      res.status(500).json({ error: 'Invalid prefab JSON' });
    }
  });

  app.post('/api/prefab', (req, res) => {
    const { assetsDir } = getActiveDirs(req);
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const prefab = req.body?.prefab;
    if (!rawName || !prefab || !Array.isArray(prefab.entities)) {
      res.status(400).json({ error: 'Valid prefab name and prefab payload required' });
      return;
    }
    const prefabsDir = path.join(assetsDir, 'Prefabs');
    fs.mkdirSync(prefabsDir, { recursive: true });
    const cleanBase = path.basename(rawName).replace(/[^a-zA-Z0-9_.-]/g, '_');
    const finalName = cleanBase.endsWith('.orvexprefab') ? cleanBase : `${cleanBase}.orvexprefab`;
    const resolved = ensureSafeChildPath(prefabsDir, finalName);
    if (!resolved) {
      res.status(400).json({ error: 'Invalid prefab filename' });
      return;
    }
    writeFileAtomic(resolved, JSON.stringify(prefab, null, 2));
    ensureAssetMeta(resolved);
    res.json({
      ok: true,
      filename: finalName,
      assetPath: `Assets/Prefabs/${finalName}`,
    });
  });

  app.post('/api/export', async (req, res) => {
    const { projectRoot, scenesDir, assetsDir, scriptsDir, projFile } = getActiveDirs(req);
    const rawName =
      typeof req.body?.buildName === 'string' && req.body.buildName.trim()
        ? req.body.buildName
        : typeof req.body?.targetName === 'string' && req.body.targetName.trim()
          ? req.body.targetName
          : path.basename(projectRoot);
    const buildProfile = req.body?.buildProfile === 'Debug' ? 'Debug' : 'Release';
    const targetPlatform =
      req.body?.targetPlatform === 'DesktopManifest'
        ? 'DesktopManifest'
        : req.body?.targetPlatform === 'DedicatedServer'
          ? 'DedicatedServer'
          : 'WebStandalone';
    const requestedStartScene =
      typeof req.body?.startScene === 'string' && req.body.startScene.trim()
        ? path.basename(req.body.startScene.trim())
        : '';
    const requestedScenes = Array.isArray(req.body?.selectedScenes)
      ? new Set(
          (req.body.selectedScenes as unknown[])
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .map((s) => path.basename(s.trim())),
        )
      : null;
    const rawTargets = (req.body?.multiTargetFlags ?? {}) as Record<string, unknown>;
    const multiTargetFlags = {
      pwaOffline: Boolean(rawTargets.pwaOffline),
      mobileTouchReady: Boolean(rawTargets.mobileTouchReady),
      electronDesktop: Boolean(rawTargets.electronDesktop),
    };
    const treeShakeAssets = req.body?.treeShakeAssets !== false;

    const buildName = rawName.trim().replace(/[^a-zA-Z0-9_.-]/g, '_');
    const outDir = path.join(projectRoot, 'Builds', buildName);
    fs.mkdirSync(outDir, { recursive: true });

    const outScenes = path.join(outDir, 'Scenes');
    const outAssets = path.join(outDir, 'Assets');
    fs.mkdirSync(outScenes, { recursive: true });
    if (fs.existsSync(scenesDir)) {
      for (const file of fs.readdirSync(scenesDir)) {
        if (!file.endsWith('.orvexscene')) continue;
        if (requestedScenes && requestedScenes.size > 0 && !requestedScenes.has(file)) continue;
        fs.copyFileSync(path.join(scenesDir, file), path.join(outScenes, file));
      }
    }
    if (targetPlatform !== 'DedicatedServer' && fs.existsSync(assetsDir)) {
      fs.cpSync(assetsDir, outAssets, { recursive: true });
    }
    if (fs.existsSync(projFile)) fs.copyFileSync(projFile, path.join(outDir, path.basename(projFile)));

    let treeShakeSummary: {
      enabled: boolean;
      keptCount: number;
      strippedCount: number;
      unusedAssets: string[];
    } = {
      enabled: treeShakeAssets,
      keptCount: 0,
      strippedCount: 0,
      unusedAssets: [],
    };

    if (treeShakeAssets && targetPlatform !== 'DedicatedServer' && fs.existsSync(outAssets)) {
      try {
        const exportedScenes: any[] = [];
        for (const sf of fs.readdirSync(outScenes).filter((f) => f.endsWith('.orvexscene'))) {
          try {
            exportedScenes.push(JSON.parse(fs.readFileSync(path.join(outScenes, sf), 'utf8')));
          } catch {
            // skip invalid scene
          }
        }
        const allOutFiles = collectFiles(outAssets, outAssets)
          .filter((f) => !f.path.endsWith('.meta'))
          .map((f) => `Assets/${f.path}`);
        const prefabs: any[] = [];
        const materialJsonMap: Record<string, Record<string, unknown>> = {};
        for (const relAsset of allOutFiles) {
          const abs = path.join(outDir, relAsset);
          if (relAsset.endsWith('.orvexprefab')) {
            try {
              prefabs.push(JSON.parse(fs.readFileSync(abs, 'utf8')));
            } catch {
              // ignore
            }
          } else if (relAsset.endsWith('.orvexmat')) {
            try {
              materialJsonMap[relAsset] = JSON.parse(fs.readFileSync(abs, 'utf8'));
            } catch {
              // ignore
            }
          }
        }
        const scriptsForShake = fs.existsSync(scriptsDir)
          ? fs
              .readdirSync(scriptsDir)
              .filter((f) => f.endsWith('.cs'))
              .map((fn) => ({
                filename: fn,
                className: fn.replace(/\.cs$/i, ''),
                assetPath: `Assets/Scripts/${fn}`,
                content: fs.readFileSync(path.join(scriptsDir, fn), 'utf8'),
              }))
          : [];
        const shakeRes = analyzeExportAssetTreeShake({
          scenes: exportedScenes,
          prefabs,
          materialJsonMap,
          allAssets: allOutFiles,
          scripts: scriptsForShake,
        });
        const unusedToDrop = shakeRes.unusedAssets.filter((a) => !a.toLowerCase().endsWith('.cs'));
        for (const relUnused of unusedToDrop) {
          const absTarget = ensureSafeChildPath(outDir, relUnused);
          if (absTarget && fs.existsSync(absTarget)) {
            fs.unlinkSync(absTarget);
            const metaPath = `${absTarget}.meta`;
            if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
          }
        }
        treeShakeSummary = {
          enabled: true,
          keptCount: shakeRes.keptCount,
          strippedCount: unusedToDrop.length,
          unusedAssets: unusedToDrop,
        };
      } catch {
        // leave unshaken assets intact on error
      }
    }

    const sceneListBeforeHtml = fs.existsSync(outScenes)
      ? fs.readdirSync(outScenes).filter((f) => f.endsWith('.orvexscene'))
      : [];
    const resolvedStartSceneEarly =
      requestedStartScene && sceneListBeforeHtml.includes(requestedStartScene)
        ? requestedStartScene
        : sceneListBeforeHtml[0] ?? 'MainScene.orvexscene';

    const distDir = path.resolve(__dirname, 'dist');
    const distPlayerHtml = path.join(distDir, 'player.html');
    const distAssetsDir = path.join(distDir, 'assets');
    let standaloneBundled = false;

    if (targetPlatform === 'DedicatedServer') {
      const serverConfig = {
        buildName,
        buildProfile,
        startScene: resolvedStartSceneEarly,
        scenes: sceneListBeforeHtml,
        port: 7777,
        tickRateHz: 20,
        maxPlayersPerRoom: 16,
        lagCompensationMaxRewindMs: 1500,
      };
      fs.writeFileSync(
        path.join(outDir, 'server.config.json'),
        JSON.stringify(serverConfig, null, 2),
        'utf8',
      );
      fs.writeFileSync(
        path.join(outDir, 'package.json'),
        JSON.stringify(
          {
            name: `${buildName.toLowerCase().replace(/[^a-z0-9-]/g, '-')}-dedicated-server`,
            version: '1.0.0',
            type: 'module',
            scripts: {
              start: 'node orvex-dedicated-server.mjs',
            },
            dependencies: {
              ws: '^8.18.0',
            },
          },
          null,
          2,
        ),
        'utf8',
      );
      fs.writeFileSync(
        path.join(outDir, 'Dockerfile'),
        [
          'FROM node:22-alpine',
          'WORKDIR /app',
          'COPY package.json ./',
          'RUN npm install --omit=dev',
          'COPY . .',
          'EXPOSE 7777',
          'CMD ["node", "orvex-dedicated-server.mjs"]',
        ].join('\n'),
        'utf8',
      );
      const headlessServerScript = `// Auto-generated by ORVEX Studio — Authoritative Dedicated Server (${buildProfile})
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';

const cfg = JSON.parse(fs.readFileSync(path.resolve('./server.config.json'), 'utf8'));
const PORT = Number(process.env.PORT || cfg.port || 7777);
const TICK_HZ = Math.max(10, Math.min(60, Number(cfg.tickRateHz || 20)));
const rooms = new Map();

function getOrCreateRoom(roomId) {
  const id = String(roomId || 'arena-1').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'arena-1';
  let room = rooms.get(id);
  if (!room) {
    room = { id, tick: 0, nextNetId: 1001, peers: new Map(), history: [] };
    rooms.set(id, room);
  }
  return room;
}
getOrCreateRoom('arena-1');

function stepMotion(state, cmd) {
  const dt = Math.max(0.001, Math.min(0.1, Number(cmd.dt) || 0.016));
  const speed = 6.0 * (cmd.sprint ? 1.55 : 1.0);
  const yaw = ((Number(cmd.yawDeg) || 0) * Math.PI) / 180;
  const mx = Math.max(-1, Math.min(1, Number(cmd.moveX) || 0));
  const mz = Math.max(-1, Math.min(1, Number(cmd.moveZ) || 0));
  const vx = (mx * Math.cos(yaw) - mz * Math.sin(yaw)) * speed;
  const vz = (mx * Math.sin(yaw) + mz * Math.cos(yaw)) * speed;
  let vy = state.vel[1] - 18.0 * dt;
  if (cmd.jump && state.grounded) { vy = 6.5; state.grounded = false; }
  let py = state.pos[1] + vy * dt;
  if (py <= 0) { py = 0; vy = 0; state.grounded = true; }
  state.pos = [state.pos[0] + vx * dt, py, state.pos[2] + vz * dt];
  state.vel = [vx, vy, vz];
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, engine: 'ORVEX-Dedicated', tickHz: TICK_HZ, rooms: rooms.size }));
    return;
  }
  if (req.url === '/rooms') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      rooms: Array.from(rooms.values()).map((r) => ({ roomId: r.id, peerCount: r.peers.size, tick: r.tick })),
    }));
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

const wss = new WebSocketServer({ server });
wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const room = getOrCreateRoom(url.searchParams.get('room') || 'arena-1');
  const peerId = (url.searchParams.get('peerId') || 'p-' + Math.random().toString(16).slice(2, 8)).slice(0, 48);
  const netId = room.nextNetId++;
  const peer = {
    peerId, netId, ws, lastSeq: 0, pending: [],
    state: { pos: [room.peers.size * 2.2, 0, 0], vel: [0, 0, 0], grounded: true },
  };
  room.peers.set(peerId, peer);
  ws.send(JSON.stringify({ type: 'net:welcome', roomId: room.id, peerId, netId, serverTick: room.tick }));

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'net:input' && msg.command) peer.pending.push(msg.command);
      if (msg.type === 'net:lagCompHit') {
        const now = Date.now();
        const targetTime = Math.max(now - (cfg.lagCompensationMaxRewindMs || 1500), Math.min(now, Number(msg.timestampMs) || now));
        const snap = room.history.findLast((h) => h.ts <= targetTime) || room.history[room.history.length - 1];
        ws.send(JSON.stringify({ type: 'net:lagCompHitResult', hit: Boolean(snap), rewindMs: Math.round(now - targetTime), serverTimeMs: now }));
      }
    } catch {}
  });
  ws.on('close', () => room.peers.delete(peerId));
});

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.peers.size === 0) continue;
    room.tick++;
    const entities = [];
    for (const p of room.peers.values()) {
      p.pending.sort((a, b) => a.seq - b.seq);
      while (p.pending.length > 0) {
        const cmd = p.pending.shift();
        if (cmd.seq > p.lastSeq) { stepMotion(p.state, cmd); p.lastSeq = cmd.seq; }
      }
      entities.push({ netId: p.netId, peerId: p.peerId, pos: p.state.pos, vel: p.state.vel, lastAckedInputSeq: p.lastSeq });
    }
    room.history.push({ ts: now, tick: room.tick, entities });
    while (room.history.length > 0 && room.history[0].ts < now - 1600) room.history.shift();
    const pkt = JSON.stringify({ type: 'net:state', tick: room.tick, serverTimeMs: now, entities });
    for (const p of room.peers.values()) if (p.ws.readyState === 1) p.ws.send(pkt);
  }
}, Math.round(1000 / TICK_HZ));

server.listen(PORT, '0.0.0.0', () => {
  console.log(\`ORVEX Dedicated Server (\${cfg.buildName}) listening on :\${PORT} at \${TICK_HZ}Hz\`);
});
`;
      fs.writeFileSync(path.join(outDir, 'orvex-dedicated-server.mjs'), headlessServerScript, 'utf8');
      standaloneBundled = true;
    } else if (fs.existsSync(distPlayerHtml)) {
      let htmlContent = fs.readFileSync(distPlayerHtml, 'utf8');
      htmlContent = htmlContent.replace(
        '<head>',
        `<head>\n    <script>window.__ORVEX_STANDALONE_CONFIG__ = ${JSON.stringify({
          projectName: buildName,
          startScene: resolvedStartSceneEarly,
          scenes: sceneListBeforeHtml,
          staticMode: true,
        })};</script>`,
      );
      fs.writeFileSync(path.join(outDir, 'index.html'), htmlContent, 'utf8');
      if (fs.existsSync(distAssetsDir)) {
        fs.cpSync(distAssetsDir, path.join(outDir, 'assets'), { recursive: true, force: true });
      }
      standaloneBundled = true;
    } else {
      // Self-contained static WebGL2/Three.js player fallback that works directly on itch.io / Cloudflare Pages / Vercel
      const selfContainedFallbackHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${buildName} — ORVEX Standalone Player</title>
    <style>
      html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #09090b; color: #e4e4e7; font-family: system-ui, sans-serif; }
      #orvex-canvas { display: block; width: 100%; height: 100%; }
      #orvex-hud { position: fixed; top: 12px; left: 12px; padding: 8px 12px; background: rgba(9,9,11,0.78); border: 1px solid rgba(255,255,255,0.12); border-radius: 4px; font-size: 12px; pointer-events: none; }
    </style>
  </head>
  <body>
    <canvas id="orvex-canvas"></canvas>
    <div id="orvex-hud"><strong>${buildName}</strong> · Scene: <span id="scene-label">${resolvedStartSceneEarly}</span></div>
    <script type="module">
      import * as THREE from 'https://unpkg.com/three@0.187.0/build/three.module.js';
      const canvas = document.getElementById('orvex-canvas');
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.shadowMap.enabled = true;

      const sceneDoc = await fetch('./Scenes/' + encodeURIComponent(${JSON.stringify(resolvedStartSceneEarly)})).then((r) => r.json());
      const scene = new THREE.Scene();
      const bg = sceneDoc?.environment?.skyColor || '#111827';
      scene.background = new THREE.Color(bg);
      scene.add(new THREE.AmbientLight('#ffffff', 0.45));

      let activeCam = null;
      const entities = Array.isArray(sceneDoc?.entities) ? sceneDoc.entities : [];
      for (const ent of entities) {
        if (ent.active === false) continue;
        const pos = ent.transform?.position || [0, 0, 0];
        const rot = ent.transform?.rotation || [0, 0, 0];
        const scl = ent.transform?.scale || [1, 1, 1];
        if (ent.camera?.enabled && !activeCam) {
          activeCam = new THREE.PerspectiveCamera(ent.camera.fov || 60, window.innerWidth / window.innerHeight, ent.camera.near || 0.1, ent.camera.far || 500);
          activeCam.position.set(pos[0], pos[1], pos[2]);
          activeCam.rotation.set(rot[0] * Math.PI / 180, rot[1] * Math.PI / 180, rot[2] * Math.PI / 180);
        }
        if (ent.light?.enabled) {
          const l = ent.light.type === 'Directional'
            ? new THREE.DirectionalLight(ent.light.color || '#ffffff', ent.light.intensity ?? 2)
            : new THREE.PointLight(ent.light.color || '#ffffff', ent.light.intensity ?? 2, ent.light.range ?? 25);
          l.position.set(pos[0], pos[1], pos[2]);
          scene.add(l);
        }
        if (ent.meshRenderer?.enabled) {
          let geo = new THREE.BoxGeometry(1, 1, 1);
          if (ent.meshRenderer.meshType === 'Sphere') geo = new THREE.SphereGeometry(0.5, 24, 16);
          else if (ent.meshRenderer.meshType === 'Plane') geo = new THREE.PlaneGeometry(10, 10);
          else if (ent.meshRenderer.meshType === 'Cylinder') geo = new THREE.CylinderGeometry(0.5, 0.5, 1, 20);
          const mat = new THREE.MeshStandardMaterial({
            color: ent.meshRenderer.color || '#cbd5e1',
            roughness: ent.meshRenderer.roughness ?? 0.5,
            metalness: ent.meshRenderer.metalness ?? 0.1,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.position.set(pos[0], pos[1], pos[2]);
          mesh.rotation.set(rot[0] * Math.PI / 180, rot[1] * Math.PI / 180, rot[2] * Math.PI / 180);
          mesh.scale.set(scl[0], scl[1], scl[2]);
          scene.add(mesh);
        }
      }
      if (!activeCam) {
        activeCam = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 500);
        activeCam.position.set(0, 3, 8);
        activeCam.lookAt(0, 0, 0);
      }
      window.addEventListener('resize', () => {
        activeCam.aspect = window.innerWidth / window.innerHeight;
        activeCam.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
      });
      function tick() {
        renderer.render(scene, activeCam);
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    </script>
  </body>
</html>
`;
      fs.writeFileSync(path.join(outDir, 'index.html'), selfContainedFallbackHtml, 'utf8');
      standaloneBundled = true;
    }

    const exportedFiles = collectFiles(outDir, outDir);
    const sceneList = sceneListBeforeHtml;
    const scriptList = fs.existsSync(scriptsDir)
      ? collectFiles(scriptsDir, scriptsDir).filter((f) => f.path.endsWith('.cs')).map((f) => f.path)
      : [];
    const assetList = fs.existsSync(outAssets)
      ? collectFiles(outAssets, outAssets).filter((f) => !f.path.endsWith('.meta')).map((f) => f.path)
      : [];

    const resolvedStartScene = resolvedStartSceneEarly;

    const sha256File = (absPath: string): string => {
      const hash = crypto.createHash('sha256');
      hash.update(fs.readFileSync(absPath));
      return hash.digest('hex');
    };

    const classifyAssetCategory = (relPath: string): string => {
      const ext = path.extname(relPath).toLowerCase();
      if (['.gltf', '.glb', '.obj', '.fbx'].includes(ext)) return 'Mesh';
      if (['.png', '.jpg', '.jpeg', '.webp', '.tga', '.ktx2'].includes(ext)) return 'Texture';
      if (['.hdr', '.exr'].includes(ext)) return 'HDRI';
      if (['.wav', '.mp3', '.ogg', '.flac'].includes(ext)) return 'Audio';
      if (['.mp4', '.webm'].includes(ext)) return 'Video';
      if (ext === '.cs') return 'Script';
      if (ext === '.orvexprefab') return 'Prefab';
      if (ext === '.orvexscene') return 'Scene';
      return 'Asset';
    };

    const zipFilename = `${buildName}.zip`;
    const assetManifest = exportedFiles
      .filter((f) => f.path !== 'ExportManifest.json' && f.path !== zipFilename && !f.path.endsWith('.meta'))
      .map((f) => {
        const abs = path.join(outDir, f.path);
        return {
          path: f.path,
          category: classifyAssetCategory(f.path),
          sizeBytes: f.size,
          sha256: sha256File(abs),
        };
      });

    const buildHashInput = JSON.stringify({
      buildProfile,
      targetPlatform,
      startScene: resolvedStartScene,
      files: assetManifest.map((item) => [item.path, item.sha256]),
    });
    const buildHash = crypto.createHash('sha256').update(buildHashInput).digest('hex').slice(0, 16);

    const manifestOutPath = path.join(outDir, 'ExportManifest.json');
    let previousBuildHash: string | null = null;
    if (fs.existsSync(manifestOutPath)) {
      try {
        const prev = JSON.parse(fs.readFileSync(manifestOutPath, 'utf8'));
        if (typeof prev?.buildHash === 'string') previousBuildHash = prev.buildHash;
      } catch {
        previousBuildHash = null;
      }
    }
    const incrementalReused = previousBuildHash === buildHash;

    const validationWarnings: string[] = [];
    if (sceneList.length === 0) {
      validationWarnings.push('No .orvexscene files found in export output.');
    } else {
      const startPath = path.join(outScenes, resolvedStartScene);
      if (fs.existsSync(startPath)) {
        try {
          const parsedStart = JSON.parse(fs.readFileSync(startPath, 'utf8'));
          const entities = Array.isArray(parsedStart?.entities) ? parsedStart.entities : [];
          const hasCam = entities.some(
            (e: Record<string, unknown>) =>
              e?.active !== false && Boolean((e?.camera as Record<string, unknown> | undefined)?.enabled),
          );
          if (!hasCam) {
            validationWarnings.push(
              `Start scene "${resolvedStartScene}" has no active Camera entity (fallback camera will be used).`,
            );
          }
        } catch {
          validationWarnings.push(`Start scene "${resolvedStartScene}" failed JSON validation.`);
        }
      }
    }

    if (multiTargetFlags.pwaOffline && targetPlatform !== 'DedicatedServer') {
      const iconsDir = path.join(outDir, 'icons');
      fs.mkdirSync(iconsDir, { recursive: true });
      fs.writeFileSync(path.join(iconsDir, 'icon-192.png'), Buffer.from(generateOrvexBrandIconPng(192)));
      fs.writeFileSync(path.join(iconsDir, 'icon-512.png'), Buffer.from(generateOrvexBrandIconPng(512)));
      fs.writeFileSync(path.join(iconsDir, 'apple-touch-icon.png'), Buffer.from(generateOrvexBrandIconPng(180)));

      fs.writeFileSync(
        path.join(outDir, 'manifest.webmanifest'),
        JSON.stringify(
          {
            name: buildName,
            short_name: buildName.slice(0, 12),
            start_url: './index.html',
            display: 'standalone',
            background_color: '#09090b',
            theme_color: '#0EA5E9',
            icons: [
              { src: './icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
              { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
            ],
          },
          null,
          2,
        ),
        'utf8',
      );
      const precachePaths = [
        './',
        './index.html',
        './ExportManifest.json',
        './manifest.webmanifest',
        './icons/icon-192.png',
        './icons/icon-512.png',
        ...sceneList.map((s) => `./Scenes/${encodeURIComponent(s)}`),
        ...scriptList.map((s) => `./Assets/Scripts/${encodeURIComponent(s)}`),
      ];
      fs.writeFileSync(
        path.join(outDir, 'sw.js'),
        `const CACHE = '${buildName}-${buildHash}';\nconst PRECACHE = ${JSON.stringify(precachePaths)};\nself.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting())));\nself.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));\nself.addEventListener('fetch', (e) => { if (e.request.method !== 'GET') return; e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))); });\n`,
        'utf8',
      );
    }
    if (multiTargetFlags.electronDesktop && targetPlatform !== 'DedicatedServer') {
      fs.writeFileSync(
        path.join(outDir, 'electron-main.cjs'),
        `const { app, BrowserWindow } = require('electron');\napp.whenReady().then(() => {\n  const win = new BrowserWindow({ width: 1280, height: 720, backgroundColor: '#09090b', autoHideMenuBar: true });\n  win.loadFile('index.html');\n});\napp.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });\n`,
        'utf8',
      );
    }

    const zipUrl = `/api/export/download/${encodeURIComponent(buildName)}`;
    const manifest: Record<string, unknown> = {
      projectName: buildName,
      engineVersion: '0.4.0',
      targetFramework: targetPlatform === 'DedicatedServer' ? 'Node.js 22 Headless WS' : 'net10.0',
      buildProfile,
      targetPlatform,
      multiTargetFlags,
      treeShake: treeShakeSummary,
      buildHash,
      incrementalReused,
      entryHtml: targetPlatform === 'DedicatedServer' ? 'orvex-dedicated-server.mjs' : 'index.html',
      entryPoint: targetPlatform === 'DedicatedServer' ? 'orvex-dedicated-server.mjs' : 'index.html',
      startScene: resolvedStartScene,
      standaloneBundled,
      zipFilename,
      zipUrl,
      dotnetStatus:
        targetPlatform === 'DedicatedServer'
          ? 'Node.js 22 Headless WebSocket Server (20Hz + LagComp + Docker)'
          : 'net10.0 (.csproj + ORVEX C# AST VM + Rapier3D)',
      exportedAt: new Date().toISOString(),
      fileCount: exportedFiles.length,
      scenes: sceneList,
      scripts: scriptList,
      assets: assetList,
      assetManifest,
      validationWarnings,
      files: exportedFiles.map((f) => f.path),
    };
    fs.writeFileSync(manifestOutPath, JSON.stringify(manifest, null, 2));

    // Bundle self-contained static ZIP archive deployable to itch.io / Cloudflare Pages / Vercel
    const zip = new JSZip();
    for (const f of collectFiles(outDir, outDir)) {
      if (f.path === zipFilename || f.path.endsWith('.meta')) continue;
      const abs = path.join(outDir, f.path);
      zip.file(f.path, fs.readFileSync(abs));
    }
    const zipBuffer = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: buildProfile === 'Release' ? 6 : 1 },
    });
    const zipOutPath = path.join(outDir, zipFilename);
    fs.writeFileSync(zipOutPath, zipBuffer);
    manifest.zipSizeBytes = zipBuffer.byteLength;
    fs.writeFileSync(manifestOutPath, JSON.stringify(manifest, null, 2));

    const relOutDir = path.relative(ORVEX_ROOT, outDir).replace(/\\/g, '/');
    res.json({
      ok: true,
      outputDir: relOutDir,
      exportDir: relOutDir,
      zipFilename,
      zipUrl,
      zipSizeBytes: zipBuffer.byteLength,
      previewUrl: `/player.html?scene=${encodeURIComponent(resolvedStartScene)}`,
      manifest,
    });
  });

  app.get('/api/export/download/:buildName', (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    const buildName = sanitizeSingleSegment(req.params.buildName, { allowDot: false, maxLength: 96 });
    const buildsDir = path.join(projectRoot, 'Builds');
    const zipPath = buildName
      ? resolveSafeChildPath(buildsDir, `${buildName}/${buildName}.zip`, { rejectHidden: true })
      : null;
    if (!buildName || !zipPath || !fs.existsSync(zipPath)) {
      res.status(404).json({ error: `Export archive not found for ${buildName || 'unknown'}` });
      return;
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${buildName}.zip"`);
    res.sendFile(zipPath);
  });

  // ===========================================================================
  // AI Copilot (Server-Side Gemini Interactions API via @google/genai)
  // ===========================================================================
  const GEMINI_MISSING_KEY_MSG =
    'Gemini AI is unavailable because GEMINI_API_KEY is not configured. Add it in Settings > Secrets.';
  let sharedGeminiClient: GoogleGenAI | null = null;
  let sharedGeminiKey = '';

  const getGeminiClient = () => {
    const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
    if (!apiKey) return null;
    if (sharedGeminiClient && sharedGeminiKey === apiKey) return sharedGeminiClient;
    sharedGeminiKey = apiKey;
    sharedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    return sharedGeminiClient;
  };

  const safeParseAiJson = (rawText: string | undefined): Record<string, unknown> => {
    const raw = (rawText ?? '{}').trim();
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    try {
      const parsed = JSON.parse(cleaned);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : { rawText: raw };
    } catch {
      return { rawText: raw, summary: cleaned.slice(0, 280) };
    }
  };

  const hydrateShaderNodes = (doc: Record<string, unknown>) => {
    if (Array.isArray(doc.nodes)) {
      doc.nodes = doc.nodes.map((node) => {
        if (node && typeof node === 'object') {
          const rec = { ...(node as Record<string, unknown>) };
          if (typeof rec.paramsJson === 'string' && rec.paramsJson.trim()) {
            try {
              rec.params = JSON.parse(rec.paramsJson);
            } catch {
              rec.params = {};
            }
          } else if (!rec.params) {
            rec.params = {};
          }
          delete rec.paramsJson;
          return rec;
        }
        return node;
      });
    }
    return doc;
  };

  const hydrateDiagnoseResult = (doc: Record<string, unknown>) => {
    if (Array.isArray(doc.recommendations)) {
      doc.recommendations = doc.recommendations.map((item) => {
        if (item && typeof item === 'object') {
          const rec = { ...(item as Record<string, unknown>) };
          if (typeof rec.payloadJson === 'string' && rec.payloadJson.trim()) {
            try {
              rec.payload = JSON.parse(rec.payloadJson);
            } catch {
              // ignore malformed payloadJson
            }
          }
          delete rec.payloadJson;
          return rec;
        }
        return item;
      });
    }
    return doc;
  };

  const runGeminiJsonInteraction = async (
    ai: GoogleGenAI,
    params: { input: string; systemInstruction: string; schema: Record<string, unknown> },
  ) => {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: params.input,
      system_instruction: params.systemInstruction,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: params.schema,
      },
    });
    return safeParseAiJson(interaction.output_text);
  };

  registerUpgradeRoutes(app, {
    getActiveDirs,
    ensureSafeChildPath,
    getGeminiClient,
    safeParseAiJson,
    execFileAsync,
    orvexRoot: ORVEX_ROOT,
  });

  registerWave1Routes(app, {
    getActiveDirs,
    orvexRoot: ORVEX_ROOT,
    sandboxRoot: SANDBOX_ROOT,
    collectFiles,
    classifyAssetCategory,
    ensureAssetMeta,
    suppressWatchPath,
    broadcastLiveSync: (payload, projectRoot) => {
      broadcastLiveSyncRef?.(payload, projectRoot);
    },
    loadHubProjects: () => loadHubRegistry().projects,
  });

  registerHorizonRoutes(app, {
    getActiveDirs,
    ensureSafeChildPath,
    getGeminiClient,
    safeParseAiJson,
  });

  const copilotHandler = async (req: express.Request, res: express.Response) => {
    const ai = getGeminiClient();
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const mode = typeof req.body?.mode === 'string' ? req.body.mode : 'scene';
    const context = typeof req.body?.context === 'string' ? req.body.context.slice(0, 4000) : '';
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }
    if (!ai) {
      res.status(503).json({ error: GEMINI_MISSING_KEY_MSG });
      return;
    }
    try {
      const systemInstruction =
        mode === 'shader'
          ? 'You are an ORVEX Shader Graph architect. Return strict JSON with keys: name, summary, nodes (array of {id, kind, title, x, y, paramsJson}), edges (array of {id, fromNodeId, fromPort, toNodeId, toPort}). Encode node parameters as a JSON string in paramsJson (e.g. "{\\"value\\":1.0}"). Valid kinds: Color, Float, Time, UV, UVTransform, Fresnel, Noise, SimplexNoise, Step, Smoothstep, Remap, MathAdd, MathMul, Dot, Power, Clamp, Lerp, Abs, OneMinus, CosWave, CustomFunction, SurfaceOutput.'
          : mode === 'script'
            ? 'You are an ORVEX C# 10 gameplay programmer. Return strict JSON with keys: className, filename (ending .cs), summary, code (valid C# class extending OrvexBehaviour with OnStart/OnUpdate(float dt)).'
            : mode === 'diagnose'
              ? 'You are an ORVEX Game Engine Optimization & Bug Diagnostics Specialist. Return strict JSON with keys: analysis, rootCause, estimatedGain, recommendations (array of {id, title, description, actionType, payloadJson}). Encode optional action payload as a JSON string in payloadJson.'
              : 'You are an ORVEX 3D Scene & Architecture Copilot. Return strict JSON with keys: summary, entities (array of {name, meshType, position:[x,y,z], rotation:[x,y,z], scale:[x,y,z], color:[r,g,b,1], metallic, roughness, emissiveStrength, addRigidbody, addSoftBody, addVehicle}), lightingTip. Valid meshType: Cube, Sphere, Plane, Cylinder, Capsule, Terrain, WaterPlane.';

      const copilotSchema: Record<string, unknown> =
        mode === 'shader'
          ? {
              type: 'object',
              properties: {
                name: { type: 'string' },
                summary: { type: 'string' },
                nodes: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      id: { type: 'string' },
                      kind: { type: 'string' },
                      title: { type: 'string' },
                      x: { type: 'number' },
                      y: { type: 'number' },
                      paramsJson: { type: 'string' },
                    },
                    required: ['id', 'kind', 'title', 'x', 'y'],
                  },
                },
                edges: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      id: { type: 'string' },
                      fromNodeId: { type: 'string' },
                      fromPort: { type: 'string' },
                      toNodeId: { type: 'string' },
                      toPort: { type: 'string' },
                    },
                    required: ['id', 'fromNodeId', 'fromPort', 'toNodeId', 'toPort'],
                  },
                },
              },
              required: ['name', 'summary', 'nodes', 'edges'],
            }
          : mode === 'script'
            ? {
                type: 'object',
                properties: {
                  className: { type: 'string' },
                  filename: { type: 'string' },
                  summary: { type: 'string' },
                  code: { type: 'string' },
                },
                required: ['className', 'filename', 'summary', 'code'],
              }
            : mode === 'diagnose'
              ? {
                  type: 'object',
                  properties: {
                    analysis: { type: 'string' },
                    rootCause: { type: 'string' },
                    estimatedGain: { type: 'string' },
                    recommendations: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          id: { type: 'string' },
                          title: { type: 'string' },
                          description: { type: 'string' },
                          actionType: { type: 'string' },
                          payloadJson: { type: 'string' },
                        },
                        required: ['id', 'title', 'description', 'actionType'],
                      },
                    },
                  },
                  required: ['analysis', 'rootCause', 'recommendations', 'estimatedGain'],
                }
              : {
                  type: 'object',
                  properties: {
                    summary: { type: 'string' },
                    lightingTip: { type: 'string' },
                    entities: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          name: { type: 'string' },
                          meshType: { type: 'string' },
                          position: { type: 'array', items: { type: 'number' } },
                          rotation: { type: 'array', items: { type: 'number' } },
                          scale: { type: 'array', items: { type: 'number' } },
                          color: { type: 'array', items: { type: 'number' } },
                          metallic: { type: 'number' },
                          roughness: { type: 'number' },
                          emissiveStrength: { type: 'number' },
                          addRigidbody: { type: 'boolean' },
                          addSoftBody: { type: 'boolean' },
                          addVehicle: { type: 'boolean' },
                        },
                        required: ['name', 'meshType', 'position', 'scale'],
                      },
                    },
                  },
                  required: ['summary', 'entities'],
                };

      let parsed = await runGeminiJsonInteraction(ai, {
        input: context ? `Context:\n${context}\n\nRequest:\n${prompt}` : prompt,
        systemInstruction,
        schema: copilotSchema,
      });
      if (mode === 'shader') parsed = hydrateShaderNodes(parsed);
      if (mode === 'diagnose') parsed = hydrateDiagnoseResult(parsed);
      res.json({ ok: true, mode, model: 'gemini-4-hydrogen', result: parsed });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gemini API request failed';
      res.status(502).json({ error: msg });
    }
  };

  app.post('/api/ai/copilot', copilotHandler);
  app.post('/api/ai-copilot', copilotHandler);

  app.post(['/api/ai/diagnose', '/api/ai-diagnose'], async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: GEMINI_MISSING_KEY_MSG });
      return;
    }
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const issues = Array.isArray(req.body?.issues) ? req.body.issues : [];
    const telemetry = req.body?.telemetry ?? {};
    const consoleErrors = Array.isArray(req.body?.consoleErrors) ? req.body.consoleErrors : [];
    const context = `Issues: ${JSON.stringify(issues)}\nTelemetry: ${JSON.stringify(telemetry)}\nConsoleErrors: ${JSON.stringify(consoleErrors)}\n${prompt}`;

    try {
      const parsed = hydrateDiagnoseResult(
        await runGeminiJsonInteraction(ai, {
          input: context || 'Scan engine profile and suggest optimizations',
          systemInstruction:
            'You are an ORVEX Game Engine Optimization & Bug Diagnostics Specialist. Return strict JSON with keys: analysis, rootCause, recommendations (array of {id, title, description, actionType: "applyQualityPreset"|"mergeMeshes"|"reduceParticles"|"optimizeShadows"|"fixScript", payloadJson}), estimatedGain.',
          schema: {
            type: 'object',
            properties: {
              analysis: { type: 'string' },
              rootCause: { type: 'string' },
              estimatedGain: { type: 'string' },
              recommendations: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    title: { type: 'string' },
                    description: { type: 'string' },
                    actionType: { type: 'string' },
                    payloadJson: { type: 'string' },
                  },
                  required: ['id', 'title', 'description', 'actionType'],
                },
              },
            },
            required: ['analysis', 'rootCause', 'recommendations', 'estimatedGain'],
          },
        }),
      );
      res.json({ ok: true, source: 'gemini-4-hydrogen', result: parsed });
    } catch (err: unknown) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Gemini diagnostics request failed' });
    }
  });

  app.post('/api/ai/generate-entity', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: GEMINI_MISSING_KEY_MSG });
      return;
    }
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }
    try {
      const blueprint = await runGeminiJsonInteraction(ai, {
        input: `Generate a 3D prefab assembly for: ${prompt}`,
        systemInstruction:
          'Return strict JSON: { name, summary, parts: [{ name, meshType: "Cube"|"Sphere"|"Cylinder"|"Capsule"|"Plane", position:[x,y,z], rotation:[x,y,z], scale:[x,y,z], albedo:[r,g,b,1], metallic, roughness, emissive:[r,g,b], emissiveStrength }] }',
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            summary: { type: 'string' },
            parts: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  meshType: { type: 'string' },
                  position: { type: 'array', items: { type: 'number' } },
                  rotation: { type: 'array', items: { type: 'number' } },
                  scale: { type: 'array', items: { type: 'number' } },
                  albedo: { type: 'array', items: { type: 'number' } },
                  metallic: { type: 'number' },
                  roughness: { type: 'number' },
                  emissive: { type: 'array', items: { type: 'number' } },
                  emissiveStrength: { type: 'number' },
                },
                required: ['name', 'meshType', 'position', 'scale'],
              },
            },
          },
          required: ['name', 'summary', 'parts'],
        },
      });
      res.json({ ok: true, model: 'gemini-4-hydrogen', blueprint });
    } catch (err: unknown) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Gemini API error' });
    }
  });

  app.post('/api/ai/generate-shader', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: GEMINI_MISSING_KEY_MSG });
      return;
    }
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }
    try {
      const graph = hydrateShaderNodes(
        await runGeminiJsonInteraction(ai, {
          input: `Design a PBR shader graph for: ${prompt}`,
          systemInstruction:
            'Return strict JSON for ShaderGraphDocument: { name, nodes: [{id, kind, title, x, y, paramsJson}], edges: [{id, fromNodeId, fromPort, toNodeId, toPort}] }. Always include one SurfaceOutput node with id "n_out". Encode parameters as a JSON string in paramsJson.',
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              nodes: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    kind: { type: 'string' },
                    title: { type: 'string' },
                    x: { type: 'number' },
                    y: { type: 'number' },
                    paramsJson: { type: 'string' },
                  },
                  required: ['id', 'kind', 'title', 'x', 'y'],
                },
              },
              edges: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    fromNodeId: { type: 'string' },
                    fromPort: { type: 'string' },
                    toNodeId: { type: 'string' },
                    toPort: { type: 'string' },
                  },
                  required: ['id', 'fromNodeId', 'fromPort', 'toNodeId', 'toPort'],
                },
              },
            },
            required: ['name', 'nodes', 'edges'],
          },
        }),
      );
      res.json({ ok: true, model: 'gemini-4-hydrogen', graph });
    } catch (err: unknown) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Gemini API error' });
    }
  });

  app.post('/api/ai/generate-script', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: GEMINI_MISSING_KEY_MSG });
      return;
    }
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }
    try {
      const script = await runGeminiJsonInteraction(ai, {
        input: `Write an ORVEX C# script for: ${prompt}`,
        systemInstruction:
          'Return strict JSON: { className, filename, summary, code }. Code must use ORVEX; public class <Name> : OrvexBehaviour with OnStart() and OnUpdate(float dt).',
        schema: {
          type: 'object',
          properties: {
            className: { type: 'string' },
            filename: { type: 'string' },
            summary: { type: 'string' },
            code: { type: 'string' },
          },
          required: ['className', 'filename', 'summary', 'code'],
        },
      });
      res.json({ ok: true, model: 'gemini-4-hydrogen', script });
    } catch (err: unknown) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Gemini API error' });
    }
  });

  // ===========================================================================
  // Cloud Project Vault, Player State Sync & Asset Store
  // ===========================================================================
  const getVaultDir = (projectName: string) => {
    const safeProj = projectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'SandboxProject';
    const dir = path.join(ORVEX_ROOT, '.cloud_vault', safeProj);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  };

  app.get('/api/cloud/vault', (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    const projectName = path.basename(projectRoot);
    const vaultDir = getVaultDir(projectName);
    const files = fs
      .readdirSync(vaultDir)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .reverse();
    const snapshots = files.map((f) => {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(vaultDir, f), 'utf8'));
        return {
          id: parsed.id || f.replace(/\.json$/, ''),
          label: parsed.label || f,
          projectName: parsed.projectName || projectName,
          sceneName: parsed.sceneName || 'MainScene.orvexscene',
          entityCount: Array.isArray(parsed.scene?.entities) ? parsed.scene.entities.length : 0,
          createdAt: parsed.createdAt || new Date().toISOString(),
          sizeBytes: fs.statSync(path.join(vaultDir, f)).size,
        };
      } catch {
        return null;
      }
    }).filter(Boolean);
    res.json({ ok: true, projectName, snapshots });
  });

  app.post('/api/cloud/vault', (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    const projectName = path.basename(projectRoot);
    const vaultDir = getVaultDir(projectName);
    const rawLabel = req.body?.label ?? req.body?.title;
    const label = typeof rawLabel === 'string' && rawLabel.trim() ? rawLabel.trim() : 'Cloud Snapshot';
    const scene = req.body?.scene ?? req.body?.sceneDoc;
    const rawSceneName = req.body?.sceneName ?? req.body?.startScene;
    const sceneName = typeof rawSceneName === 'string' && rawSceneName.trim() ? rawSceneName.trim() : 'MainScene.orvexscene';
    if (!scene || !Array.isArray(scene.entities)) {
      res.status(400).json({ error: 'Valid scene payload required' });
      return;
    }
    const id = `snap_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
    const snapshot = {
      id,
      label,
      projectName,
      sceneName,
      createdAt: new Date().toISOString(),
      scene,
    };
    fs.writeFileSync(path.join(vaultDir, `${id}.json`), JSON.stringify(snapshot, null, 2), 'utf8');
    res.json({
      ok: true,
      snapshot: {
        id,
        label,
        projectName,
        sceneName,
        entityCount: scene.entities.length,
        createdAt: snapshot.createdAt,
      },
    });
  });

  app.post('/api/cloud/vault/restore', (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    const projectName = path.basename(projectRoot);
    const vaultDir = getVaultDir(projectName);
    const id = typeof req.body?.id === 'string' ? path.basename(req.body.id) : '';
    const filePath = ensureSafeChildPath(vaultDir, id.endsWith('.json') ? id : `${id}.json`);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Cloud snapshot not found' });
      return;
    }
    const parsed = readJsonFileSafe<{ scene?: unknown; sceneName?: string; label?: string }>(filePath);
    if (!parsed.ok) {
      res.status(422).json({ error: `Corrupt cloud snapshot JSON: ${parsed.error}` });
      return;
    }
    res.json({ ok: true, scene: parsed.data.scene, sceneName: parsed.data.sceneName, label: parsed.data.label });
  });

  app.get('/api/cloud/save', (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    const savesDir = path.join(ORVEX_ROOT, '.cloud_vault', 'saves');
    fs.mkdirSync(savesDir, { recursive: true });
    const safeProj = path.basename(projectRoot).replace(/[^a-zA-Z0-9_-]/g, '_');
    const slot = typeof req.query.slot === 'string' ? req.query.slot.replace(/[^a-zA-Z0-9_-]/g, '') : 'slot1';
    const saveFile = path.join(savesDir, `${safeProj}_${slot}.json`);
    if (!fs.existsSync(saveFile)) {
      res.json({ ok: true, exists: false, state: null });
      return;
    }
    const parsed = readJsonFileSafe(saveFile);
    if (!parsed.ok) {
      res.status(422).json({ error: `Corrupt cloud save JSON: ${parsed.error}` });
      return;
    }
    res.json({ ok: true, exists: true, state: parsed.data });
  });

  app.post('/api/cloud/save', (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    const savesDir = path.join(ORVEX_ROOT, '.cloud_vault', 'saves');
    fs.mkdirSync(savesDir, { recursive: true });
    const safeProj = path.basename(projectRoot).replace(/[^a-zA-Z0-9_-]/g, '_');
    const slot = typeof req.body?.slot === 'string' ? req.body.slot.replace(/[^a-zA-Z0-9_-]/g, '') : 'slot1';
    const payload = {
      slot,
      projectName: path.basename(projectRoot),
      savedAt: new Date().toISOString(),
      playerState: req.body?.state ?? {},
    };
    fs.writeFileSync(path.join(savesDir, `${safeProj}_${slot}.json`), JSON.stringify(payload, null, 2), 'utf8');
    res.json({ ok: true, savedAt: payload.savedAt, slot });
  });

  const STORE_CATALOG = [
    {
      id: 'pkg_scifi_beacon',
      name: 'Orbital Beacon Prefab',
      category: 'Prefab',
      author: 'ORVEX Studio',
      version: '1.2.0',
      sizeKb: 14,
      description: 'Anodized metallic beacon tower with emissive ring and point light.',
      filename: 'OrbitalBeacon.orvexprefab',
      subfolder: 'Prefabs',
      content: JSON.stringify({
        version: 1,
        name: 'OrbitalBeacon',
        rootEntityId: 'store_beacon_root',
        createdAt: '2026-01-01T00:00:00Z',
        entities: [
          {
            id: 'store_beacon_root',
            name: 'OrbitalBeacon',
            tag: 'Prop',
            active: true,
            parentId: null,
            transform: { position: [0, 1.2, 0], rotation: [0, 0, 0], scale: [0.9, 2.4, 0.9] },
            meshRenderer: {
              enabled: true,
              meshType: 'Cylinder',
              meshAssetPath: '',
              materialAssetPath: '',
              albedoTexturePath: '',
              albedoColor: [0.22, 0.28, 0.36, 1],
              metallic: 0.78,
              roughness: 0.28,
              clearcoat: 0.35,
              normalStrength: 1,
              textureTiling: [1, 1],
              emissiveColor: [0.2, 0.75, 0.98],
              emissiveStrength: 1.4,
              castShadows: true,
              receiveShadows: true,
              doubleSided: false,
            },
            pointLight: {
              enabled: true,
              color: [0.2, 0.78, 1.0],
              intensity: 4.5,
              range: 14,
              castShadows: false,
            },
          },
        ],
      }, null, 2),
    },
    {
      id: 'pkg_vehicle_chass',
      name: 'Rally Buggy Vehicle Prefab',
      category: 'Prefab',
      author: 'ORVEX Physics',
      version: '2.0.0',
      sizeKb: 18,
      description: '4-wheel suspension chassis configured with VehicleComponent and RigidBody.',
      filename: 'RallyBuggy.orvexprefab',
      subfolder: 'Prefabs',
      content: JSON.stringify({
        version: 1,
        name: 'RallyBuggy',
        rootEntityId: 'store_buggy_root',
        createdAt: '2026-01-01T00:00:00Z',
        entities: [
          {
            id: 'store_buggy_root',
            name: 'RallyBuggy',
            tag: 'Vehicle',
            active: true,
            parentId: null,
            transform: { position: [0, 0.9, 0], rotation: [0, 0, 0], scale: [1.8, 0.8, 3.2] },
            meshRenderer: {
              enabled: true,
              meshType: 'Cube',
              meshAssetPath: '',
              materialAssetPath: '',
              albedoTexturePath: '',
              albedoColor: [0.94, 0.42, 0.21, 1],
              metallic: 0.45,
              roughness: 0.32,
              clearcoat: 0.65,
              normalStrength: 1,
              textureTiling: [1, 1],
              emissiveColor: [0, 0, 0],
              emissiveStrength: 0,
              castShadows: true,
              receiveShadows: true,
              doubleSided: false,
            },
            vehicle: {
              enabled: true,
              engineForce: 1800,
              brakeForce: 90,
              maxSteerDeg: 32,
              suspensionStiffness: 42,
              suspensionDamping: 5.5,
              suspensionRestLength: 0.45,
              wheelRadius: 0.38,
              gearRatio: 3.4,
              currentSpeedKmh: 0,
            },
          },
        ],
      }, null, 2),
    },
    {
      id: 'pkg_turret_cs',
      name: 'AutoTurretAI.cs Controller',
      category: 'Script',
      author: 'ORVEX AI',
      version: '1.1.0',
      sizeKb: 6,
      description: 'C# target tracking & burst cooldown controller for defense turrets.',
      filename: 'AutoTurretAI.cs',
      subfolder: 'Scripts',
      content: `using ORVEX;

public class AutoTurretAI : OrvexBehaviour
{
    public float SweepSpeed = 35.0f;
    public float PulseAmplitude = 0.25f;

    public override void OnStart()
    {
        Debug.Log("AutoTurretAI initialized on " + Entity.Name);
    }

    public override void OnUpdate(float dt)
    {
        Transform.Rotation.y += SweepSpeed * dt;
        Transform.Position.y += Mathf.Sin(Time.Elapsed * 2.0f) * PulseAmplitude * dt;
    }
}
`,
    },
    {
      id: 'pkg_titanium_mat',
      name: 'Brushed Titanium PBR Material',
      category: 'Material',
      author: 'ORVEX Materials',
      version: '1.0.0',
      sizeKb: 4,
      description: 'High-metalness anisotropic alloy preset ready for Shader Graph.',
      filename: 'BrushedTitanium.orvexmat',
      subfolder: 'Materials',
      content: JSON.stringify({
        name: 'BrushedTitanium',
        albedoColor: [0.68, 0.72, 0.78, 1.0],
        metallic: 0.92,
        roughness: 0.26,
        clearcoat: 0.18,
      }, null, 2),
    },
  ];

  app.get('/api/store/catalog', (_req, res) => {
    res.json({
      ok: true,
      items: STORE_CATALOG.map(({ content: _c, ...meta }) => meta),
    });
  });

  app.post('/api/store/install', (req, res) => {
    const { assetsDir } = getActiveDirs(req);
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    const item = STORE_CATALOG.find((p) => p.id === id);
    if (!item) {
      res.status(404).json({ error: 'Store package not found' });
      return;
    }
    const destDir = ensureSafeChildPath(assetsDir, item.subfolder);
    const destFile = destDir ? ensureSafeChildPath(destDir, item.filename) : null;
    if (!destDir || !destFile) {
      res.status(400).json({ error: 'Invalid destination path' });
      return;
    }
    fs.mkdirSync(destDir, { recursive: true });
    fs.writeFileSync(destFile, item.content, 'utf8');
    ensureAssetMeta(destFile);
    res.json({
      ok: true,
      id: item.id,
      assetPath: `Assets/${item.subfolder}/${item.filename}`,
      category: item.category,
    });
  });

  // ===========================================================================
  // Emscripten C++20 / WebAssembly Build & CI Pipeline Export
  // ===========================================================================
  app.post('/api/export/wasm', async (req, res) => {
    const { projectRoot, assetsDir, scenesDir } = getActiveDirs(req);
    const rawName = typeof req.body?.buildName === 'string' && req.body.buildName.trim()
      ? req.body.buildName.trim()
      : `${path.basename(projectRoot)}_wasm`;
    const buildName = rawName.replace(/[^a-zA-Z0-9_.-]/g, '_');
    const outDir = path.join(projectRoot, 'Builds', buildName);
    fs.mkdirSync(outDir, { recursive: true });

    const engineCppFiles = collectFiles(path.join(ORVEX_ROOT, 'Engine'), ORVEX_ROOT)
      .filter((f) => f.path.endsWith('.cpp') || f.path.endsWith('.h'))
      .map((f) => f.path);

    let emccAvailable = false;
    let emccVersion = 'not installed in host PATH (CMakeLists.emscripten.txt + WASM loader generated)';
    try {
      const { stdout } = await execFileAsync('emcc', ['--version'], { timeout: 4000 });
      emccAvailable = true;
      emccVersion = stdout.split('\n')[0]?.trim() || 'emcc detected';
    } catch {
      emccAvailable = false;
    }

    const relToAssets = path.relative(outDir, assetsDir).replace(/\\/g, '/');
    const relToScenes = path.relative(outDir, scenesDir).replace(/\\/g, '/');

    const cmakeEmscripten = `# Auto-generated by ORVEX Emscripten WebAssembly Export Pipeline
cmake_minimum_required(VERSION 3.20)
project(${buildName} LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_subdirectory("\${CMAKE_CURRENT_SOURCE_DIR}/../../.." orvex_root_build)

if(TARGET OrvexRuntime)
  set_target_properties(OrvexRuntime PROPERTIES
    OUTPUT_NAME "OrvexRuntime"
    SUFFIX ".js"
    LINK_FLAGS "-s USE_WEBGL2=1 -s FULL_ES3=1 -s WASM=1 -s MODULARIZE=1 -s EXPORT_NAME='createOrvexRuntimeModule' -s ALLOW_MEMORY_GROWTH=1 -s EXPORTED_RUNTIME_METHODS=['ccall','cwrap','FS'] --preload-file ${relToAssets}@/Assets --preload-file ${relToScenes}@/Scenes"
  )
endif()
`;

    const loaderJs = `// ORVEX WebAssembly Runtime Bridge (${buildName})
export async function bootOrvexWasm(canvasId = 'orvex-wasm-canvas', options = {}) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) throw new Error('Canvas element not found: ' + canvasId);
  const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 / OpenGL ES 3.0 unavailable');

  const basePath = typeof options.basePath === 'string' ? options.basePath.replace(/\\/$/, '') : '.';
  const jsUrl = basePath + '/OrvexRuntime.js';
  const wasmUrl = basePath + '/OrvexRuntime.wasm';

  // Prefer Emscripten MODULARIZE=1 factory when OrvexRuntime.js is served alongside
  try {
    const mod = await import(/* @vite-ignore */ jsUrl);
    const factory = mod.default || mod.createOrvexRuntimeModule || globalThis.createOrvexRuntimeModule;
    if (typeof factory === 'function') {
      const runtime = await factory({
        canvas,
        locateFile: (file) => basePath + '/' + file,
        arguments: options.args || ['--scene', options.startScene || 'MainScene.orvexscene'],
      });
      return { ready: true, instantiated: true, mode: 'emscripten-module', webgl2: true, buildName: '${buildName}', runtime };
    }
  } catch {
    // Fallback to direct WebAssembly.instantiateStreaming if standalone .wasm is deployed
  }

  const response = await fetch(wasmUrl);
  if (!response.ok) {
    throw new Error('WASM binary not found at ' + wasmUrl + ' — run emcmake cmake -B build-wasm -S ORVEX && cmake --build build-wasm');
  }
  const result = await WebAssembly.instantiateStreaming(response, {
    env: {
      memory: new WebAssembly.Memory({ initial: 256, maximum: 4096 }),
    },
  });
  return {
    ready: true,
    instantiated: true,
    mode: 'wasm-streaming',
    webgl2: true,
    buildName: '${buildName}',
    instance: result.instance,
  };
}
`;

    const ciYaml = `name: ORVEX CI (C++20 + WebAssembly + Web)
on: [push, pull_request]
jobs:
  build-web:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '22' }
      - run: npm ci && npm run lint && npm test && npm run build
  build-cpp-wasm:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: mymindstorm/setup-emsdk@v14
      - run: emcmake cmake -B build-wasm -S ORVEX && cmake --build build-wasm -j
`;

    fs.writeFileSync(path.join(outDir, 'CMakeLists.emscripten.txt'), cmakeEmscripten, 'utf8');
    fs.writeFileSync(path.join(outDir, 'orvex_wasm_loader.js'), loaderJs, 'utf8');
    fs.writeFileSync(path.join(outDir, 'orvex_ci.yml'), ciYaml, 'utf8');

    const generatedFiles = ['CMakeLists.emscripten.txt', 'orvex_wasm_loader.js', 'orvex_ci.yml'];
    let compiledWasm = false;
    let compileLog = '';

    if (emccAvailable) {
      const wasmBuildTmp = path.join(outDir, 'wasm-build');
      fs.mkdirSync(wasmBuildTmp, { recursive: true });
      try {
        const cfg = await execFileAsync(
          'emcmake',
          [
            'cmake',
            '-B',
            wasmBuildTmp,
            '-S',
            ORVEX_ROOT,
            '-DCMAKE_BUILD_TYPE=Release',
            `-DORVEX_ASSETS_DIR=${assetsDir}`,
            `-DORVEX_SCENES_DIR=${scenesDir}`,
          ],
          { cwd: outDir, timeout: 60000 },
        );
        const bld = await execFileAsync(
          'cmake',
          ['--build', wasmBuildTmp, '--target', 'OrvexRuntime', '-j'],
          { cwd: outDir, timeout: 120000 },
        );
        compileLog = `${cfg.stdout}\n${bld.stdout}`;
        for (const artifact of ['OrvexRuntime.js', 'OrvexRuntime.wasm', 'OrvexRuntime.data']) {
          const builtPath = path.join(wasmBuildTmp, 'Runtime', artifact);
          const rootBuiltPath = path.join(wasmBuildTmp, artifact);
          const src = fs.existsSync(builtPath) ? builtPath : fs.existsSync(rootBuiltPath) ? rootBuiltPath : null;
          if (src) {
            fs.copyFileSync(src, path.join(outDir, artifact));
            generatedFiles.push(artifact);
          }
        }
        compiledWasm = generatedFiles.includes('OrvexRuntime.wasm');
      } catch (err: unknown) {
        const e = err as { stdout?: string; stderr?: string; message?: string };
        compileLog = `${e.stdout || ''}\n${e.stderr || ''}\n${e.message || ''}`.trim();
      }
    }

    const wasmManifest = {
      buildName,
      cppStandard: 'C++20',
      emccAvailable,
      emccVersion,
      compiledWasm,
      ...(compileLog ? { compileLog: compileLog.slice(0, 4000) } : {}),
      cppSourceCount: engineCppFiles.filter((p) => p.endsWith('.cpp')).length,
      headerCount: engineCppFiles.filter((p) => p.endsWith('.h')).length,
      generatedFiles,
      exportedAt: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(outDir, 'WasmManifest.json'), JSON.stringify(wasmManifest, null, 2), 'utf8');

    res.json({
      ok: true,
      outputDir: path.relative(ORVEX_ROOT, outDir).replace(/\\/g, '/'),
      wasmManifest,
    });
  });

  app.post('/api/export/patch', (req, res) => {
    const { projectRoot, assetsDir, scenesDir } = getActiveDirs(req);
    const fromVersion = typeof req.body?.fromVersion === 'string' ? req.body.fromVersion : '1.0.0';
    const toVersion = typeof req.body?.toVersion === 'string' ? req.body.toVersion : '1.0.1';
    const prevManifest = Array.isArray(req.body?.prevFiles) ? req.body.prevFiles : [];
    const currentFiles = [
      ...collectFiles(assetsDir, projectRoot),
      ...collectFiles(scenesDir, projectRoot),
    ].map((f) => {
      const full = path.join(projectRoot, f.path);
      const sha256 = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
      return { path: f.path, sha256, sizeBytes: f.size };
    });
    const delta = buildBinaryDeltaPatch(prevManifest, currentFiles, fromVersion, toVersion);
    res.json({ ok: true, patch: delta });
  });

  app.post('/api/net/matchmake', (req, res) => {
    const tickets = Array.isArray(req.body?.tickets) ? req.body.tickets : [];
    const teamSize = Math.max(2, Math.min(8, Number(req.body?.teamSize ?? 2)));
    const result = matchPlayersByEloAndPing(tickets, teamSize, Date.now());
    res.json({ ok: true, ...result });
  });

  // Dedicated Multiplayer Netcode Hub (separated cleanly from Editor /ws/sync)
  const netcodeHub = new DedicatedNetcodeHub();
  const netcodeSockets = new Map<
    WebSocket,
    { roomId: string; peerId: string }
  >();

  app.get('/api/netcode/rooms', (_req, res) => {
    res.json({
      rooms: netcodeHub.listRooms(),
      connectedPeers: netcodeSockets.size,
      tickRateHz: 20,
    });
  });

  app.post('/api/netcode/rooms', (req, res) => {
    const rawRoom = typeof req.body?.roomId === 'string' ? req.body.roomId : 'arena-1';
    const room = netcodeHub.getOrCreateRoom(rawRoom, {
      roomName: typeof req.body?.roomName === 'string' ? req.body.roomName : undefined,
      sceneName: typeof req.body?.sceneName === 'string' ? req.body.sceneName : undefined,
      maxPlayers: typeof req.body?.maxPlayers === 'number' ? req.body.maxPlayers : undefined,
      tickRateHz: typeof req.body?.tickRateHz === 'number' ? req.body.tickRateHz : undefined,
      isPublic: typeof req.body?.isPublic === 'boolean' ? req.body.isPublic : true,
      recordingReplay: typeof req.body?.recordingReplay === 'boolean' ? req.body.recordingReplay : undefined,
    });
    res.json({
      ok: true,
      ...room.metadata,
      peerCount: room.getPeerCount(),
      tick: room.getTick(),
    });
  });

  app.delete('/api/netcode/rooms/:roomId', (req, res) => {
    const roomId = String(req.params.roomId || '');
    if (roomId === 'arena-1') {
      res.status(400).json({ error: 'Cannot delete default arena-1 room' });
      return;
    }
    for (const [sock, meta] of netcodeSockets.entries()) {
      if (meta.roomId === roomId) {
        sock.close(1000, 'Room closed');
        netcodeSockets.delete(sock);
      }
    }
    const deleted = netcodeHub.deleteRoom(roomId);
    res.json({ ok: deleted, roomId });
  });

  app.get('/api/netcode/replays', (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    const replaysDir = path.join(projectRoot, 'Replays');
    fs.mkdirSync(replaysDir, { recursive: true });
    const files = fs
      .readdirSync(replaysDir)
      .filter((f) => f.endsWith('.orvexreplay'))
      .sort()
      .reverse();
    const replays = files.map((filename) => {
      const full = path.join(replaysDir, filename);
      const stat = fs.statSync(full);
      let meta: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
        meta = {
          id: parsed.id,
          name: parsed.name,
          roomId: parsed.roomId,
          sceneName: parsed.sceneName,
          durationMs: parsed.durationMs,
          frameCount: Array.isArray(parsed.frames) ? parsed.frames.length : 0,
          recordedAt: parsed.recordedAt,
        };
      } catch {
        // ignore corrupt header
      }
      return {
        filename,
        sizeBytes: stat.size,
        ...meta,
      };
    });
    res.json({ replays });
  });

  app.post('/api/netcode/replays', (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    const replaysDir = path.join(projectRoot, 'Replays');
    fs.mkdirSync(replaysDir, { recursive: true });
    const replay = req.body?.replay;
    if (!replay || typeof replay !== 'object' || !Array.isArray(replay.frames)) {
      res.status(400).json({ error: 'Valid .orvexreplay payload with frames array required' });
      return;
    }
    const rawId = String(replay.id || `replay-${Date.now().toString(36)}`).replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = rawId.endsWith('.orvexreplay') ? rawId : `${rawId}.orvexreplay`;
    const target = ensureSafeChildPath(replaysDir, filename);
    if (!target) {
      res.status(400).json({ error: 'Invalid replay filename' });
      return;
    }
    writeFileAtomic(target, JSON.stringify(replay, null, 2));
    res.json({
      ok: true,
      filename,
      path: `Replays/${filename}`,
      frameCount: replay.frames.length,
    });
  });

  app.get('/api/netcode/replays/:filename', (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    const replaysDir = path.join(projectRoot, 'Replays');
    const target = ensureSafeChildPath(replaysDir, path.basename(req.params.filename || ''));
    if (!target || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Replay file not found' });
      return;
    }
    const parsed = readJsonFileSafe(target);
    if (!parsed.ok) {
      res.status(422).json({ error: `Corrupt replay JSON: ${parsed.error}` });
      return;
    }
    res.json(parsed.data);
  });

  app.delete('/api/netcode/replays/:filename', (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    const replaysDir = path.join(projectRoot, 'Replays');
    const target = ensureSafeChildPath(replaysDir, path.basename(req.params.filename || ''));
    if (!target || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Replay file not found' });
      return;
    }
    fs.unlinkSync(target);
    res.json({ ok: true });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/player.html', (_req, res) => {
      res.sendFile(path.join(distDir, 'player.html'));
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const netcodeWss = new WebSocketServer({ noServer: true });
  interface SyncPeerRecord {
    clientId: string;
    clientKind: 'web' | 'native-cpp';
    displayName: string;
    color: string;
    projectRoot: string;
    sceneName: string;
    selectedEntityId: string | null;
    cursorWorldPos: [number, number, number] | null;
    lastSeenAt: number;
  }
  interface RoomLockRecord {
    clientId: string;
    displayName: string;
    lockedAt: number;
  }
  const liveClients = new Map<WebSocket, SyncPeerRecord>();
  const PEER_COLORS = ['#F97316', '#38BDF8', '#34D399', '#A78BFA', '#F43F5E', '#FBBF24'];
  let peerSeq = 0;

  const normalizeRoomProject = (raw: unknown): string => {
    if (typeof raw === 'string' && raw.trim()) {
      const safe = resolveInsideWorkspace(raw.trim());
      if (safe) return path.resolve(safe);
      const token = sanitizeSingleSegment(raw.trim(), { allowDot: false, maxLength: 64 });
      if (token) return `room:${token}`;
    }
    return path.resolve(activeProjectRoot);
  };
  const makeRoomKey = (projectRoot: string, sceneName: string): string =>
    `${projectRoot || path.resolve(activeProjectRoot)}::${sceneName || 'MainScene.orvexscene'}`;

  broadcastLiveSyncRef = (payload: Record<string, unknown>, targetProjectRoot?: string) => {
    const serialized = JSON.stringify({
      ...payload,
      serverTimeMs: Date.now(),
    });
    const scopedRoot = targetProjectRoot ? path.resolve(targetProjectRoot) : null;
    for (const [client, peer] of liveClients.entries()) {
      if (client.readyState !== WebSocket.OPEN) continue;
      if (scopedRoot && peer.projectRoot !== scopedRoot) continue;
      client.send(serialized);
    }
  };

  const LOCK_TTL_MS = 90_000;
  const roomEntityLocks = new Map<string, Map<string, RoomLockRecord>>();
  const sceneRevisions = new Map<string, number>();
  const latestSceneSnapshots = new Map<string, unknown>();

  const getRoomLocks = (roomKey: string): Map<string, RoomLockRecord> => {
    let map = roomEntityLocks.get(roomKey);
    if (!map) {
      map = new Map<string, RoomLockRecord>();
      roomEntityLocks.set(roomKey, map);
    }
    return map;
  };

  const purgeExpiredLocks = (roomKey?: string) => {
    const now = Date.now();
    let changed = false;
    const keys = roomKey ? [roomKey] : Array.from(roomEntityLocks.keys());
    for (const key of keys) {
      const map = roomEntityLocks.get(key);
      if (!map) continue;
      for (const [entId, lock] of map.entries()) {
        if (now - lock.lockedAt > LOCK_TTL_MS) {
          map.delete(entId);
          changed = true;
        }
      }
      if (map.size === 0) roomEntityLocks.delete(key);
    }
    return changed;
  };

  const releasePeerLocksInRoom = (roomKey: string, clientId: string): boolean => {
    const map = roomEntityLocks.get(roomKey);
    if (!map) return false;
    let removed = false;
    for (const [entId, lock] of map.entries()) {
      if (lock.clientId === clientId) {
        map.delete(entId);
        removed = true;
      }
    }
    if (map.size === 0) roomEntityLocks.delete(roomKey);
    return removed;
  };

  const broadcastPresence = (roomKey: string) => {
    purgeExpiredLocks(roomKey);
    const peers: SyncPeerRecord[] = [];
    for (const peer of liveClients.values()) {
      if (makeRoomKey(peer.projectRoot, peer.sceneName) === roomKey) {
        peers.push(peer);
      }
    }
    const locks = Object.fromEntries((roomEntityLocks.get(roomKey) ?? new Map()).entries());
    const packet = JSON.stringify({
      type: 'presence:update',
      clientId: 'server',
      peerCount: peers.length,
      peers,
      locks,
      revision: sceneRevisions.get(roomKey) ?? 0,
      serverTimeMs: Date.now(),
      timestamp: Date.now(),
    });
    for (const [client, peer] of liveClients.entries()) {
      if (client.readyState === WebSocket.OPEN && makeRoomKey(peer.projectRoot, peer.sceneName) === roomKey) {
        client.send(packet);
      }
    }
  };

  wss.on('connection', (ws, req) => {
    ws.on('error', () => {});
    peerSeq += 1;
    const reqUrl = new URL(req.url || '/ws/sync', 'http://localhost');
    const assignedClientId = `peer-${peerSeq}-${crypto.randomBytes(3).toString('hex')}`;
    const initialProjectRoot = normalizeRoomProject(reqUrl.searchParams.get('projectRoot'));
    const initialSceneName = (reqUrl.searchParams.get('sceneName') || 'MainScene.orvexscene').slice(0, 128);
    const peerRecord: SyncPeerRecord = {
      clientId: assignedClientId,
      clientKind: 'web',
      displayName: `Creator ${peerSeq}`,
      color: PEER_COLORS[(peerSeq - 1) % PEER_COLORS.length],
      projectRoot: initialProjectRoot,
      sceneName: initialSceneName,
      selectedEntityId: null,
      cursorWorldPos: null,
      lastSeenAt: Date.now(),
    };
    liveClients.set(ws, peerRecord);
    const initialRoomKey = makeRoomKey(peerRecord.projectRoot, peerRecord.sceneName);
    ws.send(
      JSON.stringify({
        type: 'sync:hello',
        clientId: 'server',
        assignedClientId,
        peerCount: Array.from(liveClients.values()).filter(
          (p) => makeRoomKey(p.projectRoot, p.sceneName) === initialRoomKey,
        ).length,
        locks: Object.fromEntries((roomEntityLocks.get(initialRoomKey) ?? new Map()).entries()),
        revision: sceneRevisions.get(initialRoomKey) ?? 0,
        serverTimeMs: Date.now(),
        timestamp: Date.now(),
        payload: { activeProjectRoot: peerRecord.projectRoot, connectedClients: liveClients.size },
      }),
    );
    broadcastPresence(initialRoomKey);

    ws.on('message', (raw) => {
      try {
        const text = raw.toString();
        if (text.length > 8 * 1024 * 1024) return;
        const parsed = JSON.parse(text) as Record<string, unknown>;
        if (!parsed || typeof parsed.type !== 'string') return;
        const peer = liveClients.get(ws);
        if (!peer) return;

        const prevRoomKey = makeRoomKey(peer.projectRoot, peer.sceneName);
        // Never allow clients to spoof or overwrite their server-assigned clientId
        if (parsed.clientKind === 'native-cpp' || parsed.clientKind === 'web') {
          peer.clientKind = parsed.clientKind;
        }
        if (typeof parsed.displayName === 'string' && parsed.displayName.trim()) {
          peer.displayName = parsed.displayName.trim().slice(0, 24);
        }
        if (typeof parsed.color === 'string' && parsed.color.startsWith('#')) {
          peer.color = parsed.color.slice(0, 16);
        }
        if (typeof parsed.projectRoot === 'string' && parsed.projectRoot.trim()) {
          peer.projectRoot = normalizeRoomProject(parsed.projectRoot);
        } else if (typeof parsed.projectName === 'string' && parsed.projectName.trim() && !peer.projectRoot) {
          peer.projectRoot = normalizeRoomProject(parsed.projectName);
        }
        if (typeof parsed.sceneName === 'string' && parsed.sceneName) {
          peer.sceneName = parsed.sceneName.slice(0, 128);
        }
        if (parsed.selectedEntityId === null || typeof parsed.selectedEntityId === 'string') {
          peer.selectedEntityId = parsed.selectedEntityId;
        }
        if (
          Array.isArray(parsed.cursorWorldPos) &&
          parsed.cursorWorldPos.length === 3 &&
          parsed.cursorWorldPos.every((v) => typeof v === 'number' && Number.isFinite(v))
        ) {
          peer.cursorWorldPos = parsed.cursorWorldPos as [number, number, number];
        } else if (parsed.cursorWorldPos === null) {
          peer.cursorWorldPos = null;
        }
        peer.lastSeenAt = Date.now();

        const roomKey = makeRoomKey(peer.projectRoot, peer.sceneName);
        if (roomKey !== prevRoomKey) {
          releasePeerLocksInRoom(prevRoomKey, peer.clientId);
          broadcastPresence(prevRoomKey);
        }

        if (parsed.type === 'entity:lock' && typeof parsed.entityId === 'string') {
          purgeExpiredLocks(roomKey);
          const locks = getRoomLocks(roomKey);
          const existing = locks.get(parsed.entityId);
          if (existing && existing.clientId !== peer.clientId) {
            ws.send(
              JSON.stringify({
                type: 'lock:denied',
                clientId: 'server',
                entityId: parsed.entityId,
                lockedBy: existing.displayName,
                lockClientId: existing.clientId,
                reason: `Entity locked by ${existing.displayName}`,
                serverTimeMs: Date.now(),
                timestamp: Date.now(),
              }),
            );
            return;
          }
          locks.set(parsed.entityId, {
            clientId: peer.clientId,
            displayName: peer.displayName,
            lockedAt: Date.now(),
          });
          broadcastPresence(roomKey);
          return;
        }
        if (parsed.type === 'entity:unlock' && typeof parsed.entityId === 'string') {
          const locks = roomEntityLocks.get(roomKey);
          const existing = locks?.get(parsed.entityId);
          if (locks && existing && existing.clientId === peer.clientId) {
            locks.delete(parsed.entityId);
            if (locks.size === 0) roomEntityLocks.delete(roomKey);
            broadcastPresence(roomKey);
          }
          return;
        }

        if (parsed.type === 'sync:requestFull') {
          const reqScene =
            typeof parsed.sceneName === 'string' && parsed.sceneName
              ? parsed.sceneName
              : peer.sceneName || 'MainScene.orvexscene';
          const reqRoomKey = makeRoomKey(peer.projectRoot, reqScene);
          const snapshot = latestSceneSnapshots.get(reqRoomKey);
          if (snapshot) {
            ws.send(
              JSON.stringify({
                type: 'scene:full',
                clientId: 'server',
                sceneName: reqScene,
                revision: sceneRevisions.get(reqRoomKey) ?? 1,
                scene: snapshot,
                serverTimeMs: Date.now(),
                timestamp: Date.now(),
              }),
            );
          }
          return;
        }

        if (parsed.type === 'sync:hello' || parsed.type === 'presence:state') {
          broadcastPresence(roomKey);
          return;
        }

        const sceneName =
          typeof parsed.sceneName === 'string' && parsed.sceneName
            ? parsed.sceneName
            : peer.sceneName || 'MainScene.orvexscene';
        const targetRoomKey = makeRoomKey(peer.projectRoot, sceneName);
        purgeExpiredLocks(targetRoomKey);
        const targetLocks = roomEntityLocks.get(targetRoomKey);

        if (parsed.type === 'scene:entityPatch' && typeof parsed.entityId === 'string') {
          const existingLock = targetLocks?.get(parsed.entityId);
          if (existingLock && existingLock.clientId !== peer.clientId) {
            ws.send(
              JSON.stringify({
                type: 'sync:conflict',
                clientId: 'server',
                sceneName,
                entityId: parsed.entityId,
                lockedBy: existingLock.displayName,
                revision: sceneRevisions.get(targetRoomKey) ?? 0,
                reason: `Patch rejected: entity locked by ${existingLock.displayName}`,
                serverTimeMs: Date.now(),
                timestamp: Date.now(),
              }),
            );
            return;
          }
        }

        if ((parsed.type === 'scene:delta' || parsed.type === 'scene:full') && parsed.scene && targetLocks && targetLocks.size > 0) {
          const prevSnap = latestSceneSnapshots.get(targetRoomKey) as { entities?: Array<{ id?: string }> } | undefined;
          const nextSnap = parsed.scene as { entities?: Array<{ id?: string }> };
          if (Array.isArray(prevSnap?.entities) && Array.isArray(nextSnap?.entities)) {
            const prevById = new Map(prevSnap.entities.map((e) => [e?.id, e]));
            const nextById = new Map(nextSnap.entities.map((e) => [e?.id, e]));
            for (const [lockedId, lock] of targetLocks.entries()) {
              if (lock.clientId === peer.clientId) continue;
              const before = prevById.get(lockedId);
              const after = nextById.get(lockedId);
              if (before && JSON.stringify(before) !== JSON.stringify(after)) {
                ws.send(
                  JSON.stringify({
                    type: 'sync:conflict',
                    clientId: 'server',
                    sceneName,
                    entityId: lockedId,
                    lockedBy: lock.displayName,
                    revision: sceneRevisions.get(targetRoomKey) ?? 0,
                    reason: `Scene update rejected: entity ${lockedId} is locked by ${lock.displayName}`,
                    serverTimeMs: Date.now(),
                    timestamp: Date.now(),
                  }),
                );
                return;
              }
            }
          }
        }

        let nextRevision = sceneRevisions.get(targetRoomKey) ?? 0;
        if (
          parsed.type === 'scene:delta' ||
          parsed.type === 'scene:full' ||
          parsed.type === 'scene:entityPatch'
        ) {
          nextRevision += 1;
          sceneRevisions.set(targetRoomKey, nextRevision);
          if ((parsed.type === 'scene:delta' || parsed.type === 'scene:full') && parsed.scene) {
            latestSceneSnapshots.set(targetRoomKey, parsed.scene);
          }
        }

        const msgStr = JSON.stringify({
          ...parsed,
          clientId: peer.clientId,
          projectRoot: peer.projectRoot,
          sceneName,
          revision: nextRevision,
          serverTimeMs: Date.now(),
        });
        for (const [client, other] of liveClients.entries()) {
          if (client === ws || client.readyState !== WebSocket.OPEN) continue;
          if (makeRoomKey(other.projectRoot, other.sceneName) !== targetRoomKey) continue;
          client.send(msgStr);
        }
      } catch {
        // ignore malformed packets
      }
    });

    ws.on('close', () => {
      const peer = liveClients.get(ws);
      liveClients.delete(ws);
      if (peer) {
        const closedRoomKey = makeRoomKey(peer.projectRoot, peer.sceneName);
        releasePeerLocksInRoom(closedRoomKey, peer.clientId);
        broadcastPresence(closedRoomKey);
      }
    });
  });

  // Dedicated Multiplayer Room WebSocket Handler (/ws/netcode)
  const broadcastRoomPeers = (roomId: string) => {
    const room = netcodeHub.getRoom(roomId);
    if (!room) return;
    const payload = JSON.stringify({
      type: 'net:peers',
      roomId,
      peers: room.listPeers(),
      serverTimeMs: Date.now(),
    });
    for (const [sock, meta] of netcodeSockets.entries()) {
      if (meta.roomId === roomId && sock.readyState === WebSocket.OPEN) {
        sock.send(payload);
      }
    }
  };

  netcodeWss.on('connection', (ws, req) => {
    ws.on('error', () => {});
    const parsedUrl = new URL(req.url || '/ws/netcode', 'http://localhost');
    const initialRoom = (parsedUrl.searchParams.get('room') || 'arena-1').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'arena-1';
    const requestedPeer = (parsedUrl.searchParams.get('peerId') || `mp-${crypto.randomBytes(4).toString('hex')}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);

    const hasDuplicatePeer = (candidate: string) =>
      Array.from(netcodeSockets.values()).some((m) => m.roomId === initialRoom && m.peerId === candidate);
    let initialPeer = requestedPeer || `mp-${crypto.randomBytes(4).toString('hex')}`;
    if (hasDuplicatePeer(initialPeer)) {
      initialPeer = `${initialPeer.slice(0, 38)}-${crypto.randomBytes(2).toString('hex')}`;
    }

    const room = netcodeHub.getOrCreateRoom(initialRoom);
    const peerSession = room.addPeer(initialPeer);
    netcodeSockets.set(ws, { roomId: room.roomId, peerId: peerSession.peerId });

    ws.send(
      JSON.stringify({
        type: 'net:welcome',
        roomId: room.roomId,
        peerId: peerSession.peerId,
        netId: peerSession.netId,
        serverTick: room.getTick(),
        peers: room.listPeers(),
        serverTimeMs: Date.now(),
      }),
    );
    broadcastRoomPeers(room.roomId);

    ws.on('message', (raw) => {
      try {
        const text = raw.toString();
        if (text.length > 256 * 1024) return;
        const msg = JSON.parse(text) as Record<string, unknown>;
        const meta = netcodeSockets.get(ws);
        if (!meta || !msg || typeof msg.type !== 'string') return;

        const activeRoom = netcodeHub.getRoom(meta.roomId);
        if (!activeRoom) return;

        if (msg.type === 'net:join') {
          const displayName = typeof msg.displayName === 'string' ? msg.displayName.slice(0, 24) : undefined;
          const peer = activeRoom.addPeer(meta.peerId, displayName);
          ws.send(
            JSON.stringify({
              type: 'net:welcome',
              roomId: activeRoom.roomId,
              peerId: peer.peerId,
              netId: peer.netId,
              serverTick: activeRoom.getTick(),
              peers: activeRoom.listPeers(),
              serverTimeMs: Date.now(),
            }),
          );
          broadcastRoomPeers(activeRoom.roomId);
          return;
        }

        if (msg.type === 'net:input' && msg.command && typeof msg.command === 'object') {
          activeRoom.queuePlayerInput(meta.peerId, msg.command as PlayerInputCommand);
          return;
        }

        if (
          msg.type === 'net:observer' &&
          Array.isArray(msg.pos) &&
          msg.pos.length === 3 &&
          msg.pos.every((v) => typeof v === 'number' && Number.isFinite(v))
        ) {
          activeRoom.setPeerObserverPosition(meta.peerId, msg.pos as [number, number, number]);
          return;
        }

        if (msg.type === 'net:syncvar' && typeof msg.netId === 'number' && msg.delta && typeof msg.delta === 'object') {
          const result = activeRoom.applySyncVar(
            meta.peerId,
            msg.netId,
            msg.delta as Record<string, SyncVarPrimitive>,
          );
          if (result.accepted && result.appliedDelta && Object.keys(result.appliedDelta).length > 0) {
            const out = JSON.stringify({
              type: 'net:syncvar',
              roomId: activeRoom.roomId,
              netId: msg.netId,
              delta: result.appliedDelta,
              serverTimeMs: Date.now(),
            });
            for (const [sock, other] of netcodeSockets.entries()) {
              if (other.roomId === activeRoom.roomId && sock.readyState === WebSocket.OPEN) {
                sock.send(out);
              }
            }
          }
          return;
        }

        if (msg.type === 'net:rpc' && typeof msg.methodName === 'string') {
          const kind: RpcKind = msg.kind === 'ServerRpc' ? 'ServerRpc' : 'ClientRpc';
          const netId = typeof msg.netId === 'number' ? msg.netId : 0;
          const args = Array.isArray(msg.args) ? msg.args : [];
          const routed = activeRoom.validateAndRouteRpc(meta.peerId, kind, netId, msg.methodName, args);
          if (routed.accepted && routed.packet) {
            const out = JSON.stringify(routed.packet);
            for (const [sock, other] of netcodeSockets.entries()) {
              if (other.roomId === activeRoom.roomId && sock.readyState === WebSocket.OPEN) {
                sock.send(out);
              }
            }
          } else {
            ws.send(
              JSON.stringify({
                type: 'net:rpcRejected',
                reason: routed.reason || 'RPC rejected by authority',
              }),
            );
          }
          return;
        }

        if (
          msg.type === 'net:lagCompHit' &&
          Array.isArray(msg.origin) &&
          msg.origin.length === 3 &&
          msg.origin.every((v) => typeof v === 'number' && Number.isFinite(v)) &&
          Array.isArray(msg.dir) &&
          msg.dir.length === 3 &&
          msg.dir.every((v) => typeof v === 'number' && Number.isFinite(v))
        ) {
          const maxDistRaw = typeof msg.maxDist === 'number' && Number.isFinite(msg.maxDist) ? msg.maxDist : 80;
          const result = activeRoom.rewindAndRaycastHit({
            shooterPeerId: meta.peerId,
            timestampMs: typeof msg.timestampMs === 'number' && Number.isFinite(msg.timestampMs) ? msg.timestampMs : Date.now(),
            origin: [msg.origin[0], msg.origin[1], msg.origin[2]],
            dir: [msg.dir[0], msg.dir[1], msg.dir[2]],
            maxDist: Math.max(0.1, Math.min(2000, maxDistRaw)),
          });
          const out = JSON.stringify({
            type: 'net:lagCompHitResult',
            roomId: activeRoom.roomId,
            ...result,
          });
          for (const [sock, other] of netcodeSockets.entries()) {
            if (other.roomId === activeRoom.roomId && sock.readyState === WebSocket.OPEN) {
              sock.send(out);
            }
          }
          return;
        }

        if (
          (msg.type === 'rtc:offer' || msg.type === 'rtc:answer' || msg.type === 'rtc:ice') &&
          typeof msg.targetPeerId === 'string'
        ) {
          const relay = JSON.stringify({
            ...msg,
            fromPeerId: meta.peerId,
          });
          for (const [sock, other] of netcodeSockets.entries()) {
            if (
              other.roomId === activeRoom.roomId &&
              other.peerId === msg.targetPeerId &&
              sock.readyState === WebSocket.OPEN
            ) {
              sock.send(relay);
            }
          }
        }
      } catch {
        // ignore malformed netcode packet
      }
    });

    ws.on('close', () => {
      const meta = netcodeSockets.get(ws);
      netcodeSockets.delete(ws);
      if (meta) {
        const activeRoom = netcodeHub.getRoom(meta.roomId);
        activeRoom?.removePeer(meta.peerId);
        broadcastRoomPeers(meta.roomId);
        netcodeHub.pruneEmptyRooms();
      }
    });
  });

  // Authoritative 20Hz Dedicated Server Snapshot Tick Loop
  const netcodeTickTimer = setInterval(() => {
    if (netcodeSockets.size === 0) return;
    const nowMs = Date.now();
    for (const roomInfo of netcodeHub.listRooms()) {
      if (roomInfo.peerCount === 0) continue;
      const room = netcodeHub.getRoom(roomInfo.roomId);
      if (!room) continue;
      const tickOut = room.stepTick(nowMs);
      for (const [sock, meta] of netcodeSockets.entries()) {
        if (meta.roomId !== room.roomId || sock.readyState !== WebSocket.OPEN) continue;
        const pkt = tickOut.peerBinaryPackets.get(meta.peerId);
        if (pkt && pkt.byteLength > 0) {
          sock.send(pkt);
        }
      }
    }
  }, 50);
  netcodeTickTimer.unref?.();

  server.on('upgrade', (req, socket, head) => {
    const urlPath = (req.url || '').split('?')[0];
    if (urlPath === '/ws/sync') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else if (urlPath === '/ws/netcode') {
      netcodeWss.handleUpgrade(req, socket, head, (ws) => {
        netcodeWss.emit('connection', ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  const PORT = 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ORVEX Studio server listening on http://localhost:${PORT}`);
  });
}

startServer();
