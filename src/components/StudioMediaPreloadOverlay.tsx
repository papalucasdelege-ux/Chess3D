import { useEffect, useState } from 'react';
import { ArrowDownToLine } from 'lucide-react';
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

/**
 * Mandatory 100%-conditional Studio media preload screen.
 * Game start is strictly gated until 100% of all MP4 videos, MP3 sounds, and images
 * in the totalized Studio manifest are verified on the device without exception.
 */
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
  const ringRadius = 42;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - Math.max(0.02, snap.progressFraction));

  const justDownloadedSmallText =
    snap.currentDownloadingLabel && snap.loadedCount >= Math.max(1, snap.totalCount - 6)
      ? `Downloading: ${snap.currentDownloadingLabel}`
      : snap.justDownloadedLabel
        ? `Just downloaded: ${snap.justDownloadedLabel}`
        : snap.currentDownloadingLabel
          ? `Downloading: ${snap.currentDownloadingLabel}`
          : 'Verifying mandatory Studio media on device…';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Preloading 100% of ChessAngel 3D mandatory MP4, MP3, image, and other files before app start"
      onPointerDown={() => {
        opponentSpeech.unlock();
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[#06080d]/98 px-4 py-6 text-[#f5f0e6] select-none"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#d6ae63]/40 bg-[#10151f] px-6 py-7 shadow-2xl">
        {/* Downloading Progress Logo */}
        <div className="flex flex-col items-center text-center">
          <div className="relative w-24 h-24 flex items-center justify-center">
            <svg
              className="absolute inset-0 w-24 h-24 -rotate-90"
              viewBox="0 0 96 96"
              aria-hidden="true"
            >
              <circle
                cx="48"
                cy="48"
                r={ringRadius}
                fill="none"
                stroke="rgba(255,255,255,0.1)"
                strokeWidth="4"
              />
              <circle
                cx="48"
                cy="48"
                r={ringRadius}
                fill="none"
                stroke="#d6ae63"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringDashOffset}
                className="transition-all duration-150"
              />
            </svg>

            {!logoBroken ? (
              <img
                src={withAssetBuildVersion('/pwa-192x192.png')}
                alt="ChessAngel 3D downloading progress logo"
                onError={() => setLogoBroken(true)}
                className="w-16 h-16 rounded-xl object-cover border border-[#d6ae63]/45 shadow-lg"
              />
            ) : (
              <div className="w-16 h-16 rounded-xl bg-[#221a10] border border-[#d6ae63]/45 flex items-center justify-center text-2xl text-[#e3be78] font-display">
                ♞
              </div>
            )}

            <span
              title="Downloading Studio assets onto device"
              className="absolute bottom-0.5 right-0.5 w-7 h-7 rounded-full bg-[#d6ae63] text-[#111419] border-2 border-[#10151f] inline-flex items-center justify-center shadow-md"
            >
              <ArrowDownToLine className="w-3.5 h-3.5 animate-bounce" />
            </span>
          </div>

          <div className="mt-4 flex items-center justify-center gap-2">
            <h2 className="font-display text-lg font-medium tracking-tight text-[#fbf3df]">
              ChessAngel 3D
            </h2>
            <span className="rounded border border-[#d6ae63]/45 bg-[#221a10] px-1.5 py-0.5 font-mono-tabular text-[11px] font-semibold text-[#f3d38b]">
              v{APP_VERSION}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#b5becd]">
            Mandatory preload before app start: {snap.totalCount} files ({snap.videoTotalCount} MP4
            {' · '}
            {snap.audioTotalCount} MP3 · {snap.imageTotalCount} images · {snap.otherTotalCount}{' '}
            other)
          </p>
        </div>

        {/* Progress Bar & Small "Just downloaded" Line */}
        <div className="mt-6">
          <div className="flex items-baseline justify-between text-xs mb-1.5">
            <span className="font-semibold text-[#f3d38b] font-mono-tabular">{pct}%</span>
            <span className="text-[11px] text-[#9aa3b2] font-mono-tabular">
              {snap.loadedCount} / {snap.totalCount} files · {formatMegabytes(snap.loadedBytes)} /{' '}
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

          <div className="mt-2.5 min-h-[18px] flex items-center justify-between gap-2 text-[11px] text-[#8f99aa]">
            <span className="truncate font-mono-tabular">{justDownloadedSmallText}</span>
            <span className="shrink-0 text-[10px] text-[#c9a968] font-mono-tabular">
              {snap.videoLoadedCount}/{snap.videoTotalCount} mp4 · {snap.audioLoadedCount}/
              {snap.audioTotalCount} mp3 · {snap.imageLoadedCount}/{snap.imageTotalCount} img ·{' '}
              {snap.otherLoadedCount}/{snap.otherTotalCount} other
            </span>
          </div>
        </div>

        <p className="mt-5 pt-3.5 border-t border-white/10 text-center text-[11px] text-[#9aa3b2]">
          App starts automatically at 100% once all {snap.totalCount} mandatory files are ready on
          this device.
        </p>
      </div>
    </div>
  );
}
