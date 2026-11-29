import { stripAssetQuery, withAssetBuildVersion } from '../chess/assetVersion';
import {
  STUDIO_AUDIO_COUNT,
  STUDIO_IMAGE_COUNT,
  STUDIO_MEDIA_LIST,
  STUDIO_MEDIA_TOTAL_BYTES,
  STUDIO_MEDIA_TOTAL_COUNT,
  STUDIO_UDO_BARK_URL,
  STUDIO_VIDEO_COUNT,
  resolveCompleteStudioMediaList,
  type StudioMediaEntry,
  type StudioMediaKind,
} from '../chess/studioMediaManifest';

const BUILD_MANIFEST_URLS = new Set<string>(STUDIO_MEDIA_LIST.map((e) => e.url));

export const STUDIO_DEVICE_CACHE_NAME = 'chessangel-studio-device-cache-v1';
const IDB_NAME = 'chessangel_studio_device_idb_v1';
const IDB_STORE = 'media_blobs';

const IS_MOBILE =
  typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** Keep bounded object URLs in RAM while 100% of files stay persisted on device storage */
const MAX_ACTIVE_BLOB_URLS = IS_MOBILE ? 18 : 48;

/** Allow tiny valid icons (e.g. 16x16 favicons) while rejecting empty/corrupt 0-byte responses */
const MIN_VALID_ASSET_BYTES = 64;

export interface StudioPreloadSnapshot {
  phase: 'checking' | 'downloading' | 'complete';
  totalCount: number;
  loadedCount: number;
  videoTotalCount: number;
  videoLoadedCount: number;
  audioTotalCount: number;
  audioLoadedCount: number;
  imageTotalCount: number;
  imageLoadedCount: number;
  mp4TotalCount: number;
  mp4LoadedCount: number;
  mp3TotalCount: number;
  mp3LoadedCount: number;
  totalBytes: number;
  loadedBytes: number;
  progressFraction: number;
  coreReady: boolean;
  justDownloadedLabel: string | null;
  justDownloadedKind: StudioMediaKind | null;
  currentDownloadingLabel: string | null;
  startedAtMs: number;
}

type PreloadListener = (snapshot: StudioPreloadSnapshot) => void;

const listeners = new Set<PreloadListener>();
const memoryBlobFallback = new Map<string, Blob>();
const lruBlobUrls = new Map<string, string>();
const verifiedOnDeviceUrls = new Set<string>();
const decodedPriorityImages = new Set<string>();

let activeEntries: StudioMediaEntry[] = [...STUDIO_MEDIA_LIST];
let preloaderStarted = false;
let workerRunning = false;
let idbPromise: Promise<IDBDatabase | null> | null = null;

let currentSnapshot: StudioPreloadSnapshot = {
  phase: 'checking',
  totalCount: STUDIO_MEDIA_TOTAL_COUNT,
  loadedCount: 0,
  videoTotalCount: STUDIO_VIDEO_COUNT,
  videoLoadedCount: 0,
  audioTotalCount: STUDIO_AUDIO_COUNT,
  audioLoadedCount: 0,
  imageTotalCount: STUDIO_IMAGE_COUNT,
  imageLoadedCount: 0,
  mp4TotalCount: STUDIO_VIDEO_COUNT,
  mp4LoadedCount: 0,
  mp3TotalCount: STUDIO_AUDIO_COUNT,
  mp3LoadedCount: 0,
  totalBytes: STUDIO_MEDIA_TOTAL_BYTES,
  loadedBytes: 0,
  progressFraction: 0,
  coreReady: false,
  justDownloadedLabel: null,
  justDownloadedKind: null,
  currentDownloadingLabel: null,
  startedAtMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
};

function emitSnapshot(): void {
  const copy = { ...currentSnapshot };
  listeners.forEach((cb) => {
    try {
      cb(copy);
    } catch {
      // ignore listener errors
    }
  });
}

export function getStudioPreloadSnapshot(): StudioPreloadSnapshot {
  return { ...currentSnapshot };
}

export function subscribeStudioPreload(listener: PreloadListener): () => void {
  listeners.add(listener);
  try {
    listener({ ...currentSnapshot });
  } catch {
    // ignore
  }
  return () => {
    listeners.delete(listener);
  };
}

function canonicalCacheKey(cleanUrl: string): string {
  if (typeof window === 'undefined') return cleanUrl;
  return new URL(cleanUrl, window.location.origin).href;
}

