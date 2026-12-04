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

function ensureSafeChildPath(baseDir: string, relativePath: string): string | null {
  const normalized = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, '');
  const resolved = path.resolve(baseDir, normalized);
  if (!resolved.startsWith(baseDir + path.sep) && resolved !== baseDir) {
    return null;
  }
  return resolved;
}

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
  if (ext === '.orvexprefab') return 'Prefabs';
  return 'Misc';
}

function ensureAssetMeta(assetFullPath: string): { uuid: string; category: string; importedAt: string } {
  const metaPath = `${assetFullPath}.meta`;
  const category = classifyAssetCategory(assetFullPath);
  if (fs.existsSync(metaPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (parsed?.uuid) return parsed;
    } catch {
      // regenerate corrupted meta
    }
  }
  const meta = {
    uuid: crypto.randomUUID(),
    category,
    importedAt: new Date().toISOString(),
  };
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
  return meta;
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
    version: 4,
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
  app.use(express.json({ limit: '64mb' }));

  app.get('/api/health', (req, res) => {
    const { projectRoot } = getActiveDirs(req);
    res.json({
      ok: true,
      engine: 'ORVEX',
      cppStandard: 'C++20',
      dotnetTarget: 'net10.0',
      version: 4,
      activeProjectRoot: projectRoot,
    });
  });

  // Dynamic static mount for the currently active project's Assets directory
  app.use('/project-assets', (req, res, next) => {
    const { assetsDir } = getActiveDirs(req);
    const rel = decodeURIComponent(req.path).replace(/^\/+/, '');
    const full = ensureSafeChildPath(assetsDir, rel);
    if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.status(404).end();
      return;
    }
    res.sendFile(full);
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

  app.post('/api/hub/projects', (req, res) => {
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
    const safeFolder = name.replace(/[^a-zA-Z0-9_.-]/g, '_');
    const targetDir = resolveInsideWorkspace(path.join(baseDir, safeFolder));
    if (!targetDir) {
      res.status(400).json({ error: 'Target path must reside within ORVEX workspace' });
      return;
    }

    const orvexprojFile = scaffoldProjectDirectory(targetDir, name, template, true);
    const now = new Date().toISOString();
    const id = `proj-${crypto.randomUUID().slice(0, 8)}`;

    const entry: ProjectHubEntry = {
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

    reg.projects = [entry, ...reg.projects.filter((p) => path.resolve(p.projectPath) !== path.resolve(targetDir))];
    saveHubRegistry(reg);
    activeProjectRoot = targetDir;

    res.json({ ok: true, project: { ...entry, existsOnDisk: true, isActive: true } });
  });

  app.post('/api/hub/open', (req, res) => {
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

    entry.renderMode = resolveProjectRenderMode(entry.renderMode ?? entry.template);
    entry.lastOpenedAt = new Date().toISOString();
    saveHubRegistry(reg);
    activeProjectRoot = entry.projectPath;
    writeDotNet10ProjectFiles(activeProjectRoot, entry.name);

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

  app.delete('/api/hub/projects/:id', (req, res) => {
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
    reg.projects = reg.projects.filter((p) => p.id !== req.params.id);
    saveHubRegistry(reg);
    if (path.resolve(activeProjectRoot) === path.resolve(entry.projectPath)) {
      activeProjectRoot = SANDBOX_ROOT;
    }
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
    const safeName = entry.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Project';
    const backupRoot = path.join(ORVEX_ROOT, 'Backups');
    const dest = path.join(backupRoot, `${safeName}_${stamp}`);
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
    const resolved = ensureSafeChildPath(ORVEX_ROOT, rel);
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
    const normalized = raw.replace(/\\/g, '/').replace(/^Assets\/Scripts\//i, '').replace(/^\/+/, '').trim();
    if (!normalized || normalized.includes('..')) return null;
    const segments = normalized
      .split('/')
      .map((s) => s.replace(/[^a-zA-Z0-9_.-]/g, '_'))
      .filter(Boolean);
    if (segments.length === 0) return null;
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
    const { scriptsDir } = getActiveDirs(req);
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
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, content, 'utf8');
    ensureAssetMeta(resolved);
    res.json({
      ok: true,
      filename: finalRel,
      className: path.basename(finalRel).replace(/\.cs$/i, ''),
      assetPath: `Assets/Scripts/${finalRel}`,
    });
  });

  app.post('/api/script/rename', (req, res) => {
    const { scriptsDir } = getActiveDirs(req);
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
      content = content.replace(
        new RegExp(`(\\bclass\\s+)${oldClass.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}(\\b)`, 'g'),
        `$1${newClass}$2`,
      );
    }

    fs.mkdirSync(path.dirname(newPath), { recursive: true });
    fs.writeFileSync(newPath, content, 'utf8');
    if (oldPath !== newPath) {
      fs.unlinkSync(oldPath);
      const oldMeta = `${oldPath}.meta`;
      const newMeta = `${newPath}.meta`;
      if (fs.existsSync(oldMeta)) {
        try {
          fs.renameSync(oldMeta, newMeta);
        } catch {
          fs.unlinkSync(oldMeta);
          ensureAssetMeta(newPath);
        }
      } else {
        ensureAssetMeta(newPath);
      }
    }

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
    const { scriptsDir } = getActiveDirs(req);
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
    fs.unlinkSync(resolved);
    const metaPath = `${resolved}.meta`;
    if (fs.existsSync(metaPath)) {
      fs.unlinkSync(metaPath);
    }
    res.json({ ok: true, filename: rel, className: path.basename(rel).replace(/\.cs$/i, '') });
  });

  app.post('/api/dotnet/build', async (_req, res) => {
    const projFiles = fs.existsSync(activeProjectRoot)
      ? fs.readdirSync(activeProjectRoot).filter((f) => f.endsWith('.csproj'))
      : [];
    const csprojFile = projFiles[0] ? path.join(activeProjectRoot, projFiles[0]) : null;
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
          message: 'No .csproj found in active project root.',
        });
        return;
      }
      const { stdout, stderr } = await execFileAsync('dotnet', ['build', csprojFile, '--nologo'], {
        cwd: activeProjectRoot,
        timeout: 25000,
      });
      res.json({
        ok: true,
        sdkAvailable: true,
        sdkVersion,
        targetFramework: 'net10.0',
        output: stdout + (stderr ? `\n${stderr}` : ''),
      });
    } catch (err: unknown) {
      const e = err as { code?: string; stdout?: string; stderr?: string; message?: string };
      const notFound = e.code === 'ENOENT';
      res.json({
        ok: false,
        sdkAvailable: !notFound,
        targetFramework: 'net10.0',
        fallbackMode: 'OrvexAstVM',
        message: notFound
          ? 'dotnet SDK (.NET 10.0+) binary not found in host PATH; C# scripts execute via ORVEX C# AST VM.'
          : e.stderr || e.stdout || e.message || 'dotnet build failed',
      });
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
    res.json({ assets });
  });

  app.post('/api/assets/upload', async (req, res) => {
    const { assetsDir } = getActiveDirs(req);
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
    let lastSingleMeta: { uuid: string; category: string; importedAt: string } | null = null;
    let lastConvertedPath: string | null = null;

    for (const item of items) {
      const rawName = typeof item.filename === 'string' ? path.basename(item.filename.trim()) : '';
      const dataBase64 = typeof item.dataBase64 === 'string' ? item.dataBase64 : '';
      const textContent = typeof item.textContent === 'string' ? item.textContent : '';
      if (!rawName || (!dataBase64 && !textContent)) continue;

      const cleanName = rawName.replace(/[^a-zA-Z0-9_.-]/g, '_');
      const subfolder =
        typeof item.subfolder === 'string' && item.subfolder.trim()
          ? item.subfolder.trim().replace(/[^a-zA-Z0-9_-]/g, '')
          : defaultSubfolderForFilename(cleanName);

      const destDir = ensureSafeChildPath(assetsDir, subfolder);
      const destFile = destDir ? ensureSafeChildPath(destDir, cleanName) : null;
      if (!destDir || !destFile) {
        warnings.push(`Skipped invalid asset path for ${rawName}`);
        continue;
      }
      fs.mkdirSync(destDir, { recursive: true });

      if (dataBase64) {
        const stripped = dataBase64.includes(',') ? dataBase64.split(',').pop() || '' : dataBase64;
        fs.writeFileSync(destFile, Buffer.from(stripped, 'base64'));
      } else {
        fs.writeFileSync(destFile, textContent, 'utf8');
      }

      const meta = ensureAssetMeta(destFile);
      lastSingleMeta = meta;
      const stat = fs.statSync(destFile);
      const ext = path.extname(cleanName).toLowerCase();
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

      if (cleanName.toLowerCase().endsWith('.blend')) {
        const glbName = cleanName.replace(/\.blend$/i, '.glb');
        const glbDest = path.join(destDir, glbName);
        try {
          const pyExpr = `import bpy; bpy.ops.export_scene.gltf(filepath=r'''${glbDest.replace(/'/g, "\\'")}''', export_format='GLB')`;
          await execFileAsync('blender', ['-b', destFile, '--python-expr', pyExpr], { timeout: 30000 });
          if (fs.existsSync(glbDest)) {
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

    const first = uploaded[0];
    res.json({
      ok: true,
      uploaded,
      warnings,
      assetPath: first?.assetPath ?? null,
      url: first?.url ?? null,
      convertedAssetPath: lastConvertedPath,
      warning: warnings[0] ?? null,
      meta: lastSingleMeta,
    });
  });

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
    fs.writeFileSync(projFile, JSON.stringify(updated, null, 2));
    res.json({ ok: true, config: updated });
  });

  app.get('/api/scene', (req, res) => {
    const { scenesDir } = getActiveDirs(req);
    const filename = typeof req.query.name === 'string' ? req.query.name : 'MainScene.orvexscene';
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
    const cleanBase = path.basename(rawName).replace(/[^a-zA-Z0-9_.-]/g, '_');
    const finalName = cleanBase.endsWith('.orvexscene') ? cleanBase : `${cleanBase}.orvexscene`;
    const resolved = ensureSafeChildPath(scenesDir, finalName);
    if (!resolved) {
      res.status(400).json({ error: 'Invalid scene filename' });
      return;
    }
    fs.mkdirSync(scenesDir, { recursive: true });
    fs.writeFileSync(resolved, JSON.stringify(scenePayload, null, 2));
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
    fs.writeFileSync(resolved, JSON.stringify(prefab, null, 2), 'utf8');
    ensureAssetMeta(resolved);
    res.json({
      ok: true,
      filename: finalName,
      assetPath: `Assets/Prefabs/${finalName}`,
    });
  });

  app.post('/api/export', (req, res) => {
    const { projectRoot, scenesDir, assetsDir, scriptsDir, projFile } = getActiveDirs(req);
    const rawName =
      typeof req.body?.buildName === 'string' && req.body.buildName.trim()
        ? req.body.buildName
        : typeof req.body?.targetName === 'string' && req.body.targetName.trim()
          ? req.body.targetName
          : path.basename(projectRoot);
    const buildProfile = req.body?.buildProfile === 'Debug' ? 'Debug' : 'Release';
    const targetPlatform =
      req.body?.targetPlatform === 'DesktopManifest' ? 'DesktopManifest' : 'WebStandalone';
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
    if (fs.existsSync(assetsDir)) fs.cpSync(assetsDir, outAssets, { recursive: true });
    if (fs.existsSync(projFile)) fs.copyFileSync(projFile, path.join(outDir, path.basename(projFile)));

    // Package standalone player HTML & bundled runtime assets when dist build exists
    const distDir = path.resolve(__dirname, 'dist');
    const distPlayerHtml = path.join(distDir, 'player.html');
    const distAssetsDir = path.join(distDir, 'assets');
    let standaloneBundled = false;
    if (fs.existsSync(distPlayerHtml)) {
      fs.copyFileSync(distPlayerHtml, path.join(outDir, 'index.html'));
      if (fs.existsSync(distAssetsDir)) {
        fs.cpSync(distAssetsDir, path.join(outDir, 'assets'), { recursive: true, force: true });
      }
      standaloneBundled = true;
    } else {
      const devRedirectHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${buildName} — ORVEX Player</title>
    <meta http-equiv="refresh" content="0;url=/player.html" />
  </head>
  <body style="background:#090B0E;color:#E6EBF5;font-family:sans-serif;padding:24px;">
    <p>Run <code>npm run build</code> for a self-contained static bundle, or open <a style="color:#F06A35" href="/player.html">/player.html</a> on the ORVEX server.</p>
  </body>
</html>
`;
      fs.writeFileSync(path.join(outDir, 'index.html'), devRedirectHtml, 'utf8');
    }

    const exportedFiles = collectFiles(outDir, outDir);
    const sceneList = fs.existsSync(outScenes)
      ? fs.readdirSync(outScenes).filter((f) => f.endsWith('.orvexscene'))
      : [];
    const scriptList = fs.existsSync(scriptsDir)
      ? collectFiles(scriptsDir, scriptsDir).filter((f) => f.path.endsWith('.cs')).map((f) => f.path)
      : [];
    const assetList = fs.existsSync(outAssets)
      ? collectFiles(outAssets, outAssets).filter((f) => !f.path.endsWith('.meta')).map((f) => f.path)
      : [];

    const resolvedStartScene =
      requestedStartScene && sceneList.includes(requestedStartScene)
        ? requestedStartScene
        : sceneList[0] ?? 'MainScene.orvexscene';

    const sha256File = (absPath: string): string => {
      const hash = crypto.createHash('sha256');
      hash.update(fs.readFileSync(absPath));
      return hash.digest('hex');
    };

    const classifyAssetCategory = (relPath: string): string => {
      const ext = path.extname(relPath).toLowerCase();
      if (['.gltf', '.glb', '.obj', '.fbx'].includes(ext)) return 'Mesh';
      if (['.png', '.jpg', '.jpeg', '.webp', '.tga'].includes(ext)) return 'Texture';
      if (['.hdr', '.exr'].includes(ext)) return 'HDRI';
      if (['.wav', '.mp3', '.ogg', '.flac'].includes(ext)) return 'Audio';
      if (['.mp4', '.webm'].includes(ext)) return 'Video';
      if (ext === '.cs') return 'Script';
      if (ext === '.orvexprefab') return 'Prefab';
      if (ext === '.orvexscene') return 'Scene';
      return 'Asset';
    };

    const assetManifest = exportedFiles
      .filter((f) => f.path !== 'ExportManifest.json' && !f.path.endsWith('.meta'))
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

    const manifest = {
      projectName: buildName,
      engineVersion: '0.4.0',
      targetFramework: 'net10.0',
      buildProfile,
      targetPlatform,
      buildHash,
      incrementalReused,
      entryHtml: 'index.html',
      startScene: resolvedStartScene,
      standaloneBundled,
      dotnetStatus: 'net10.0 (.csproj + ORVEX C# AST VM + Rapier3D)',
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

    const relOutDir = path.relative(ORVEX_ROOT, outDir).replace(/\\/g, '/');
    res.json({
      ok: true,
      outputDir: relOutDir,
      exportDir: relOutDir,
      previewUrl: `/player.html?scene=${encodeURIComponent(manifest.startScene)}`,
      manifest,
    });
  });

  // ===========================================================================
  // AI Copilot (Server-Side Gemini API via @google/genai)
  // ===========================================================================
  const getGeminiClient = () => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) return null;
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  };

  app.post('/api/ai/copilot', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in Secrets to enable AI Copilot.',
      });
      return;
    }
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const mode = typeof req.body?.mode === 'string' ? req.body.mode : 'scene';
    const context = typeof req.body?.context === 'string' ? req.body.context.slice(0, 4000) : '';
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }
    try {
      const systemInstruction =
        mode === 'shader'
          ? 'You are a ORVEX Shader Graph architect. Return strict JSON with keys: name (string), summary (string), nodes (array of {id, kind, title, x, y, params}), edges (array of {id, fromNodeId, fromPort, toNodeId, toPort}). Valid kinds: Color, Float, Time, UV, UVTransform, Fresnel, Noise, SimplexNoise, Step, Smoothstep, Remap, MathAdd, MathMul, Dot, Power, Clamp, Lerp, Abs, OneMinus, CosWave, CustomFunction, SurfaceOutput.'
          : mode === 'script'
            ? 'You are a ORVEX C# 10 gameplay programmer. Return strict JSON with keys: className (string), filename (string ending .cs), summary (string), code (valid C# class extending OrvexBehaviour with OnStart/OnUpdate(float dt)).'
            : 'You are a ORVEX 3D Scene & Architecture Copilot. Return strict JSON with keys: summary (string), entities (array of {name, meshType, position:[x,y,z], rotation:[x,y,z], scale:[x,y,z], color:[r,g,b,1], metallic:number, roughness:number, emissiveStrength:number, addRigidbody:boolean, addSoftBody:boolean, addVehicle:boolean}), lightingTip (string). Valid meshType: Cube, Sphere, Plane, Cylinder, Capsule, Terrain, WaterPlane.';

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: context ? `Context:\n${context}\n\nRequest:\n${prompt}` : prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
        },
      });
      const text = (response.text ?? '{}').trim();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { rawText: text, summary: text.slice(0, 280) };
      }
      res.json({ ok: true, mode, model: 'gemini-4-hydrogen', result: parsed });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gemini API request failed';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/ai/generate-entity', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Generate a 3D prefab assembly for: ${prompt}`,
        config: {
          systemInstruction:
            'Return strict JSON: { name: string, summary: string, parts: [{ name: string, meshType: "Cube"|"Sphere"|"Cylinder"|"Capsule"|"Plane", position:[number,number,number], rotation:[number,number,number], scale:[number,number,number], albedo:[number,number,number,1], metallic:number, roughness:number, emissive:[number,number,number], emissiveStrength:number }] }',
          responseMimeType: 'application/json',
        },
      });
      res.json({ ok: true, blueprint: JSON.parse((response.text ?? '{}').trim()) });
    } catch (err: unknown) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Gemini API error' });
    }
  });

  app.post('/api/ai/generate-shader', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Design a PBR shader graph for: ${prompt}`,
        config: {
          systemInstruction:
            'Return strict JSON for ShaderGraphDocument: { name: string, nodes: [{id, kind, title, x, y, params}], edges: [{id, fromNodeId, fromPort, toNodeId, toPort}] }. Always include one SurfaceOutput node with id "n_out".',
          responseMimeType: 'application/json',
        },
      });
      res.json({ ok: true, graph: JSON.parse((response.text ?? '{}').trim()) });
    } catch (err: unknown) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Gemini API error' });
    }
  });

  app.post('/api/ai/generate-script', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Write a ORVEX C# script for: ${prompt}`,
        config: {
          systemInstruction:
            'Return strict JSON: { className: string, filename: string, summary: string, code: string }. Code must use ORVEX; public class <Name> : OrvexBehaviour with OnStart() and OnUpdate(float dt).',
          responseMimeType: 'application/json',
        },
      });
      res.json({ ok: true, script: JSON.parse((response.text ?? '{}').trim()) });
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
    const label = typeof req.body?.label === 'string' && req.body.label.trim() ? req.body.label.trim() : 'Cloud Snapshot';
    const scene = req.body?.scene;
    const sceneName = typeof req.body?.sceneName === 'string' ? req.body.sceneName : 'MainScene.orvexscene';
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
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    res.json({ ok: true, scene: parsed.scene, sceneName: parsed.sceneName, label: parsed.label });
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
    res.json({ ok: true, exists: true, state: JSON.parse(fs.readFileSync(saveFile, 'utf8')) });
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
    const { projectRoot } = getActiveDirs(req);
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
    let emccVersion = 'not installed in host PATH (manifest & CMake toolchain generated)';
    try {
      const { stdout } = await execFileAsync('emcc', ['--version'], { timeout: 4000 });
      emccAvailable = true;
      emccVersion = stdout.split('\n')[0]?.trim() || 'emcc detected';
    } catch {
      emccAvailable = false;
    }

    const cmakeEmscripten = `# Auto-generated by ORVEX Emscripten WebAssembly Export Pipeline
cmake_minimum_required(VERSION 3.20)
project(${buildName} LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

file(GLOB_RECURSE ORVEX_CORE_SOURCES
  "\${CMAKE_CURRENT_SOURCE_DIR}/../../Engine/*.cpp"
)
add_executable(orvex_wasm \${ORVEX_CORE_SOURCES})
target_include_directories(orvex_wasm PRIVATE "\${CMAKE_CURRENT_SOURCE_DIR}/../../Engine")
set_target_properties(orvex_wasm PROPERTIES
  SUFFIX ".html"
  LINK_FLAGS "-s USE_WEBGL2=1 -s FULL_ES3=1 -s WASM=1 -s ALLOW_MEMORY_GROWTH=1 -s EXPORTED_RUNTIME_METHODS=['ccall','cwrap']"
)
`;

    const loaderJs = `// ORVEX WebAssembly Runtime Bridge (${buildName})
export async function bootOrvexWasm(canvasId = 'orvex-wasm-canvas') {
  const canvas = document.getElementById(canvasId);
  if (!canvas) throw new Error('Canvas not found');
  const gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 unavailable');
  return { ready: true, webgl2: true, buildName: '${buildName}' };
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
    const wasmManifest = {
      buildName,
      cppStandard: 'C++20',
      emccAvailable,
      emccVersion,
      cppSourceCount: engineCppFiles.filter((p) => p.endsWith('.cpp')).length,
      headerCount: engineCppFiles.filter((p) => p.endsWith('.h')).length,
      generatedFiles: ['CMakeLists.emscripten.txt', 'orvex_wasm_loader.js', 'orvex_ci.yml'],
      exportedAt: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(outDir, 'WasmManifest.json'), JSON.stringify(wasmManifest, null, 2), 'utf8');

    res.json({
      ok: true,
      outputDir: path.relative(ORVEX_ROOT, outDir).replace(/\\/g, '/'),
      wasmManifest,
    });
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
  interface SyncPeerRecord {
    clientId: string;
    displayName: string;
    color: string;
    sceneName: string;
    selectedEntityId: string | null;
    cursorWorldPos: [number, number, number] | null;
    lastSeenAt: number;
  }
  const liveClients = new Map<WebSocket, SyncPeerRecord>();
  const PEER_COLORS = ['#F97316', '#38BDF8', '#34D399', '#A78BFA', '#F43F5E', '#FBBF24'];
  let peerSeq = 0;

  const entityLocks = new Map<string, { clientId: string; displayName: string; lockedAt: number }>();

  const broadcastPresence = () => {
    const peers = Array.from(liveClients.values());
    const locks = Object.fromEntries(entityLocks.entries());
    const packet = JSON.stringify({
      type: 'presence:update',
      clientId: 'server',
      peerCount: peers.length,
      peers,
      locks,
      serverTimeMs: Date.now(),
      timestamp: Date.now(),
    });
    for (const client of liveClients.keys()) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(packet);
      }
    }
  };

  wss.on('connection', (ws) => {
    peerSeq += 1;
    liveClients.set(ws, {
      clientId: `peer-${peerSeq}`,
      displayName: `Creator ${peerSeq}`,
      color: PEER_COLORS[(peerSeq - 1) % PEER_COLORS.length],
      sceneName: 'MainScene.orvexscene',
      selectedEntityId: null,
      cursorWorldPos: null,
      lastSeenAt: Date.now(),
    });
    ws.send(
      JSON.stringify({
        type: 'sync:hello',
        clientId: 'server',
        peerCount: liveClients.size,
        serverTimeMs: Date.now(),
        timestamp: Date.now(),
        payload: { activeProjectRoot, connectedClients: liveClients.size },
      }),
    );
    broadcastPresence();

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as Record<string, unknown>;
        if (!parsed || typeof parsed.type !== 'string') return;
        const peer = liveClients.get(ws);
        if (peer) {
          if (typeof parsed.clientId === 'string' && parsed.clientId) peer.clientId = parsed.clientId;
          if (typeof parsed.displayName === 'string' && parsed.displayName.trim()) {
            peer.displayName = parsed.displayName.trim().slice(0, 24);
          }
          if (typeof parsed.color === 'string' && parsed.color.startsWith('#')) {
            peer.color = parsed.color;
          }
          if (typeof parsed.sceneName === 'string' && parsed.sceneName) {
            peer.sceneName = parsed.sceneName;
          }
          if (parsed.selectedEntityId === null || typeof parsed.selectedEntityId === 'string') {
            peer.selectedEntityId = parsed.selectedEntityId;
          }
          if (
            Array.isArray(parsed.cursorWorldPos) &&
            parsed.cursorWorldPos.length === 3 &&
            parsed.cursorWorldPos.every((v) => typeof v === 'number')
          ) {
            peer.cursorWorldPos = parsed.cursorWorldPos as [number, number, number];
          } else if (parsed.cursorWorldPos === null) {
            peer.cursorWorldPos = null;
          }
          peer.lastSeenAt = Date.now();
        }

        if (parsed.type === 'entity:lock' && typeof parsed.entityId === 'string' && peer) {
          entityLocks.set(parsed.entityId, {
            clientId: peer.clientId,
            displayName: peer.displayName,
            lockedAt: Date.now(),
          });
          broadcastPresence();
          return;
        }
        if (parsed.type === 'entity:unlock' && typeof parsed.entityId === 'string' && peer) {
          const existing = entityLocks.get(parsed.entityId);
          if (existing && existing.clientId === peer.clientId) {
            entityLocks.delete(parsed.entityId);
            broadcastPresence();
          }
          return;
        }

        if (parsed.type === 'sync:hello' || parsed.type === 'presence:state') {
          broadcastPresence();
          return;
        }

        const msgStr = JSON.stringify({ ...parsed, serverTimeMs: Date.now() });
        for (const client of liveClients.keys()) {
          if (client !== ws && client.readyState === WebSocket.OPEN) {
            client.send(msgStr);
          }
        }
      } catch {
        // ignore malformed packets
      }
    });

    ws.on('close', () => {
      const peer = liveClients.get(ws);
      if (peer) {
        for (const [entId, lock] of entityLocks.entries()) {
          if (lock.clientId === peer.clientId) entityLocks.delete(entId);
        }
      }
      liveClients.delete(ws);
      broadcastPresence();
    });
  });

  server.on('upgrade', (req, socket, head) => {
    const urlPath = (req.url || '').split('?')[0];
    if (urlPath === '/ws/sync') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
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
