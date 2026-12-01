import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { APP_BUILD_ID } from './chess/assetVersion';
import './chess/angelPortraitVideos';
import {
  STUDIO_DEVICE_CACHE_NAME,
  getStudioPreloadSnapshot,
  startStudioMediaDevicePreloader,
  subscribeStudioPreload,
} from './services/studioMediaPreloader';
import { StudioMediaPreloadOverlay } from './components/StudioMediaPreloadOverlay';
import { installGlobalKeepAwake } from './utils/keepAwake';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  installGlobalKeepAwake();
  const canonicalHref = window.location.origin + window.location.pathname;
  let canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonicalLink) {
    canonicalLink = document.createElement('link');
    canonicalLink.rel = 'canonical';
    document.head.appendChild(canonicalLink);
  }
  canonicalLink.href = canonicalHref;

  let ogUrlMeta = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
  if (!ogUrlMeta) {
    ogUrlMeta = document.createElement('meta');
    ogUrlMeta.setAttribute('property', 'og:url');
    document.head.appendChild(ogUrlMeta);
  }
  ogUrlMeta.content = canonicalHref;

  // Build-stamp migration: whenever a newly published build loads, purge ALL previous
  // runtime caches (videos, voices, music, registry, images) and stale media overrides
  // so 100% of assets renew cleanly to match the latest release (while keeping user games & stats).
  const BUILD_ID_STORAGE_KEY = 'chessangel_active_build_id';
  let isNewPublishedBuild = false;
  try {
    const prevBuildId = window.localStorage.getItem(BUILD_ID_STORAGE_KEY);
    if (prevBuildId !== APP_BUILD_ID) {
      isNewPublishedBuild = true;
      window.localStorage.setItem(BUILD_ID_STORAGE_KEY, APP_BUILD_ID);
      if (!import.meta.env.DEV) {
        for (const staleKey of [
          'chess_angel_lipsync_rules_v1',
          'chess_angel_case_cues_v1',
          'chess_angel_video_max_plays_v2',
          'chess_angel_video_play_to_end_v2',
          'chess_angel_dog_run_jump_sec_v1',
        ]) {
          window.localStorage.removeItem(staleKey);
        }
      }
    }
  } catch {
    // ignore private-browsing storage restrictions
  }

  if ('caches' in window) {
    const activeRuntimeCaches = new Set([
      STUDIO_DEVICE_CACHE_NAME,
      'chessangel-registry-v6-0-0',
    ]);
    void window.caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => {
              // Never wipe the active persistent Studio device cache — studioMediaPreloader verifies per-file version & byte size
              if (k === STUDIO_DEVICE_CACHE_NAME) return false;
              // Purge outdated Workbox precache buckets from prior versions while keeping current v6-0-0 precache
              if (k.includes('precache')) return !k.includes('chessangel-v6-0-0');
              // On every newly published build, wipe legacy runtime media caches so updated registries renew 100%
              if (k.startsWith('chessangel-')) {
                return isNewPublishedBuild || !activeRuntimeCaches.has(k);
              }
              return false;
            })
            .map((k) => window.caches.delete(k)),
        ),
      )
      .catch(() => {});
  }

  // Kick off the mandatory device preloader immediately at module boot on every OS & browser
  startStudioMediaDevicePreloader();

  // Register PWA Service Worker with proactive update polling & instant one-time reload on upgrade
  const hadController = Boolean('serviceWorker' in navigator && navigator.serviceWorker.controller);
  let swReloadTriggered = false;
  if ('serviceWorker' in navigator && hadController) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (swReloadTriggered) return;
      try {
        const reloadFlag = `chessangel_sw_reloaded_${APP_BUILD_ID}`;
        if (window.sessionStorage.getItem(reloadFlag) === '1') return;
        window.sessionStorage.setItem(reloadFlag, '1');
      } catch {
        // ignore sessionStorage restrictions
      }
      swReloadTriggered = true;
      window.location.reload();
    });
  }

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      const safeSwUpdate = (): void => {
        if (navigator.onLine !== false) {
          void registration.update().catch(() => {});
        }
      };
      // Check immediately when online for a newer published build and again on tab return
      safeSwUpdate();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          safeSwUpdate();
        }
      });
      window.setInterval(safeSwUpdate, 5 * 60 * 1000);
    },
    onRegisterError() {
      // Gracefully continue in standard browser mode if SW registration is unavailable
    },
  });

  // Client-side copy deterrence: protect media, canvas, and game chrome from casual saving/copying
  // while keeping text inputs, PGN/FEN import fields, and intentional copy buttons fully usable.
  const isEditableTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      target.isContentEditable
    );
  };

  window.addEventListener('contextmenu', (e) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault();
    }
  });

  window.addEventListener('dragstart', (e) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault();
    }
  });

  window.addEventListener('copy', (e) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault();
    }
  });

  window.addEventListener('cut', (e) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const key = e.key.toLowerCase();
    // Block Save Page (Ctrl/Cmd+S) and View Source (Ctrl/Cmd+U)
    if (key === 's' || key === 'u') {
      e.preventDefault();
    }
  });
}

/**
 * Strict Cross-OS / Cross-Device Mandatory Startup Gate:
 * Prevents `<App />` (3D WebGL scene, chess engine worker, timers, voices, music, and HUD)
 * from mounting or starting on ANY device or operating system until 100% of all mandatory
 * MP4 videos, MP3 sounds, images, and other files are downloaded and verified on the device.
 */
function MandatoryStartupGate() {
  const [startupReady, setStartupReady] = useState<boolean>(() => {
    const initial = getStudioPreloadSnapshot();
    return (
      initial.phase === 'complete' &&
      initial.totalCount > 0 &&
      initial.loadedCount >= initial.totalCount
    );
  });

  useEffect(() => {
    if (startupReady) return;
    startStudioMediaDevicePreloader();
    const unsub = subscribeStudioPreload((next) => {
      if (next.phase === 'complete' && next.totalCount > 0 && next.loadedCount >= next.totalCount) {
        setStartupReady(true);
      }
    });
    return () => {
      unsub();
    };
  }, [startupReady]);

  if (!startupReady) {
    return <StudioMediaPreloadOverlay />;
  }

  return <App />;
}

createRoot(document.getElementById('root')!).render(<MandatoryStartupGate />);
