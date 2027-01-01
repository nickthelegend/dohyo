/**
 * The frame around every page on a desk, like a chat app's: the menu, your squads, one list, the page, and who is
 * beside it. The list has one place and one width; only what stands in it changes. This file has the list's place,
 * the switch that folds it, and the column on the right.
 */
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useMedia } from "../lib/hooks";

/** From here on there is a desk, from here on the list has room beside the page, and from here on so has the right column. */
export const DESK = "(min-width: 900px)";
const ROOM = "(min-width: 1088px)";
const BESIDE = "(min-width: 1420px)";
export const useBeside = () => useMedia(BESIDE);

const subs = new Set<() => void>();
const say = () => subs.forEach((f) => f());
const sub = (f: () => void) => (subs.add(f), () => void subs.delete(f));

/* ------------------------------ the switch ------------------------------ */

const KEY = "dohyo:list";
let open = true;
try {
  open = localStorage.getItem(KEY) !== "closed";
} catch {
  /* storage blocked: it starts open every time */
}
/** Where it has no room of its own it lies over the page, until you go somewhere. */
let over = false;
function useListOpen() {
  const room = useMedia(ROOM);
  return useSyncExternalStore(sub, () => (room ? open : over));
}
export function closeOver() {
  if (!over) return;
  over = false;
  say();
}
function turn() {
  if (!matchMedia(ROOM).matches) over = !over;
  else {
    open = !open;
    try {
      localStorage.setItem(KEY, open ? "open" : "closed");
    } catch {
      /* storage blocked */
    }
  }
  say();
}
/** First in the top bar of every page. */
export function ListSwitch() {
  const on = useListOpen();
  return (
    <button className="list-switch" aria-label={on ? "Hide the list" : "Show the list"} aria-expanded={on} aria-controls="list" onClick={turn}>
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3.5" y="4.5" width="17" height="15" rx="3.500" />
        {on ? <path d="M9.500 4.500v15" /> : <path d="M8 9.500v5" />}
      </svg>
    </button>
  );
}

/** Whether the strip of squads stands there. A saved account is back a moment after the page: until then the last visit says. */
export function useMember(known: boolean, restoring: boolean) {
  useEffect(() => {
    if (restoring) return;
    try {
      if (known) localStorage.setItem(WAS, "yes");
      else localStorage.removeItem(WAS);
    } catch {
      /* storage blocked */
    }
  }, [known, restoring]);
  return known || (restoring && was);
}
const WAS = "dohyo:member";
let was = false;
try {
  was = localStorage.getItem(WAS) === "yes";
} catch {
  /* storage blocked */
}

/* ------------------------------ the list ------------------------------ */

let place: HTMLElement | null = null;
const setPlace = (el: HTMLElement | null) => {
  place = el;
  say();
};
/** `paged`: pages of this section may put a list of their own here. `children` is what stands there otherwise. */
export function ListColumn({ label, paged, children }: { label: string; paged?: boolean; children: ReactNode }) {
  const on = useListOpen();
  // Over the page it goes away with a click beside it, or with Escape.
  useEffect(() => {
    const away = (e: Event) => (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element).closest?.(".side, .list-switch, dialog")) && closeOver();
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", away);
    return () => (document.removeEventListener("pointerdown", away), document.removeEventListener("keydown", away));
  }, []);
  return (
    <aside className="side" id="list" aria-label={label} hidden={!on}>
      {paged && <div className="side-page" ref={setPlace} />}
      <div className="side-own">{children}</div>
    </aside>
  );
}
/** A page's own list, in the column. */
export function InList({ children }: { children: ReactNode }) {
  const el = useSyncExternalStore(sub, () => place);
  return el && createPortal(children, el);
}
export const ListTop = ({ title, children }: { title: ReactNode; children?: ReactNode }) => (
  <header className="side-top">
    <h2 className="lines-1">{title}</h2>
    {children}
  </header>
);

/* ------------------------------ the right column ------------------------------ */

/** The people of a squad, the person you write to, or the talk at a ring. */
export function Beside({ title, label, className = "", children }: { title: string; label: string; className?: string; children: ReactNode }) {
  return (
    <aside className={`beside ${className}`} aria-label={label}>
      <ListTop title={title} />
      <div className="beside-in">{children}</div>
    </aside>
  );
}
