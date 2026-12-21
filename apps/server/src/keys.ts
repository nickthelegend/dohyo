/**
 * The server's testnet accounts: relay, keeper and the three house bots.
 *
 * Each one comes from its env var if set. Otherwise the server makes its own on first start, funds it from
 * friendbot and keeps it in apps/server/data/keys.json (gitignored, owner-readable only). So a fresh clone
 * needs no .env. These accounts only ever hold free testnet XLM; secrets are never logged.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Asset, BASE_FEE, Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { TESTNET } from "@agon/sdk";

export const ROLES = ["RELAYER", "KEEPER", "TALOS", "MILON", "ATALANTA"] as const;
export type Role = (typeof ROLES)[number];
export type Keys = Record<Role, Keypair>;

const horizon = new Horizon.Server(TESTNET.horizonUrl);

export function loadKeys(file: string): Keys {
  const saved: Partial<Record<Role, string>> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const keys = {} as Keys;
  let made = false;
  for (const role of ROLES) {
    const fromEnv = process.env[`AGON_${role}_SECRET`];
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

/** Classic XLM balance, or null if the account doesn't exist yet. */
export async function xlmOf(address: string): Promise<number | null> {
  try {
    const a = await horizon.loadAccount(address);
    return Number(a.balances.find((b) => b.asset_type === "native")?.balance ?? 0);
  } catch (e) {
    if ((e as { response?: { status?: number } }).response?.status === 404) return null;
    throw e;
  }
}

async function friendbot(address: string) {
  const r = await fetch(`${TESTNET.friendbot}?addr=${address}`, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`friendbot answered ${r.status} for ${address}`);
}

/**
 * Makes sure an account exists and holds at least `min` XLM. Friendbot funds an address only once, so a
 * low account is topped up from a fresh friendbot account that is merged into it.
 */
export async function ensureFunded(kp: Keypair, min = 500): Promise<number> {
  const have = await xlmOf(kp.publicKey());
  if (have === null) {
    await friendbot(kp.publicKey());
    return (await xlmOf(kp.publicKey())) ?? 0;
  }
  if (have >= min) return have;
  const temp = Keypair.random();
  await friendbot(temp.publicKey());
  const tx = new TransactionBuilder(await horizon.loadAccount(temp.publicKey()), { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.payment({ destination: kp.publicKey(), asset: Asset.native(), amount: "9000" }))
    .addOperation(Operation.accountMerge({ destination: kp.publicKey() }))
    .setTimeout(60)
    .build();
  tx.sign(temp);
  await horizon.submitTransaction(tx);
  return (await xlmOf(kp.publicKey())) ?? 0;
}
