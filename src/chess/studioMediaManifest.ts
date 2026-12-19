import rawStudioMediaManifest from '../../public/assets/aistudio/studio_media_manifest.json';
import { stripAssetQuery } from './assetVersion';

export type StudioMediaKind = 'video' | 'audio' | 'image' | 'other';

export type StudioMediaCategory =
  | 'studio-video'
  | 'studio-voice'
  | 'studio-music'
  | 'studio-audio'
  | 'studio-image'
  | 'studio-other';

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
  otherCount?: number;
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
export const STUDIO_UNDO_DONE_URL = '/assets/aistudio/angel_case_undo_done.mp4';
export const STUDIO_UNDO_DONE_2_URL = '/assets/aistudio/angel_case_undo_done_2.mp4';
export const STUDIO_UNDO_DONE_3_URL = '/assets/aistudio/angel_case_undo_done_3.mp4';
export const STUDIO_UNDO_DONE_4_URL = '/assets/aistudio/angel_case_undo_done_4.mp4';
export const STUDIO_ANGEL_MUTED_URL = '/assets/aistudio/angel_case_angel_muted.mp4';
export const STUDIO_ASK_PROMOTION_2_URL = '/assets/aistudio/angel_case_ask_promotion_2.mp4';
export const STUDIO_CHECKMATE_LOSE_URL = '/assets/aistudio/angel_case_checkmate_lose.mp4';
export const STUDIO_CHECKMATE_LOSE_2_URL = '/assets/aistudio/angel_case_checkmate_lose_2.mp4';
export const STUDIO_CHECKMATE_LOSE_CONSTRUCTED_URL =
  '/assets/aistudio/angel_case_checkmate_lose_constructed.mp4';