async function openDeviceCache(): Promise<Cache | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    return await window.caches.open(STUDIO_DEVICE_CACHE_NAME);
  } catch {
    return null;
  }
}

function openFallbackIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

async function idbGetBlob(cleanUrl: string): Promise<Blob | null> {
  const db = await openFallbackIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(cleanUrl);
      req.onsuccess = () => {
        const val = req.result;
        resolve(val instanceof Blob ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPutBlob(cleanUrl: string, blob: Blob): Promise<boolean> {
  const db = await openFallbackIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const req = tx.objectStore(IDB_STORE).put(blob, cleanUrl);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function mimeForUrlAndKind(cleanUrl: string, kind: StudioMediaKind): string {
  const lower = cleanUrl.toLowerCase();
  if (kind === 'video') {
    if (lower.endsWith('.webm')) return 'video/webm';
    return 'video/mp4';
  }
  if (kind === 'image') {
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.svg')) return 'image/svg+xml';
    if (lower.endsWith('.ico')) return 'image/x-icon';
    return 'image/jpeg';
  }
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  return 'audio/mpeg';
}

function touchBlobUrlLru(cleanUrl: string, blob: Blob): string {
  const existing = lruBlobUrls.get(cleanUrl);
  if (existing) {
    lruBlobUrls.delete(cleanUrl);
    lruBlobUrls.set(cleanUrl, existing);
    return existing;
  }
  const created = URL.createObjectURL(blob);
  lruBlobUrls.set(cleanUrl, created);
  while (lruBlobUrls.size > MAX_ACTIVE_BLOB_URLS) {
    const oldestKey = lruBlobUrls.keys().next().value;
    if (!oldestKey) break;
    const oldestUrl = lruBlobUrls.get(oldestKey);
    lruBlobUrls.delete(oldestKey);
    if (oldestUrl) {
      // Delay revoke generously so any outgoing <video>/<audio>/<img> finishes decoding cleanly
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(oldestUrl);
        } catch {
          // ignore
        }
      }, 60_000);
    }
  }
  return created;
}

function warmDecodedImageInBrowser(cleanUrl: string, blob: Blob): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  if (decodedPriorityImages.has(cleanUrl)) return;
  decodedPriorityImages.add(cleanUrl);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = touchBlobUrlLru(cleanUrl, blob);
  } catch {
    // ignore image pre-decode hints
  }
}

/**
 * Synchronous lookup if an active `blob:` URL has already been hydrated in RAM for `url`.
 */
export function peekStudioDeviceBlobUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const clean = stripAssetQuery(url);
  return lruBlobUrls.get(clean) || null;
}

/**
 * Retrieves a `Blob` directly from the persistent device cache (Cache Storage -> IndexedDB -> RAM)
 * without making any network request.
 */
export async function getStudioDeviceCachedBlob(
  url: string | null | undefined,
): Promise<Blob | null> {
  if (!url) return null;
  const clean = stripAssetQuery(url);
  if (!clean.startsWith('/')) return null;

  const mem = memoryBlobFallback.get(clean);
  if (mem && mem.size >= MIN_VALID_ASSET_BYTES) return mem;

  const cache = await openDeviceCache();
  if (cache) {
    try {
      const match = await cache.match(canonicalCacheKey(clean));
      if (match && match.ok) {
        const blob = await match.blob();
        if (blob.size >= MIN_VALID_ASSET_BYTES) {
          return blob;
        }
      }
    } catch {
      // fall through
    }
  }

  const idbBlob = await idbGetBlob(clean);
  if (idbBlob && idbBlob.size >= MIN_VALID_ASSET_BYTES) {
    return idbBlob;
  }
  return null;
}

export async function getStudioDeviceCachedArrayBuffer(
  url: string | null | undefined,
): Promise<ArrayBuffer | null> {
  const blob = await getStudioDeviceCachedBlob(url);
  if (!blob) return null;
  try {
    return await blob.arrayBuffer();
  } catch {
    return null;
  }
}

export async function getOrCreateStudioDeviceBlobUrl(
  url: string | null | undefined,
): Promise<string | null> {
  if (!url) return null;
  const clean = stripAssetQuery(url);
  const existing = lruBlobUrls.get(clean);
  if (existing) return existing;
  const blob = await getStudioDeviceCachedBlob(clean);
  if (!blob) return null;
  return touchBlobUrlLru(clean, blob);
}

