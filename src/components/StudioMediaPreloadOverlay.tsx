import { useEffect, useState } from 'react';
import { APP_VERSION, withAssetBuildVersion } from '../chess/assetVersion';
import { opponentSpeech } from '../chess/opponentVoice';
import {
  getStudioPreloadSnapshot,
  startStudioMediaDevicePreloader,
  subscribeStudioPreload,
  type StudioPreloadSnapshot,
} from '../services/studioMediaPreloader';

function formatMegabytes(bytes: number): string {
  return `${(Math.max(0, bytes) / (1024 * 1024)).toFixed(1)} MB`;
}

export function StudioMediaPreloadOverlay() {
  const [snap, setSnap] = useState<StudioPreloadSnapshot>(() => getStudioPreloadSnapshot());
  const [logoBroken, setLogoBroken] = useState(false);

  useEffect(() => {
    startStudioMediaDevicePreloader();
    const unsub = subscribeStudioPreload((next) => {
      setSnap(next);
    });

    return () => {
      unsub();
    };
  }, []);

  if (snap.phase === 'complete') {
    return null;
  }

  const pct = Math.max(0, Math.min(100, Math.round(snap.progressFraction * 100)));
  const barWidthUnits = Math.max(2, Math.min(100, snap.progressFraction * 100));

  const activeFileName =
    snap.currentDownloadingLabel || snap.justDownloadedLabel || null;

  const statusLineText = activeFileName
    ? activeFileName
    : 'Chess Angel character and algorithms…';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Loading Chess Angel character and algorithms"
      onPointerDown={() => {
        opponentSpeech.unlock();
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[#06080d]/98 px-4 py-6 text-[#f5f0e6] select-none"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#d6ae63]/35 bg-[#10151f] px-6 py-7 shadow-2xl">
        {/* Emblem & Title (no circular progress ring — horizontal progress bar only) */}
        <div className="flex flex-col items-center text-center">
          {!logoBroken ? (
            <img
              src={withAssetBuildVersion('/pwa-192x192.png')}
              alt="ChessAngel 3D"
              referrerPolicy="no-referrer"
              onError={() => setLogoBroken(true)}
              className="w-16 h-16 rounded-xl object-cover border border-[#d6ae63]/45 shadow-lg"
            />
          ) : (
            <div className="w-16 h-16 rounded-xl bg-[#221a10] border border-[#d6ae63]/45 flex items-center justify-center text-2xl text-[#e3be78] font-display">
              ♞
            </div>
          )}

          <div className="mt-4 flex items-baseline justify-center gap-2">
            <h2 className="font-display text-lg font-medium tracking-tight text-[#fbf3df]">
              ChessAngel 3D
            </h2>
            <span className="font-mono-tabular text-xs text-[#d6ae63]">v{APP_VERSION}</span>
          </div>

          <p className="mt-1.5 text-xs text-[#b5becd]">
            Loading Chess Angel character and algorithms…
          </p>
        </div>

        {/* Single Horizontal Progress Bar & Active File Name */}
        <div className="mt-6">
          <div className="flex items-baseline justify-between text-xs mb-1.5">
            <span className="font-semibold text-[#f3d38b] font-mono-tabular">{pct}%</span>
            <span className="text-[11px] text-[#9aa3b2] font-mono-tabular">
              {snap.loadedCount} / {snap.totalCount} · {formatMegabytes(snap.loadedBytes)} /{' '}
              {formatMegabytes(snap.totalBytes)}
            </span>
          </div>

          <div className="h-2.5 w-full rounded-full bg-white/10 border border-white/10 overflow-hidden p-0.5">
            <svg
              viewBox="0 0 100 6"
              preserveAspectRatio="none"
              aria-hidden="true"
              className="w-full h-full rounded-full overflow-hidden block"
            >
              <defs>
                <linearGradient id="studio-main-bar-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#b8893c" />
                  <stop offset="55%" stopColor="#e3be78" />
                  <stop offset="100%" stopColor="#f8e3b0" />
                </linearGradient>
              </defs>
              <rect
                x="0"
                y="0"
                width={barWidthUnits}
                height="6"
                rx="3"
                fill="url(#studio-main-bar-grad)"
              />
            </svg>
          </div>

          <div className="mt-2.5 min-h-[18px] flex items-center justify-between gap-2 text-[11px] text-[#9aa3b2]">
            <span className="truncate font-mono-tabular text-[#d5dce8]" title={statusLineText}>
              {statusLineText}
            </span>
            <span className="shrink-0 text-[10px] text-[#c9a968] font-mono-tabular">
              {snap.videoLoadedCount}/{snap.videoTotalCount} mp4 · {snap.audioLoadedCount}/
              {snap.audioTotalCount} mp3 · {snap.imageLoadedCount}/{snap.imageTotalCount} img
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
