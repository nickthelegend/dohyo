/**
 * Writes apps/server/.env (gitignored) with the relayer and keeper secrets from
 * the stellar CLI keystore. Nothing secret is printed. The Anthropic key is not
 * copied: DOHYO_ANTHROPIC_ENV names a file outside the repo that holds it, for
 * example DOHYO_ANTHROPIC_ENV=~/dohyo.env pnpm server:env. That alone does
 * not switch the coach on. It spends money, so it stays off until somebody also
 * sets COACH_DAILY_USD, the dollars it may spend a day. This script never does.
 */
import { writeFileSync, chmodSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { identity } from "./lib.ts";

const relayer = identity("agon-relayer");
const keeper = identity("agon-keeper");
const path = fileURLToPath(new URL("../apps/server/.env", import.meta.url));
writeFileSync(
  path,
  [
    `DOHYO_RELAYER_SECRET=${relayer.secret()}`,
    `DOHYO_KEEPER_SECRET=${keeper.secret()}`,
    ...(process.env.DOHYO_ANTHROPIC_ENV ? [`DOHYO_ANTHROPIC_ENV=${process.env.DOHYO_ANTHROPIC_ENV}`] : []),
    "",
  ].join("\n"),
);
chmodSync(path, 0o600);
console.log("The AI coach stays off until you also set COACH_DAILY_USD, the dollars it may spend a day.");
console.log(`wrote ${path} (relayer ${relayer.publicKey()}, keeper ${keeper.publicKey()})`);
