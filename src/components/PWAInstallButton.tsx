import { useState } from 'react';
import {
  CheckCircle2,
  Download,
  HardDriveDownload,
  KeyRound,
  Laptop,
  ShieldCheck,
  Smartphone,
  Terminal,
  WifiOff,
  X,
} from 'lucide-react';
import { APP_VERSION } from '../chess/assetVersion';
import { requestDesktopPackageDownloadTicket } from '../chess/trialAccessClient';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  /** 'topbar' renders beside Full Screen; 'dock' stays available inside the bottom menu dock */
  variant?: 'topbar' | 'dock';
  /** Hide topbar download controls while the trial gate overlay is locked */
  unlocked?: boolean;
  /** Only authenticated developers may see and trigger the Windows/Linux ZIP package download */
  isDeveloper?: boolean;
  /** True when already running inside the downloaded Windows/Linux standalone desktop package */
  isStandaloneDesktop?: boolean;
}

export function PWAInstallButton({
  variant = 'topbar',
  unlocked = true,
  isDeveloper = false,
  isStandaloneDesktop = false,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [desktopModalOpen, setDesktopModalOpen] = useState(false);
  const [activeOsTab, setActiveOsTab] = useState<'windows' | 'linux'>(() => {
    if (typeof navigator !== 'undefined' && /Linux/i.test(navigator.userAgent) && !/Android/i.test(navigator.userAgent)) {
      return 'linux';
    }
    return 'windows';
  });
  const [devSecretCode, setDevSecretCode] = useState('');
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [downloadStatusMsg, setDownloadStatusMsg] = useState<string | null>(null);
  const [downloadErrorMsg, setDownloadErrorMsg] = useState<string | null>(null);

  if (!unlocked) {
    return null;
  }

  const showPwaButton =
    !isInstalled &&
    !isStandaloneDesktop &&
    (variant === 'dock' || isInstallable || isIOS || isAndroid);

  if (!isDeveloper && !showPwaButton) {
    return null;
  }

  const handlePwaClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setGuideOpen(true);
  };

  const handleStartDesktopZipDownload = async () => {
    if (downloadingZip || !isDeveloper) return;
    const trimmedCode = devSecretCode.trim();
    if (!trimmedCode) {
      setDownloadErrorMsg('Enter your developer secret code to authorize the ZIP download.');
      return;
    }
    setDownloadingZip(true);
    setDownloadErrorMsg(null);
    setDownloadStatusMsg('Verifying secret code and preparing fresh package...');
    try {
      const res = await requestDesktopPackageDownloadTicket(trimmedCode);
      if (!res.ok || !res.downloadUrl) {
        setDownloadStatusMsg(null);
        if (res.alreadyStandalone) {
          setDownloadStatusMsg(
            'You are already running the standalone Windows / Linux Desktop Edition.',
          );
        } else {
          setDownloadErrorMsg(res.error || 'Could not start desktop package download.');
        }
        return;
      }

      setDevSecretCode('');
      const anchor = document.createElement('a');
      anchor.href = res.downloadUrl;
      anchor.download =
        res.fileName || `ChessAngel-3D-v${APP_VERSION}-Windows-Linux.zip`;
      anchor.rel = 'noopener';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      window.setTimeout(() => {
        anchor.remove();
      }, 1500);

      setDownloadStatusMsg(
        `Downloading ${res.fileName || `ChessAngel-3D-v${APP_VERSION}-Windows-Linux.zip`} — wait for the full transfer to finish before extracting.`,
      );
    } catch {
      setDownloadStatusMsg(null);
      setDownloadErrorMsg('Network error while preparing desktop package download.');
    } finally {
      setDownloadingZip(false);
    }
  };

  const buttonClass =
    variant === 'topbar'
      ? 'pointer-events-auto inline-flex items-center gap-1 h-[22px] px-1.5 rounded bg-[#1a150b]/90 hover:bg-[#2a200f] border border-[#d6ae63]/65 hover:border-[#f3cf83] text-[9.5px] leading-none font-medium text-[#f5dfaa] hover:text-[#fff6dc] transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#e3be78]'
      : 'inline-flex items-center gap-1 h-[22px] px-1.5 text-[9.5px] leading-none font-medium rounded border bg-[#1b150b] hover:bg-[#281f0f] border-[#d6ae63]/55 text-[#f3d38b] hover:text-[#fff2cc] transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-[#e3be78]';

  return (
    <>
      {isDeveloper && (
        <button
          type="button"
          onClick={() => {
            setDevSecretCode('');
            setDownloadErrorMsg(null);
            setDownloadStatusMsg(null);
            setDesktopModalOpen(true);
          }}
          title={`Developer Only — Download standalone ChessAngel 3D v${APP_VERSION} package for Windows & Linux (.zip)`}
          aria-label="Download ChessAngel 3D for Windows and Linux (Developer Only)"
          className={buttonClass}
        >
          <HardDriveDownload className="w-3 h-3 text-[#d6ae63] shrink-0" />
          <span>{variant === 'topbar' ? 'Win / Linux ZIP' : 'Download Win / Linux'}</span>
        </button>
      )}

      {showPwaButton && (
        <button
          type="button"
          onClick={handlePwaClick}
          title={
            isInstallable
              ? 'Install ChessAngel 3D as a standalone browser PWA'
              : isIOS
                ? 'Install ChessAngel 3D on iPhone or iPad'
                : 'Install ChessAngel 3D as a standalone app'
          }
          aria-label="Install ChessAngel 3D app"
          className={buttonClass}
        >
          <Download className="w-3 h-3 text-[#d6ae63] shrink-0" />
          <span>Install App</span>
        </button>
      )}

      {isDeveloper && desktopModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-4 pointer-events-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="desktop-package-modal-title"
          onClick={() => setDesktopModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-[#0e1118] border border-[#d6ae63]/60 p-5 shadow-2xl text-[#f3f1ec]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-lg bg-[#1c160c] border border-[#d6ae63]/50 inline-flex items-center justify-center shrink-0">
                  <Laptop className="w-4 h-4 text-[#f3cf83]" />
                </span>
                <div>
                  <h3
                    id="desktop-package-modal-title"
                    className="font-display text-base font-medium text-[#fbf3df]"
                  >
                    ChessAngel 3D v{APP_VERSION} — Windows &amp; Linux
                  </h3>
                  <div className="inline-flex items-center gap-1.5 text-[11px] text-[#cbbd9f]">
                    <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span>Developer-only standalone offline package (.zip)</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDesktopModalOpen(false)}
                aria-label="Close Windows and Linux download dialog"
                className="p-1 rounded text-[#9aa3b2] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="mt-3 text-xs text-[#d6dce6] leading-relaxed">
              Includes the full 3D WebGL chessboard, 800–2400 Elo engine, 3D thinking trees,
              tactical puzzles, all Chess Angel HD portrait videos, voices, music, and ready-to-run
              launchers for <strong className="text-[#f3cf83]">Windows 10/11</strong> and{' '}
              <strong className="text-[#f3cf83]">Linux</strong>.
            </p>

            <form
              className="mt-4 space-y-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                void handleStartDesktopZipDownload();
              }}
            >
              <label className="block">
                <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#e7cfa0] mb-1">
                  <KeyRound className="w-3.5 h-3.5 text-[#d6ae63] shrink-0" />
                  Developer Secret Code
                </span>
                <input
                  type="password"
                  value={devSecretCode}
                  onChange={(e) => setDevSecretCode(e.target.value)}
                  placeholder="Enter developer secret code..."
                  autoComplete="off"
                  spellCheck={false}
                  disabled={downloadingZip}
                  className="w-full rounded-lg bg-[#141925] border border-[#d6ae63]/40 focus:border-[#f3cf83] focus:outline-none px-3 py-2 text-xs text-[#f8f5ee] placeholder-[#7f8a9c]"
                />
              </label>

              <button
                type="submit"
                disabled={downloadingZip || devSecretCode.trim().length === 0}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#d6ae63] hover:bg-[#e5bf74] disabled:opacity-55 px-4 py-2.5 text-xs font-semibold text-[#111419] shadow-lg transition-colors cursor-pointer"
              >
                <HardDriveDownload className="w-4 h-4 shrink-0" />
                <span>
                  {downloadingZip
                    ? 'Preparing & Building Package...'
                    : `Download ChessAngel-3D-v${APP_VERSION}-Windows-Linux.zip`}
                </span>
              </button>
            </form>

            {downloadStatusMsg && (
              <div className="mt-3 flex items-start gap-2 rounded-md bg-emerald-950/60 border border-emerald-500/40 px-3 py-2 text-[11px] text-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                <span>{downloadStatusMsg}</span>
              </div>
            )}

            {downloadErrorMsg && (
              <div className="mt-3 rounded-md bg-rose-950/60 border border-rose-500/40 px-3 py-2 text-[11px] text-rose-200">
                {downloadErrorMsg}
              </div>
            )}

            <div className="mt-4">
              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#151a24] p-1 border border-white/10">
                <button
                  type="button"
                  onClick={() => setActiveOsTab('windows')}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    activeOsTab === 'windows'
                      ? 'bg-[#261e10] text-[#f5dfaa] border border-[#d6ae63]/50'
                      : 'text-[#9aa3b2] hover:text-white'
                  }`}
                >
                  <Laptop className="w-3.5 h-3.5" />
                  <span>Windows 10 / 11</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveOsTab('linux')}
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    activeOsTab === 'linux'
                      ? 'bg-[#261e10] text-[#f5dfaa] border border-[#d6ae63]/50'
                      : 'text-[#9aa3b2] hover:text-white'
                  }`}
                >
                  <Terminal className="w-3.5 h-3.5" />
                  <span>Linux Desktop</span>
                </button>
              </div>

              {activeOsTab === 'windows' ? (
                <ol className="mt-3 space-y-1.5 text-xs text-[#d6dce6] leading-relaxed list-decimal list-inside bg-[#131722] rounded-lg border border-white/8 p-3">
                  <li>
                    Right-click the downloaded <code className="text-[#f3cf83]">.zip</code> and
                    click <strong className="text-[#f3cf83]">Extract All...</strong>
                  </li>
                  <li>
                    Open <code className="text-[#f3cf83]">ChessAngel-3D-v{APP_VERSION}</code> and
                    double-click{' '}
                    <code className="text-[#f3cf83]">Start-ChessAngel-Windows.bat</code> (no extra
                    software required).
                  </li>
                  <li>
                    Optional: run{' '}
                    <code className="text-[#f3cf83]">Create-Windows-Desktop-Shortcut.bat</code> to
                    add a Desktop icon.
                  </li>
                </ol>
              ) : (
                <ol className="mt-3 space-y-1.5 text-xs text-[#d6dce6] leading-relaxed list-decimal list-inside bg-[#131722] rounded-lg border border-white/8 p-3">
                  <li>
                    Extract:{' '}
                    <code className="text-[#f3cf83]">
                      unzip ChessAngel-3D-v{APP_VERSION}-Windows-Linux.zip
                    </code>
                  </li>
                  <li>
                    Run{' '}
                    <code className="text-[#f3cf83]">
                      ./ChessAngel-3D-v{APP_VERSION}/start-chessangel-linux.sh
                    </code>
                  </li>
                  <li>
                    Optional: run{' '}
                    <code className="text-[#f3cf83]">./install-linux-desktop-entry.sh</code> to add
                    ChessAngel 3D to your Linux Applications menu.
                  </li>
                </ol>
              )}
            </div>

            <button
              type="button"
              onClick={() => setDesktopModalOpen(false)}
              className="mt-4 w-full rounded-md bg-[#1d170c] hover:bg-[#2a2110] border border-[#d6ae63]/55 py-2 text-xs font-semibold text-[#f5dfaa] transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 pointer-events-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-xl bg-[#0e1118] border border-[#d6ae63]/55 p-5 shadow-2xl text-[#f3f1ec]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-lg bg-[#1c160c] border border-[#d6ae63]/50 inline-flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4 text-[#f3cf83]" />
                </span>
                <div>
                  <h3
                    id="pwa-install-guide-title"
                    className="font-display text-base font-medium text-[#fbf3df]"
                  >
                    Install ChessAngel 3D
                  </h3>
                  <div className="inline-flex items-center gap-1 text-[11px] text-[#cbbd9f]">
                    <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span>Standalone Browser App (PWA)</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Close install instructions"
                className="p-1 rounded text-[#9aa3b2] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-2 text-xs text-[#d6dce6] leading-relaxed list-decimal list-inside">
                <li>
                  Tap the <strong className="text-[#f3cf83]">Share</strong> button in Safari&rsquo;s
                  toolbar.
                </li>
                <li>
                  Scroll down and tap{' '}
                  <strong className="text-[#f3cf83]">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-[#f3cf83]">Add</strong> to launch ChessAngel 3D
                  full-screen from your home screen.
                </li>
              </ol>
            ) : isAndroid ? (
              <ol className="mt-4 space-y-2 text-xs text-[#d6dce6] leading-relaxed list-decimal list-inside">
                <li>
                  Open this link directly in{' '}
                  <strong className="text-[#f3cf83]">Chrome</strong> or{' '}
                  <strong className="text-[#f3cf83]">Samsung Internet</strong>.
                </li>
                <li>
                  Tap the browser menu (<strong className="text-[#f3cf83]">⋮</strong>) in the top
                  corner.
                </li>
                <li>
                  Tap <strong className="text-[#f3cf83]">Install app</strong> or{' '}
                  <strong className="text-[#f3cf83]">Add to Home screen</strong>.
                </li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2 text-xs text-[#d6dce6] leading-relaxed list-decimal list-inside">
                <li>
                  Open the app in its own <strong className="text-[#f3cf83]">Chrome</strong>,{' '}
                  <strong className="text-[#f3cf83]">Edge</strong>, or{' '}
                  <strong className="text-[#f3cf83]">Brave</strong> tab.
                </li>
                <li>
                  Click the address-bar <strong className="text-[#f3cf83]">Install</strong> icon to
                  launch ChessAngel 3D as a standalone app.
                </li>
              </ol>
            )}

            {isDeveloper && !isIOS && !isAndroid && (
              <button
                type="button"
                onClick={() => {
                  setGuideOpen(false);
                  setDevSecretCode('');
                  setDownloadErrorMsg(null);
                  setDownloadStatusMsg(null);
                  setDesktopModalOpen(true);
                }}
                className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#d6ae63] hover:bg-[#e5bf74] py-2 text-xs font-semibold text-[#111419] transition-colors cursor-pointer"
              >
                <HardDriveDownload className="w-3.5 h-3.5 shrink-0" />
                <span>Developer: Windows &amp; Linux .ZIP</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="mt-2.5 w-full rounded-md bg-[#1d170c] hover:bg-[#2a2110] border border-[#d6ae63]/55 py-2 text-xs font-semibold text-[#f5dfaa] transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-1.5 sm:top-2 left-2 z-50 inline-flex items-center gap-1 h-[22px] rounded bg-[#19130a]/95 border border-[#d6ae63]/65 px-1.5 text-[9.5px] leading-none font-medium text-[#f5dfaa] shadow-xl pointer-events-none"
    >
      <WifiOff className="w-3 h-3 text-[#f3cf83] shrink-0" />
      <span>Offline Mode — Playing with cached engine &amp; media</span>
    </div>
  );
}
