import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { onReturn } from "./wake";

/** Wall clock in seconds, ticking every second. */
export function useNow(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const read = () => setNow(Math.floor(Date.now() / 1000));
    const t = setInterval(read, 1000);
    const off = onReturn(read);
    return () => (clearInterval(t), off());
  }, []);
  return now;
}

export interface Loadable<T> {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/** Loads on mount and every `everyMs` (0 = once). Keeps the last good value while reloading. */
export function usePoll<T>(fn: () => Promise<T>, deps: unknown[], everyMs = 0): Loadable<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const run = useCallback(() => {
    const me = ++seq.current;
    setLoading(true);
    fn().then(
      (v) => {
        if (me !== seq.current) return;
        setData(v);
        setError(null);
        setLoading(false);
      },
      (e: unknown) => {
        if (me !== seq.current) return;
        setError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    run();
    if (!everyMs) return;
    const t = setInterval(run, everyMs);
    const off = onReturn(run);
    return () => (clearInterval(t), off());
  }, [run, everyMs]);
  return { data, error, loading, reload: run };
}

export function short(a?: string | null, n = 4): string {
  if (!a) return "";
  return `${a.slice(0, n)}…${a.slice(-n)}`;
}

export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function utc(ts: number | bigint): string {
  return new Date(Number(ts) * 1000).toISOString().slice(11, 16) + " UTC";
}

/** An element's own width, kept up to date. Pass the ref to the element; it may mount later. */
export function useWidth(initial = 0) {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [w, setW] = useState(initial);
  useLayoutEffect(() => {
    if (!el) return;
    const read = () => setW(el.clientWidth || initial);
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, [el, initial]);
  return [ref, w] as const;
}

/** An element's own size, kept up to date. */
export function useSize() {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState([0, 0]);
  useLayoutEffect(() => {
    if (!el) return;
    const read = () => setSize((was) => (was[0] === el.clientWidth && was[1] === el.clientHeight ? was : [el.clientWidth, el.clientHeight]));
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, [el]);
  return [ref, size[0], size[1]] as const;
}

/** Whether a media query holds, kept up to date. */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const q = window.matchMedia(query);
    const read = () => setOn(q.matches);
    read();
    q.addEventListener("change", read);
    return () => q.removeEventListener("change", read);
  }, [query]);
  return on;
}
