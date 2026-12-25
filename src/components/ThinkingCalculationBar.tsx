import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import type { SearchTreeEdge } from '../shared/types';
import { orderSearchTreeEdgesForDisplay } from '../three/ChessScene3D';

export type SlowReviewSpeedId = 'slow' | 'very-slow' | 'ultra-slow';

interface SlowSpeedSpec {
  id: SlowReviewSpeedId;
  shortLabel: string;
  title: string;
  durationMs: number;
}

const SLOW_SPEED_SPECS: ReadonlyArray<SlowSpeedSpec> = [
  {
    id: 'slow',
    shortLabel: '5s',
    title: 'Slow-motion replay over 5s (click for 10s)',
    durationMs: 5000,
  },
  {
    id: 'very-slow',
    shortLabel: '10s',
    title: 'Very slow replay over 10s (click for 18s)',
    durationMs: 10000,
  },
  {
    id: 'ultra-slow',
    shortLabel: '18s',
    title: 'Ultra-slow replay over 18s (click to cycle)',
    durationMs: 18000,
  },
];

export interface ThinkingCalculationBarProps {
  visible: boolean;
  edges: SearchTreeEdge[];
  totalMs: number;
  plyTimesMs?: [number, number, number, number];
  nodes: number;
  depth: number;
  isCalculating: boolean;
  calculationLabel: string;
  visibleEdgeCount: number | null;
  onScrubVisibleEdges: (visibleCount: number | null) => void;
}

function formatCompactMsValue(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0ms';
  if (ms < 10) return `${ms.toFixed(1)}ms`;
  return `${Math.round(ms)}ms`;
}

function formatBareMsNumber(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0';
  if (ms < 10) return ms.toFixed(1);
  return String(Math.round(ms));
}

