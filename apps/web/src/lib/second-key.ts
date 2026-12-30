import { Keypair } from "@stellar/stellar-sdk";
import { DEPLOYMENT } from "@dohyo/sdk";

// Independent of the tab's Quick guest. Never replace a key on a read, even if storage is damaged.
const slot = (id: string) => `dohyo:second:${DEPLOYMENT.squads}:${id}`;
export const MISSING_SECOND = "Second key: on another device.";

export function storedSecond(id: string, address: string): Keypair | null {
  try {
    const seed = localStorage.getItem(slot(id));
    const key = seed && Keypair.fromSecret(seed);
    return key && key.publicKey() === address ? key : null;
  } catch {
    return null;
  }
}

/** Called by Play alone. Save before funding, so a retry uses the same seat, even across tabs. */
export async function prepareSecond(id: string): Promise<Keypair> {
  const name = slot(id);
  const prepare = () => {
    try {
      const saved = localStorage.getItem(name);
      if (saved !== null) return Keypair.fromSecret(saved);
      const key = Keypair.random();
      localStorage.setItem(name, key.secret());
      if (storedSecond(id, key.publicKey())) return key;
    } catch {
      // Never forward exceptions that may include storage contents.
    }
    throw new Error("Couldn't keep your second key. Check browser storage.");
  };
  return globalThis.navigator?.locks ? navigator.locks.request(name, async () => prepare()) : prepare();
}
