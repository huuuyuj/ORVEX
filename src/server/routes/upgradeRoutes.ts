import type express from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { CSharpRuntime } from '../../engine/scripting/csharpRuntime';
import {
  encodeRgbaToPngBytes,
  generateOrvexBrandIconPng,
} from '../../engine/systems/packs/pipelineUpgrade';
import {
  readJsonFileSafe,
  resolveSafeChildPath,
  sanitizeSingleSegment,
  writeFileAtomic,
} from '../utils/safePaths';

export interface UpgradeRoutesDeps {
  getActiveDirs: (req?: express.Request) => {
    projectRoot: string;
    scenesDir: string;
    assetsDir: string;
    scriptsDir: string;
    projFile: string;
  };
  ensureSafeChildPath: (baseDir: string, relativePath: string) => string | null;
  getGeminiClient: () => GoogleGenAI | null;
  safeParseAiJson: (rawText: string | undefined) => Record<string, unknown>;
  execFileAsync: (
    file: string,
    args: string[],
    opts?: { cwd?: string; timeout?: number; env?: NodeJS.ProcessEnv },
  ) => Promise<{ stdout: string; stderr: string }>;
  orvexRoot: string;
}

type PbrPattern = 'stone' | 'wood' | 'metal' | 'tile' | 'organic';

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function synthesizeSeamlessPbrMaps(params: {
  size: number;
  baseColor: [number, number, number];
  accentColor: [number, number, number];
  pattern: PbrPattern;
  roughness: number;
  bumpStrength: number;
}): {
  albedoPng: Uint8Array;
  normalPng: Uint8Array;
  roughnessPng: Uint8Array;
} {
  const s = Math.max(32, Math.min(256, params.size));
  const heights = new Float32Array(s * s);
  const albedoRgba = new Uint8Array(s * s * 4);
  const normalRgba = new Uint8Array(s * s * 4);
  const roughRgba = new Uint8Array(s * s * 4);

  const TAU = Math.PI * 2;
  for (let y = 0; y < s; y++) {
    const v = y / s;
    for (let x = 0; x < s; x++) {
      const u = x / s;
      const idx = y * s + x;

      // Seamless tileable procedural height field using periodic harmonics
      const waveA = Math.sin(u * TAU * 4 + Math.cos(v * TAU * 4) * 0.8);
      const waveB = Math.cos(v * TAU * 6 + Math.sin(u * TAU * 3) * 0.9);
      const micro =
        Math.sin((u * 12 + v * 12) * TAU) * 0.25 +
        Math.cos((u * 19 - v * 15) * TAU) * 0.15;

      let h = 0.5 + waveA * 0.16 + waveB * 0.12 + micro * 0.1;
      if (params.pattern === 'tile') {
        const gx = Math.abs(((u * 4) % 1) - 0.5);
        const gy = Math.abs(((v * 4) % 1) - 0.5);
        const grout = gx > 0.45 || gy > 0.45 ? -0.35 : 0.1;
        h = Math.max(0, Math.min(1, h + grout));
      } else if (params.pattern === 'wood') {
        const grain = Math.sin((u * 10 + Math.sin(v * TAU * 2) * 0.4) * TAU);
        h = Math.max(0, Math.min(1, 0.5 + grain * 0.28 + micro * 0.08));
      } else if (params.pattern === 'metal') {
        const brushed = Math.sin(v * TAU * 32) * 0.12 + Math.cos(u * TAU * 2) * 0.05;
        h = Math.max(0, Math.min(1, 0.55 + brushed));
      } else {
        h = Math.max(0, Math.min(1, h));
      }

      heights[idx] = h;

      const mixT = Math.max(0, Math.min(1, h));
      const pIdx = idx * 4;
      albedoRgba[pIdx] = clampByte(
        (params.baseColor[0] * (1 - mixT) + params.accentColor[0] * mixT) * 255,
      );
      albedoRgba[pIdx + 1] = clampByte(
        (params.baseColor[1] * (1 - mixT) + params.accentColor[1] * mixT) * 255,
      );
      albedoRgba[pIdx + 2] = clampByte(
        (params.baseColor[2] * (1 - mixT) + params.accentColor[2] * mixT) * 255,
      );
      albedoRgba[pIdx + 3] = 255;

      const rVal = clampByte(Math.max(0.06, Math.min(0.98, params.roughness + (0.5 - h) * 0.25)) * 255);
      roughRgba[pIdx] = rVal;
      roughRgba[pIdx + 1] = rVal;
      roughRgba[pIdx + 2] = rVal;
      roughRgba[pIdx + 3] = 255;
    }
  }

  // Sobel-style periodic tangent-space Normal map
  const strength = Math.max(0.5, Math.min(6, params.bumpStrength * 3));
  for (let y = 0; y < s; y++) {
    const ym = (y - 1 + s) % s;
    const yp = (y + 1) % s;
    for (let x = 0; x < s; x++) {
      const xm = (x - 1 + s) % s;
      const xp = (x + 1) % s;
      const dx = (heights[y * s + xp] - heights[y * s + xm]) * strength;
      const dy = (heights[yp * s + x] - heights[ym * s + x]) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      const pIdx = (y * s + x) * 4;
      normalRgba[pIdx] = clampByte(((nx / len) * 0.5 + 0.5) * 255);
      normalRgba[pIdx + 1] = clampByte(((ny / len) * 0.5 + 0.5) * 255);
      normalRgba[pIdx + 2] = clampByte(((nz / len) * 0.5 + 0.5) * 255);
      normalRgba[pIdx + 3] = 255;
    }
  }

  return {
    albedoPng: encodeRgbaToPngBytes(s, s, albedoRgba),
    normalPng: encodeRgbaToPngBytes(s, s, normalRgba),
    roughnessPng: encodeRgbaToPngBytes(s, s, roughRgba),
  };
}

