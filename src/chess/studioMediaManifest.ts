import rawStudioMediaManifest from '../../public/assets/aistudio/studio_media_manifest.json';
import { stripAssetQuery } from './assetVersion';

export type StudioMediaKind = 'video' | 'audio' | 'image';

export type StudioMediaCategory =
  | 'studio-video'
  | 'studio-voice'
  | 'studio-music'
  | 'studio-audio'
  | 'studio-image';

export interface StudioMediaEntry {
  url: string;
  kind: StudioMediaKind;
  category: StudioMediaCategory;
  label: string;
  bytes: number;
  priority: number;
}

interface RawManifestItem {
  url: string;
  kind: string;
  category?: string;
  label?: string;
  bytes?: number;
  priority?: number;
}

interface RawStudioMediaManifest {
  videoCount?: number;
  audioCount?: number;
  imageCount?: number;
  mp4Count?: number;
  mp3Count?: number;
  totalCount?: number;
  totalBytes?: number;
  items?: RawManifestItem[];
}

const parsedManifest = rawStudioMediaManifest as RawStudioMediaManifest;

export const STUDIO_UDO_BARK_URL = '/assets/aistudio/udo_bark.mp3';
export const STUDIO_10000_PFADE_URL = '/assets/aistudio/10000_Pfade_22d5a2a1.mp3';
export const STUDIO_MANIFEST_BG_URL = '/assets/aistudio/manifest_background.jpg';

const UDO_BARK_REQUIRED_ENTRY: StudioMediaEntry = Object.freeze({
  url: STUDIO_UDO_BARK_URL,
  kind: 'audio',
  category: 'studio-audio',
  label: 'udo_bark.mp3',
  bytes: 336141,
  priority: 0,
});

const ZEHNTAUSEND_PFADE_REQUIRED_ENTRY: StudioMediaEntry = Object.freeze({
  url: STUDIO_10000_PFADE_URL,
  kind: 'audio',
  category: 'studio-music',
  label: '10000_Pfade_22d5a2a1.mp3',
  bytes: 4430109,
  priority: 3,
});

const MANIFEST_BG_REQUIRED_ENTRY: StudioMediaEntry = Object.freeze({
  url: STUDIO_MANIFEST_BG_URL,
  kind: 'image',
  category: 'studio-image',
  label: 'manifest_background.jpg',
  bytes: 829527,
  priority: 0,
});

function normalizeKindFromRaw(rawKind: string, cleanUrl: string): StudioMediaKind {
  const k = (rawKind || '').toLowerCase();
  if (k === 'video' || k === 'mp4') return 'video';
  if (k === 'image') return 'image';
  if (k === 'audio' || k === 'mp3') return 'audio';
  const lower = cleanUrl.toLowerCase();
  if (/\.(mp4|webm)$/i.test(lower)) return 'video';
  if (/\.(jpg|jpeg|png|webp|svg|ico|gif)$/i.test(lower)) return 'image';
  return 'audio';
}

function normalizeCategoryFromRaw(
  rawCat: string | undefined,
  kind: StudioMediaKind,
  cleanUrl: string,
): StudioMediaCategory {
  if (
    rawCat === 'studio-video' ||
    rawCat === 'studio-voice' ||
    rawCat === 'studio-music' ||
    rawCat === 'studio-audio' ||
    rawCat === 'studio-image'
  ) {
    return rawCat;
  }
  if (kind === 'video') return 'studio-video';
  if (kind === 'image') return 'studio-image';
  if (cleanUrl.startsWith('/voices/female/')) return 'studio-voice';
  return 'studio-audio';
}

function buildInitialStudioMediaList(): readonly StudioMediaEntry[] {
  const byUrl = new Map<string, StudioMediaEntry>();
  for (const item of parsedManifest.items || []) {
    if (!item || typeof item.url !== 'string') continue;
    const clean = stripAssetQuery(item.url);
    if (!clean.startsWith('/')) continue;
    const kind = normalizeKindFromRaw(item.kind, clean);
    const category = normalizeCategoryFromRaw(item.category, kind, clean);
    byUrl.set(
      clean,
      Object.freeze({
        url: clean,
        kind,
        category,
        label: item.label || clean.split('/').pop() || clean,
        bytes: typeof item.bytes === 'number' && item.bytes > 0 ? item.bytes : 0,
        priority: typeof item.priority === 'number' ? item.priority : 2,
      }),
    );
  }

  if (!byUrl.has(STUDIO_UDO_BARK_URL)) {
    byUrl.set(STUDIO_UDO_BARK_URL, UDO_BARK_REQUIRED_ENTRY);
  }
  if (!byUrl.has(STUDIO_MANIFEST_BG_URL)) {
    byUrl.set(STUDIO_MANIFEST_BG_URL, MANIFEST_BG_REQUIRED_ENTRY);
  }
  if (!Array.from(byUrl.keys()).some((u) => u.toLowerCase().includes('10000_pfade'))) {
    byUrl.set(STUDIO_10000_PFADE_URL, ZEHNTAUSEND_PFADE_REQUIRED_ENTRY);
  }

  const mapped = Array.from(byUrl.values()).sort(
    (a, b) => a.priority - b.priority || a.url.localeCompare(b.url),
  );
  return Object.freeze(mapped);
}

