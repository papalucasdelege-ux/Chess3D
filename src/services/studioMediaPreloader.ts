import { stripAssetQuery, withAssetBuildVersion } from '../chess/assetVersion';
import {
  STUDIO_10000_PFADE_URL,
  STUDIO_AUDIO_COUNT,
  STUDIO_IMAGE_COUNT,
  STUDIO_MEDIA_LIST,
  STUDIO_MEDIA_TOTAL_BYTES,
  STUDIO_MEDIA_TOTAL_COUNT,
  STUDIO_OTHER_COUNT,
  STUDIO_UDO_BARK_URL,
  STUDIO_VIDEO_COUNT,
  resolveCompleteStudioMediaList,
  type StudioMediaEntry,
  type StudioMediaKind,
} from '../chess/studioMediaManifest';

export const STUDIO_DEVICE_CACHE_NAME = 'chessangel-studio-device-cache-v14';
const IDB_NAME = 'chessangel_studio_device_idb_v14';
const IDB_STORE = 'media_blobs';
const LEGACY_DEVICE_CACHE_PREFIX = 'chessangel-studio-device-cache-';
let legacyCachesPruned = false;

const IS_MOBILE =
  typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** Keep bounded object URLs in RAM while 100% of files stay persisted on device storage.
 *  Disk-backed Blobs from CacheStorage/IDB only occupy tiny registry handles, so 48 on mobile
 *  keeps all active event/idle/escape videos warm with negligible RAM impact. */
const MAX_ACTIVE_BLOB_URLS = IS_MOBILE ? 48 : 96;
/** Cap fallback in-memory blobs if device storage quota is exhausted */
const MAX_MEMORY_FALLBACK_BLOBS = IS_MOBILE ? 24 : 96;

/** Allow compact valid icons/XML/manifest files while rejecting empty/corrupt 0-byte responses */
const MIN_VALID_ASSET_BYTES = 32;

/** Per-request connect / chunk stall timeout so stalled sockets never hang the preload loop */
const FETCH_CONNECT_TIMEOUT_MS = 15_000;
const STREAM_CHUNK_STALL_TIMEOUT_MS = 12_000;
/** Storage operation timeout so locked/full mobile CacheStorage or IndexedDB never hangs */
const STORAGE_OP_TIMEOUT_MS = 3_500;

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
  otherTotalCount: number;
  otherLoadedCount: number;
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
const inFlightBlobUrlPromises = new Map<string, Promise<string | null>>();
const verifiedOnDeviceUrls = new Set<string>();
const confirmedMissing404Urls = new Set<string>();
const decodedPriorityImages = new Set<string>();
let runtimeModulesWarmed = false;

let activeEntries: StudioMediaEntry[] = [...STUDIO_MEDIA_LIST];
const expectedBytesByCleanUrl = new Map<string, number>(
  STUDIO_MEDIA_LIST.filter((e) => e.kind !== 'other' && e.bytes > 0).map((e) => [e.url, e.bytes]),
);
let preloaderStarted = false;
let workerRunning = false;
let deviceCachePromise: Promise<Cache | null> | null = null;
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
  otherTotalCount: STUDIO_OTHER_COUNT,
  otherLoadedCount: 0,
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

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

function rememberMemoryFallbackBlob(cleanUrl: string, blob: Blob): void {
  if (memoryBlobFallback.has(cleanUrl)) {
    memoryBlobFallback.delete(cleanUrl);
  }
  memoryBlobFallback.set(cleanUrl, blob);
  while (memoryBlobFallback.size > MAX_MEMORY_FALLBACK_BLOBS) {
    const oldest = memoryBlobFallback.keys().next().value;
    if (!oldest) break;
    memoryBlobFallback.delete(oldest);
  }
}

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
  if (!legacyCachesPruned) {
    legacyCachesPruned = true;
    void window.caches
      .keys()
      .then((keys) => {
        for (const k of keys) {
          if (k.startsWith(LEGACY_DEVICE_CACHE_PREFIX) && k !== STUDIO_DEVICE_CACHE_NAME) {
            void window.caches.delete(k).catch(() => {});
          }
        }
      })
      .catch(() => {});
  }
  if (!deviceCachePromise) {
    deviceCachePromise = withTimeout(
      window.caches.open(STUDIO_DEVICE_CACHE_NAME).catch(() => null),
      STORAGE_OP_TIMEOUT_MS,
      null,
    ).then((opened) => {
      if (!opened) {
        deviceCachePromise = null;
      }
      return opened;
    });
  }
  return deviceCachePromise;
}

function openFallbackIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (idbPromise) return idbPromise;
  const rawPromise = new Promise<IDBDatabase | null>((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      resolve(db);
    };
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        } catch {
          // ignore schema upgrade error
        }
      };
      req.onsuccess = () => finish(req.result);
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
  idbPromise = withTimeout(rawPromise, STORAGE_OP_TIMEOUT_MS, null);
  return idbPromise;
}

interface StoredIdbMediaRecord {
  version: string;
  bytes: number;
  blob: Blob;
}

async function idbGetRecord(cleanUrl: string): Promise<StoredIdbMediaRecord | null> {
  const db = await openFallbackIdb();
  if (!db) return null;
  const op = new Promise<StoredIdbMediaRecord | null>((resolve) => {
    let settled = false;
    const finish = (val: StoredIdbMediaRecord | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      tx.onabort = () => finish(null);
      tx.onerror = () => finish(null);
      const req = tx.objectStore(IDB_STORE).get(cleanUrl);
      req.onsuccess = () => {
        const val = req.result as unknown;
        if (val instanceof Blob) {
          finish({ version: '', bytes: val.size, blob: val });
          return;
        }
        if (
          val &&
          typeof val === 'object' &&
          'blob' in val &&
          (val as { blob?: unknown }).blob instanceof Blob
        ) {
          const rec = val as { version?: unknown; bytes?: unknown; blob: Blob };
          finish({
            version: typeof rec.version === 'string' ? rec.version : '',
            bytes: typeof rec.bytes === 'number' ? rec.bytes : rec.blob.size,
            blob: rec.blob,
          });
          return;
        }
        finish(null);
      };
      req.onerror = () => finish(null);
    } catch {
      finish(null);
    }
  });
  return withTimeout(op, STORAGE_OP_TIMEOUT_MS, null);
}

async function idbGetBlob(cleanUrl: string): Promise<Blob | null> {
  const rec = await idbGetRecord(cleanUrl);
  return rec ? rec.blob : null;
}

async function idbPutBlob(cleanUrl: string, blob: Blob, version: string): Promise<boolean> {
  const db = await openFallbackIdb();
  if (!db) return false;
  const op = new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.oncomplete = () => finish(true);
      tx.onabort = () => finish(false);
      tx.onerror = () => finish(false);
      const payload: StoredIdbMediaRecord = { version, bytes: blob.size, blob };
      const req = tx.objectStore(IDB_STORE).put(payload, cleanUrl);
      req.onerror = () => finish(false);
    } catch {
      finish(false);
    }
  });
  return withTimeout(op, STORAGE_OP_TIMEOUT_MS, false);
}

function mimeForUrlAndKind(cleanUrl: string, kind: StudioMediaKind): string {
  const lower = cleanUrl.toLowerCase();
  if (kind === 'video') {
    if (lower.endsWith('.webm')) return 'video/webm';
    return 'video/mp4';
  }
  if (kind === 'image') {
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.gif')) return 'image/gif';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.svg')) return 'image/svg+xml';
    if (lower.endsWith('.ico')) return 'image/x-icon';
    return 'image/jpeg';
  }
  if (kind === 'other') {
    if (lower.endsWith('.webmanifest')) return 'application/manifest+json';
    if (lower.endsWith('.json')) return 'application/json';
    if (lower.endsWith('.xml')) return 'application/xml';
    if (lower.endsWith('.txt')) return 'text/plain';
    return 'application/octet-stream';
  }
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  return 'audio/mpeg';
}

