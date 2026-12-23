import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Link, type LinkProps } from "react-router-dom";
import { AnimatePresence, cubicBezier, PresenceContext, type HTMLMotionProps, LazyMotion, m, MotionConfig, MotionGlobalConfig, useReducedMotion } from "motion/react";

/**
 * Dohyo's motion, in one place, on top of the Clashy port's CSS. Motion only:
 * nothing here sets a colour, a size, a font or art. When the OS asks for less movement nothing animates at all:
 * every change lands at once, fades included.
 *
 * The animation features (layout, layoutId, gestures) load as their own chunk
 * after first paint, so the entry bundle carries only the small `m` renderer.
 */
const features = () => import("./motion-features").then((r) => r.default);

export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
/** cubic-bezier(0.23, 1, 0.32, 1), sampled for the count-up tween. */
const easeOut = cubicBezier(...EASE_OUT);
export const SPRING = { type: "spring", stiffness: 400, damping: 34 } as const;

const less = window.matchMedia("(prefers-reduced-motion: reduce)");
const obey = () => {
  MotionGlobalConfig.skipAnimations = less.matches;
};
obey();
less.addEventListener("change", obey);

export function MotionRoot({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={features} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}

/** Route change: fade with a 6 px rise in, a quick fade out. */
export function RouteFade({ id, children }: { id: string; children: ReactNode }) {
  const still = useReducedMotion();
  return (
    <AnimatePresence mode="wait">
      <m.div
        key={id}
        initial={{ opacity: 0, y: still ? 0 : 6 }}
        animate={{ opacity: 1, y: 0, transition: { duration: 0.22, ease: EASE_OUT } }}
        exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_OUT } }}
      >
        {/* The page's own cards, sheets and layout rows are not part of the route's presence:
            without this boundary a mid-flight layout animation can hold the route exit open. */}
        <PresenceContext.Provider value={null}>{children}</PresenceContext.Provider>
      </m.div>
    </AnimatePresence>
  );
}

/**
 * First reveal of a card, row or tile. Stagger 40 ms, capped at 8: the 9th item and later appear at once.
 * A CSS animation (`[data-rise]`), because it belongs to the element and not to the render: a page that ticks
 * every second can't replay it.
 */
export function reveal(i: number) {
  return i >= 8 ? {} : { "data-rise": i };
}

/** Press and hover for a tappable card or row (hover lift only on real pointers). */
export const tap = { whileTap: { scale: 0.97 }, transition: { duration: 0.14, ease: EASE_OUT } } as const;

/** The shared indicator that glides between tabs and segments. Sits behind the label. `tab` is the one it marks. */
export function Pill({ id, tab, className = "" }: { id: string; tab: string | number; className?: string }) {
  // Layout animations ignore MotionConfig's reduced motion, so the glide is switched off here.
  const still = useReducedMotion();
  // It glides when another tab is chosen, and only then: without the dependency it would also set out from its old place
  // on the page whenever something above the tabs grows.
  return <m.span layoutId={still ? undefined : id} layoutDependency={tab} className={`m-pill ${className}`} aria-hidden="true" transition={{ type: "spring", stiffness: 500, damping: 40 }} />;
}

/**
 * Counts a real figure up from 0 if it is on screen when it first renders.
 * Static under reduced motion, and once only (see useCountUp).
 */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [ref, shown] = useCountUp(value);
  return <span ref={ref} style={{ fontVariantNumeric: "tabular-nums" }}>{format(shown)}</span>;
}

/**
 * The count-up as a hook, for figures with their own markup. A figure on screen
 * when it first renders counts up from 0 once (set before paint, so no flash);
 * one off screen shows its real value from the start, so the page text never
 * reads 0 for a figure nobody has scrolled to. Later changes show at once.
 */
export function useCountUp(value: number) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(value);
  const latest = useRef(value);
  const tweening = useRef(false);
  latest.current = value;
  useLayoutEffect(() => {
    const el = ref.current;
    if (reduced || !el || !Number.isFinite(value) || value === 0) return;
    const r = el.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= window.innerHeight) return;
    setShown(0);
    tweening.current = true;
    // A plain rAF tween on the same ease-out curve keeps the full `animate` engine out of the entry bundle.
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 900);
      setShown(p < 1 ? latest.current * easeOut(p) : latest.current);
      if (p < 1) raf = requestAnimationFrame(step);
      else tweening.current = false;
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      tweening.current = false;
      setShown(latest.current);
    };
    // Mount only: the first view decides whether this figure counts up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!tweening.current) setShown(value);
  }, [value]);
  return [ref, shown] as const;
}

/** Rolls a live figure from its last value to the new one, so a change reads as a move and not as a swap. */
export function useRoll(value: number | null, ms = 280): number | null {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(value);
  const at = useRef(value);
  useEffect(() => {
    const from = at.current;
    if (reduced || value === null || from === null || from === value) {
      at.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    let raf = requestAnimationFrame(function step(t) {
      const p = Math.min(1, (t - t0) / ms);
      at.current = p < 1 ? from + (value - from) * easeOut(p) : value;
      setShown(at.current);
      if (p < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [value, ms, reduced]);
  return shown;
}

/** A short emphasis when a status lands (pending → confirmed / refused). */
export function Landed({ children, className = "", role }: { children: ReactNode; className?: string; role?: string }) {
  const still = useReducedMotion();
  return (
    <m.div
      className={className}
      role={role}
      initial={{ opacity: 0, scale: still ? 1 : 0.96 }}
      animate={{ opacity: 1, scale: still ? 1 : [0.96, 1.02, 1] }}
      transition={{ duration: 0.32, ease: EASE_OUT }}
    >
      {children}
    </m.div>
  );
}

/** Layout glide for list rows that reorder or arrive; off under reduced motion (layout ignores MotionConfig). */
export function useGlide() {
  return useReducedMotion() ? false : ("position" as const);
}

/** Press scale for a row or card that had a CSS :active scale (inline motion transforms override CSS ones). */
export function usePress(scale = 0.98) {
  return useReducedMotion() ? {} : { whileTap: { scale }, transition: { duration: 0.14, ease: EASE_OUT } };
}

/** The tab bar's live dot, gliding from tab to tab. */
export function Dot({ id }: { id: string }) {
  const still = useReducedMotion();
  return <m.span layoutId={still ? undefined : id} className="m-dot" aria-hidden="true" transition={{ type: "spring", stiffness: 500, damping: 40 }} />;
}

/** A router Link that can take motion props (for tappable tiles and rows). */
type MLinkProps = LinkProps & Omit<HTMLMotionProps<"a">, keyof LinkProps>;
const MotionLink = m.create(Link) as unknown as (p: MLinkProps) => ReactElement;
export function MLink(props: MLinkProps) {
  return <MotionLink {...props} />;
}

export { AnimatePresence, m };