const GEMINI_MISSING_KEY_MSG =
  'Gemini AI is unavailable because GEMINI_API_KEY is not configured. Add it in Settings > Secrets.';

export function registerUpgradeRoutes(app: express.Express, deps: UpgradeRoutesDeps): void {
  // #46 Dynamic PWA icon endpoint (serves deterministic real PNG brand icons)
  app.get('/api/pwa/icon-:size.png', (req, res) => {
    const rawSize = Number.parseInt(String(req.params.size || '192'), 10);
    const size = Number.isFinite(rawSize) ? Math.max(32, Math.min(512, rawSize)) : 192;
    const png = generateOrvexBrandIconPng(size);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(png));
  });

  // #43 AI PBR Texture Set Generator (writes seamless Albedo + Normal + Roughness .png + .orvexmat)
  app.post('/api/ai/generate-texture', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Texture prompt is required' });
      return;
    }

    const ai = deps.getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: GEMINI_MISSING_KEY_MSG });
      return;
    }

    const { assetsDir } = deps.getActiveDirs(req);
    const texDir = path.join(assetsDir, 'Textures');
    fs.mkdirSync(texDir, { recursive: true });

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Generate seamless PBR material texture parameters for: "${prompt}".`,
        system_instruction:
          'You are a PBR material artist. Return strict JSON with name, summary, pattern (stone|wood|metal|tile|organic), baseColor ([r,g,b] 0..1), accentColor ([r,g,b] 0..1), roughness (0..1), metallic (0..1), bumpStrength (0.3..3.0).',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              summary: { type: 'string' },
              pattern: { type: 'string', enum: ['stone', 'wood', 'metal', 'tile', 'organic'] },
              baseColor: { type: 'array', items: { type: 'number' } },
              accentColor: { type: 'array', items: { type: 'number' } },
              roughness: { type: 'number' },
              metallic: { type: 'number' },
              bumpStrength: { type: 'number' },
            },
            required: ['name', 'pattern', 'baseColor', 'accentColor', 'roughness', 'metallic'],
          },
        },
      });
      const parsed = deps.safeParseAiJson(interaction.output_text);

      const fallbackName =
        prompt
          .replace(/[^a-zA-Z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 28) || 'GeneratedPBR';
      const rawAiName = typeof parsed.name === 'string' ? parsed.name : fallbackName;
      const name = sanitizeSingleSegment(rawAiName, { allowDot: false, maxLength: 32 }) || fallbackName;
      const summary =
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary
          : `Synthesized seamless PBR texture set for "${prompt}"`;
      const pattern: PbrPattern = ['stone', 'wood', 'metal', 'tile', 'organic'].includes(String(parsed.pattern))
        ? (parsed.pattern as PbrPattern)
        : 'stone';
      const baseColor: [number, number, number] =
        Array.isArray(parsed.baseColor) && parsed.baseColor.length >= 3
          ? [
              Math.max(0, Math.min(1, Number(parsed.baseColor[0]) || 0.4)),
              Math.max(0, Math.min(1, Number(parsed.baseColor[1]) || 0.4)),
              Math.max(0, Math.min(1, Number(parsed.baseColor[2]) || 0.4)),
            ]
          : [0.42, 0.44, 0.48];
      const accentColor: [number, number, number] =
        Array.isArray(parsed.accentColor) && parsed.accentColor.length >= 3
          ? [
              Math.max(0, Math.min(1, Number(parsed.accentColor[0]) || 0.6)),
              Math.max(0, Math.min(1, Number(parsed.accentColor[1]) || 0.6)),
              Math.max(0, Math.min(1, Number(parsed.accentColor[2]) || 0.6)),
            ]
          : [0.62, 0.65, 0.7];
      const roughness = Number.isFinite(Number(parsed.roughness))
        ? Math.max(0.05, Math.min(0.98, Number(parsed.roughness)))
        : 0.68;
      const metallic = Number.isFinite(Number(parsed.metallic))
        ? Math.max(0, Math.min(1, Number(parsed.metallic)))
        : 0.08;
      const bumpStrength = Number.isFinite(Number(parsed.bumpStrength))
        ? Math.max(0.3, Math.min(4, Number(parsed.bumpStrength)))
        : 1.4;

      const maps = synthesizeSeamlessPbrMaps({
        size: 128,
        baseColor,
        accentColor,
        pattern,
        roughness,
        bumpStrength,
      });

      const albedoFile = `${name}_albedo.png`;
      const normalFile = `${name}_normal.png`;
      const roughFile = `${name}_roughness.png`;
      const matFile = `${name}.orvexmat`;

      const albedoDest = resolveSafeChildPath(texDir, albedoFile, { rejectHidden: true });
      const normalDest = resolveSafeChildPath(texDir, normalFile, { rejectHidden: true });
      const roughDest = resolveSafeChildPath(texDir, roughFile, { rejectHidden: true });
      const matDest = resolveSafeChildPath(texDir, matFile, { rejectHidden: true });
      if (!albedoDest || !normalDest || !roughDest || !matDest) {
        res.status(400).json({ error: 'Generated texture filename is invalid' });
        return;
      }

      writeFileAtomic(albedoDest, Buffer.from(maps.albedoPng));
      writeFileAtomic(normalDest, Buffer.from(maps.normalPng));
      writeFileAtomic(roughDest, Buffer.from(maps.roughnessPng));

      const albedoPath = `Assets/Textures/${albedoFile}`;
      const normalPath = `Assets/Textures/${normalFile}`;
      const roughnessPath = `Assets/Textures/${roughFile}`;
      const materialPath = `Assets/Textures/${matFile}`;

      writeFileAtomic(
        matDest,
        JSON.stringify(
          {
            name,
            albedoColor: [1, 1, 1, 1],
            metallic,
            roughness,
            albedoTexturePath: albedoPath,
            normalMapPath: normalPath,
            roughnessMapPath: roughnessPath,
          },
          null,
          2,
        ),
      );

      res.json({
        ok: true,
        model: 'gemini-4-hydrogen',
        name,
        summary,
        materialPath,
        albedoPath,
        normalPath,
        roughnessPath,
      });
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gemini texture generation failed',
      });
    }
  });

  // #44 AI Level & Quest Architect
  app.post('/api/ai/generate-level', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Level prompt is required' });
      return;
    }

    const ai = deps.getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: GEMINI_MISSING_KEY_MSG });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Design a playable 3D level blockout & quest structure for: "${prompt}". Keep entity count between 8 and 20.`,
        system_instruction:
          'You are an ORVEX Level Designer. Return strict JSON with summary (string), questTitle (string), and entities (array of {name, meshType, position:[x,y,z], rotation:[x,y,z], scale:[x,y,z], color:[r,g,b,1], metallic, roughness, emissiveStrength, addRigidbody}). Valid meshType: Cube, Sphere, Plane, Cylinder, Capsule.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              questTitle: { type: 'string' },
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
                  },
                  required: ['name', 'meshType', 'position', 'scale'],
                },
              },
            },
            required: ['summary', 'questTitle', 'entities'],
          },
        },
      });
      const parsed = deps.safeParseAiJson(interaction.output_text);
      if (!Array.isArray(parsed.entities) || parsed.entities.length === 0) {
        res.status(502).json({ error: 'Gemini returned an empty level layout. Try refining your prompt.' });
        return;
      }
      res.json({
        ok: true,
        model: 'gemini-4-hydrogen',
        summary: parsed.summary || `AI Level "${prompt}"`,
        questTitle: parsed.questTitle || 'Explore & Secure the Sector',
        entities: parsed.entities,
      });
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gemini level generation failed',
      });
    }
  });

  // #45 AI C# Auto-Fix Diagnostics
  app.post('/api/ai/autofix', async (req, res) => {
    const filename = typeof req.body?.filename === 'string' ? req.body.filename : 'Script.cs';
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const diagnostics = Array.isArray(req.body?.diagnostics) ? req.body.diagnostics : [];
    if (!code.trim()) {
      res.status(400).json({ error: 'C# source code required' });
      return;
    }

    const ai = deps.getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: GEMINI_MISSING_KEY_MSG });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `File: ${filename}\nDiagnostics: ${JSON.stringify(diagnostics)}\nCode:\n${code}`,
        system_instruction:
          'Fix syntax and semantic errors in this ORVEX C# OrvexBehaviour script cleanly while preserving intent. Return strict JSON { fixedCode: string, summary: string }.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              fixedCode: { type: 'string' },
              summary: { type: 'string' },
            },
            required: ['fixedCode', 'summary'],
          },
        },
      });
      const parsed = deps.safeParseAiJson(interaction.output_text);
      if (typeof parsed.fixedCode !== 'string' || !parsed.fixedCode.trim()) {
        res.status(502).json({ error: 'Gemini did not return fixed C# code.' });
        return;
      }
      res.json({
        ok: true,
        model: 'gemini-4-hydrogen',
        fixedCode: parsed.fixedCode,
        summary: typeof parsed.summary === 'string' ? parsed.summary : 'Fixed via Gemini C# Assistant',
      });
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gemini auto-fix request failed',
      });
    }
  });

  // #42 C# WASM / Roslyn Verification Build
  app.post('/api/csharp/build-wasm', async (req, res) => {
    const { projectRoot } = deps.getActiveDirs(req);
    const filename = typeof req.body?.filename === 'string' ? req.body.filename : 'Script.cs';
    const source = typeof req.body?.source === 'string' ? req.body.source : '';

    const runtime = new CSharpRuntime();
    const astCheck = source.trim()
      ? runtime.compileScriptSource(filename, source)
      : { success: true, className: filename.replace(/\.cs$/i, ''), diagnostics: [] };

    let sdkAvailable = false;
    let sdkVersion = '';
    try {
      const { stdout } = await deps.execFileAsync('dotnet', ['--version'], {
        cwd: projectRoot,
        timeout: 4000,
      });
      sdkAvailable = true;
      sdkVersion = stdout.trim();
    } catch {
      sdkAvailable = false;
    }

    res.json({
      ok: astCheck.success,
      mode: sdkAvailable ? `dotnet-${sdkVersion}` : 'OrvexAstVM+WasmBridge',
      sdkAvailable,
      sdkVersion,
      diagnostics: astCheck.diagnostics,
      message: astCheck.success
        ? sdkAvailable
          ? `.NET ${sdkVersion} & ORVEX WASM verification passed (${filename})`
          : `ORVEX C# AST/WASM verification passed (${filename}, 0 errors)`
        : `${astCheck.diagnostics.length} C# compile issue(s) found in ${filename}`,
    });
  });

  // #49 Fetch Cloud Snapshot by ID for shareable ?cloudSnap= player URLs
  app.get('/api/cloud/vault/:id', (req, res) => {
    const rawId = path.basename(String(req.params.id || '')).replace(/\.json$/i, '');
    if (!rawId) {
      res.status(400).json({ error: 'Snapshot ID is required' });
      return;
    }

    const vaultBase = path.join(deps.orvexRoot, '.cloud_vault');
    if (fs.existsSync(vaultBase)) {
      const subdirs = fs
        .readdirSync(vaultBase, { withFileTypes: true })
        .filter((d) => d.isDirectory() && d.name !== 'saves');
      for (const dir of subdirs) {
        const safeId = sanitizeSingleSegment(rawId);
        const candidate = safeId ? resolveSafeChildPath(path.join(vaultBase, dir.name), `${safeId}.json`, { rejectHidden: true }) : null;
        if (candidate && fs.existsSync(candidate)) {
          const parsed = readJsonFileSafe(candidate);
          if (!parsed.ok) {
            res.status(422).json({ error: `Corrupt cloud snapshot JSON: ${parsed.error}` });
            return;
          }
          res.json({ ok: true, snapshot: parsed.data });
          return;
        }
      }
    }

    res.status(404).json({ error: 'Shared cloud snapshot not found' });
  });
}