export function ThinkingCalculationBar({
  visible,
  edges,
  totalMs,
  plyTimesMs,
  nodes,
  depth,
  isCalculating,
  calculationLabel,
  visibleEdgeCount,
  onScrubVisibleEdges,
}: ThinkingCalculationBarProps) {
  const orderedEdges = useMemo(() => orderSearchTreeEdgesForDisplay(edges), [edges]);
  const totalEdges = orderedEdges.length;

  const [isPlayingSlow, setIsPlayingSlow] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(0);
  const activeSpeed = SLOW_SPEED_SPECS[speedIdx] ?? SLOW_SPEED_SPECS[0];

  const rafIdRef = useRef<number | null>(null);
  const lastFrameAtRef = useRef<number>(0);
  const floatEdgeCursorRef = useRef<number>(0);
  const lastEmittedCountRef = useRef<number>(-1);
  const onScrubRef = useRef(onScrubVisibleEdges);
  onScrubRef.current = onScrubVisibleEdges;

  const stopSlowPlayback = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    setIsPlayingSlow(false);
  }, []);

  const prevEdgesRef = useRef<SearchTreeEdge[]>(edges);
  useEffect(() => {
    if (prevEdgesRef.current !== edges) {
      prevEdgesRef.current = edges;
      stopSlowPlayback();
    }
  }, [edges, stopSlowPlayback]);

  const holdTimeoutRef = useRef<number | null>(null);
  const holdIntervalRef = useRef<number | null>(null);
  const didHoldStepRef = useRef<boolean>(false);
  const liveStepStateRef = useRef<{ effectiveCount: number; totalEdges: number }>({
    effectiveCount: 0,
    totalEdges: 0,
  });

  const clearStepHoldTimers = useCallback(() => {
    if (holdTimeoutRef.current !== null) {
      window.clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (holdIntervalRef.current !== null) {
      window.clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearStepHoldTimers();
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [clearStepHoldTimers]);

  useEffect(() => {
    if (!isPlayingSlow || totalEdges <= 0) return;

    const tick = (now: number) => {
      const dtMs = lastFrameAtRef.current > 0 ? Math.min(100, now - lastFrameAtRef.current) : 16;
      lastFrameAtRef.current = now;

      const edgesPerMs = totalEdges / Math.max(1000, activeSpeed.durationMs);
      const nextFloat = floatEdgeCursorRef.current + dtMs * edgesPerMs;

      if (nextFloat >= totalEdges) {
        floatEdgeCursorRef.current = totalEdges;
        lastEmittedCountRef.current = totalEdges;
        onScrubRef.current(totalEdges);
        rafIdRef.current = null;
        setIsPlayingSlow(false);
        return;
      }

      floatEdgeCursorRef.current = nextFloat;
      const nextCount = Math.max(1, Math.min(totalEdges, Math.round(nextFloat)));
      if (nextCount !== lastEmittedCountRef.current) {
        lastEmittedCountRef.current = nextCount;
        onScrubRef.current(nextCount);
      }

      rafIdRef.current = window.requestAnimationFrame(tick);
    };

    lastFrameAtRef.current = performance.now();
    rafIdRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [isPlayingSlow, totalEdges, activeSpeed.durationMs]);

  const derivedPlyBreakdown = useMemo(() => {
    const counts: [number, number, number, number] = [0, 0, 0, 0];
    for (let i = 0; i < orderedEdges.length; i++) {
      const b = Math.min(3, Math.max(0, orderedEdges[i].ply));
      counts[b]++;
    }
    const safeTotalMs = Math.max(0.1, totalMs);
    if (plyTimesMs && plyTimesMs.some((v) => v > 0)) {
      const sum = plyTimesMs[0] + plyTimesMs[1] + plyTimesMs[2] + plyTimesMs[3];
      const scale = sum > 0 ? safeTotalMs / sum : 1;
      return {
        counts,
        times: [
          counts[0] > 0 ? Math.max(0.1, plyTimesMs[0] * scale) : 0,
          counts[1] > 0 ? Math.max(0.1, plyTimesMs[1] * scale) : 0,
          counts[2] > 0 ? Math.max(0.1, plyTimesMs[2] * scale) : 0,
          counts[3] > 0 ? Math.max(0.1, plyTimesMs[3] * scale) : 0,
        ] as [number, number, number, number],
      };
    }

    const weights = [counts[0] * 1, counts[1] * 2.2, counts[2] * 4.5, counts[3] * 8.0];
    const wSum = weights[0] + weights[1] + weights[2] + weights[3];
    if (wSum <= 0) {
      return { counts, times: [safeTotalMs, 0, 0, 0] as [number, number, number, number] };
    }
    return {
      counts,
      times: [
        (safeTotalMs * weights[0]) / wSum,
        (safeTotalMs * weights[1]) / wSum,
        (safeTotalMs * weights[2]) / wSum,
        (safeTotalMs * weights[3]) / wSum,
      ] as [number, number, number, number],
    };
  }, [orderedEdges, plyTimesMs, totalMs]);

  if (!visible || (totalEdges === 0 && !isCalculating)) {
    return null;
  }

  const effectiveCount =
    visibleEdgeCount === null
      ? totalEdges
      : Math.max(0, Math.min(totalEdges, Math.round(visibleEdgeCount)));
  liveStepStateRef.current = { effectiveCount, totalEdges };
  const isScrubbedPartial = visibleEdgeCount !== null && effectiveCount < totalEdges;
  const currentEdge =
    effectiveCount > 0 && effectiveCount <= totalEdges
      ? orderedEdges[effectiveCount - 1]
      : null;

  let currentScrubMs = totalMs;
  if (totalEdges > 0 && effectiveCount < totalEdges) {
    if (effectiveCount <= 0) {
      currentScrubMs = 0;
    } else {
      const [c0, c1, c2, c3] = derivedPlyBreakdown.counts;
      const [t0, t1, t2, t3] = derivedPlyBreakdown.times;
      let rem = effectiveCount;
      let accMs = 0;
      const buckets: Array<[number, number]> = [
        [c0, t0],
        [c1, t1],
        [c2, t2],
        [c3, t3],
      ];
      for (const [bCount, bTime] of buckets) {
        if (rem <= 0) break;
        if (bCount <= 0) continue;
        const take = Math.min(rem, bCount);
        accMs += bTime * (take / bCount);
        rem -= take;
      }
      currentScrubMs = Math.min(totalMs, accMs);
    }
  }

  const activeColorTier = !isScrubbedPartial
    ? 'chosen'
    : currentEdge?.chosen
      ? 'chosen'
      : currentEdge?.ply === 0
        ? 'p0'
        : currentEdge?.ply === 1
          ? 'p1'
          : currentEdge?.ply === 2
            ? 'p2'
            : 'p3';

  const activeTextColorClass =
    activeColorTier === 'p0'
      ? 'text-[#ffcf5c]'
      : activeColorTier === 'p1'
        ? 'text-[#4cc9ff]'
        : activeColorTier === 'p2'
          ? 'text-[#b79cff]'
          : activeColorTier === 'p3'
            ? 'text-[#ff7a90]'
            : 'text-[#fff5a8]';

  const sliderAccentClass =
    activeColorTier === 'p0'
      ? 'accent-[#ffcf5c]'
      : activeColorTier === 'p1'
        ? 'accent-[#4cc9ff]'
        : activeColorTier === 'p2'
          ? 'accent-[#b79cff]'
          : activeColorTier === 'p3'
            ? 'accent-[#ff7a90]'
            : 'accent-[#fff5a8]';

  const cumP0End = derivedPlyBreakdown.counts[0];
  const cumP1End = cumP0End + derivedPlyBreakdown.counts[1];
  const cumP2End = cumP1End + derivedPlyBreakdown.counts[2];

  const reachedPly0 = effectiveCount > 0;
  const reachedPly1 = effectiveCount > cumP0End && derivedPlyBreakdown.counts[1] > 0;
  const reachedPly2 = effectiveCount > cumP1End && derivedPlyBreakdown.counts[2] > 0;
  const reachedPly3 = effectiveCount > cumP2End && derivedPlyBreakdown.counts[3] > 0;

  const handleToggleSlowPlay = () => {
    if (totalEdges <= 0) return;
    if (isPlayingSlow) {
      stopSlowPlayback();
      return;
    }
    const startFrom =
      visibleEdgeCount === null || effectiveCount >= totalEdges || effectiveCount <= 0
        ? 1
        : effectiveCount;
    floatEdgeCursorRef.current = startFrom;
    lastEmittedCountRef.current = startFrom;
    onScrubVisibleEdges(startFrom);
    setIsPlayingSlow(true);
  };

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    stopSlowPlayback();
    const raw = Number(e.target.value);
    if (!Number.isFinite(raw)) return;
    const clamped = Math.max(0, Math.min(totalEdges, Math.round(raw)));
    floatEdgeCursorRef.current = clamped;
    lastEmittedCountRef.current = clamped;
    onScrubVisibleEdges(clamped);
  };

  const handleResetFullTree = () => {
    stopSlowPlayback();
    floatEdgeCursorRef.current = totalEdges;
    lastEmittedCountRef.current = -1;
    onScrubVisibleEdges(null);
  };

  const handleCycleSpeed = () => {
    setSpeedIdx((prev) => (prev + 1) % SLOW_SPEED_SPECS.length);
  };

  const applyStepDelta = (delta: -1 | 1) => {
    stopSlowPlayback();
    const { effectiveCount: cur, totalEdges: max } = liveStepStateRef.current;
    if (max <= 0) return;
    const next = Math.max(0, Math.min(max, cur + delta));
    if (next === cur) {
      clearStepHoldTimers();
      return;
    }
    liveStepStateRef.current.effectiveCount = next;
    floatEdgeCursorRef.current = next;
    lastEmittedCountRef.current = next;
    onScrubRef.current(next);
  };

  const handleStepPointerDown = (delta: -1 | 1) => {
    clearStepHoldTimers();
    didHoldStepRef.current = false;
    holdTimeoutRef.current = window.setTimeout(() => {
      holdTimeoutRef.current = null;
      didHoldStepRef.current = true;
      applyStepDelta(delta);
      holdIntervalRef.current = window.setInterval(() => {
        applyStepDelta(delta);
      }, 75);
    }, 340);
  };

  const handleStepClick = (delta: -1 | 1) => {
    clearStepHoldTimers();
    if (didHoldStepRef.current) {
      didHoldStepRef.current = false;
      return;
    }
    applyStepDelta(delta);
  };

  return (
    <div
      role="region"
      aria-label="ChessAngel thinking time and slow-motion review"
      className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+14px)] sm:bottom-1.5 left-[calc(50%+28px)] sm:left-[calc(50%+36px)] right-1.5 sm:right-2.5 z-[34] pointer-events-none flex justify-end"
    >
      <div
        title={`${calculationLabel} · Total ${formatCompactMsValue(totalMs)}${depth > 0 ? ` · Depth ${depth} · ${nodes.toLocaleString()} nodes` : ''}`}
        className="pointer-events-auto w-full rounded-md bg-[#0b0e15]/90 border border-white/12 px-2 py-1 shadow-lg"
      >
        {/* Row 1: Ultra-compact total ms + scrubbed branch + per-ply ms in exact thinking-line colors */}
        <div className="flex items-center justify-between gap-1.5 font-mono-tabular text-[9px] leading-none whitespace-nowrap overflow-hidden">
          <div className="inline-flex items-center gap-1.5 min-w-0">
            <span className={`font-semibold ${activeTextColorClass}`}>
              {isScrubbedPartial || isPlayingSlow
                ? `${formatBareMsNumber(currentScrubMs)}/${formatCompactMsValue(totalMs)}`
                : formatCompactMsValue(totalMs)}
            </span>
            {currentEdge && (isScrubbedPartial || isPlayingSlow) && (
              <span className={`truncate ${activeTextColorClass}`}>
                {currentEdge.from}→{currentEdge.to}
              </span>
            )}
          </div>

          <div className="inline-flex items-center gap-1 shrink-0">
            {derivedPlyBreakdown.counts[0] > 0 && (
              <span
                title={`Ply 1 (Gold): ${formatCompactMsValue(derivedPlyBreakdown.times[0])} · ${derivedPlyBreakdown.counts[0]} branches`}
                className={reachedPly0 ? 'text-[#ffcf5c]' : 'text-[#ffcf5c]/35'}
              >
                {formatBareMsNumber(derivedPlyBreakdown.times[0])}
              </span>
            )}
            {derivedPlyBreakdown.counts[1] > 0 && (
              <>
                <span aria-hidden="true" className="text-white/20">
                  ·
                </span>
                <span
                  title={`Ply 2 (Cyan): ${formatCompactMsValue(derivedPlyBreakdown.times[1])} · ${derivedPlyBreakdown.counts[1]} branches`}
                  className={reachedPly1 ? 'text-[#4cc9ff]' : 'text-[#4cc9ff]/35'}
                >
                  {formatBareMsNumber(derivedPlyBreakdown.times[1])}
                </span>
              </>
            )}
            {derivedPlyBreakdown.counts[2] > 0 && (
              <>
                <span aria-hidden="true" className="text-white/20">
                  ·
                </span>
                <span
                  title={`Ply 3 (Violet): ${formatCompactMsValue(derivedPlyBreakdown.times[2])} · ${derivedPlyBreakdown.counts[2]} branches`}
                  className={reachedPly2 ? 'text-[#b79cff]' : 'text-[#b79cff]/35'}
                >
                  {formatBareMsNumber(derivedPlyBreakdown.times[2])}
                </span>
              </>
            )}
            {derivedPlyBreakdown.counts[3] > 0 && (
              <>
                <span aria-hidden="true" className="text-white/20">
                  ·
                </span>
                <span
                  title={`Ply 4+ (Coral): ${formatCompactMsValue(derivedPlyBreakdown.times[3])} · ${derivedPlyBreakdown.counts[3]} branches`}
                  className={reachedPly3 ? 'text-[#ff7a90]' : 'text-[#ff7a90]/35'}
                >
                  {formatBareMsNumber(derivedPlyBreakdown.times[3])}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Row 2: All 1.5x Control Buttons on the Left + Full-Span Scrubber Slider on the Right */}
        {totalEdges > 0 && (
          <div className="mt-1 flex items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={handleToggleSlowPlay}
              aria-pressed={isPlayingSlow}
              aria-label={
                isPlayingSlow
                  ? 'Pause slow calculation review'
                  : 'Play calculation in slow motion'
              }
              title={
                isPlayingSlow
                  ? 'Pause slow-motion replay'
                  : 'Replay ChessAngel calculation in slow motion'
              }
              className={`inline-flex items-center justify-center w-6 h-6 rounded border transition-colors cursor-pointer shrink-0 ${
                isPlayingSlow
                  ? 'bg-[#2a2110] border-[#ffcf5c]/80 text-[#fff5a8]'
                  : 'bg-[#151a24] hover:bg-[#1e2636] border-[#ffcf5c]/40 text-[#ffcf5c]'
              }`}
            >
              {isPlayingSlow ? (
                <Pause className="w-[15px] h-[15px]" />
              ) : (
                <Play className="w-[15px] h-[15px]" />
              )}
            </button>

            <button
              type="button"
              onClick={handleCycleSpeed}
              title={activeSpeed.title}
              className="px-1.5 h-6 inline-flex items-center rounded bg-[#141923] hover:bg-[#1d2433] border border-white/12 font-mono-tabular text-[12.5px] font-medium text-[#4cc9ff] transition-colors cursor-pointer shrink-0 leading-none"
            >
              {activeSpeed.shortLabel}
            </button>

            <button
              type="button"
              onPointerDown={() => handleStepPointerDown(-1)}
              onPointerUp={clearStepHoldTimers}
              onPointerLeave={clearStepHoldTimers}
              onPointerCancel={clearStepHoldTimers}
              onClick={() => handleStepClick(-1)}
              disabled={effectiveCount <= 0}
              aria-label="Step backward one calculated line"
              title="Step backward 1 calculated branch (hold to step continuously)"
              className="inline-flex items-center justify-center w-6 h-6 rounded bg-[#141923] hover:bg-[#1e2636] border border-white/14 text-[#cbd5e1] hover:text-[#fff5a8] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
            >
              <ChevronLeft className="w-[15px] h-[15px]" />
            </button>

            <button
              type="button"
              onPointerDown={() => handleStepPointerDown(1)}
              onPointerUp={clearStepHoldTimers}
              onPointerLeave={clearStepHoldTimers}
              onPointerCancel={clearStepHoldTimers}
              onClick={() => handleStepClick(1)}
              disabled={effectiveCount >= totalEdges}
              aria-label="Step forward one calculated line"
              title="Step forward 1 calculated branch (hold to step continuously)"
              className="inline-flex items-center justify-center w-6 h-6 rounded bg-[#141923] hover:bg-[#1e2636] border border-white/14 text-[#cbd5e1] hover:text-[#fff5a8] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
            >
              <ChevronRight className="w-[15px] h-[15px]" />
            </button>

            {visibleEdgeCount !== null && (
              <button
                type="button"
                onClick={handleResetFullTree}
                aria-label="Show all calculated lines"
                title="Show 100% of calculated thinking lines"
                className="inline-flex items-center justify-center w-6 h-6 rounded bg-white/8 hover:bg-white/16 border border-white/14 text-[#fff5a8] transition-colors cursor-pointer shrink-0"
              >
                <RotateCcw className="w-[15px] h-[15px]" />
              </button>
            )}

            <input
              type="range"
              min={0}
              max={totalEdges}
              step={1}
              value={effectiveCount}
              onChange={handleSliderChange}
              aria-label="Scrub ChessAngel thinking calculation in slow motion"
              title={
                currentEdge && (isScrubbedPartial || isPlayingSlow)
                  ? `${currentEdge.from}→${currentEdge.to} (${effectiveCount}/${totalEdges})`
                  : `Scrub ${totalEdges} calculated branches`
              }
              className={`flex-1 min-w-[44px] w-full h-2 rounded-full appearance-none cursor-pointer bg-gradient-to-r from-[#ffcf5c] via-[#4cc9ff] to-[#ff7a90] ${sliderAccentClass}`}
            />

            <span className="hidden sm:inline font-mono-tabular text-[9.5px] text-[#cbd5e1]/85 whitespace-nowrap shrink-0 leading-none">
              {effectiveCount}/{totalEdges}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