function inferKindFromCleanUrl(cleanUrl: string): StudioMediaKind {
  const lower = cleanUrl.toLowerCase();
  if (lower.endsWith('.mp4') || lower.endsWith('.webm')) return 'video';
  if (
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.webp') ||
    lower.endsWith('.gif') ||
    lower.endsWith('.svg') ||
    lower.endsWith('.ico')
  ) {
    return 'image';
  }
  if (
    lower.endsWith('.json') ||
    lower.endsWith('.webmanifest') ||
    lower.endsWith('.xml') ||
    lower.endsWith('.txt')
  ) {
    return 'other';
  }
  return 'audio';
}

function ensureTypedMediaBlob(cleanUrl: string, blob: Blob): Blob {
  const expectedMime = mimeForUrlAndKind(cleanUrl, inferKindFromCleanUrl(cleanUrl));
  if (blob.type && blob.type.toLowerCase() === expectedMime) {
    return blob;
  }
  return new Blob([blob], { type: expectedMime });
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
  const expectedBytes = expectedBytesByCleanUrl.get(clean) ?? 0;
  const matchesExpectedSize = (size: number) =>
    size >= MIN_VALID_ASSET_BYTES && (expectedBytes <= 0 || size === expectedBytes);

  const mem = memoryBlobFallback.get(clean);
  if (mem && matchesExpectedSize(mem.size)) return ensureTypedMediaBlob(clean, mem);

  const cache = await openDeviceCache();
  if (cache) {
    try {
      const match = await withTimeout(
        cache.match(canonicalCacheKey(clean)),
        STORAGE_OP_TIMEOUT_MS,
        undefined,
      );
      if (match && match.ok) {
        const blob = await withTimeout(match.blob(), STORAGE_OP_TIMEOUT_MS, null);
        if (blob && matchesExpectedSize(blob.size)) {
          return ensureTypedMediaBlob(clean, blob);
        }
      }
    } catch {
      // fall through
    }
  }

  const idbBlob = await idbGetBlob(clean);
  if (idbBlob && matchesExpectedSize(idbBlob.size)) {
    return ensureTypedMediaBlob(clean, idbBlob);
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
  const pending = inFlightBlobUrlPromises.get(clean);
  if (pending) return pending;

  const task = (async (): Promise<string | null> => {
    try {
      const blob = await getStudioDeviceCachedBlob(clean);
      if (!blob) return null;
      return touchBlobUrlLru(clean, blob);
    } finally {
      inFlightBlobUrlPromises.delete(clean);
    }
  })();
  inFlightBlobUrlPromises.set(clean, task);
  return task;
}

/**
 * Fast bounded lookup for a local disk-backed `blob:` URL from CacheStorage/IDB.
 * Returns immediately if already warm in LRU, or resolves within `timeoutMs` so Android
 * `<video>` elements bypass slow Service Worker HTTP 206 Range slicing whenever cached.
 */
export async function getStudioDeviceBlobUrlFast(
  url: string | null | undefined,
  timeoutMs = 260,
): Promise<string | null> {
  if (!url) return null;
  const clean = stripAssetQuery(url);
  const existing = lruBlobUrls.get(clean);
  if (existing) return existing;
  return withTimeout(getOrCreateStudioDeviceBlobUrl(clean), timeoutMs, null);
}

async function isEntryCachedOnDevice(
  entry: StudioMediaEntry,
  cache: Cache | null,
): Promise<{ cached: boolean; actualBytes: number }> {
  if (verifiedOnDeviceUrls.has(entry.url)) {
    return { cached: true, actualBytes: entry.bytes };
  }

  const expectedVersionUrl = withAssetBuildVersion(entry.url);
  const isFlexibleOtherText = entry.kind === 'other';

  const mem = memoryBlobFallback.get(entry.url);
  if (mem && mem.size >= MIN_VALID_ASSET_BYTES) {
    verifiedOnDeviceUrls.add(entry.url);
    return { cached: true, actualBytes: mem.size };
  }

  if (cache) {
    try {
      const res = await withTimeout(
        cache.match(canonicalCacheKey(entry.url)),
        STORAGE_OP_TIMEOUT_MS,
        undefined,
      );
      if (res && res.ok) {
        const cachedVer = res.headers.get('x-chessangel-version');
        const headerBytes = Number(res.headers.get('x-chessangel-bytes') || '0');
        const versionMatches = cachedVer === expectedVersionUrl;
        const sizeMatches = isFlexibleOtherText || entry.bytes <= 0 || headerBytes === entry.bytes;
        if (headerBytes >= MIN_VALID_ASSET_BYTES && versionMatches && sizeMatches) {
          verifiedOnDeviceUrls.add(entry.url);
          if (entry.priority === 0 && (entry.kind === 'video' || entry.url === STUDIO_UDO_BARK_URL)) {
            void getOrCreateStudioDeviceBlobUrl(entry.url);
          }
          return { cached: true, actualBytes: headerBytes };
        }
        const cloneBlob = await withTimeout(res.blob(), STORAGE_OP_TIMEOUT_MS, null);
        if (cloneBlob) {
          const blobSizeMatches =
            isFlexibleOtherText || entry.bytes <= 0 || cloneBlob.size === entry.bytes;
          if (cloneBlob.size >= MIN_VALID_ASSET_BYTES && versionMatches && blobSizeMatches) {
            verifiedOnDeviceUrls.add(entry.url);
            if (entry.priority === 0 && (entry.kind === 'video' || entry.url === STUDIO_UDO_BARK_URL)) {
              touchBlobUrlLru(entry.url, ensureTypedMediaBlob(entry.url, cloneBlob));
            }
            return { cached: true, actualBytes: cloneBlob.size };
          }
        }
      }
    } catch {
      // fall through
    }
  }

  const idbRec = await idbGetRecord(entry.url);
  if (
    idbRec &&
    idbRec.blob.size >= MIN_VALID_ASSET_BYTES &&
    idbRec.version === expectedVersionUrl &&
    (isFlexibleOtherText || entry.bytes <= 0 || idbRec.blob.size === entry.bytes)
  ) {
    verifiedOnDeviceUrls.add(entry.url);
    if (entry.priority === 0 && (entry.kind === 'video' || entry.url === STUDIO_UDO_BARK_URL)) {
      touchBlobUrlLru(entry.url, ensureTypedMediaBlob(entry.url, idbRec.blob));
    }
    return { cached: true, actualBytes: idbRec.blob.size };
  }

  return { cached: false, actualBytes: 0 };
}

async function warmMandatoryRuntimeCodeModules(): Promise<void> {
  if (runtimeModulesWarmed) return;
  runtimeModulesWarmed = true;
  try {
    const workerScriptHref = new URL('../chess/engineWorker.ts', import.meta.url).href;
    const tasks: Array<Promise<unknown>> = [
      fetch(workerScriptHref, { credentials: 'same-origin' }),
      import('../chess/engine'),
    ];
    if (import.meta.env.DEV) {
      tasks.push(
        import('../components/AngelVideoStudioModal'),
        import('../components/StudioPasswordGateModal'),
      );
    }
    await withTimeout(Promise.allSettled(tasks), 8_000, []);
  } catch {
    // non-fatal module prefetch
  }
}

async function storeEntryBlobOnDevice(
  entry: StudioMediaEntry,
  blob: Blob,
  cache: Cache | null,
): Promise<void> {
  const targetMime = mimeForUrlAndKind(entry.url, entry.kind);
  const typedBlob = blob.type === targetMime ? blob : new Blob([blob], { type: targetMime });
  const versionStamp = withAssetBuildVersion(entry.url);

  let persisted = false;
  if (cache) {
    try {
      const headers = new Headers({
        'Content-Type': targetMime,
        'Content-Length': String(typedBlob.size),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'x-chessangel-bytes': String(typedBlob.size),
        'x-chessangel-version': versionStamp,
      });
      persisted = await withTimeout(
        cache
          .put(canonicalCacheKey(entry.url), new Response(typedBlob, { status: 200, headers }))
          .then(() => true)
          .catch(() => false),
        STORAGE_OP_TIMEOUT_MS,
        false,
      );
    } catch {
      persisted = false;
    }
  }

  if (!persisted) {
    persisted = await idbPutBlob(entry.url, typedBlob, versionStamp);
  }
  if (!persisted) {
    rememberMemoryFallbackBlob(entry.url, typedBlob);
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

interface SingleDownloadOutcome {
  blob: Blob | null;
  status: number;
}

async function downloadSingleUrlWithStreamProgress(
  rawUrl: string,
  kind: StudioMediaKind,
  attempt: number,
  onDeltaBytes: (delta: number) => void,
): Promise<SingleDownloadOutcome> {
  const cleanUrl = stripAssetQuery(rawUrl);
  const targetMime = mimeForUrlAndKind(cleanUrl, kind);
  const versioned = withAssetBuildVersion(rawUrl);
  const sep = versioned.includes('?') ? '&' : '?';
  // Append dlpreload=1 so the Service Worker lets preloader streams go direct over the network
  // without hitting browser ServiceWorker 30-45s script execution timeouts on large batches.
  const fetchUrl =
    attempt === 0
      ? `${versioned}${sep}dlpreload=1`
      : `${versioned}${sep}dlpreload=1&dlretry=${attempt}`;

  const controller = new AbortController();
  let stallTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    controller.abort();
  }, FETCH_CONNECT_TIMEOUT_MS);

  const resetStallTimer = (ms: number) => {
    if (stallTimer !== null) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      controller.abort();
    }, ms);
  };

  const clearStallTimer = () => {
    if (stallTimer !== null) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
  };

  try {
    const res = await fetch(fetchUrl, {
      credentials: 'same-origin',
      cache: attempt === 0 ? 'default' : 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      clearStallTimer();
      return { blob: null, status: res.status };
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) {
      clearStallTimer();
      return { blob: null, status: 404 };
    }

    resetStallTimer(STREAM_CHUNK_STALL_TIMEOUT_MS);

    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      try {
        while (true) {
          const readPromise = reader.read();
          const { done, value } = await withTimeout(
            readPromise,
            STREAM_CHUNK_STALL_TIMEOUT_MS + 1_000,
            { done: true, value: undefined as Uint8Array | undefined },
          );
          if (controller.signal.aborted) {
            void reader.cancel().catch(() => {});
            clearStallTimer();
            return { blob: null, status: 0 };
          }
          if (done) break;
          resetStallTimer(STREAM_CHUNK_STALL_TIMEOUT_MS);
          if (value && value.byteLength > 0) {
            chunks.push(value);
            total += value.byteLength;
            onDeltaBytes(value.byteLength);
          }
        }
      } finally {
        clearStallTimer();
      }
      if (total < MIN_VALID_ASSET_BYTES) return { blob: null, status: 0 };
      return { blob: new Blob(chunks as BlobPart[], { type: targetMime }), status: 200 };
    }

    const buf = await withTimeout(res.arrayBuffer(), STREAM_CHUNK_STALL_TIMEOUT_MS * 2, null);
    clearStallTimer();
    if (!buf || buf.byteLength < MIN_VALID_ASSET_BYTES) {
      return { blob: null, status: 0 };
    }
    onDeltaBytes(buf.byteLength);
    return { blob: new Blob([buf], { type: targetMime }), status: 200 };
  } catch {
    clearStallTimer();
    return { blob: null, status: 0 };
  }
}

