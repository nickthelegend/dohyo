/**
 * One sheet for everything a screen keeps out of the way: a panel from the right on a desk, from the bottom on a
 * phone. It is a real <dialog>, so focus stays inside, Escape closes it and the page behind is inert.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useReducedMotion } from "motion/react";
import { useOffline, OFFLINE } from "../lib/connection";
import { useWallet } from "../lib/wallet";
import { ErrorLine, FeeLine, MoreLine } from "./ui";
import { AnimatePresence, EASE_OUT, m } from "./motion";

/** Sheets can stack (a name asked over a form), and the page behind scrolls again only when the last one is gone. */
let sheets = 0;
const phone = () => window.matchMedia("(max-width: 699px)").matches;

export function Sheet({ open, onClose, title, children, small }: { open: boolean; onClose: () => void; title: string; children: ReactNode; small?: boolean }) {
  const still = useReducedMotion();
  const w = useWallet();
  const offline = useOffline();
  const ref = useRef<HTMLDialogElement>(null);
  const head = useId();
  // The dialog stays mounted until its closing move is over.
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  // The second half of a double click on the button that opened it lands beside the sheet. It doesn't mean "close".
  const since = useRef(0);
  useEffect(() => {
    if (open) since.current = performance.now();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!mounted || !d) return;
    if (!d.open) d.showModal();
    sheets += 1;
    document.documentElement.style.overflow = "hidden";
    return () => {
      sheets -= 1;
      if (!sheets) document.documentElement.style.overflow = "";
    };
  }, [mounted]);
  if (!mounted) return null;
  const away = still ? { opacity: 0 } : small && !phone() ? { opacity: 0, scale: 0.97 } : phone() ? { y: "100%" } : { x: "100%" };
  return createPortal(
    <dialog
      ref={ref}
      className={`sheet-host ${small ? "small" : ""}`}
      data-open={open || undefined}
      aria-labelledby={head}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => e.target === ref.current && performance.now() - since.current > 500 && onClose()}
    >
      <AnimatePresence
        onExitComplete={() => {
          // Closing the dialog, not just removing it, is what puts focus back on the button that opened it.
          ref.current?.close();
          setMounted(false);
        }}
      >
        {open && (
          <m.div className="sheet" initial={away} animate={{ x: 0, y: 0, scale: 1, opacity: 1 }} exit={{ ...away, transition: { duration: 0.18, ease: EASE_OUT } }} transition={{ duration: 0.28, ease: EASE_OUT }}>
            <header className="sheet-head">
              <h2 id={head}>{title}</h2>
              <button className="sheet-x" onClick={onClose} aria-label="Close">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </header>
            <div className="sheet-body">
              {children}
              {/* The page's own toast sits behind an open dialog, so the sheet repeats it. */}
              {w.more ? <MoreLine /> : w.fee && <FeeLine xlm={w.fee} />}
              {offline ? <ErrorLine msg={OFFLINE} /> : w.error && <ErrorLine msg={w.error} onRetry={w.clearError} retry="Dismiss" />}
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </dialog>,
    document.body,
  );
}
