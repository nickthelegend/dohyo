/**
 * Accounts created by Dohyo's own scripts, so the UI can label them honestly.
 * `pnpm demo` (e2e/demo.ts) drives three browser players named Ada, Bo and Cy, each a real passkey
 * smart account on testnet; `scripts/probe-account.ts` makes the "Probe" accounts. Their games are
 * real transactions, but they are not other people, so every place a name shows marks them.
 */
import { PRODUCT } from "@dohyo/sdk";
import scriptAccounts from "../../../../deployments/script-accounts.json";
import serverAccounts from "../../../../deployments/server-accounts.json";
const DEMO: Record<string, "demo" | "probe"> = Object.fromEntries([
  ...[
    "CBT7L6SEDPAUWJ5PAXYVPHUWN7DJNK3BUI65AOB52F3E6PTFLKZ7LYU3",
    "CAP6F4AWHXDZIMTAARWJQXRAYEGSIHPBPTE73MWNLNHI2CU5DKJOMXC5",
    "CA7H57IE6HIBHD76RBWZIUNEKAD7UX26CBOWGAKZAT7JS7DZS4EML4M3",
    "CD4UJ47ML37M67UV453REFMXQ44SDYZTUGN77J5MHFXQODF6I2I2GE24",
    "CCPNTU5LQ5RA5IYJYIBOBNYZPQ53IF6TOAJSDPB3DOOO423KPWTJ2TT5",
    "CBD76W2LTP2TXVBGSHRBRXPTZCD7ZWLP5GP3O7YVZQJTFLK4GYRWJLZB",
    "CCI7WNQTKSHUHAJA4AX6Z4CK573N44N3RIRGTMH5ZCL4E3VAS3YP432A",
    "CBXWEJQ7KEGW4LAJSVPL7KDY2UXQCZWXGCTQOB5MQYNUBWJ2J4TPSE2D",
    "CAHHUH32LSWM5AP5EL6ZJJYXCZEQKVNBTEFV7FL34UDJN3HOPW7JUBA2",
    "CBZWM33QTJFLANHWWD4T3XNN2I6WJFV5G5LIGREDQQA7VFZJZCVXIX76",
    "CBOXPOG55JF7XNTRUHZYF6MHCAKXNPL7RF74LP5MPB4MTMOLUFK7YNJR",
    "CAJUZ44MIA7PXIXOM4PPHL3KDHCZNS2MQJRUAVCYVD5QPUYMXMUEHKVY",
    "CCVJB6J2UDCCRD757UFGHRPILQMEXFRFZ625QXFZIHD7NCLLN6I6M3FW",
    "CALUIT5DOZVGX2DSE6UH7HQ3VQO3G2OB2AUYKFKI6UF6QXKWVHAESNSC",
    "CB63TYEG2UBC6OBSZXEK6GQGWCHTV53DIXQZYB72GLQAMD7LUYSER6U6",
    "CAMMWIPIPOOUI7ERPJTXXXGSL3LUFQ7PRWAI25GV32HLNDEL7VQMRLE7",
    "CBWTIDNAYSPGB3TSJKPSL37YFQHX7C5VJ2NQ3YSXTTOZUGGPMKRYWSAC",
    // Dec 18 re-runs (scripts/.live/demo-2026-12-18T04-42-13.json and T04-52-00.json): Ada, Bo, Cy
    "CBNSP2YG2NU76BSDUR7VKYRZAYJVWODSFWJ2BTL5XUKA7GBBEKPRVU5F",
    "CD4FVASGGRN4VBCEBA6PJC7YSMI5XLPJC7URYJPTHPFSFOCOETOG55MD",
    "CDGBNNCMFNCD25DZCSSAG4YVFWD3KFJP6LDBUDUJYQIN2L725OA5ANAD",
    "CCOVCR7CKJRNIIGOIDTUGNJPFYUZ5QWEPS3OBFDDXNQ3UO2MN6OE6UMZ",
    "CB5CS3DU5LQW4TQ4Z3R4CWC3N77Y7L2AJZVUHUTQE4PMIC6LPNB4CVHO",
    "CA5EL35BTGVHGOJC44UPUFQGSPC33ZFPASTYFMADTHFHL64ATTNLLFM4",
  ].map((a) => [a, "demo" as const]),
  ...[
    "CAEN36ESNK7H2CKJPEMW4G56GUKRDZ7BI7I2UTAPXBS7W7PNLTR3B7PI",
    "CCKIXUYQ3BBY3SUA3DOC646J5LN4KOOMAGSUWR4YZBDTRYIPRIWAI7ZB",
    "CCK2QEC45KPDWFUC62FIGJHEJWCCTYYADBERBI5ONL6EBMQTUAGW63HA",
    "CARR7YNK3RX5F4KRJVOYTQUB52TIQOY5SP7G55EUQBM3TWXKSDDC6T2B",
  ].map((a) => [a, "probe" as const]),
  // Everything since Dec 21, noted by the scripts themselves as they run.
  ...Object.entries(scriptAccounts).map(([a, by]) => [a, by.startsWith("pnpm demo") ? ("demo" as const) : ("probe" as const)]),
]);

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
  HOUSE.set(address, TODAY[name] ?? name);
}
/** The first season keeps the names it was played with. They are the same three accounts, so the app says today's. */
const TODAY: Record<string, string> = { Talos: "Iwao", Milon: "Kashi", Atalanta: "Sugi" };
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