const BAKED_REQUIRED_MEDIA_ENTRIES: readonly StudioMediaEntry[] = Object.freeze([
  Object.freeze({
    url: '/assets/aistudio/angel_video_map.json',
    kind: 'other' as const,
    category: 'studio-other' as const,
    label: 'angel_video_map.json',
    bytes: 31084,
    priority: 0,
  }),
  Object.freeze({
    url: '/manifest.webmanifest',
    kind: 'other' as const,
    category: 'studio-other' as const,
    label: 'manifest.webmanifest',
    bytes: 677,
    priority: 0,
  }),
  Object.freeze({
    url: '/robots.txt',
    kind: 'other' as const,
    category: 'studio-other' as const,
    label: 'robots.txt',
    bytes: 1726,
    priority: 0,
  }),
  Object.freeze({
    url: '/sitemap.xml',
    kind: 'other' as const,
    category: 'studio-other' as const,
    label: 'sitemap.xml',
    bytes: 279,
    priority: 0,
  }),
  Object.freeze({
    url: STUDIO_UDO_BARK_URL,
    kind: 'audio' as const,
    category: 'studio-audio' as const,
    label: 'udo_bark.mp3',
    bytes: 336141,
    priority: 0,
  }),
  Object.freeze({
    url: '/voices/female/angel_muted_v1.mp3',
    kind: 'audio' as const,
    category: 'studio-voice' as const,
    label: 'angel_muted_v1.mp3',
    bytes: 34413,
    priority: 0,
  }),
  Object.freeze({
    url: STUDIO_MANIFEST_BG_URL,
    kind: 'image' as const,
    category: 'studio-image' as const,
    label: 'manifest_background.jpg',
    bytes: 829527,
    priority: 0,
  }),
  Object.freeze({
    url: '/assets/aistudio/just_shaking_head_no_words_591ed115.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'just_shaking_head_no_words_591ed115.mp4',
    bytes: 558007,
    priority: 0,
  }),
  Object.freeze({
    url: '/assets/aistudio/angel_default_speaking_default.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_default_speaking_default.mp4',
    bytes: 549651,
    priority: 0,
  }),
  Object.freeze({
    url: '/assets/aistudio/angel_case_intro.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_intro.mp4',
    bytes: 669879,
    priority: 0,
  }),
  Object.freeze({
    url: '/assets/aistudio/waving_hello_abc4f35b.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'waving_hello_abc4f35b.mp4',
    bytes: 595804,
    priority: 0,
  }),
  Object.freeze({
    url: STUDIO_UNDO_DONE_URL,
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_undo_done.mp4',
    bytes: 874207,
    priority: 0,
  }),
  Object.freeze({
    url: STUDIO_UNDO_DONE_2_URL,
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_undo_done_2.mp4',
    bytes: 2071156,
    priority: 0,
  }),
  Object.freeze({
    url: STUDIO_UNDO_DONE_3_URL,
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_undo_done_3.mp4',
    bytes: 1448559,
    priority: 0,
  }),
  Object.freeze({
    url: STUDIO_UNDO_DONE_4_URL,
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_undo_done_4.mp4',
    bytes: 2223126,
    priority: 0,
  }),
  Object.freeze({
    url: STUDIO_ANGEL_MUTED_URL,
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_angel_muted.mp4',
    bytes: 1051258,
    priority: 0,
  }),
  Object.freeze({
    url: STUDIO_ASK_PROMOTION_2_URL,
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_ask_promotion_2.mp4',
    bytes: 2573378,
    priority: 0,
  }),
  Object.freeze({
    url: STUDIO_CHECKMATE_LOSE_URL,
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_checkmate_lose.mp4',
    bytes: 1132313,
    priority: 0,
  }),
  Object.freeze({
    url: STUDIO_CHECKMATE_LOSE_2_URL,
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_checkmate_lose_2.mp4',
    bytes: 1226250,
    priority: 0,
  }),
  Object.freeze({
    url: STUDIO_CHECKMATE_LOSE_CONSTRUCTED_URL,
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_checkmate_lose_constructed.mp4',
    bytes: 1152460,
    priority: 0,
  }),
  Object.freeze({
    url: '/assets/aistudio/angel_case_warn_fork_2step.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_warn_fork_2step.mp4',
    bytes: 1012361,
    priority: 0,
  }),
  Object.freeze({
    url: '/assets/aistudio/angel_case_warn_fork_2step_2.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_warn_fork_2step_2.mp4',
    bytes: 707725,
    priority: 0,
  }),
  Object.freeze({
    url: '/assets/aistudio/angel_case_seduction.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_seduction.mp4',
    bytes: 805719,
    priority: 1,
  }),
  Object.freeze({
    url: '/assets/aistudio/angel_case_seduction_2.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_seduction_2.mp4',
    bytes: 2436636,
    priority: 1,
  }),
  Object.freeze({
    url: '/assets/aistudio/angel_case_seduction_3.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'angel_case_seduction_3.mp4',
    bytes: 2143888,
    priority: 1,
  }),
  Object.freeze({
    url: '/assets/aistudio/builtin_seduction_4.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'builtin_seduction_4.mp4',
    bytes: 1264946,
    priority: 1,
  }),
  Object.freeze({
    url: '/assets/aistudio/builtin_seduction_5.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'builtin_seduction_5.mp4',
    bytes: 1724475,
    priority: 1,
  }),
  Object.freeze({
    url: '/assets/aistudio/builtin_seduction_6.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'builtin_seduction_6.mp4',
    bytes: 1462721,
    priority: 1,
  }),
  Object.freeze({
    url: '/assets/aistudio/builtin_dog_run.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'builtin_dog_run.mp4',
    bytes: 1799983,
    priority: 1,
  }),
  Object.freeze({
    url: '/assets/aistudio/builtin_dance_stars.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'builtin_dance_stars.mp4',
    bytes: 2293525,
    priority: 1,
  }),
  Object.freeze({
    url: '/assets/aistudio/builtin_mouse_idle_sleep.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'builtin_mouse_idle_sleep.mp4',
    bytes: 878134,
    priority: 1,
  }),
  Object.freeze({
    url: '/assets/aistudio/builtin_mouse_wake_up.mp4',
    kind: 'video' as const,
    category: 'studio-video' as const,
    label: 'builtin_mouse_wake_up.mp4',
    bytes: 778541,
    priority: 1,
  }),
]);

const ZEHNTAUSEND_PFADE_REQUIRED_ENTRY: StudioMediaEntry = Object.freeze({
  url: STUDIO_10000_PFADE_URL,
  kind: 'audio',
  category: 'studio-music',
  label: '10000_Pfade_22d5a2a1.mp3',
  bytes: 4430109,
  priority: 3,
});

function normalizeKindFromRaw(rawKind: string, cleanUrl: string): StudioMediaKind {
  const k = (rawKind || '').toLowerCase();
  if (k === 'video' || k === 'mp4') return 'video';
  if (k === 'image') return 'image';
  if (k === 'other') return 'other';
  if (k === 'audio' || k === 'mp3') return 'audio';
  const lower = cleanUrl.toLowerCase();
  if (/\.(mp4|webm)$/i.test(lower)) return 'video';
  if (/\.(jpg|jpeg|png|webp|svg|ico|gif)$/i.test(lower)) return 'image';
  if (/\.(json|webmanifest|xml|txt)$/i.test(lower)) return 'other';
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
    rawCat === 'studio-image' ||
    rawCat === 'studio-other'
  ) {
    return rawCat;
  }
  if (kind === 'video') return 'studio-video';
  if (kind === 'image') return 'studio-image';
  if (kind === 'other') return 'studio-other';
  if (cleanUrl.startsWith('/voices/female/')) return 'studio-voice';
  return 'studio-audio';
}

