/**
 * The first visit: everything goes dark but one thing, and a white card says in one line what it is. It goes through
 * the home screen, every way to play and every tab. It comes once by itself, and again from Settings or /home#tour.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate, type NavigateFunction } from "react-router-dom";

const STEPS: { at: string; on: string; says: string }[] = [
  { at: "/home", on: "chart", says: "Pick a coin. This is its live price." },
  { at: "/home", on: "dir", says: "Say where it goes next." },
  { at: "/home", on: "go", says: "Put up free test XLM and fight." },
  { at: "/home", on: "strip", says: "Watch the fight that is on now." },
  { at: "/play", on: "clash", says: "Clash: you against one rival." },
  { at: "/play", on: "rooms", says: "Rooms: everyone bets on the same coin." },
  { at: "/play", on: "royale", says: "Royale: the last one standing takes the pot." },
  { at: "/play", on: "squads", says: "Squads: three keys, one vault." },
  { at: "/play", on: "pot", says: "The week's best fighters share this pot." },
  { at: "/play", on: "practice", says: "Practice is for points, never XLM." },
  { at: "/home", on: "tab-/home", says: "Home: your next fight is one tap away." },
  { at: "/home", on: "tab-/play/squads", says: "Squads: talk, call and go to war together." },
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

/** What scrolls the page up and down under this element. */
function scrollerOf(el: HTMLElement): Element {
  for (let p = el.parentElement; p; p = p.parentElement) if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return document.scrollingElement ?? document.documentElement;
}
/** The part of it one can see: a tile that leans out of the page is cut off at its edge. */
function seen(el: HTMLElement): DOMRect {
  const r = el.getBoundingClientRect();
  const page = el.closest(".main")?.getBoundingClientRect();
  if (!page) return r;
  const x = Math.max(r.left, page.left + PAD);
  return new DOMRect(x, r.top, Math.min(r.right, page.right - PAD) - x, r.height);
}

export function Tour() {
  const at = useStep();
  const nav = useNavigate();
  const { pathname, hash } = useLocation();
  const [box, setBox] = useState<DOMRect | null>(null);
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
    setBox(null);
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
        const r = seen(el);
        const key = [r.x, r.y, r.width, r.height].map(Math.round).join();
        if (key !== last) {
          last = key;
          setBox(r);
        }
      } else if (performance.now() - since > LOST_MS) return move(way.current as 1 | -1); // not on this page today
      raf = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(raf);
  }, [s, pathname, nav, move]);

  useLayoutEffect(() => {
    if (card.current) setTall(card.current.offsetHeight);
  }, [at, box]);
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
  const under = box ? box.bottom + PAD + 14 : 0;
  const room = box && under + tall < innerHeight - 12;
  const over = box ? box.top - PAD - 14 - tall : 0;
  // Below it, or above it, or beside something as tall as the page.
  const right = box ? box.right + PAD + 14 : 0;
  const place = !box
    ? { left: (innerWidth - W) / 2, top: innerHeight / 2 - 80 }
    : room || over > 12
      ? { left: Math.min(Math.max(16, box.left + box.width / 2 - W / 2), innerWidth - W - 16), top: room ? under : over }
      : { left: right + W < innerWidth - 16 ? right : Math.max(16, box.left - PAD - 14 - W), top: Math.max(12, Math.min(innerHeight - tall - 16, box.top + box.height / 2 - tall / 2)) };
  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label="A look around">
      {box ? <div className="tour-hole" style={{ left: box.left - PAD, top: box.top - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 }} /> : <div className="tour-dark" />}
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
