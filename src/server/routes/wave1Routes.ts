import type express from 'express';
import fs from 'fs';
import path from 'path';
import {
  readJsonFileSafe,
  resolveSafeChildPath,
  sanitizeSingleSegment,
  writeFileAtomic,
} from '../utils/safePaths';
import { buildAssetDependencyGraph } from '../../engine/assets/assetPipeline';

export interface Wave1ProjectEntry {
  id: string;
  name: string;
  projectPath: string;
  orvexprojFile: string;
}

export interface Wave1RoutesDeps {
  getActiveDirs: (req?: express.Request) => {
    projectRoot: string;
    scenesDir: string;
    assetsDir: string;
    scriptsDir: string;
    projFile: string;
  };
  orvexRoot: string;
  sandboxRoot: string;
  collectFiles: (dir: string, rootDir: string) => Array<{ path: string; size: number }>;
  classifyAssetCategory: (relPath: string) => string;
  ensureAssetMeta: (assetFullPath: string) => {
    uuid: string;
    category: string;
    formatInfo?: Record<string, string | number>;
  };
  suppressWatchPath: (absPath: string, ttlMs?: number) => void;
  broadcastLiveSync: (payload: Record<string, unknown>, projectRoot?: string) => void;
  loadHubProjects: () => Wave1ProjectEntry[];
}

function collectDirectoryStats(dir: string): { fileCount: number; totalBytes: number; sceneCount: number } {
  if (!fs.existsSync(dir)) return { fileCount: 0, totalBytes: 0, sceneCount: 0 };
  let fileCount = 0;
  let totalBytes = 0;
  let sceneCount = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else {
        fileCount += 1;
        totalBytes += fs.statSync(full).size;
        if (entry.name.endsWith('.orvexscene')) sceneCount += 1;
      }
    }
  }
  return { fileCount, totalBytes, sceneCount };
}

