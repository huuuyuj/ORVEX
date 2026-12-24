import type express from 'express';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { sanitizeSingleSegment, writeFileAtomic } from '../utils/safePaths';

export interface HorizonRoutesDeps {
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
}

const MISSING_KEY_MSG =
  'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to use AI Studio.';

// Dedicated v1beta clients (never mutate the shared v1 client)
let cachedAudioAi: GoogleGenAI | null = null;
let cachedAudioKey = '';
function getAudioAiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY || '';
  if (!key) return null;
  if (!cachedAudioAi || cachedAudioKey !== key) {
    cachedAudioKey = key;
    cachedAudioAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAudioAi;
}

let cachedDecisionAi: GoogleGenAI | null = null;
let cachedDecisionKey = '';
function getDecisionAiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY || '';
  if (!key) return null;
  if (!cachedDecisionAi || cachedDecisionKey !== key) {
    cachedDecisionKey = key;
    cachedDecisionAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedDecisionAi;
}

export function registerHorizonRoutes(app: express.Express, deps: HorizonRoutesDeps): void {
  // #11 AI Atmosphere & Skybox Parameter Synthesizer (gemini-helium structured JSON)
  app.post('/api/horizon/ai/atmosphere', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Atmosphere prompt is required.' });
      return;
    }
    const ai = deps.getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: MISSING_KEY_MSG });
      return;
    }
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are a 3D lighting director. Convert the mood prompt into physically balanced sky, sun, and fog parameters.',
        input: `Atmosphere mood: ${prompt}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              timeOfDayHours: { type: 'number' },
              fogEnabled: { type: 'boolean' },
              fogDensity: { type: 'number' },
              fogColor: { type: 'array', items: { type: 'number' } },
              sunIntensity: { type: 'number' },
              exposure: { type: 'number' },
              summary: { type: 'string' },
            },
            required: ['title', 'timeOfDayHours', 'fogEnabled', 'fogDensity', 'summary'],
          },
        },
      });
      const parsed = deps.safeParseAiJson(interaction.output_text);
      res.json({ ok: true, model: 'gemini-helium', atmosphere: parsed });
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Atmosphere synthesis failed.',
      });
    }
  });

  // #12 AI Adaptive Music & Stem Blueprint (gemini-helium structured composition plan)
  app.post('/api/horizon/ai/music-plan', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Music mood prompt is required.' });
      return;
    }
    const ai = deps.getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: MISSING_KEY_MSG });
      return;
    }
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are a game composer. Output an adaptive 4-stem music architecture plan (Ambient, Exploration, Tension, Combat) suitable for loop playback.',
        input: `Game soundtrack brief: ${prompt}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              bpm: { type: 'number' },
              musicalKey: { type: 'string' },
              loopBars: { type: 'number' },
              stems: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    instruments: { type: 'string' },
                    intensity: { type: 'string' },
                  },
                  required: ['name', 'instruments', 'intensity'],
                },
              },
              lyriaPrompt: { type: 'string' },
            },
            required: ['title', 'bpm', 'musicalKey', 'stems', 'lyriaPrompt'],
          },
        },
      });
      const parsed = deps.safeParseAiJson(interaction.output_text);
      res.json({ ok: true, model: 'gemini-helium', plan: parsed });
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Music plan generation failed.',
      });
    }
  });

  // #13 AI NPC Voice Acting TTS Studio (gemini-3.8-flash-lite-tts / gemini-3.8-flash-tts on v1beta)
  app.post('/api/horizon/ai/voice', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const style = typeof req.body?.style === 'string' ? req.body.style.trim() : 'Natural game NPC character voice';
    const voice = typeof req.body?.voice === 'string' ? req.body.voice : 'Kore';
    const language = typeof req.body?.language === 'string' ? req.body.language : 'en-US';
    const expressive = Boolean(req.body?.expressive);
    const clipNameRaw = typeof req.body?.clipName === 'string' ? req.body.clipName : 'npc_line';

    if (!text) {
      res.status(400).json({ error: 'Dialogue text is required.' });
      return;
    }
    const audioAi = getAudioAiClient();
    if (!audioAi) {
      res.status(503).json({ error: MISSING_KEY_MSG });
      return;
    }
    const model = expressive ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts';
    try {
      const interaction = await audioAi.interactions.create({
        model,
        input: [
          {
            type: 'text',
            text,
            annotations: [{ type: 'speech_metadata', style }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language, voice }],
        },
        store: false,
      });
      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'No audio returned by TTS model.' });
        return;
      }

      // Persist WAV directly inside project Assets/Audio
      const safeName = sanitizeSingleSegment(clipNameRaw.replace(/\s+/g, '_')) || 'npc_line';
      const relPath = path.join('Audio', `${safeName}_${Date.now()}.wav`);
      const { assetsDir } = deps.getActiveDirs(req);
      const targetAbs = deps.ensureSafeChildPath(assetsDir, relPath);
      let assetPath = '';
      if (targetAbs) {
        writeFileAtomic(targetAbs, Buffer.from(audio.data, 'base64'));
        assetPath = `Assets/${relPath.replace(/\\/g, '/')}`;
      }

      res.json({
        ok: true,
        model,
        mimeType: audio.mime_type || 'audio/wav',
        audioBase64: audio.data,
        assetPath,
      });
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'NPC TTS generation failed.',
      });
    }
  });

  // #17 Sketch-to-3D Blockout Converter (gemini-helium multimodal image -> entities)
  app.post('/api/horizon/ai/blockout-from-sketch', async (req, res) => {
    const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'image/png';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : 'Convert this top-down sketch into a clean 3D blockout level.';
    if (!imageBase64) {
      res.status(400).json({ error: 'A sketch image is required.' });
      return;
    }
    const ai = deps.getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: MISSING_KEY_MSG });
      return;
    }
    try {
      const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are a 3D level designer. Read a top-down layout sketch and emit grounded 3D primitive blockout entities (walls, platforms, pillars, rooms) within X/Z [-18, 18].',
        input: [
          { type: 'image', mime_type: mimeType, data: cleanBase64 },
          { type: 'text', text: note },
        ],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              entities: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    meshType: { type: 'string' },
                    position: { type: 'array', items: { type: 'number' } },
                    scale: { type: 'array', items: { type: 'number' } },
                    color: { type: 'array', items: { type: 'number' } },
                  },
                  required: ['name', 'meshType', 'position', 'scale'],
                },
              },
            },
            required: ['summary', 'entities'],
          },
        },
      });
      const parsed = deps.safeParseAiJson(interaction.output_text);
      res.json({ ok: true, model: 'gemini-helium', blockout: parsed });
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Sketch-to-blockout conversion failed.',
      });
    }
  });

  // #19 Calibrated Scene QA Rubric Scorer (gemini-decision-2 via Decisions API)
  app.post('/api/horizon/ai/qa-score', async (req, res) => {
    const summary = typeof req.body?.sceneSummary === 'string' ? req.body.sceneSummary.trim() : '';
    if (!summary) {
      res.status(400).json({ error: 'Scene summary is required.' });
      return;
    }
    const decisionAi = getDecisionAiClient();
    if (!decisionAi) {
      res.status(503).json({ error: MISSING_KEY_MSG });
      return;
    }
    try {
      const result = await decisionAi.decisions.create({
        model: 'gemini-decision-2',
        input: summary,
        questions: {
          lighting_balance: {
            type: 'score',
            instructions: 'Evaluate whether this 3D scene summary has balanced lighting (key, fill, sky, and shadow setup).',
            criteria: [
              'No lighting or completely dark/unplayable.',
              'Sparse single light with poor contrast.',
              'Basic readable lighting setup.',
              'Well-balanced key/sky/atmosphere setup.',
              'Production-ready cinematic lighting setup.',
            ],
          },
          playable_ready: {
            type: 'noul',
            instructions: 'Does this scene contain both a camera and grounded geometry suitable for Play Mode?',
            criteria: {
              true_description: 'Has at least one camera and multiple entities suitable for play.',
              false_description: 'Missing camera or completely empty scene.',
            },
          },
          performance_risk: {
            type: 'choice',
            instructions: 'Estimate the browser performance risk of this scene configuration.',
            criteria: {
              low: 'Lightweight scene suitable for all browsers and mobile.',
              moderate: 'Medium complexity needing standard quality scaling.',
              high: 'Heavy lighting or entity count risking frame drops.',
            },
          },
        },
      });
      res.json({ ok: true, model: 'gemini-decision-2', answers: result.answers });
    } catch (err: unknown) {
      // Fall back cleanly with HTTP error so UI surfaces actual upstream message
      res.status(502).json({
        error: err instanceof Error ? err.message : 'QA rubric evaluation failed.',
      });
    }
  });
}
