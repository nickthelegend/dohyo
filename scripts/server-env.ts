/**
 * Writes apps/server/.env (gitignored) with the relayer and keeper secrets from
 * the stellar CLI keystore. Nothing secret is printed. The Anthropic key is not
 * copied: the server reads it from AGON_ANTHROPIC_ENV at start.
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
    `AGON_RELAYER_SECRET=${relayer.secret()}`,
    `AGON_KEEPER_SECRET=${keeper.secret()}`,
    `AGON_ANTHROPIC_ENV=${process.env.HOME}/.config/grokbot/anthropic.env`,
    "",
  ].join("\n"),
);
chmodSync(path, 0o600);
console.log(`wrote ${path} (relayer ${relayer.publicKey()}, keeper ${keeper.publicKey()})`);
