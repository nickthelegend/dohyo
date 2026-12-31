/** Seconds a ledger takes on Stellar, about. */
export const LEDGER_SECONDS = 5;

export interface HeldKey { validUntil: number; rooms?: string }
export type KeyState = "none" | "moved" | "over" | "on";

/**
 * What the Rooms key in this browser is still good for. It ends at a ledger, not at a time, so the page has to ask the chain.
 * `ledger` is null until the chain has answered: the key then counts as good, and the contract refuses it if it isn't.
 */
export function keyState(held: HeldKey | null, rooms: string, ledger: number | null, first = rooms): KeyState {
  if (!held) return "none";
  if ((held.rooms ?? first) !== rooms) return "moved";
  return ledger !== null && ledger >= held.validUntil ? "over" : "on";
}

/** Milliseconds until the next look: at the key's last ledger, but at least every five minutes, because a laptop that slept has a wrong idea of the time. */
export const nextLook = (validUntil: number, ledger: number) => Math.min(Math.max(validUntil - ledger, 1) * LEDGER_SECONDS * 1000, 300_000);

/** The time on this clock when the key ends, about. */
export const endsAt = (validUntil: number, ledger: number, now: number) => now + Math.max(validUntil - ledger, 0) * LEDGER_SECONDS * 1000;