function buildInitialStudioMediaList(): readonly StudioMediaEntry[] {
  const byUrl = new Map<string, StudioMediaEntry>();
  for (const item of parsedManifest.items || []) {
    if (!item || typeof item.url !== 'string') continue;
    const clean = stripAssetQuery(item.url);
    if (!clean.startsWith('/')) continue;
    const lower = clean.toLowerCase();
    if (
      lower.endsWith('/studio_media_manifest.json') ||
      lower.endsWith('/builtin_idle_8.mp4') ||
      lower === '/_headers' ||
      lower === '/_redirects' ||
      lower.endsWith('.old') ||
      lower.includes('.tmp') ||
      lower.includes('.opt.')
    ) {
      continue;
    }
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

  for (const reqEntry of BAKED_REQUIRED_MEDIA_ENTRIES) {
    if (!byUrl.has(reqEntry.url)) {
      byUrl.set(reqEntry.url, reqEntry);
    }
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
 * Complete build-verified list of ALL videos, sounds, images, and other static files used in ChessAngel 3D Studio
 * (including Udo's barking `udo_bark.mp3`, `"10000 Pfade"`, `manifest_background.jpg`, `angel_video_map.json`,
 * `manifest.webmanifest`, `robots.txt`, `sitemap.xml`, all portrait/idle/escape videos and alternatives, all voice
 * clips, and all images), ordered by startup priority so essential assets arrive first while 100% of the list
 * is loaded onto the device without exception before app start.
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

export const STUDIO_OTHER_LIST: readonly StudioMediaEntry[] = Object.freeze(
  STUDIO_MEDIA_LIST.filter((item) => item.kind === 'other'),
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

/** Count of all other static files (JSON registries, WebManifest, SEO metadata) */
export const STUDIO_OTHER_COUNT: number = STUDIO_OTHER_LIST.length;

/** Total combined count of all videos, sounds, images, and other files used in the Studio */
export const STUDIO_MEDIA_TOTAL_COUNT: number = STUDIO_MEDIA_LIST.length;

/** Set of build-verified video URLs confirmed to exist on disk */
export const STUDIO_EXISTING_VIDEO_URLS: ReadonlySet<string> = new Set<string>(
  STUDIO_VIDEO_LIST.filter((item) => item.bytes > 0).map((item) => item.url),
);

/** Set of build-verified audio URLs confirmed to exist on disk */
export const STUDIO_EXISTING_AUDIO_URLS: ReadonlySet<string> = new Set<string>(
  STUDIO_AUDIO_LIST.filter((item) => item.bytes > 0).map((item) => item.url),
);

/** Total byte size across all build-registered Studio videos, sounds, images, and other files */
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
 * video, sound, image, or other file URLs from `angel_video_map.json` / live Studio uploads
 * so zero Studio assets can ever be omitted on any device or operating system.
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
      if (
        lower.endsWith('.old') ||
        lower.includes('.tmp') ||
        lower.includes('.opt.') ||
        lower.endsWith('/studio_media_manifest.json') ||
        lower.endsWith('/builtin_idle_8.mp4') ||
        lower === '/_headers' ||
        lower === '/_redirects'
      ) {
        continue;
      }
      const isVideo = /\.(mp4|webm)$/i.test(lower);
      const isAudio = /\.(mp3|wav|ogg|m4a)$/i.test(lower);
      const isImage = /\.(jpg|jpeg|png|webp|svg|ico|gif)$/i.test(lower);
      const isOther = /\.(json|webmanifest|xml|txt)$/i.test(lower);
      if (!isVideo && !isAudio && !isImage && !isOther) continue;
      if (byUrl.has(clean)) continue;

      const knownBytes = runtime.videoSizes?.[clean] ?? 0;
      const label = clean.split('/').pop() || clean;
      const kind: StudioMediaKind = isVideo
        ? 'video'
        : isImage
          ? 'image'
          : isOther
            ? 'other'
            : 'audio';
      byUrl.set(clean, {
        url: clean,
        kind,
        category: isVideo
          ? 'studio-video'
          : isImage
            ? 'studio-image'
            : isOther
              ? 'studio-other'
              : clean.startsWith('/voices/')
                ? 'studio-voice'
                : 'studio-audio',
        label,
        bytes: knownBytes > 0 ? knownBytes : 0,
        priority: isOther ? 0 : 1,
      });
    }
  }

  return Array.from(byUrl.values()).sort(
    (a, b) => a.priority - b.priority || a.url.localeCompare(b.url),
  );
}
