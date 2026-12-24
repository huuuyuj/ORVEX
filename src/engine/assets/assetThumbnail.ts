import type { AssetEntry, Vec3 } from '../core/types';

export interface AssetThumbnailOptions {
  size?: number;
  albedo?: Vec3;
  metallic?: number;
  roughness?: number;
}

const thumbnailCache = new Map<string, string>();
const MAX_THUMBNAIL_CACHE = 256;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function rgbCss(c: Vec3, scale = 1): string {
  const r = Math.round(clamp01(c[0] * scale) * 255);
  const g = Math.round(clamp01(c[1] * scale) * 255);
  const b = Math.round(clamp01(c[2] * scale) * 255);
  return `rgb(${r},${g},${b})`;
}

function hashHue(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0;
  }
  return h % 360;
}

function generateSvgThumbnailDataUrl(asset: AssetEntry, opts: AssetThumbnailOptions): string {
  const size = opts.size ?? 64;
  const ext = (asset.extension || asset.ext || '').toLowerCase();
  const hue = hashHue(asset.uuid || asset.path || asset.name);
  const baseColor = opts.albedo
    ? rgbCss(opts.albedo)
    : `hsl(${hue}, 62%, 52%)`;
  const hiColor = opts.albedo
    ? rgbCss([opts.albedo[0] + 0.35, opts.albedo[1] + 0.35, opts.albedo[2] + 0.35])
    : `hsl(${hue}, 74%, 78%)`;
  const darkColor = opts.albedo
    ? rgbCss(opts.albedo, 0.28)
    : `hsl(${hue}, 45%, 18%)`;

  let bodySvg = '';
  if (asset.category === 'Material' || ext === '.orvexmat') {
    const specOpacity = (1 - clamp01(opts.roughness ?? 0.35)) * 0.75 + 0.15;
    bodySvg = `
      <defs>
        <radialGradient id="matSphere" cx="35%" cy="32%" r="65%">
          <stop offset="0%" stop-color="${hiColor}"/>
          <stop offset="55%" stop-color="${baseColor}"/>
          <stop offset="100%" stop-color="${darkColor}"/>
        </radialGradient>
      </defs>
      <circle cx="32" cy="32" r="21" fill="url(#matSphere)" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
      <ellipse cx="24" cy="22" rx="7" ry="4" fill="rgba(255,255,255,${specOpacity.toFixed(2)})" transform="rotate(-28 24 22)"/>
    `;
  } else if (asset.category === 'Model3D' || ['.glb', '.gltf', '.fbx', '.obj', '.dae', '.stl', '.ply'].includes(ext)) {
    // Isometric shaded 3D mesh preview
    bodySvg = `
      <polygon points="32,10 52,21 32,32 12,21" fill="#60a5fa" fill-opacity="0.88" stroke="#bae6fd" stroke-width="1"/>
      <polygon points="12,21 32,32 32,54 12,43" fill="#2563eb" fill-opacity="0.92" stroke="#93c5fd" stroke-width="1"/>
      <polygon points="52,21 32,32 32,54 52,43" fill="#1d4ed8" fill-opacity="0.95" stroke="#60a5fa" stroke-width="1"/>
      <line x1="32" y1="10" x2="32" y2="54" stroke="rgba(255,255,255,0.25)" stroke-width="0.75"/>
    `;
  } else if (asset.category === 'Prefab' || ext === '.orvexprefab') {
    bodySvg = `
      <rect x="14" y="14" width="36" height="36" rx="5" fill="#0c4a6e" stroke="#38bdf8" stroke-width="1.5"/>
      <polygon points="32,19 44,26 32,33 20,26" fill="#7dd3fc"/>
      <polygon points="20,26 32,33 32,46 20,39" fill="#0284c7"/>
      <polygon points="44,26 32,33 32,46 44,39" fill="#0369a1"/>
    `;
  } else if (asset.category === 'Shader' || ext === '.orvexshader') {
    bodySvg = `
      <rect x="10" y="16" width="16" height="12" rx="2" fill="#312e81" stroke="#818cf8" stroke-width="1"/>
      <rect x="38" y="26" width="16" height="14" rx="2" fill="#4c1d95" stroke="#c084fc" stroke-width="1"/>
      <path d="M26 22 C 32 22, 32 33, 38 33" fill="none" stroke="#a78bfa" stroke-width="2"/>
      <circle cx="46" cy="33" r="3" fill="#f472b6"/>
    `;
  } else if (asset.category === 'Script' || ext === '.cs') {
    bodySvg = `
      <rect x="12" y="10" width="40" height="44" rx="4" fill="#064e3b" stroke="#34d399" stroke-width="1.4"/>
      <text x="32" y="38" text-anchor="middle" font-family="monospace" font-size="16" font-weight="bold" fill="#6ee7b7">C#</text>
    `;
  } else if (asset.category === 'Audio' || ['.wav', '.mp3', '.ogg', '.flac'].includes(ext)) {
    bodySvg = `
      <rect x="12" y="28" width="4" height="10" rx="1" fill="#fbbf24"/>
      <rect x="19" y="20" width="4" height="24" rx="1" fill="#f59e0b"/>
      <rect x="26" y="14" width="4" height="36" rx="1" fill="#fbbf24"/>
      <rect x="33" y="22" width="4" height="20" rx="1" fill="#f59e0b"/>
      <rect x="40" y="18" width="4" height="28" rx="1" fill="#fbbf24"/>
      <rect x="47" y="26" width="4" height="12" rx="1" fill="#f59e0b"/>
    `;
  } else if (asset.category === 'HDRI' || ext === '.hdr' || ext === '.exr') {
    bodySvg = `
      <defs>
        <linearGradient id="sky" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#0ea5e9"/>
          <stop offset="55%" stop-color="#f97316"/>
          <stop offset="100%" stop-color="#1e293b"/>
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="21" fill="url(#sky)" stroke="#e2e8f0" stroke-width="1"/>
      <circle cx="41" cy="23" r="4" fill="#fef08a"/>
    `;
  } else {
    bodySvg = `
      <rect x="14" y="12" width="36" height="40" rx="4" fill="#27272a" stroke="#52525b" stroke-width="1.2"/>
      <text x="32" y="37" text-anchor="middle" font-family="monospace" font-size="11" fill="#d4d4d8">${ext.replace('.', '').toUpperCase().slice(0, 4) || 'FILE'}</text>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64"><rect width="64" height="64" rx="8" fill="#12141a"/>${bodySvg}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Generates and caches a crisp 2D/3D procedural thumbnail for any AssetEntry.
 * Uses Canvas2D PBR shading in browser environments when available, and deterministic
 * SVG data URLs in headless / Node environments.
 */
export function generateAssetThumbnail(asset: AssetEntry, opts: AssetThumbnailOptions = {}): string {
  const key = `${asset.uuid || asset.path}::${asset.category}::${opts.size ?? 64}::${opts.roughness ?? ''}`;
  const cached = thumbnailCache.get(key);
  if (cached) return cached;

  // For image textures in browser, return direct asset URL if supported raster image
  const ext = (asset.extension || asset.ext || '').toLowerCase();
  if (
    asset.category === 'Texture' &&
    ['.png', '.jpg', '.jpeg', '.webp'].includes(ext) &&
    asset.url
  ) {
    return asset.url;
  }

  let dataUrl: string;
  if (
    typeof document !== 'undefined' &&
    (asset.category === 'Material' || asset.category === 'Model3D')
  ) {
    try {
      const size = opts.size ?? 64;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#12141a';
        ctx.fillRect(0, 0, size, size);
        if (asset.category === 'Material') {
          const albedo = opts.albedo ?? [0.35, 0.62, 0.92];
          const cx = size * 0.5;
          const cy = size * 0.5;
          const r = size * 0.34;
          const grad = ctx.createRadialGradient(
            cx - r * 0.32,
            cy - r * 0.32,
            r * 0.08,
            cx,
            cy,
            r,
          );
          grad.addColorStop(0, rgbCss([albedo[0] + 0.4, albedo[1] + 0.4, albedo[2] + 0.4]));
          grad.addColorStop(0.55, rgbCss(albedo));
          grad.addColorStop(1, rgbCss(albedo, 0.22));
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fillStyle = grad;
          ctx.fill();
          dataUrl = canvas.toDataURL('image/png');
        } else {
          dataUrl = generateSvgThumbnailDataUrl(asset, opts);
        }
      } else {
        dataUrl = generateSvgThumbnailDataUrl(asset, opts);
      }
    } catch {
      dataUrl = generateSvgThumbnailDataUrl(asset, opts);
    }
  } else {
    dataUrl = generateSvgThumbnailDataUrl(asset, opts);
  }

  if (thumbnailCache.size >= MAX_THUMBNAIL_CACHE) {
    const oldest = thumbnailCache.keys().next().value;
    if (oldest) thumbnailCache.delete(oldest);
  }
  thumbnailCache.set(key, dataUrl);
  return dataUrl;
}

export function clearThumbnailCache(): void {
  thumbnailCache.clear();
}