async function isEntryCachedOnDevice(
  entry: StudioMediaEntry,
  cache: Cache | null,
): Promise<{ cached: boolean; actualBytes: number }> {
  if (verifiedOnDeviceUrls.has(entry.url)) {
    return { cached: true, actualBytes: entry.bytes };
  }

  const expectedVersionUrl = withAssetBuildVersion(entry.url);

  const mem = memoryBlobFallback.get(entry.url);
  if (mem && mem.size >= MIN_VALID_ASSET_BYTES) {
    verifiedOnDeviceUrls.add(entry.url);
    return { cached: true, actualBytes: mem.size };
  }

  if (cache) {
    try {
      const res = await cache.match(canonicalCacheKey(entry.url));
      if (res && res.ok) {
        const cachedVer = res.headers.get('x-chessangel-version');
        const headerBytes = Number(res.headers.get('x-chessangel-bytes') || '0');
        const versionMatches = cachedVer === expectedVersionUrl;
        const sizeMatches = entry.bytes <= 0 || headerBytes === entry.bytes;
        if (headerBytes >= MIN_VALID_ASSET_BYTES && (versionMatches || (sizeMatches && !cachedVer))) {
          verifiedOnDeviceUrls.add(entry.url);
          return { cached: true, actualBytes: headerBytes };
        }
        const cloneBlob = await res.blob();
        const blobSizeMatches = entry.bytes <= 0 || cloneBlob.size === entry.bytes;
        if (cloneBlob.size >= MIN_VALID_ASSET_BYTES && (versionMatches || (blobSizeMatches && !cachedVer))) {
          verifiedOnDeviceUrls.add(entry.url);
          return { cached: true, actualBytes: cloneBlob.size };
        }
      }
    } catch {
      // fall through
    }
  }

  const idbBlob = await idbGetBlob(entry.url);
  if (idbBlob && idbBlob.size >= MIN_VALID_ASSET_BYTES) {
    verifiedOnDeviceUrls.add(entry.url);
    return { cached: true, actualBytes: idbBlob.size };
  }

  return { cached: false, actualBytes: 0 };
}

async function storeEntryBlobOnDevice(
  entry: StudioMediaEntry,
  blob: Blob,
  cache: Cache | null,
): Promise<void> {
  const targetMime = mimeForUrlAndKind(entry.url, entry.kind);
  const typedBlob = blob.type === targetMime ? blob : new Blob([blob], { type: targetMime });

  let persisted = false;
  if (cache) {
    try {
      const headers = new Headers({
        'Content-Type': targetMime,
        'Content-Length': String(typedBlob.size),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'x-chessangel-bytes': String(typedBlob.size),
        'x-chessangel-version': withAssetBuildVersion(entry.url),
      });
      await cache.put(canonicalCacheKey(entry.url), new Response(typedBlob, { status: 200, headers }));
      persisted = true;
    } catch {
      persisted = false;
    }
  }

  if (!persisted) {
    persisted = await idbPutBlob(entry.url, typedBlob);
  }
  if (!persisted) {
    memoryBlobFallback.set(entry.url, typedBlob);
  }

  if (entry.priority === 0) {
    if (entry.kind === 'video' || entry.url === STUDIO_UDO_BARK_URL) {
      touchBlobUrlLru(entry.url, typedBlob);
    } else if (entry.kind === 'image') {
      warmDecodedImageInBrowser(entry.url, typedBlob);
    }
  }

  verifiedOnDeviceUrls.add(entry.url);
}

async function downloadSingleUrlWithStreamProgress(
  rawUrl: string,
  kind: StudioMediaKind,
  attempt: number,
  onDeltaBytes: (delta: number) => void,
): Promise<Blob | null> {
  const cleanUrl = stripAssetQuery(rawUrl);
  const targetMime = mimeForUrlAndKind(cleanUrl, kind);
  const versioned = withAssetBuildVersion(rawUrl);
  const fetchUrl =
    attempt === 0
      ? versioned
      : `${versioned}${versioned.includes('?') ? '&' : '?'}dlretry=${attempt}`;

  try {
    const res = await fetch(fetchUrl, {
      credentials: 'same-origin',
      cache: attempt === 0 ? 'default' : 'no-store',
    });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) return null;

    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          chunks.push(value);
          total += value.byteLength;
          onDeltaBytes(value.byteLength);
        }
      }
      if (total < MIN_VALID_ASSET_BYTES) return null;
      return new Blob(chunks as BlobPart[], { type: targetMime });
    }

    const buf = await res.arrayBuffer();
    if (buf.byteLength < MIN_VALID_ASSET_BYTES) return null;
    onDeltaBytes(buf.byteLength);
    return new Blob([buf], { type: targetMime });
  } catch {
    return null;
  }
}

