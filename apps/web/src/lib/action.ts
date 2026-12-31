/** Acquire before calling the handler, including its synchronous prefix. Never queue another press. */
export function actionLock(timeoutMs: number, expired: () => void) {
  const listeners = new Set<() => void>();
  let owner: symbol | undefined;
  const publish = () => listeners.forEach((f) => f());
  return {
    subscribe(f: () => void) {
      listeners.add(f);
      return () => { listeners.delete(f); };
    },
    busy: () => !!owner,
    async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
      if (owner) return;
      const token = owner = Symbol();
      const release = () => {
        if (owner !== token) return;
        owner = undefined;
        publish();
      };
      const timer = setTimeout(() => {
        release();
        expired();
      }, timeoutMs);
      try {
        publish();
        return await fn();
      } finally {
        clearTimeout(timer);
        release();
      }
    },
  };
}

// A build, passkey prompt or relay can hang. Discard the document so a late continuation
// cannot sign behind the next action. A transaction already sent may still land.
const lock = actionLock(180_000, () => {
  try {
    sessionStorage.setItem("dohyo:action-timeout", "1");
  } finally {
    window.location.reload();
  }
});

export const actions = {
  ...lock,
  // The persistent offline notice explains why. Never replay a stake on reconnection.
  run: <T,>(fn: () => Promise<T>) => navigator.onLine ? lock.run(fn) : Promise.resolve(undefined),
};

export function timeoutNotice() {
  try {
    if (sessionStorage.getItem("dohyo:action-timeout")) return "Timed out. Check activity before retrying.";
  } catch { /* Storage is optional. */ }
  return null;
}
