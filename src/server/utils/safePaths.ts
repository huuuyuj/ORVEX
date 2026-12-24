import fs from 'fs';
import path from 'path';

/**
 * Sanitizes a single path segment (filename or folder name).
 * Rejects empty values, `.`, `..`, and any path separator/traversal attempt.
 */
export function sanitizeSingleSegment(
  raw: unknown,
  options?: { maxLength?: number; allowDot?: boolean; allowHidden?: boolean },
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('\0')) {
    return null;
  }
  const allowDot = options?.allowDot !== false;
  const cleaned = allowDot
    ? trimmed.replace(/[^a-zA-Z0-9_.-]/g, '_')
    : trimmed.replace(/[^a-zA-Z0-9_-]/g, '_');
  const maxLen = options?.maxLength ?? 120;
  const bounded = cleaned.slice(0, maxLen);
  if (!bounded || bounded === '.' || bounded === '..') return null;
  if (!options?.allowHidden && bounded.startsWith('.')) return null;
  if (bounded.includes('..')) return null;
  return bounded;
}

/**
 * Returns true if any segment of a relative path starts with `.` (hidden file/folder).
 */
export function hasHiddenPathSegment(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, '/');
  return normalized
    .split('/')
    .some((seg) => seg.length > 0 && seg.startsWith('.'));
}

/**
 * Resolves a child path strictly inside `baseDir` using a trailing `path.sep` check.
 * Optionally rejects hidden segments and `.` / `..`.
 */
export function resolveSafeChildPath(
  baseDir: string,
  relativePath: string,
  options?: { allowBaseDir?: boolean; rejectHidden?: boolean },
): string | null {
  if (typeof relativePath !== 'string' || relativePath.includes('\0')) return null;
  const cleaned = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.some((s) => s === '.' || s === '..')) return null;
  if (options?.rejectHidden && segments.some((s) => s.startsWith('.'))) return null;
  const resolvedBase = path.resolve(baseDir);
  const resolved = path.resolve(resolvedBase, ...segments);
  if (resolved === resolvedBase) {
    return options?.allowBaseDir ? resolved : null;
  }
  if (!resolved.startsWith(resolvedBase + path.sep)) return null;
  return resolved;
}

/**
 * Atomically writes a UTF-8 or binary file via sibling temp file + rename.
 */
export function writeFileAtomic(targetPath: string, content: string | Buffer): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`;
  try {
    if (typeof content === 'string') {
      fs.writeFileSync(tmpPath, content, 'utf8');
    } else {
      fs.writeFileSync(tmpPath, content);
    }
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore temp cleanup failure
    }
    throw err;
  }
}

/**
 * Safely reads and parses a JSON file from disk without throwing raw SyntaxError.
 */
export function readJsonFileSafe<T = unknown>(
  filePath: string,
): { ok: true; data: T } | { ok: false; error: string } {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return { ok: true, data: JSON.parse(raw) as T };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON file';
    return { ok: false, error: message };
  }
}

/**
 * Canonical strict child-path resolver replacing any legacy local ensureSafeChildPath copies.
 * Normalizes separators, rejects null bytes, `.`/`..`, hidden segments, and enforces trailing `path.sep`.
 */
export function ensureSafeChildPath(
  baseDir: string,
  relativePath: string,
  options?: { allowBaseDir?: boolean; rejectHidden?: boolean },
): string | null {
  return resolveSafeChildPath(baseDir, relativePath, {
    allowBaseDir: options?.allowBaseDir ?? false,
    rejectHidden: options?.rejectHidden ?? true,
  });
}

/**
 * Sanitizes a multi-segment relative path (e.g. `Gameplay/PlayerController.cs`).
 * Rejects empty paths, `.`/`..`, hidden segments, null bytes, and absolute roots.
 */
export function sanitizeRelativeSubPath(
  raw: string,
  options?: { stripPrefix?: RegExp; maxSegmentLength?: number; maxSegments?: number },
): string | null {
  if (typeof raw !== 'string' || raw.includes('\0')) return null;
  let normalized = raw.replace(/\\/g, '/').trim();
  if (options?.stripPrefix) normalized = normalized.replace(options.stripPrefix, '');
  normalized = normalized.replace(/^\/+/, '');
  if (!normalized) return null;
  const rawSegments = normalized.split('/').filter(Boolean);
  const maxSegs = options?.maxSegments ?? 12;
  if (rawSegments.length === 0 || rawSegments.length > maxSegs) return null;
  const maxLen = options?.maxSegmentLength ?? 120;
  const safeSegments: string[] = [];
  for (const seg of rawSegments) {
    const clean = sanitizeSingleSegment(seg, { maxLength: maxLen, allowDot: true, allowHidden: false });
    if (!clean) return null;
    safeSegments.push(clean);
  }
  return safeSegments.join('/');
}

/**
 * Lightweight FIFO async mutex to serialize state transitions (e.g. activeProjectRoot switching).
 */
export function createAsyncMutex(): <T>(task: () => Promise<T> | T) => Promise<T> {
  let chain: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T> | T): Promise<T> => {
    const next = chain.then(() => task());
    chain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };
}

