/**
 * The first visit: everything goes dark but one thing, and a white card says in one line what it is. It goes through
 * the home screen, every way to play and every tab. It comes once by itself, and again from Settings or /home#tour.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate, type NavigateFunction } from "react-router-dom";
import { cubicBezier, useReducedMotion } from "motion/react";
import { hasQuick } from "@dohyo/sdk";
import { EASE_OUT } from "./motion";

const STEPS: { at: string; on: string; says: string }[] = [
  { at: "/home", on: "chart", says: "Pick a coin. This is its live price." },
  { at: "/home", on: "dir", says: "Say where it goes next." },
  { at: "/home", on: "go", says: "Put up free test XLM and fight." },
  { at: "/home", on: "strip", says: "Watch the fight that is on now." },
  { at: "/play", on: "clash", says: "Fight: you against one rival." },
  ...(hasQuick() ? [{ at: "/play", on: "quick", says: "Quick: pure luck, paid in half a minute." }] : []),
  { at: "/play", on: "rooms", says: "Rooms: everyone bets on the same coin." },
  { at: "/play", on: "royale", says: "Royale: the last one standing takes the pot." },
  { at: "/play", on: "squads", says: "Play alone with one bot. One person holds two keys." },
  { at: "/play", on: "pot", says: "The week's tournament: the best three share this pot." },
  { at: "/play", on: "practice", says: "Practice is for points, never XLM." },
  { at: "/home", on: "tab-/home", says: "Home: your next fight is one tap away." },
  { at: "/home", on: "tab-/play/squads", says: "Playing solo? Your passkey and browser control the vault." },
  { at: "/home", on: "tab-/play", says: "Play: every way to fight." },
  { at: "/home", on: "tab-/chats", says: "Chats: messages, news and search." },
  { at: "/home", on: "tab-/me", says: "You: your record, wallet and settings." },
];
const SEEN = "dohyo:tour";
const LOST_MS = 6_000;

let step: number | null = null;
const subs = new Set<() => void>();
const go = (n: number | null) => {
  step = n;
  for (const f of subs) f();
};
const useStep = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => step);
export function startTour(nav: NavigateFunction) {
  nav("/home");
  go(0);
}

/** The one that is on screen: a tab is in the bar on a phone and in the sidebar on a desk. */
const find = (on: string) => [...document.querySelectorAll<HTMLElement>(`[data-tour="${on}"]`)].find((e) => e.getClientRects().length > 0);
const PAD = 8;
const LEAN_PAD = 2;
const ROUND = 20;
const GLIDE_MS = 280;

