import { useSyncExternalStore } from "react";
import { TESTNET } from "@dohyo/sdk";

const subscribe = (notify: () => void) => {
  window.addEventListener("offline", notify);
  window.addEventListener("online", notify);
  return () => {
    window.removeEventListener("offline", notify);
    window.removeEventListener("online", notify);
  };
};
export const useOffline = () => useSyncExternalStore(subscribe, () => !navigator.onLine);
export const OFFLINE = "No connection. Reconnecting…";

// Failed simulations can name the public read account even when the player's wallet is fine.
export function connectionError(text: string, offline: boolean) {
  if (offline) return OFFLINE;
  if (text.includes(`Account not found: ${TESTNET.readAccount}`)) return "No connection to Stellar. Try again.";
  if (/^(TypeError: )?(Failed to fetch|Load failed|NetworkError|Network Error|fetch failed)/i.test(text)) return "No connection. Check activity before retrying.";
  return null;
}