function findAssetReferencesInProject(
  projectDirs: { assetsDir: string; scenesDir: string; scriptsDir: string },
  targetAssetPath: string,
  deps: Pick<Wave1RoutesDeps, 'collectFiles' | 'classifyAssetCategory' | 'ensureAssetMeta'>,
): Array<{ sourceType: 'Scene' | 'Prefab' | 'Material' | 'Script'; sourcePath: string; detail: string }> {
  const refs: Array<{ sourceType: 'Scene' | 'Prefab' | 'Material' | 'Script'; sourcePath: string; detail: string }> = [];
  const normalizedTarget = targetAssetPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const withoutAssets = normalizedTarget.replace(/^Assets\//i, '');
  const needles = Array.from(new Set([normalizedTarget, withoutAssets, path.basename(normalizedTarget)]));

  const checkJsonText = (
    sourceType: 'Scene' | 'Prefab' | 'Material' | 'Script',
    sourcePath: string,
    absFile: string,
  ) => {
    try {
      const text = fs.readFileSync(absFile, 'utf8');
      for (const needle of needles) {
        if (needle.length >= 3 && text.includes(needle)) {
          refs.push({ sourceType, sourcePath, detail: `References ${needle}` });
          return;
        }
      }
    } catch {
      // ignore unreadable file
    }
  };

  if (fs.existsSync(projectDirs.scenesDir)) {
    for (const f of deps.collectFiles(projectDirs.scenesDir, projectDirs.scenesDir)) {
      if (!f.path.endsWith('.orvexscene')) continue;
      checkJsonText('Scene', `Scenes/${f.path}`, path.join(projectDirs.scenesDir, f.path));
    }
  }

  if (fs.existsSync(projectDirs.assetsDir)) {
    for (const f of deps.collectFiles(projectDirs.assetsDir, projectDirs.assetsDir)) {
      const assetPath = `Assets/${f.path}`;
      if (assetPath === normalizedTarget) continue;
      const abs = path.join(projectDirs.assetsDir, f.path);
      if (f.path.endsWith('.orvexprefab')) {
        checkJsonText('Prefab', assetPath, abs);
      } else if (f.path.endsWith('.orvexmat') || f.path.endsWith('.orvexshader')) {
        checkJsonText('Material', assetPath, abs);
      } else if (f.path.endsWith('.cs')) {
        checkJsonText('Script', assetPath, abs);
      }
    }
  }

  // Also leverage buildAssetDependencyGraph for UUID-linked references
  try {
    const rawAssets = fs.existsSync(projectDirs.assetsDir)
      ? deps.collectFiles(projectDirs.assetsDir, projectDirs.assetsDir).filter((f) => !f.path.endsWith('.meta'))
      : [];
    const assets = rawAssets.map((f) => {
      const full = path.join(projectDirs.assetsDir, f.path);
      const meta = deps.ensureAssetMeta(full);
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
        category: meta.category || deps.classifyAssetCategory(f.path),
        formatInfo: meta.formatInfo,
      };
    });
    const combinedScene: { version: number; sceneName: string; entities: unknown[]; environment?: unknown } = {
      version: 4,
      sceneName: 'AllScenes',
      entities: [],
    };
    if (fs.existsSync(projectDirs.scenesDir)) {
      for (const sf of deps.collectFiles(projectDirs.scenesDir, projectDirs.scenesDir)) {
        if (!sf.path.endsWith('.orvexscene')) continue;
        const parsed = readJsonFileSafe<{ entities?: unknown[]; environment?: unknown }>(
          path.join(projectDirs.scenesDir, sf.path),
        );
        if (parsed.ok && Array.isArray(parsed.data.entities)) {
          combinedScene.entities.push(...parsed.data.entities);
          if (!combinedScene.environment && parsed.data.environment) {
            combinedScene.environment = parsed.data.environment;
          }
        }
      }
    }
    const graph = buildAssetDependencyGraph(combinedScene as never, assets as never, []);
    const node = graph.nodes.find((n) => n.path === normalizedTarget);
    if (node && Array.isArray(node.referencedBy) && node.referencedBy.length > 0 && refs.length === 0) {
      refs.push({
        sourceType: 'Scene',
        sourcePath: 'Scenes (UUID link)',
        detail: `Referenced by ${node.referencedBy.length} entity(s)`,
      });
    }
  } catch {
    // non-fatal supplemental check
  }

  return refs;
}

