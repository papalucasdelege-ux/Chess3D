import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen } from 'lucide-react';
import { withAssetBuildVersion } from '../chess/assetVersion';

interface JanRomManifestModalProps {
  open: boolean;
  onClose: () => void;
}

export function JanRomManifestModal({ open, onClose }: JanRomManifestModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="jan-rom-manifest-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4 sm:p-6"
    >
      <div className="w-full max-w-2xl max-h-[88dvh] flex flex-col rounded-xl border border-[#d6ae63]/45 bg-[#090c13] text-[#f5f1e8] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center gap-2.5 px-5 py-3.5 border-b border-white/12 bg-[#111621]/95 shrink-0">
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-[#d6ae63]/15 border border-[#d6ae63]/35 text-[#e3be78]">
            <BookOpen className="w-3.5 h-3.5" />
          </span>
          <h2
            id="jan-rom-manifest-title"
            className="font-display text-base sm:text-lg font-medium tracking-tight text-[#f7e7c1]"
          >
            Chess, Semantic Entropy &amp; Systemic Order
          </h2>
        </div>

        {/* Essay Body with Cosmic Search-Tree Chessboard Background & Legibility Veil */}
        <div className="relative flex-1 min-h-0 overflow-hidden bg-[#05070c]">
          <img
            src={withAssetBuildVersion('/assets/aistudio/manifest_background.jpg')}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover object-center opacity-[0.855] pointer-events-none select-none"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-br from-[#06080f]/28 via-[#080c15]/20 to-[#060911]/30 pointer-events-none"
          />

          <div className="relative z-10 h-full max-h-[68dvh] px-5 py-5 sm:px-7 sm:py-6 overflow-y-auto thin-scroll space-y-4 text-sm sm:text-[15px] font-normal leading-relaxed text-[#faf6ee] [text-shadow:0_1px_3px_rgba(0,0,0,1),0_2px_10px_rgba(4,6,12,0.95),0_0_18px_rgba(4,6,12,0.85)]">
            <p>
              At the start of a match, chess exists as a perfectly structured, low-entropy system
              where every piece possesses a fixed identity, an intrinsic code, and a meaning defined
              entirely by the rigid rules governing its movement. This initial state represents a
              highly codified, institutionalized territory. However, as the game progresses from the
              opening to the endgame, pieces interact, develop, and are captured, causing the
              predefined boundaries of the opening to dissolve. The context shifts continuously, and
              the rigid initial structure breaks down into a fluid, unpredictable web of tactical
              complications. Through this fragmentation, structural boundaries collapse, and the
              system experiences a form of semantic entropy where the actual value of a piece decays
              or shifts based entirely on the surrounding chaos, mirroring how meaning loses its
              clarity when decoupled from a strict, static context.
            </p>
            <p>
              As this thermodynamic chaos increases, the system expands into immense complexity,
              yielding a game-tree depth of roughly 10¹²⁰ possible games. This proliferation of
              paths introduces information entropy, which manifests as a measurable surge of
              uncertainty and systemic surprise. Every move made by an opponent injects fresh
              disorder into the calculation loop, altering the number of legal, logical
              possibilities remaining on the board. Within this decision space, a player&apos;s
              primary strategic goal is to actively combat and reduce this rising entropy. By
              executing moves that constrict the opponent&apos;s options, a player systematically
              lowers the enemy&apos;s systemic flexibility while safeguarding their own, attempting
              to re-impose a localized order onto a matrix that naturally drifts toward breakdown
              and deterritorialization.
            </p>
            <p className="pt-2 font-display text-base font-medium text-[#f5d896] drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
              Jan Rom, 2026
            </p>
          </div>
        </div>

        {/* Footer with Close manifest button */}
        <div className="px-5 py-3.5 sm:px-7 border-t border-white/12 bg-[#0c1018]/95 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-md bg-[#d6ae63] hover:bg-[#e3be78] text-xs font-semibold text-[#111419] shadow-sm transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e3be78]"
          >
            Close manifest
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
