import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { APP_VERSION, withAssetBuildVersion } from '../chess/assetVersion';
import {
  type AdminTrialCodeItem,
  createAdminTrialCode,
  fetchAdminTrialCodes,
  mutateAdminTrialCode,
  redeemTrialCode,
  toggleAdminTrialGate,
  type TrialStatusSnapshot,
} from '../chess/trialAccessClient';

interface TrialAccessGateOverlayProps {
  onActivated: (nextStatus: Omit<TrialStatusSnapshot, 'loading'>) => void;
  onTitleTribute: () => void;
}

export function TrialAccessGateOverlay({
  onActivated,
  onTitleTribute,
}: TrialAccessGateOverlayProps) {
  const [codeInput, setCodeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [emblemBroken, setEmblemBroken] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!window.matchMedia || !window.matchMedia('(pointer: fine)').matches) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = codeInput.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const result = await redeemTrialCode(trimmed);
      if (!result.ok || !result.status) {
        setErrorMsg(result.error || 'Invalid or expired trial code.');
      } else {
        onActivated(result.status);
      }
    } catch {
      setErrorMsg('Network error while verifying trial code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBrandClick = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    onTitleTribute();
  };

  return (
    <div className="fixed inset-0 z-[58] lg:z-[48] bg-[#070a10]/94 overflow-y-auto flex items-start sm:items-center justify-center lg:justify-start lg:pl-[9vw] px-4 pt-6 pb-8 sm:p-4 select-none">
      <div className="relative z-10 w-full max-w-[410px] my-auto rounded-xl bg-[#0e121b] border border-[#d6ae63]/45 shadow-2xl overflow-hidden">
        {/* Header with interactive ChessAngel 3D emblem/title */}
        <div className="px-5 pt-4 pb-3.5 border-b border-white/10 bg-[#0a0d14] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBrandClick}
            title={`ChessAngel 3D v${APP_VERSION}`}
            className="inline-flex items-center gap-2.5 text-left cursor-pointer rounded-md focus-visible:outline-2 focus-visible:outline-[#e3be78]"
          >
            {!emblemBroken ? (
              <img
                src={withAssetBuildVersion('/assets/aistudio/chess3D-angel_414f5812.png')}
                alt="ChessAngel 3D"
                draggable={false}
                onError={() => setEmblemBroken(true)}
                className="w-9 h-9 rounded-md object-cover border border-[#d6ae63]/50 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-md bg-[#1b2232] border border-[#d6ae63]/50 flex items-center justify-center text-[#e7c57c] font-bold text-sm">
                CA
              </div>
            )}
            <div>
              <div className="font-display text-base font-semibold tracking-tight text-[#f5efe2] hover:text-[#f3d38b] transition-colors">
                ChessAngel 3D
              </div>
              <div className="text-[11px] text-[#9aa3b5]">v{APP_VERSION} · Private Trial Edition</div>
            </div>
          </button>

          <div className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#181e2c] border border-[#d6ae63]/35 text-[10px] font-semibold uppercase tracking-wider text-[#e5c37a]">
            <Lock className="w-3 h-3" />
            <span>1-Device</span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 flex flex-col gap-3">
          <p className="text-xs leading-relaxed text-[#c6cddb]">
            Enter your personal trial code to unlock <span className="text-[#f3d38b] font-medium">ChessAngel 3D</span> on this device. Each trial code binds exclusively to a single browser and expires automatically at the end of its trial window.
          </p>

          {errorMsg && (
            <div
              role="alert"
              className="px-3 py-2 rounded-lg bg-[#2a1215] border border-[#e05858]/45 text-xs text-[#ffb8b8]"
            >
              {errorMsg}
            </div>
          )}

          <div>
            <label
              htmlFor="ca-trial-code-input"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#aeb7c8] mb-1.5"
            >
              Trial Access Code
            </label>
            <div
              className="relative select-text"
              onMouseDown={(e) => {
                if (e.target !== inputRef.current) {
                  inputRef.current?.focus();
                }
              }}
            >
              <KeyRound className="w-4 h-4 text-[#d6ae63] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                id="ca-trial-code-input"
                data-trial-code-input="true"
                type="text"
                inputMode="text"
                enterKeyHint="go"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="CA-XXXX-XXXX"
                value={codeInput}
                onKeyDown={(e) => {
                  e.stopPropagation();
                }}
                onChange={(e) => {
                  setCodeInput(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                className="w-full select-text pl-9 pr-3 py-2.5 rounded-lg bg-[#080b11] border border-white/16 focus:border-[#d6ae63] focus:outline-none font-mono text-base sm:text-sm tracking-wider text-[#f7f2e7] placeholder:text-[#596275]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || codeInput.trim().length < 4}
            className="mt-0.5 w-full py-2.5 px-4 rounded-lg bg-[#d6ae63] hover:bg-[#e3be75] disabled:opacity-45 disabled:cursor-not-allowed text-[#111318] font-semibold text-xs uppercase tracking-wider transition-colors cursor-pointer"
          >
            {submitting ? 'Verifying Device & Code…' : 'Activate 1-Device Trial'}
          </button>
        </form>
      </div>
    </div>
  );
}

interface DeveloperTrialManagerModalProps {
  onClose: () => void;
  onLockCurrentSession: () => void;
  onGateEnabledChange: (enabled: boolean) => void;
}

const DURATION_PRESETS: Array<{ label: string; hours: number }> = [
  { label: '2 hours', hours: 2 },
  { label: '24 hours (1 day)', hours: 24 },
  { label: '3 days', hours: 72 },
  { label: '7 days', hours: 168 },
  { label: '14 days', hours: 336 },
  { label: '30 days', hours: 720 },
];

function formatRemainingOrDate(expiresAt: number | null, durationHours: number, claimed: boolean): string {
  if (!claimed || expiresAt === null) {
    if (durationHours < 24) return `${durationHours}h on first use`;
    const days = Math.round((durationHours / 24) * 10) / 10;
    return `${days}d on first use`;
  }
  const diffMs = expiresAt - Date.now();
  if (diffMs <= 0) return 'Expired';
  const totalHours = Math.floor(diffMs / 3_600_000);
  const mins = Math.floor((diffMs % 3_600_000) / 60_000);
  if (totalHours >= 48) {
    return `${Math.ceil(totalHours / 24)} days left`;
  }
  if (totalHours >= 1) {
    return `${totalHours}h ${mins}m left`;
  }
  return `${Math.max(1, mins)}m left`;
}

export function DeveloperTrialManagerModal({
  onClose,
  onLockCurrentSession,
  onGateEnabledChange,
}: DeveloperTrialManagerModalProps) {
  const [codes, setCodes] = useState<AdminTrialCodeItem[]>([]);
  const [gateEnabled, setGateEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [friendLabel, setFriendLabel] = useState('');
  const [durationHours, setDurationHours] = useState<number>(72);
  const [creating, setCreating] = useState(false);
  const [freshPlaintextCode, setFreshPlaintextCode] = useState<{
    code: string;
    label: string;
    hours: number;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchAdminTrialCodes();
      setGateEnabled(res.gateEnabled);
      setCodes(res.codes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load trial codes.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    setErrorMsg(null);
    try {
      const created = await createAdminTrialCode(
        friendLabel.trim() || 'Friend Trial',
        durationHours,
      );
      setFreshPlaintextCode({
        code: created.plaintextCode,
        label: created.code.label,
        hours: created.code.durationHours,
      });
      setFriendLabel('');
      setCodes((prev) => [created.code, ...prev]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not generate trial code.');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyFresh = () => {
    if (!freshPlaintextCode) return;
    navigator.clipboard?.writeText(freshPlaintextCode.code).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleMutate = async (id: string, action: 'revoke' | 'reset-device' | 'delete') => {
    setErrorMsg(null);
    try {
      await mutateAdminTrialCode(id, action);
      await loadList();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleToggleGate = async () => {
    try {
      const next = await toggleAdminTrialGate(!gateEnabled);
      setGateEnabled(next);
      onGateEnabledChange(next);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to toggle trial gate.');
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-[620px] max-h-[88dvh] rounded-xl bg-[#0e121b] border border-[#d6ae63]/55 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/10 bg-[#0a0d14] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#d6ae63]" />
            <div>
              <h2 className="text-sm font-semibold text-[#f5efe2]">
                Developer Access · 1-Device Expiring Trial Codes
              </h2>
              <p className="text-[11px] text-[#9aa3b5]">
                Generate single-device expiring codes for friends &amp; manage active device locks
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-[#aeb7c8] hover:text-white hover:bg-white/10 cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto thin-scroll flex flex-col gap-4">
          {/* Gate Toggle + Lock My Device Test */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#090c12] border border-white/10">
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-medium text-[#d7dde9]">Require Trial Code for Visitors:</span>
              <button
                type="button"
                onClick={handleToggleGate}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold uppercase tracking-wider cursor-pointer transition-colors ${
                  gateEnabled
                    ? 'bg-[#1f3b2c] border border-[#49b379]/50 text-[#92f0bc]'
                    : 'bg-[#2a2020] border border-white/15 text-[#c9b4b4]'
                }`}
              >
                {gateEnabled ? 'Enabled (Protected)' : 'Paused (Open)'}
              </button>
            </div>

            <button
              type="button"
              onClick={onLockCurrentSession}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#1b2130] hover:bg-[#252d40] border border-white/15 text-[11px] font-medium text-[#d8deeb] cursor-pointer"
              title="Exit Developer Mode on this browser to test the Trial Lock screen"
            >
              <Lock className="w-3 h-3 text-[#d6ae63]" />
              <span>Exit Dev Session</span>
            </button>
          </div>

          {/* Create New 1-Device Trial Code Form */}
          <form
            onSubmit={handleCreate}
            className="p-3.5 rounded-lg bg-[#131926] border border-[#d6ae63]/30 flex flex-col gap-3"
          >
            <div className="text-xs font-semibold text-[#f1d28f] uppercase tracking-wider">
              New 1-Device Expiring Trial Code
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_175px_auto] gap-2.5 items-end">
              <div>
                <label className="block text-[11px] text-[#a7b0c2] mb-1">
                  Friend / Recipient Note
                </label>
                <input
                  type="text"
                  maxLength={48}
                  placeholder="e.g. Marc (Desktop)"
                  value={friendLabel}
                  onChange={(e) => setFriendLabel(e.target.value)}
                  className="w-full px-3 py-2 rounded-md bg-[#090c13] border border-white/15 focus:border-[#d6ae63] focus:outline-none text-xs text-[#f4efe4]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#a7b0c2] mb-1">
                  Trial Duration
                </label>
                <select
                  value={durationHours}
                  onChange={(e) => setDurationHours(Number(e.target.value))}
                  className="w-full px-2.5 py-2 rounded-md bg-[#090c13] border border-white/15 focus:border-[#d6ae63] focus:outline-none text-xs text-[#f4efe4]"
                >
                  {DURATION_PRESETS.map((p) => (
                    <option key={p.hours} value={p.hours}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-md bg-[#d6ae63] hover:bg-[#e3be75] text-[#111318] font-semibold text-xs cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{creating ? 'Creating…' : 'Generate'}</span>
              </button>
            </div>
          </form>

          {/* Newly Generated One-Time Plaintext Code Banner */}
          {freshPlaintextCode && (
            <div className="p-3.5 rounded-lg bg-[#16271e] border border-[#52c484]/55 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8ce8b3]">
                  Copy Trial Code for {freshPlaintextCode.label} (shown once)
                </div>
                <div className="mt-1 font-mono text-lg font-bold tracking-widest text-white select-all">
                  {freshPlaintextCode.code}
                </div>
                <div className="text-[11px] text-[#b7dec7]">
                  Locks permanently to the first device that activates it · Valid for{' '}
                  {freshPlaintextCode.hours >= 24
                    ? `${Math.round((freshPlaintextCode.hours / 24) * 10) / 10} day(s)`
                    : `${freshPlaintextCode.hours} hour(s)`}{' '}
                  from activation.
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyFresh}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#52c484] hover:bg-[#65d496] text-[#0b1710] font-semibold text-xs cursor-pointer shrink-0"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="px-3 py-2 rounded-lg bg-[#2a1215] border border-[#e05858]/45 text-xs text-[#ffb8b8]">
              {errorMsg}
            </div>
          )}

          {/* Active & Past Trial Codes Table */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#aeb7c8]">
                Issued Trial Codes ({codes.length})
              </span>
              <button
                type="button"
                onClick={() => void loadList()}
                className="inline-flex items-center gap-1 text-[11px] text-[#d6ae63] hover:text-[#f0cf88] cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Refresh</span>
              </button>
            </div>

            {loading ? (
              <div className="py-6 text-center text-xs text-[#8a94a8]">Loading trial codes…</div>
            ) : codes.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#8a94a8] rounded-lg bg-[#090c12] border border-white/8">
                No trial codes generated yet. Visitors cannot enter while protection is enabled.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {codes.map((item) => {
                  const statusLabel = item.revoked
                    ? 'Revoked'
                    : item.expired
                      ? 'Expired'
                      : item.claimed
                        ? 'Locked to 1 Device'
                        : 'Unclaimed';
                  const statusClass = item.revoked || item.expired
                    ? 'bg-[#2a1518] text-[#f29b9b] border-[#d45757]/40'
                    : item.claimed
                      ? 'bg-[#172a21] text-[#8ce8b3] border-[#49b379]/40'
                      : 'bg-[#262115] text-[#f0cf88] border-[#d6ae63]/40';

                  return (
                    <div
                      key={item.id}
                      className="p-3 rounded-lg bg-[#090c12] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-[#f3eee2] truncate">
                            {item.label}
                          </span>
                          <span className="font-mono text-[11px] text-[#9aa3b5]">
                            {item.codeMask}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${statusClass}`}
                          >
                            <Smartphone className="w-2.5 h-2.5" />
                            <span>{statusLabel}</span>
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-[#8d96a8]">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 text-[#d6ae63]" />
                            {formatRemainingOrDate(item.expiresAt, item.durationHours, item.claimed)}
                          </span>
                          {item.claimedAt && (
                            <span>
                              Activated {new Date(item.claimedAt).toLocaleDateString()}{' '}
                              {new Date(item.claimedAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.claimed && !item.revoked && !item.expired && (
                          <button
                            type="button"
                            onClick={() => void handleMutate(item.id, 'reset-device')}
                            className="px-2 py-1 rounded bg-[#182030] hover:bg-[#222d42] border border-white/12 text-[11px] text-[#cbd3e3] cursor-pointer"
                            title="Clear device lock so this code can be activated on a replacement device"
                          >
                            Reset Device
                          </button>
                        )}
                        {!item.revoked && !item.expired && (
                          <button
                            type="button"
                            onClick={() => void handleMutate(item.id, 'revoke')}
                            className="px-2 py-1 rounded bg-[#2b171a] hover:bg-[#3b1e22] border border-[#e05858]/35 text-[11px] text-[#f5a8a8] cursor-pointer"
                          >
                            Revoke
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleMutate(item.id, 'delete')}
                          className="p-1.5 rounded bg-white/5 hover:bg-white/12 text-[#9aa3b5] hover:text-white cursor-pointer"
                          title="Delete record"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