async function downloadEntryWithStreamProgress(
  entry: StudioMediaEntry,
  attempt: number,
  onDeltaBytes: (delta: number) => void,
): Promise<Blob | null> {
  const primary = await downloadSingleUrlWithStreamProgress(
    entry.url,
    entry.kind,
    attempt,
    onDeltaBytes,
  );
  if (primary) return primary;

  if (entry.url === STUDIO_UDO_BARK_URL) {
    return downloadSingleUrlWithStreamProgress(
      '/voices/udo_original_bark.mp3',
      'audio',
      attempt,
      onDeltaBytes,
    );
  }
  return null;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      setTimeout(resolve, ms);
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.removeEventListener('online', finish);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, ms);
    window.addEventListener('online', finish, { once: true });
  });
}

async function runDevicePreloadLoop(): Promise<void> {
  if (workerRunning || typeof window === 'undefined') return;
  workerRunning = true;

  try {
    // Request persistent storage permission silently so the OS never evicts cached Studio media
    try {
      void navigator.storage?.persist?.().catch(() => false);
    } catch {
      // ignore
    }

    // Refresh live manifest once on startup when online so any newly uploaded Studio MP4/MP3/image is included
    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 2000);
      const liveRes = await fetch(`/assets/aistudio/studio_media_manifest.json?t=${Date.now()}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timeoutId);
      if (liveRes.ok) {
        const liveData = (await liveRes.json()) as {
          items?: Array<{
            url?: string;
            kind?: string;
            category?: string;
            label?: string;
            bytes?: number;
            priority?: number;
          }>;
        };
        if (Array.isArray(liveData?.items) && liveData.items.length > 0) {
          const liveSizes: Record<string, number> = {};
          const liveUrls: string[] = [];
          for (const it of liveData.items) {
            if (it && typeof it.url === 'string') {
              const clean = stripAssetQuery(it.url);
              liveUrls.push(clean);
              if (typeof it.bytes === 'number' && it.bytes > 0) {
                liveSizes[clean] = it.bytes;
              }
            }
          }
          const merged = resolveCompleteStudioMediaList({
            extraUrls: liveUrls,
            videoSizes: liveSizes,
          }).map((entry) =>
            liveSizes[entry.url] && liveSizes[entry.url] !== entry.bytes
              ? { ...entry, bytes: liveSizes[entry.url] }
              : entry,
          );
          if (merged.length > 0) {
            activeEntries = merged;
          }
        }
      }
    } catch {
      // Offline or unreachable — bundled STUDIO_MEDIA_LIST already contains all build-verified assets
    }

    while (true) {
      const cache = await openDeviceCache();
      const list = activeEntries;
      const totalCount = list.length;
      const videoTotalCount = list.filter((e) => e.kind === 'video').length;
      const audioTotalCount = list.filter((e) => e.kind === 'audio').length;
      const imageTotalCount = list.filter((e) => e.kind === 'image').length;
      const totalBytes = list.reduce((acc, e) => acc + (e.bytes > 0 ? e.bytes : 64_000), 0);

      let loadedCount = 0;
      let videoLoadedCount = 0;
      let audioLoadedCount = 0;
      let imageLoadedCount = 0;
      let confirmedBytes = 0;
      const missingQueue: StudioMediaEntry[] = [];

      const checkBatchSize = 24;
      for (let start = 0; start < list.length; start += checkBatchSize) {
        const slice = list.slice(start, start + checkBatchSize);
        const results = await Promise.all(slice.map((entry) => isEntryCachedOnDevice(entry, cache)));
        for (let j = 0; j < slice.length; j++) {
          const entry = slice[j];
          const check = results[j];
          if (check.cached) {
            loadedCount++;
            if (entry.kind === 'video') videoLoadedCount++;
            else if (entry.kind === 'image') imageLoadedCount++;
            else audioLoadedCount++;
            confirmedBytes += entry.bytes > 0 ? entry.bytes : check.actualBytes || 64_000;
            if (entry.priority === 0 && entry.kind === 'video' && !lruBlobUrls.has(entry.url)) {
              void getOrCreateStudioDeviceBlobUrl(entry.url);
            }
          } else {
            missingQueue.push(entry);
          }
        }
      }

      const priorityZeroRemaining = missingQueue.some((e) => e.priority === 0);

      if (missingQueue.length === 0) {
        currentSnapshot = {
          ...currentSnapshot,
          phase: 'complete',
          totalCount,
          loadedCount: totalCount,
          videoTotalCount,
          videoLoadedCount: videoTotalCount,
          audioTotalCount,
          audioLoadedCount: audioTotalCount,
          imageTotalCount,
          imageLoadedCount: imageTotalCount,
          mp4TotalCount: videoTotalCount,
          mp4LoadedCount: videoTotalCount,
          mp3TotalCount: audioTotalCount,
          mp3LoadedCount: audioTotalCount,
          totalBytes,
          loadedBytes: totalBytes,
          progressFraction: 1,
          coreReady: true,
          currentDownloadingLabel: null,
        };
        emitSnapshot();
        break;
      }

      currentSnapshot = {
        ...currentSnapshot,
        phase: 'downloading',
        totalCount,
        loadedCount,
        videoTotalCount,
        videoLoadedCount,
        audioTotalCount,
        audioLoadedCount,
        imageTotalCount,
        imageLoadedCount,
        mp4TotalCount: videoTotalCount,
        mp4LoadedCount: videoLoadedCount,
        mp3TotalCount: audioTotalCount,
        mp3LoadedCount: audioLoadedCount,
        totalBytes,
        loadedBytes: confirmedBytes,
        progressFraction:
          totalBytes > 0
            ? Math.min(0.999, confirmedBytes / totalBytes)
            : loadedCount / Math.max(1, totalCount),
        coreReady: !priorityZeroRemaining,
      };
      emitSnapshot();

      const inFlightBytes = new Map<string, number>();
      const recomputeProgress = () => {
        let partial = 0;
        inFlightBytes.forEach((b) => {
          partial += b;
        });
        const combinedBytes = Math.min(totalBytes, confirmedBytes + partial);
        const fracByBytes = totalBytes > 0 ? combinedBytes / totalBytes : 0;
        const fracByCount = totalCount > 0 ? loadedCount / totalCount : 1;
        const progressFraction =
          loadedCount >= totalCount
            ? 1
            : Math.min(0.998, Math.max(fracByBytes, fracByCount * 0.25));
        const p0Done = list
          .filter((e) => e.priority === 0)
          .every((e) => verifiedOnDeviceUrls.has(e.url));

        currentSnapshot = {
          ...currentSnapshot,
          totalCount,
          loadedCount,
          videoTotalCount,
          videoLoadedCount,
          audioTotalCount,
          audioLoadedCount,
          imageTotalCount,
          imageLoadedCount,
          mp4TotalCount: videoTotalCount,
          mp4LoadedCount: videoLoadedCount,
          mp3TotalCount: audioTotalCount,
          mp3LoadedCount: audioLoadedCount,
          totalBytes,
          loadedBytes: combinedBytes,
          progressFraction,
          coreReady: p0Done,
        };
        emitSnapshot();
      };

      let cursor = 0;
      const concurrency = IS_MOBILE ? 4 : 6;
      let anyFailedThisPass = false;

      const runSingleWorker = async () => {
        while (cursor < missingQueue.length) {
          const idx = cursor++;
          const entry = missingQueue[idx];
          if (!entry || verifiedOnDeviceUrls.has(entry.url)) continue;

          currentSnapshot = {
            ...currentSnapshot,
            currentDownloadingLabel: entry.label,
          };
          emitSnapshot();

          let downloadedBlob: Blob | null = null;
          for (let attempt = 0; attempt < 3; attempt++) {
            inFlightBytes.set(entry.url, 0);
            let streamAccum = 0;
            let lastEmitMs = 0;
            downloadedBlob = await downloadEntryWithStreamProgress(entry, attempt, (delta) => {
              streamAccum += delta;
              const capped = entry.bytes > 0 ? Math.min(entry.bytes, streamAccum) : streamAccum;
              inFlightBytes.set(entry.url, capped);
              const now = performance.now();
              if (now - lastEmitMs >= 90) {
                lastEmitMs = now;
                recomputeProgress();
              }
            });
            if (downloadedBlob) break;
            inFlightBytes.delete(entry.url);
            await waitMs(500 * (attempt + 1));
          }

          inFlightBytes.delete(entry.url);

          if (downloadedBlob) {
            await storeEntryBlobOnDevice(entry, downloadedBlob, cache);
            loadedCount++;
            if (entry.kind === 'video') videoLoadedCount++;
            else if (entry.kind === 'image') imageLoadedCount++;
            else audioLoadedCount++;
            confirmedBytes += entry.bytes > 0 ? entry.bytes : downloadedBlob.size;
            currentSnapshot = {
              ...currentSnapshot,
              justDownloadedLabel: entry.label,
              justDownloadedKind: entry.kind,
            };
            recomputeProgress();
          } else {
            // Only prune if it was an unuploaded slot (bytes === 0) or runtime override that explicitly 404s;
            // NEVER drop any build-verified file on disk (bytes > 0 in STUDIO_MEDIA_LIST)!
            if (!BUILD_MANIFEST_URLS.has(entry.url) || entry.bytes <= 0) {
              try {
                const headCheck = await fetch(withAssetBuildVersion(entry.url), {
                  method: 'HEAD',
                  credentials: 'same-origin',
                });
                if (headCheck.status === 404) {
                  activeEntries = activeEntries.filter((x) => x.url !== entry.url);
                  continue;
                }
              } catch {
                // Offline / transient network interruption — keep retrying!
              }
            }
            anyFailedThisPass = true;
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => runSingleWorker()));

      if (!anyFailedThisPass) {
        const allVerified = activeEntries.every((e) => verifiedOnDeviceUrls.has(e.url));
        if (allVerified) {
          const finalVideos = activeEntries.filter((e) => e.kind === 'video').length;
          const finalAudios = activeEntries.filter((e) => e.kind === 'audio').length;
          const finalImages = activeEntries.filter((e) => e.kind === 'image').length;
          currentSnapshot = {
            ...currentSnapshot,
            phase: 'complete',
            totalCount: activeEntries.length,
            loadedCount: activeEntries.length,
            videoTotalCount: finalVideos,
            videoLoadedCount: finalVideos,
            audioTotalCount: finalAudios,
            audioLoadedCount: finalAudios,
            imageTotalCount: finalImages,
            imageLoadedCount: finalImages,
            mp4TotalCount: finalVideos,
            mp4LoadedCount: finalVideos,
            mp3TotalCount: finalAudios,
            mp3LoadedCount: finalAudios,
            loadedBytes: currentSnapshot.totalBytes,
            progressFraction: 1,
            coreReady: true,
            currentDownloadingLabel: null,
          };
          emitSnapshot();
          break;
        }
      }

      // Network interrupted or new files arrived — wait briefly (or until 'online' fires) and keep insisting!
      await waitMs(typeof navigator !== 'undefined' && !navigator.onLine ? 4000 : 1500);
    }
  } finally {
    workerRunning = false;
  }
}

/**
 * Syncs additional runtime Studio URLs (e.g. from `angel_video_map.json` or live Studio uploads)
 * into the mandatory device preload list and ensures any uncached item is downloaded onto the device.
 */
export function syncStudioRuntimeUrlsForPreload(
  extraUrls: Iterable<string | null | undefined>,
  videoSizes?: Readonly<Record<string, number>>,
): void {
  const merged = resolveCompleteStudioMediaList({ extraUrls, videoSizes });
  if (
    merged.length !== activeEntries.length ||
    merged.some((m, i) => m.url !== activeEntries[i]?.url)
  ) {
    activeEntries = merged;
    if (preloaderStarted && !workerRunning) {
      void runDevicePreloadLoop();
    }
  }
}

/**
 * Starts the mandatory Studio video + sound + image device preloader across all OSes and browsers.
 */
export function startStudioMediaDevicePreloader(): void {
  if (typeof window === 'undefined' || preloaderStarted) return;
  preloaderStarted = true;
  currentSnapshot = {
    ...currentSnapshot,
    startedAtMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
  };

  const resumePreloaderIfIncomplete = () => {
    if (currentSnapshot.phase !== 'complete' && !workerRunning) {
      void runDevicePreloadLoop();
    }
  };

  window.addEventListener('online', resumePreloaderIfIncomplete);
  window.addEventListener('focus', resumePreloaderIfIncomplete);
  window.addEventListener('pageshow', resumePreloaderIfIncomplete);

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        resumePreloaderIfIncomplete();
      }
    });
  }

  void runDevicePreloadLoop();
}