/** What scrolls the page up and down under this element. */
function scrollerOf(el: HTMLElement): Element {
  for (let p = el.parentElement; p; p = p.parentElement) if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return document.scrollingElement ?? document.documentElement;
}
/** The light: its four corners clockwise from the top left, x and y in turn, then how round they are. */
type Light = readonly number[];
/** An element's own outline, as far as the page shows it: a tile that leans keeps its lean and is cut at the page's edge. */
function lightOn(el: HTMLElement): Light {
  const r = el.getBoundingClientRect();
  const page = el.closest(".main")?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
  const t = getComputedStyle(el).transform;
  const lean = t === "none" ? null : new DOMMatrix(t);
  const leans = !!lean && Math.abs(lean.b) + Math.abs(lean.c) > 0.01;
  // Slanted tiles stand close to each other, so the light ends just outside the tile and takes nothing of the next one.
  const pad = leans ? LEAN_PAD : PAD;
  const inside = (x: number) => Math.min(page.right - PAD, Math.max(page.left + PAD, x));
  if (!leans) {
    const [x1, x2, y1, y2] = [inside(r.left) - pad, inside(r.right) + pad, r.top - pad, r.bottom + pad];
    return [x1, y1, x2, y1, x2, y2, x1, y2, ROUND];
  }
  const [cx, cy, w, h] = [r.x + r.width / 2, r.y + r.height / 2, el.offsetWidth / 2 + pad, el.offsetHeight / 2 + pad];
  const corners = [[-w, -h], [w, -h], [w, h], [-w, h]] as const;
  return [...corners.flatMap(([x, y]) => [inside(cx + lean.a * x + lean.c * y), cy + lean.b * x + lean.d * y]), 0];
}
const boxOf = (l: Light) => {
  const [xs, ys] = [[l[0], l[2], l[4], l[6]], [l[1], l[3], l[5], l[7]]];
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
};
function outline(l: Light) {
  const p = [0, 2, 4, 6].map((i) => [l[i], l[i + 1]] as const);
  /** A step from one corner towards another, as far as the rounding goes. */
  const from = (a: number, b: number) => {
    const [dx, dy] = [p[b][0] - p[a][0], p[b][1] - p[a][1]];
    const k = Math.min(0.5, l[8] / (Math.hypot(dx, dy) || 1));
    return `${(p[a][0] + dx * k).toFixed(1)} ${(p[a][1] + dy * k).toFixed(1)}`;
  };
  return `M${from(0, 1)}${[1, 2, 3, 0].map((i) => `L${from(i, (i + 3) % 4)}Q${p[i][0].toFixed(1)} ${p[i][1].toFixed(1)} ${from(i, (i + 1) % 4)}`).join("")}Z`;
}
const ease = cubicBezier(...EASE_OUT);
/** The light on its way from the last thing to this one, changing its shape as it goes. */
function useGlide(to: Light | null): Light | null {
  const still = useReducedMotion();
  const [now, setNow] = useState(to);
  const at = useRef(to);
  useLayoutEffect(() => {
    const show = (l: Light | null) => setNow((at.current = l));
    const was = at.current;
    if (!to || !was || still) return show(to);
    const since = performance.now();
    let raf = 0;
    const step = () => {
      const k = Math.min(1, (performance.now() - since) / GLIDE_MS);
      show(k < 1 ? to.map((x, i) => was[i] + (x - was[i]) * ease(k)) : to);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(raf);
  }, [to, still]);
  return now;
}

export function Tour() {
  const at = useStep();
  const nav = useNavigate();
  const { pathname, hash } = useLocation();
  const [light, setLight] = useState<Light | null>(null);
  const lit = useGlide(light);
  const [tall, setTall] = useState(0);
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const way = useRef(1);
  const s = at === null ? undefined : STEPS[at];

  useEffect(() => {
    if (pathname !== "/home" || step !== null) return;
    let seen = true;
    try {
      seen = localStorage.getItem(SEEN) !== null;
    } catch {
      /* storage blocked: it would come back on every visit, so it doesn't come at all */
    }
    // A browser run by a script has nobody in front of it; it asks with #tour.
    if (hash === "#tour" || (!seen && !navigator.webdriver)) go(0);
  }, [pathname, hash]);

  const end = useCallback(() => {
    try {
      localStorage.setItem(SEEN, "seen");
    } catch {
      /* storage blocked */
    }
    go(null);
    setLight(null);
    nav("/home", { replace: true });
  }, [nav]);
  const move = useCallback(
    (by: 1 | -1) => {
      way.current = by;
      const to = (step ?? 0) + by;
      if (to >= STEPS.length) return end();
      if (to >= 0) go(to);
    },
    [end],
  );

  // Goes to the step's page, waits for the thing to be there, brings it into view, and follows it while it moves.
  useEffect(() => {
    if (!s) return;
    if (pathname !== s.at) {
      nav(s.at);
      return;
    }
    let raf = 0;
    let shown: HTMLElement | undefined;
    let last = "";
    const since = performance.now();
    const look = () => {
      const el = find(s.on);
      if (el && el !== shown) {
        shown = el;
        const r = el.getBoundingClientRect();
        // Up and down only: scrollIntoView would also push the slanted tiles of Play sideways.
        if (r.top < 72 || r.bottom > innerHeight - 72) scrollerOf(el).scrollBy(0, r.top + r.height / 2 - innerHeight / 2);
      }
      if (el) {
        const l = lightOn(el);
        const key = l.map(Math.round).join();
        if (key !== last) {
          last = key;
          setLight(l);
        }
      } else if (performance.now() - since > LOST_MS) return move(way.current as 1 | -1); // not on this page today
      raf = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(raf);
  }, [s, pathname, nav, move]);

  useLayoutEffect(() => {
    if (card.current) setTall(card.current.offsetHeight);
  }, [at, light]);
  useEffect(() => {
    if (!s) return;
    next.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") end();
      else if (e.key === "ArrowRight") move(1);
      else if (e.key === "ArrowLeft" && step) move(-1);
      else if (e.key === "Tab") {
        // The page behind is dark, so the focus stays on the card.
        const all = [...card.current!.querySelectorAll("button")];
        const i = all.indexOf(document.activeElement as HTMLButtonElement);
        all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [s, end, move]);

  if (!s || at === null) return null;
  const W = Math.min(340, innerWidth - 32);
  const box = light && boxOf(light);
  const under = box ? box.bottom + 14 : 0;
  const room = box && under + tall < innerHeight - 12;
  const over = box ? box.top - 14 - tall : 0;
  // Below it, or above it, or beside something as tall as the page.
  const right = box ? box.right + 14 : 0;
  const place = !box
    ? { left: (innerWidth - W) / 2, top: innerHeight / 2 - 80 }
    : room || over > 12
      ? { left: Math.min(Math.max(16, (box.left + box.right) / 2 - W / 2), innerWidth - W - 16), top: room ? under : over }
      : { left: right + W < innerWidth - 16 ? right : Math.max(16, box.left - 14 - W), top: Math.max(12, Math.min(innerHeight - tall - 16, (box.top + box.bottom) / 2 - tall / 2)) };
  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label="A look around">
      <svg aria-hidden="true">
        <path className="tour-dark" d={`M0 0H${innerWidth}V${innerHeight}H0Z${lit ? outline(lit) : ""}`} />
        {lit && <path className="tour-hole" d={outline(lit)} />}
      </svg>
      <div className="tour-card" ref={card} style={{ ...place, width: W }}>
        <p aria-live="polite">{s.says}</p>
        <div>
          <button onClick={end}>Skip</button>
          <span className="num">
            {at + 1}/{STEPS.length}
          </span>
          {at > 0 && <button onClick={() => move(-1)}>Back</button>}
          <button className="go" ref={next} onClick={() => move(1)}>
            {at === STEPS.length - 1 ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}
