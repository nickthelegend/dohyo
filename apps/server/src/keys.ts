/**
 * The server's testnet accounts: relay, keeper, the two that finish Live and old quick bouts, and the three house bots.
 * The Live bout's reporters are none of them: their keys have a file of their own (ticks.ts).
 *
 * Each one comes from its env var if set. Otherwise the server makes its own on first start, funds it from
 * friendbot and keeps it in apps/server/data/keys.json (gitignored, owner-readable only). So a fresh clone
 * needs no .env. These accounts only ever hold free testnet XLM; secrets are never logged.
 */
import "../../../packages/sdk/src/old-names.ts";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { STROOPS, TESTNET, fund, server, spendable, topUp } from "@dohyo/sdk";

export const ROLES = ["RELAYER", "KEEPER", "QUICK", "LIVE", "TALOS", "MILON", "ATALANTA"] as const;
export type Role = (typeof ROLES)[number];
export type Keys = Record<Role, Keypair>;

export function loadKeys(file: string): Keys {
  const saved: Partial<Record<Role, string>> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const keys = {} as Keys;
  let made = false;
  for (const role of ROLES) {
    const fromEnv = process.env[`DOHYO_${role}_SECRET`];
    if (fromEnv) {
      keys[role] = Keypair.fromSecret(fromEnv);
      continue;
    }
    if (!saved[role]) {
      saved[role] = Keypair.random().secret();
      made = true;
    }
    keys[role] = Keypair.fromSecret(saved[role]!);
  }
  if (made) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(saved, null, 1), { mode: 0o600 });
    chmodSync(file, 0o600);
  }
  return keys;
}

/**
 * Makes sure an account exists and can spend at least `min` XLM. A call that needs more tops its account up by itself
 * (see `pay` in the SDK); this only saves people the wait.
 */
export async function ensureFunded(kp: Keypair, min = 500): Promise<void> {
  const who = kp.publicKey();
  const have = await spendable(server, who).catch(() => null);
  if (have === null) await fund(server, TESTNET.friendbot, who);
  else if (have < BigInt(min) * STROOPS) await topUp(server, who, 1n, { used: 0 });
}