async function downloadEntryWithStreamProgress(
  entry: StudioMediaEntry,
  attempt: number,
  onDeltaBytes: (delta: number) => void,
): Promise<SingleDownloadOutcome> {
  const primary = await downloadSingleUrlWithStreamProgress(
    entry.url,
    entry.kind,
    attempt,
    onDeltaBytes,
  );
  if (primary.blob) return primary;

  if (entry.url === STUDIO_UDO_BARK_URL) {
    const udoAlt = await downloadSingleUrlWithStreamProgress(
      '/voices/udo_original_bark.mp3',
      'audio',
      attempt,
      onDeltaBytes,
    );
    if (udoAlt.blob) return udoAlt;
  }

  if (entry.url === STUDIO_10000_PFADE_URL) {
    const altPfade = activeEntries.find(
      (e) =>
        e.url !== STUDIO_10000_PFADE_URL &&
        e.url.toLowerCase().includes('pfade') &&
        !confirmedMissing404Urls.has(e.url),
    );
    if (altPfade) {
      const pfadeAltRes = await downloadSingleUrlWithStreamProgress(
        altPfade.url,
        'audio',
        attempt,
        onDeltaBytes,
      );
      if (pfadeAltRes.blob) return pfadeAltRes;
    }
  }

  return primary;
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
      const timeoutId = window.setTimeout(() => controller.abort(), 2500);
      const liveRes = await fetch(
        `/assets/aistudio/studio_media_manifest.json?dlpreload=1&t=${Date.now()}`,
        {
          cache: 'no-store',
          signal: controller.signal,
        },
      );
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
          })
            .filter((entry) => !confirmedMissing404Urls.has(entry.url))
            .map((entry) =>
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
      activeEntries = activeEntries.filter((e) => !confirmedMissing404Urls.has(e.url));
      const list = activeEntries;
      const totalCount = list.length;
      const videoTotalCount = list.filter((e) => e.kind === 'video').length;
      const audioTotalCount = list.filter((e) => e.kind === 'audio').length;
      const imageTotalCount = list.filter((e) => e.kind === 'image').length;
      const otherTotalCount = list.filter((e) => e.kind === 'other').length;
      const totalBytes = list.reduce((acc, e) => acc + (e.bytes > 0 ? e.bytes : 64_000), 0);

      let loadedCount = 0;
      let videoLoadedCount = 0;
      let audioLoadedCount = 0;
      let imageLoadedCount = 0;
      let otherLoadedCount = 0;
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
            else if (entry.kind === 'other') otherLoadedCount++;
            else audioLoadedCount++;
            confirmedBytes += entry.bytes > 0 ? entry.bytes : check.actualBytes || 64_000;
            if (entry.priority === 0 && entry.kind === 'video' && !lruBlobUrls.has(entry.url)) {
              void getOrCreateStudioDeviceBlobUrl(entry.url);
            }
          } else {
            missingQueue.push(entry);
          }
        }
        currentSnapshot = {
          ...currentSnapshot,
          phase: 'checking',
          totalCount,
          loadedCount,
          videoTotalCount,
          videoLoadedCount,
          audioTotalCount,
          audioLoadedCount,
          imageTotalCount,
          imageLoadedCount,
          otherTotalCount,
          otherLoadedCount,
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
        };
        emitSnapshot();
      }

      const priorityZeroRemaining = missingQueue.some((e) => e.priority === 0);

      if (missingQueue.length === 0) {
        await warmMandatoryRuntimeCodeModules();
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
          otherTotalCount,
          otherLoadedCount: otherTotalCount,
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
        otherTotalCount,
        otherLoadedCount,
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
        const curList = activeEntries;
        const curTotalCount = curList.length;
        const curVideoTotal = curList.filter((e) => e.kind === 'video').length;
        const curAudioTotal = curList.filter((e) => e.kind === 'audio').length;
        const curImageTotal = curList.filter((e) => e.kind === 'image').length;
        const curOtherTotal = curList.filter((e) => e.kind === 'other').length;
        const curTotalBytes = curList.reduce((acc, e) => acc + (e.bytes > 0 ? e.bytes : 64_000), 0);

        let partial = 0;
        inFlightBytes.forEach((b) => {
          partial += b;
        });
        const combinedBytes = Math.min(curTotalBytes, confirmedBytes + partial);
        const fracByBytes = curTotalBytes > 0 ? combinedBytes / curTotalBytes : 0;
        const fracByCount = curTotalCount > 0 ? loadedCount / curTotalCount : 1;
        const progressFraction =
          loadedCount >= curTotalCount
            ? 1
            : Math.min(0.998, Math.max(fracByBytes, fracByCount * 0.25));
        const p0Done = curList
          .filter((e) => e.priority === 0)
          .every((e) => verifiedOnDeviceUrls.has(e.url));

        currentSnapshot = {
          ...currentSnapshot,
          totalCount: curTotalCount,
          loadedCount,
          videoTotalCount: curVideoTotal,
          videoLoadedCount,
          audioTotalCount: curAudioTotal,
          audioLoadedCount,
          imageTotalCount: curImageTotal,
          imageLoadedCount,
          otherTotalCount: curOtherTotal,
          otherLoadedCount,
          mp4TotalCount: curVideoTotal,
          mp4LoadedCount: videoLoadedCount,
          mp3TotalCount: curAudioTotal,
          mp3LoadedCount: audioLoadedCount,
          totalBytes: curTotalBytes,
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
          if (
            !entry ||
            verifiedOnDeviceUrls.has(entry.url) ||
            confirmedMissing404Urls.has(entry.url)
          ) {
            continue;
          }

          currentSnapshot = {
            ...currentSnapshot,
            currentDownloadingLabel: entry.label,
          };
          emitSnapshot();

          let downloadedBlob: Blob | null = null;
          let lastStatus = 0;
          for (let attempt = 0; attempt < 3; attempt++) {
            inFlightBytes.set(entry.url, 0);
            let streamAccum = 0;
            let lastEmitMs = 0;
            const outcome = await downloadEntryWithStreamProgress(entry, attempt, (delta) => {
              streamAccum += delta;
              const capped = entry.bytes > 0 ? Math.min(entry.bytes, streamAccum) : streamAccum;
              inFlightBytes.set(entry.url, capped);
              const now = performance.now();
              if (now - lastEmitMs >= 90) {
                lastEmitMs = now;
                recomputeProgress();
              }
            });
            lastStatus = outcome.status;
            if (outcome.blob) {
              downloadedBlob = outcome.blob;
              break;
            }
            inFlightBytes.delete(entry.url);
            await waitMs(400 * (attempt + 1));
          }

          inFlightBytes.delete(entry.url);

          if (downloadedBlob) {
            await storeEntryBlobOnDevice(entry, downloadedBlob, cache);
            loadedCount++;
            if (entry.kind === 'video') videoLoadedCount++;
            else if (entry.kind === 'image') imageLoadedCount++;
            else if (entry.kind === 'other') otherLoadedCount++;
            else audioLoadedCount++;
            confirmedBytes += entry.bytes > 0 ? entry.bytes : downloadedBlob.size;
            currentSnapshot = {
              ...currentSnapshot,
              justDownloadedLabel: entry.label,
              justDownloadedKind: entry.kind,
            };
            recomputeProgress();
          } else {
            // If online and the server explicitly responds 404 Not Found across all retries
            // (verified with a direct no-store HEAD check), prune the nonexistent URL so a missing
            // file on any CDN/edge host can NEVER deadlock game start at 97% on any device.
            let isConfirmed404 = lastStatus === 404;
            if (typeof navigator === 'undefined' || navigator.onLine !== false) {
              try {
                const headCtrl = new AbortController();
                const headTimer = window.setTimeout(() => headCtrl.abort(), 5000);
                const ver = withAssetBuildVersion(entry.url);
                const headUrl = `${ver}${ver.includes('?') ? '&' : '?'}dlpreload=1&headcheck=${Date.now()}`;
                const headCheck = await fetch(headUrl, {
                  method: 'HEAD',
                  cache: 'no-store',
                  credentials: 'same-origin',
                  signal: headCtrl.signal,
                });
                window.clearTimeout(headTimer);
                if (headCheck.status === 404 || headCheck.status === 410) {
                  isConfirmed404 = true;
                } else if (headCheck.ok) {
                  isConfirmed404 = false;
                }
              } catch {
                // Network offline / transient interruption — keep retrying!
                isConfirmed404 = false;
              }
            } else {
              isConfirmed404 = false;
            }

            if (isConfirmed404) {
              confirmedMissing404Urls.add(entry.url);
              activeEntries = activeEntries.filter((x) => x.url !== entry.url);
              recomputeProgress();
              continue;
            }
            anyFailedThisPass = true;
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => runSingleWorker()));

      if (!anyFailedThisPass) {
        activeEntries = activeEntries.filter((e) => !confirmedMissing404Urls.has(e.url));
        const allVerified = activeEntries.every((e) => verifiedOnDeviceUrls.has(e.url));
        if (allVerified) {
          await warmMandatoryRuntimeCodeModules();
          const finalVideos = activeEntries.filter((e) => e.kind === 'video').length;
          const finalAudios = activeEntries.filter((e) => e.kind === 'audio').length;
          const finalImages = activeEntries.filter((e) => e.kind === 'image').length;
          const finalOthers = activeEntries.filter((e) => e.kind === 'other').length;
          const finalBytes = activeEntries.reduce(
            (acc, e) => acc + (e.bytes > 0 ? e.bytes : 64_000),
            0,
          );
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
            otherTotalCount: finalOthers,
            otherLoadedCount: finalOthers,
            mp4TotalCount: finalVideos,
            mp4LoadedCount: finalVideos,
            mp3TotalCount: finalAudios,
            mp3LoadedCount: finalAudios,
            totalBytes: finalBytes,
            loadedBytes: finalBytes,
            progressFraction: 1,
            coreReady: true,
            currentDownloadingLabel: null,
          };
          emitSnapshot();
          break;
        }
      }

      // Network interrupted or new files arrived — wait briefly (or until 'online' fires) and keep insisting!
      await waitMs(typeof navigator !== 'undefined' && !navigator.onLine ? 4000 : 1200);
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
  const merged = resolveCompleteStudioMediaList({ extraUrls, videoSizes }).filter(
    (e) => !confirmedMissing404Urls.has(e.url),
  );
  if (
    merged.length !== activeEntries.length ||
    merged.some((m, i) => m.url !== activeEntries[i]?.url)
  ) {
    activeEntries = merged;
    const hasUnverified = merged.some((e) => !verifiedOnDeviceUrls.has(e.url));
    if (hasUnverified && currentSnapshot.phase === 'complete') {
      const videoTotalCount = merged.filter((e) => e.kind === 'video').length;
      const audioTotalCount = merged.filter((e) => e.kind === 'audio').length;
      const imageTotalCount = merged.filter((e) => e.kind === 'image').length;
      const otherTotalCount = merged.filter((e) => e.kind === 'other').length;
      const totalBytes = merged.reduce((acc, e) => acc + (e.bytes > 0 ? e.bytes : 64_000), 0);
      currentSnapshot = {
        ...currentSnapshot,
        phase: 'downloading',
        totalCount: merged.length,
        videoTotalCount,
        audioTotalCount,
        imageTotalCount,
        otherTotalCount,
        mp4TotalCount: videoTotalCount,
        mp3TotalCount: audioTotalCount,
        totalBytes,
        progressFraction: Math.min(0.99, currentSnapshot.loadedCount / Math.max(1, merged.length)),
      };
      emitSnapshot();
    }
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