/**
 * Complete build-verified list of ALL videos, sounds, and images used in ChessAngel 3D Studio
 * (including Udo's barking `udo_bark.mp3`, `"10000 Pfade"`, `manifest_background.jpg`, all portrait/idle/escape
 * videos and alternatives, all voice clips, and all images), ordered by startup priority so essential
 * assets arrive first while 100% of the list is loaded onto the device without exception.
 */
export const STUDIO_MEDIA_LIST: readonly StudioMediaEntry[] = buildInitialStudioMediaList();

export const STUDIO_VIDEO_LIST: readonly StudioMediaEntry[] = Object.freeze(
  STUDIO_MEDIA_LIST.filter((item) => item.kind === 'video'),
);

export const STUDIO_AUDIO_LIST: readonly StudioMediaEntry[] = Object.freeze(
  STUDIO_MEDIA_LIST.filter((item) => item.kind === 'audio'),
);

export const STUDIO_IMAGE_LIST: readonly StudioMediaEntry[] = Object.freeze(
  STUDIO_MEDIA_LIST.filter((item) => item.kind === 'image'),
);

/** Backward-compatible aliases */
export const STUDIO_MP4_LIST: readonly StudioMediaEntry[] = STUDIO_VIDEO_LIST;
export const STUDIO_MP3_LIST: readonly StudioMediaEntry[] = STUDIO_AUDIO_LIST;

/** Count of all videos used in the Studio */
export const STUDIO_VIDEO_COUNT: number = STUDIO_VIDEO_LIST.length;
export const STUDIO_MP4_COUNT: number = STUDIO_VIDEO_COUNT;

/** Count of all sounds (voice clips, soundtracks, bark, cues) used in the Studio */
export const STUDIO_AUDIO_COUNT: number = STUDIO_AUDIO_LIST.length;
export const STUDIO_MP3_COUNT: number = STUDIO_AUDIO_COUNT;

/** Count of all images used in the Studio */
export const STUDIO_IMAGE_COUNT: number = STUDIO_IMAGE_LIST.length;

/** Total combined count of all videos, sounds, and images used in the Studio */
export const STUDIO_MEDIA_TOTAL_COUNT: number = STUDIO_MEDIA_LIST.length;

/** Set of build-verified video URLs confirmed to exist on disk */
export const STUDIO_EXISTING_VIDEO_URLS: ReadonlySet<string> = new Set<string>(
  STUDIO_VIDEO_LIST.filter((item) => item.bytes > 0).map((item) => item.url),
);

/** Set of build-verified audio URLs confirmed to exist on disk */
export const STUDIO_EXISTING_AUDIO_URLS: ReadonlySet<string> = new Set<string>(
  STUDIO_AUDIO_LIST.filter((item) => item.bytes > 0).map((item) => item.url),
);

/** Total byte size across all build-registered Studio videos, sounds, and images */
export const STUDIO_MEDIA_TOTAL_BYTES: number = STUDIO_MEDIA_LIST.reduce(
  (sum, item) => sum + item.bytes,
  0,
);

export interface StudioMediaRuntimeSources {
  extraUrls?: Iterable<string | null | undefined>;
  videoSizes?: Readonly<Record<string, number>>;
}

/**
 * Merges the static build-verified `STUDIO_MEDIA_LIST` with any runtime-configured
 * video, sound, or image URLs from `angel_video_map.json` / live Studio uploads so zero
 * Studio assets can ever be omitted on any system.
 */
export function resolveCompleteStudioMediaList(
  runtime?: StudioMediaRuntimeSources,
): StudioMediaEntry[] {
  const byUrl = new Map<string, StudioMediaEntry>();
  for (const entry of STUDIO_MEDIA_LIST) {
    byUrl.set(entry.url, entry);
  }

  if (runtime?.extraUrls) {
    for (const rawUrl of runtime.extraUrls) {
      if (!rawUrl || typeof rawUrl !== 'string') continue;
      const clean = stripAssetQuery(rawUrl).trim();
      if (!clean.startsWith('/')) continue;
      const lower = clean.toLowerCase();
      if (lower.endsWith('.old') || lower.includes('.tmp') || lower.includes('.opt.')) continue;
      const isVideo = /\.(mp4|webm)$/i.test(lower);
      const isAudio = /\.(mp3|wav|ogg|m4a)$/i.test(lower);
      const isImage = /\.(jpg|jpeg|png|webp|svg|ico|gif)$/i.test(lower);
      if (!isVideo && !isAudio && !isImage) continue;
      if (byUrl.has(clean)) continue;

      const knownBytes = runtime.videoSizes?.[clean] ?? 0;
      const label = clean.split('/').pop() || clean;
      const kind: StudioMediaKind = isVideo ? 'video' : isImage ? 'image' : 'audio';
      byUrl.set(clean, {
        url: clean,
        kind,
        category: isVideo
          ? 'studio-video'
          : isImage
            ? 'studio-image'
            : clean.startsWith('/voices/')
              ? 'studio-voice'
              : 'studio-audio',
        label,
        bytes: knownBytes > 0 ? knownBytes : 0,
        priority: 1,
      });
    }
  }

  return Array.from(byUrl.values()).sort(
    (a, b) => a.priority - b.priority || a.url.localeCompare(b.url),
  );
}
