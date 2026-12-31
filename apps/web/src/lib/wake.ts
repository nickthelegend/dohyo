/**
 * Coming back to the app. A phone stops timers and kills sockets while the page is away, so everything that keeps
 * itself up to date asks again the moment someone looks, instead of whenever its next turn would have been.
 */
const calls = new Set<() => void>();
let left = 0;
const all = () => calls.forEach((f) => f());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") left = Date.now();
  else if (Date.now() - left > 5_000) all();
});
let lostAt = navigator.onLine ? null : Date.now() / 1000;
export const offlineSince = () => lostAt;
window.addEventListener("offline", () => { lostAt = Date.now() / 1000; });
window.addEventListener("online", () => {
  lostAt = null;
  all();
});

/** Calls `f` on every return after five seconds or more, and when the network is back. */
export function onReturn(f: () => void): () => void {
  calls.add(f);
  return () => void calls.delete(f);
}
