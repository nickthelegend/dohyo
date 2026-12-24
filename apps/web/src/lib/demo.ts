/**
 * Accounts created by Dohyo's own scripts, so the UI can label them honestly.
 * `pnpm demo` (e2e/demo.ts) drives three browser players named Ada, Bo and Cy, each a real passkey
 * smart account on testnet; `scripts/probe-account.ts` makes the "Probe" accounts. Their games are
 * real transactions, but they are not other people, so every place a name shows marks them.
 */
import { PRODUCT, botToday } from "@dohyo/sdk";
import scriptAccounts from "../../../../deployments/script-accounts.json";
import serverAccounts from "../../../../deployments/server-accounts.json";
/** Noted by the scripts themselves as they run. */
const DEMO: Record<string, "demo" | "probe"> = Object.fromEntries(Object.entries(scriptAccounts).map(([a, by]) => [a, by.startsWith("pnpm demo") ? "demo" : "probe"]));

/**
 * The house bots, by address. Our own three are known before anything loads, so a bot never shows as a person first;
 * the rest come from the Season contract's public register, so any server's bots are labelled.
 */
const HOUSE = new Map<string, string>([
  [serverAccounts.talos, "Iwao"],
  [serverAccounts.milon, "Kashi"],
  [serverAccounts.atalanta, "Sugi"],
]);
export function noteHouse(address: string, name: string) {
  HOUSE.set(address, botToday(name));
}
/** A house bot's registered name, or undefined for everyone else. */
export function houseName(address?: string | null) {
  return address ? HOUSE.get(address) : undefined;
}

/** Vaults of squads that a scripted account started: the squad is that script's, not a team of people. */
const VAULTS = new Map<string, "demo" | "probe">();
export function noteSquad(vault: string, founder: string) {
  const kind = DEMO[founder];
  if (kind) VAULTS.set(vault, kind);
}

export type Scripted = "house" | "demo" | "probe";
/** "house" for house bots, "demo" for the pnpm demo browser players, "probe" for script accounts, else null. */
export function scriptedKind(address?: string | null): Scripted | null {
  if (!address) return null;
  return HOUSE.has(address) ? "house" : (DEMO[address] ?? VAULTS.get(address) ?? null);
}
export const SCRIPTED: Record<Scripted, { tag: string; what: string }> = {
  house: { tag: "Bot", what: `${PRODUCT}'s own bot, playing with its own testnet XLM. Registered as a bot on the Season contract.` },
  demo: { tag: "Demo", what: "A browser player driven by pnpm demo: a real passkey account on testnet, not another person." },
  probe: { tag: "Test", what: `An account made by one of ${PRODUCT}'s test scripts.` },
};
/** Somebody in it isn't marked as a bot, a demo player or a test: a person, as far as this app knows. */
export const hasPerson = (addresses: (string | null | undefined)[]) => addresses.some((a) => a && scriptedKind(a) === null);
/** Squads that a person started. Asked of the founder only: a bot takes a seat but never starts a squad, and a bot whose name isn't read yet would pass for a person. */
export const peoplesSquads = <T extends { founder: string }>(squads: T[]) => squads.filter((s) => hasPerson([s.founder]));

/**
 * One label for a whole object with several accounts in it (a fight, a squad, a list): "Bots" when all of them are
 * house bots, "Bots + demo" when it is a mix, and null as soon as one of them is a person.
 */
export function kindOfAll(addresses: (string | null | undefined)[]): string | null {
  const kinds = addresses.filter(Boolean).map((a) => scriptedKind(a));
  if (!kinds.length || kinds.some((k) => k === null)) return null;
  const words: Record<Scripted, string> = { house: "Bots", demo: "Demo", probe: "Test" };
  return [...new Set(kinds as Scripted[])].sort().reverse().map((k, i) => (i ? words[k].toLowerCase() : words[k])).join(" + ");
}