export function registerWave1Routes(app: express.Express, deps: Wave1RoutesDeps): void {
  // =========================================================================
  // #41 Full Asset CRUD & Reference-Guarded Deletion
  // =========================================================================
  app.get('/api/assets/references', (req, res) => {
    const dirs = deps.getActiveDirs(req);
    const rawPath = typeof req.query.path === 'string' ? req.query.path.trim() : '';
    const rel = rawPath.replace(/\\/g, '/').replace(/^Assets\//i, '').replace(/^\/+/, '');
    const full = resolveSafeChildPath(dirs.assetsDir, rel);
    if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.status(404).json({ error: 'Asset not found' });
      return;
    }
    const assetPath = `Assets/${path.relative(dirs.assetsDir, full).replace(/\\/g, '/')}`;
    const references = findAssetReferencesInProject(dirs, assetPath, deps);
    res.json({ ok: true, assetPath, references, referenceCount: references.length });
  });

  app.delete('/api/assets', (req, res) => {
    const dirs = deps.getActiveDirs(req);
    const rawPath =
      typeof req.query.path === 'string'
        ? req.query.path
        : typeof req.body?.assetPath === 'string'
          ? req.body.assetPath
          : typeof req.body?.path === 'string'
            ? req.body.path
            : '';
    const force = req.query.force === 'true' || req.body?.force === true;
    const rel = rawPath.replace(/\\/g, '/').replace(/^Assets\//i, '').replace(/^\/+/, '');
    const full = resolveSafeChildPath(dirs.assetsDir, rel);
    if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.status(404).json({ error: 'Asset not found' });
      return;
    }
    const cleanRel = path.relative(dirs.assetsDir, full).replace(/\\/g, '/');
    const assetPath = `Assets/${cleanRel}`;
    const references = findAssetReferencesInProject(dirs, assetPath, deps);
    if (references.length > 0 && !force) {
      res.status(409).json({
        error: `Asset is referenced in ${references.length} place(s). Confirm force delete to remove anyway.`,
        requiresForce: true,
        assetPath,
        references,
      });
      return;
    }

    const removedFiles: string[] = [];
    const removeIfExists = (abs: string) => {
      if (fs.existsSync(abs) && !fs.statSync(abs).isDirectory()) {
        deps.suppressWatchPath(abs);
        fs.unlinkSync(abs);
        removedFiles.push(path.basename(abs));
      }
    };

    const category = deps.classifyAssetCategory(cleanRel);
    removeIfExists(full);
    removeIfExists(`${full}.meta`);
    if (/\.glb$/i.test(full)) {
      removeIfExists(full.replace(/\.glb$/i, '.lod1.glb'));
      removeIfExists(full.replace(/\.glb$/i, '.lod2.glb'));
    }
    if (/\.(png|jpg|jpeg|webp|tga)$/i.test(full)) {
      removeIfExists(full.replace(/\.(png|jpg|jpeg|webp|tga)$/i, '.ktx2'));
    }

    deps.broadcastLiveSync(
      {
        type: 'asset:removed',
        clientId: 'server',
        assetChange: {
          assetPath,
          relPath: cleanRel,
          eventKind: 'removed',
          category,
          timestamp: Date.now(),
        },
      },
      dirs.projectRoot,
    );

    res.json({ ok: true, assetPath, removedFiles, referencesCleared: references.length });
  });

  app.delete('/api/scene', (req, res) => {
    const dirs = deps.getActiveDirs(req);
    const rawName =
      typeof req.query.filename === 'string'
        ? req.query.filename
        : typeof req.query.name === 'string'
          ? req.query.name
          : typeof req.body?.filename === 'string'
            ? req.body.filename
            : '';
    const force = req.query.force === 'true' || req.body?.force === true;
    const base = sanitizeSingleSegment(path.basename(rawName.trim()));
    if (!base) {
      res.status(400).json({ error: 'Valid scene filename required' });
      return;
    }
    const finalName = base.endsWith('.orvexscene') ? base : `${base}.orvexscene`;
    const target = resolveSafeChildPath(dirs.scenesDir, finalName, { rejectHidden: true });
    if (!target || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      res.status(404).json({ error: 'Scene not found' });
      return;
    }
    const remaining = fs
      .readdirSync(dirs.scenesDir)
      .filter((f) => f.endsWith('.orvexscene') && f !== finalName);
    if (remaining.length === 0 && !force) {
      res.status(409).json({
        error: 'Cannot delete the last remaining scene in the project.',
        requiresForce: true,
      });
      return;
    }
    deps.suppressWatchPath(target);
    fs.unlinkSync(target);
    deps.broadcastLiveSync(
      {
        type: 'asset:removed',
        clientId: 'server',
        assetChange: {
          assetPath: `Scenes/${finalName}`,
          relPath: finalName,
          eventKind: 'removed',
          category: 'Scene',
          timestamp: Date.now(),
        },
      },
      dirs.projectRoot,
    );
    res.json({ ok: true, filename: finalName, remainingScenes: remaining });
  });

  app.delete('/api/prefab', (req, res) => {
    const dirs = deps.getActiveDirs(req);
    const rawName =
      typeof req.query.path === 'string'
        ? req.query.path
        : typeof req.query.name === 'string'
          ? req.query.name
          : typeof req.body?.path === 'string'
            ? req.body.path
            : '';
    const force = req.query.force === 'true' || req.body?.force === true;
    const cleanRel = rawName.replace(/\\/g, '/').replace(/^Assets\//i, '').replace(/^\/+/, '');
    const withFolder = cleanRel.includes('/') ? cleanRel : `Prefabs/${cleanRel}`;
    const withExt = withFolder.endsWith('.orvexprefab') ? withFolder : `${withFolder}.orvexprefab`;
    const target = resolveSafeChildPath(dirs.assetsDir, withExt, { rejectHidden: true });
    if (!target || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      res.status(404).json({ error: 'Prefab not found' });
      return;
    }
    const rel = path.relative(dirs.assetsDir, target).replace(/\\/g, '/');
    const assetPath = `Assets/${rel}`;
    const references = findAssetReferencesInProject(dirs, assetPath, deps);
    if (references.length > 0 && !force) {
      res.status(409).json({
        error: `Prefab is referenced in ${references.length} place(s).`,
        requiresForce: true,
        assetPath,
        references,
      });
      return;
    }
    deps.suppressWatchPath(target);
    fs.unlinkSync(target);
    if (fs.existsSync(`${target}.meta`)) {
      deps.suppressWatchPath(`${target}.meta`);
      fs.unlinkSync(`${target}.meta`);
    }
    res.json({ ok: true, assetPath });
  });

  app.delete('/api/cloud/vault/:id', (req, res) => {
    const { projectRoot } = deps.getActiveDirs(req);
    const safeId = sanitizeSingleSegment(String(req.params.id || '').replace(/\.json$/i, ''));
    if (!safeId) {
      res.status(400).json({ error: 'Valid snapshot ID required' });
      return;
    }
    const safeProj = path.basename(projectRoot).replace(/[^a-zA-Z0-9_-]/g, '_') || 'SandboxProject';
    const vaultDir = path.join(deps.orvexRoot, '.cloud_vault', safeProj);
    const target = resolveSafeChildPath(vaultDir, `${safeId}.json`, { rejectHidden: true });
    if (!target || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Cloud snapshot not found' });
      return;
    }
    fs.unlinkSync(target);
    res.json({ ok: true, id: safeId });
  });

  // =========================================================================
  // #31 Data Tables & Scriptable Asset Editor (CSV / JSON)
  // =========================================================================
  const getTablesDir = (req: express.Request) => {
    const { assetsDir } = deps.getActiveDirs(req);
    const dir = path.join(assetsDir, 'DataTables');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  };

  app.get('/api/datatables', (req, res) => {
    const dir = getTablesDir(req);
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.orvextable.json'))
      .sort();
    const tables = files.map((filename) => {
      const full = path.join(dir, filename);
      const parsed = readJsonFileSafe<{
        name?: string;
        columns?: unknown[];
        rows?: unknown[];
        updatedAt?: string;
      }>(full);
      const name = filename.replace(/\.orvextable\.json$/i, '');
      return {
        filename,
        name: parsed.ok && parsed.data.name ? parsed.data.name : name,
        columnCount: parsed.ok && Array.isArray(parsed.data.columns) ? parsed.data.columns.length : 0,
        rowCount: parsed.ok && Array.isArray(parsed.data.rows) ? parsed.data.rows.length : 0,
        updatedAt: parsed.ok ? parsed.data.updatedAt || null : null,
        corrupt: !parsed.ok,
      };
    });
    res.json({ ok: true, tables });
  });

  app.get('/api/datatables/:name', (req, res) => {
    const dir = getTablesDir(req);
    const safeName = sanitizeSingleSegment(
      String(req.params.name || '').replace(/\.orvextable\.json$/i, ''),
    );
    if (!safeName) {
      res.status(400).json({ error: 'Valid table name required' });
      return;
    }
    const target = resolveSafeChildPath(dir, `${safeName}.orvextable.json`, { rejectHidden: true });
    if (!target || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Data table not found' });
      return;
    }
    const parsed = readJsonFileSafe(target);
    if (!parsed.ok) {
      res.status(422).json({ error: `Corrupt data table JSON: ${parsed.error}` });
      return;
    }
    res.json({ ok: true, table: parsed.data });
  });

  app.post('/api/datatables', (req, res) => {
    const dir = getTablesDir(req);
    const table = req.body?.table;
    const rawName = typeof req.body?.name === 'string' ? req.body.name : table?.name;
    const safeName = sanitizeSingleSegment(rawName, { allowDot: false, maxLength: 64 });
    if (!safeName || !table || !Array.isArray(table.columns) || !Array.isArray(table.rows)) {
      res.status(400).json({ error: 'Valid table name, columns, and rows required' });
      return;
    }
    const target = resolveSafeChildPath(dir, `${safeName}.orvextable.json`, { rejectHidden: true });
    if (!target) {
      res.status(400).json({ error: 'Invalid data table name' });
      return;
    }
    const payload = {
      version: 1,
      name: safeName,
      columns: table.columns,
      rows: table.rows,
      updatedAt: new Date().toISOString(),
    };
    deps.suppressWatchPath(target);
    writeFileAtomic(target, JSON.stringify(payload, null, 2));
    res.json({ ok: true, name: safeName, filename: `${safeName}.orvextable.json`, table: payload });
  });

  app.delete('/api/datatables/:name', (req, res) => {
    const dir = getTablesDir(req);
    const safeName = sanitizeSingleSegment(
      String(req.params.name || '').replace(/\.orvextable\.json$/i, ''),
    );
    if (!safeName) {
      res.status(400).json({ error: 'Valid table name required' });
      return;
    }
    const target = resolveSafeChildPath(dir, `${safeName}.orvextable.json`, { rejectHidden: true });
    if (!target || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Data table not found' });
      return;
    }
    deps.suppressWatchPath(target);
    fs.unlinkSync(target);
    res.json({ ok: true, name: safeName });
  });

  // =========================================================================
  // #37 Object Pooling Config Persistence
  // =========================================================================
  const getPoolsFile = (req: express.Request) => {
    const { projectRoot } = deps.getActiveDirs(req);
    const settingsDir = path.join(projectRoot, 'ProjectSettings');
    fs.mkdirSync(settingsDir, { recursive: true });
    return path.join(settingsDir, 'object_pools.json');
  };

  app.get('/api/object-pools', (req, res) => {
    const file = getPoolsFile(req);
    if (!fs.existsSync(file)) {
      res.json({ ok: true, pools: [] });
      return;
    }
    const parsed = readJsonFileSafe<{ pools?: unknown[] }>(file);
    if (!parsed.ok) {
      res.status(422).json({ error: `Corrupt object pools config: ${parsed.error}` });
      return;
    }
    res.json({ ok: true, pools: Array.isArray(parsed.data.pools) ? parsed.data.pools : [] });
  });

  app.post('/api/object-pools', (req, res) => {
    const file = getPoolsFile(req);
    const pools = req.body?.pools;
    if (!Array.isArray(pools)) {
      res.status(400).json({ error: 'pools array is required' });
      return;
    }
    writeFileAtomic(file, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), pools }, null, 2));
    res.json({ ok: true, count: pools.length });
  });

  // =========================================================================
  // #46 Live Build Size Breakdown & Asset Compression Advisor
  // =========================================================================
  app.get('/api/export/analyze', (req, res) => {
    const { assetsDir, scenesDir, projectRoot } = deps.getActiveDirs(req);
    const assetFiles = fs.existsSync(assetsDir)
      ? deps.collectFiles(assetsDir, assetsDir).filter((f) => !f.path.endsWith('.meta'))
      : [];
    const sceneFiles = fs.existsSync(scenesDir)
      ? deps.collectFiles(scenesDir, scenesDir).filter((f) => f.path.endsWith('.orvexscene'))
      : [];

    const buckets = new Map<string, { category: string; bytes: number; count: number }>();
    const addBucket = (category: string, bytes: number) => {
      const cur = buckets.get(category) ?? { category, bytes: 0, count: 0 };
      cur.bytes += bytes;
      cur.count += 1;
      buckets.set(category, cur);
    };

    const oversized: Array<{
      path: string;
      category: string;
      sizeBytes: number;
      recommendation: string;
    }> = [];

    for (const f of assetFiles) {
      const category = deps.classifyAssetCategory(f.path);
      addBucket(category, f.size);
      const ext = path.extname(f.path).toLowerCase();
      if (category === 'Texture' && f.size > 1_500_000 && ext !== '.ktx2') {
        oversized.push({
          path: `Assets/${f.path}`,
          category,
          sizeBytes: f.size,
          recommendation: 'Resize below 1024px or use KTX2/WebP compression for faster web loading.',
        });
      } else if (category === 'Model3D' && f.size > 3_000_000) {
        oversized.push({
          path: `Assets/${f.path}`,
          category,
          sizeBytes: f.size,
          recommendation: 'Enable meshopt/Draco compression and LOD1/LOD2 generation in import settings.',
        });
      } else if (category === 'Audio' && f.size > 1_000_000 && ext === '.wav') {
        oversized.push({
          path: `Assets/${f.path}`,
          category,
          sizeBytes: f.size,
          recommendation: 'Convert uncompressed WAV to OGG/MP3 to cut audio payload by ~80%.',
        });
      }
    }

    for (const sf of sceneFiles) {
      addBucket('Scene', sf.size);
    }

    // Estimated baseline standalone player bundle (Three.js + Rapier WASM + UI)
    const runtimeBaselineBytes = 1_850_000;
    addBucket('Runtime', runtimeBaselineBytes);

    const breakdown = Array.from(buckets.values()).sort((a, b) => b.bytes - a.bytes);
    const totalBytes = breakdown.reduce((acc, b) => acc + b.bytes, 0);
    const webBudgetBytes = 15 * 1024 * 1024;
    const mobileBudgetBytes = 8 * 1024 * 1024;

    oversized.sort((a, b) => b.sizeBytes - a.sizeBytes);

    res.json({
      ok: true,
      projectName: path.basename(projectRoot),
      totalBytes,
      assetFileCount: assetFiles.length,
      sceneFileCount: sceneFiles.length,
      webBudgetBytes,
      mobileBudgetBytes,
      breakdown: breakdown.map((b) => ({
        ...b,
        percent: totalBytes > 0 ? Number(((b.bytes / totalBytes) * 100).toFixed(1)) : 0,
      })),
      oversized: oversized.slice(0, 15),
    });
  });

  // =========================================================================
  // #48 Project Backup Browser, Diff & One-Click Restore
  // =========================================================================
  const backupRoot = path.join(deps.orvexRoot, 'Backups');

  const resolveProjectById = (id: string): Wave1ProjectEntry | null => {
    const projects = deps.loadHubProjects();
    return projects.find((p) => p.id === id) ?? null;
  };

  app.get('/api/hub/projects/:id/backups', (req, res) => {
    const entry = resolveProjectById(req.params.id);
    if (!entry) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const safePrefix = `${entry.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Project'}_`;
    if (!fs.existsSync(backupRoot)) {
      res.json({ ok: true, projectId: entry.id, backups: [] });
      return;
    }
    const entries = fs
      .readdirSync(backupRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith(safePrefix))
      .map((d) => {
        const abs = path.join(backupRoot, d.name);
        const stat = fs.statSync(abs);
        const stats = collectDirectoryStats(abs);
        return {
          name: d.name,
          createdAt: stat.mtime.toISOString(),
          fileCount: stats.fileCount,
          sceneCount: stats.sceneCount,
          sizeBytes: stats.totalBytes,
          isPreRestoreSafety: d.name.includes('_prerestore_'),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    res.json({ ok: true, projectId: entry.id, projectName: entry.name, backups: entries });
  });

  app.post('/api/hub/projects/:id/backups/restore', (req, res) => {
    const entry = resolveProjectById(req.params.id);
    if (!entry) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const safeBackupName = sanitizeSingleSegment(req.body?.backupName);
    if (!safeBackupName) {
      res.status(400).json({ error: 'Valid backupName required' });
      return;
    }
    const safePrefix = `${entry.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Project'}_`;
    if (!safeBackupName.startsWith(safePrefix)) {
      res.status(403).json({ error: 'Backup does not belong to the requested project' });
      return;
    }
    const srcBackup = resolveSafeChildPath(backupRoot, safeBackupName, { rejectHidden: true });
    if (!srcBackup || !fs.existsSync(srcBackup) || !fs.statSync(srcBackup).isDirectory()) {
      res.status(404).json({ error: 'Backup folder not found' });
      return;
    }

    // Create automatic safety backup of current project state before overwriting
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const safetyName = `${safePrefix}prerestore_${stamp}`;
    const safetyDir = path.join(backupRoot, safetyName);
    if (fs.existsSync(entry.projectPath)) {
      fs.mkdirSync(safetyDir, { recursive: true });
      for (const sub of ['Scenes', 'Assets', 'ProjectSettings']) {
        const curSub = path.join(entry.projectPath, sub);
        if (fs.existsSync(curSub)) {
          fs.cpSync(curSub, path.join(safetyDir, sub), { recursive: true });
        }
      }
      const curProj = path.join(entry.projectPath, entry.orvexprojFile);
      if (fs.existsSync(curProj)) {
        fs.copyFileSync(curProj, path.join(safetyDir, entry.orvexprojFile));
      }
    }

    fs.mkdirSync(entry.projectPath, { recursive: true });
    for (const sub of ['Scenes', 'Assets', 'ProjectSettings']) {
      const srcSub = path.join(srcBackup, sub);
      const dstSub = path.join(entry.projectPath, sub);
      if (fs.existsSync(srcSub)) {
        if (fs.existsSync(dstSub)) {
          fs.rmSync(dstSub, { recursive: true, force: true });
        }
        fs.cpSync(srcSub, dstSub, { recursive: true });
      }
    }
    const srcProj = path.join(srcBackup, entry.orvexprojFile);
    if (fs.existsSync(srcProj)) {
      fs.copyFileSync(srcProj, path.join(entry.projectPath, entry.orvexprojFile));
    }

    deps.broadcastLiveSync(
      {
        type: 'asset:changed',
        clientId: 'server',
        assetChange: {
          assetPath: 'Project',
          relPath: '',
          eventKind: 'changed',
          category: 'Scene',
          timestamp: Date.now(),
        },
      },
      entry.projectPath,
    );

    res.json({
      ok: true,
      restoredFrom: safeBackupName,
      safetyBackupName: safetyName,
      restoredAt: new Date().toISOString(),
    });
  });

  app.delete('/api/hub/projects/:id/backups/:backupName', (req, res) => {
    const entry = resolveProjectById(req.params.id);
    if (!entry) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const safeBackupName = sanitizeSingleSegment(req.params.backupName);
    const safePrefix = `${entry.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Project'}_`;
    if (!safeBackupName || !safeBackupName.startsWith(safePrefix)) {
      res.status(400).json({ error: 'Invalid backup name' });
      return;
    }
    const target = resolveSafeChildPath(backupRoot, safeBackupName, { rejectHidden: true });
    if (!target || !fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
      res.status(404).json({ error: 'Backup not found' });
      return;
    }
    fs.rmSync(target, { recursive: true, force: true });
    res.json({ ok: true, deleted: safeBackupName });
  });
}
