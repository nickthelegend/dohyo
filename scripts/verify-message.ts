/**
 * Checks that a chat message was really signed by the account it is shown under. The signatures are checked here, on
 * this computer, and testnet is asked whether the account still lists that passkey. The server is only asked for the
 * message and its proof; what it says about them isn't trusted.
 *
 *   pnpm verify:message 123                 a message in a room, a clash or a royale
 *   pnpm verify:message proof.json          a saved answer of GET /social/messages/<id>/proof, for squads and DMs
 *
 * DOHYO_SERVER is the game server, http://localhost:8787 by default. Exits 1 if anything doesn't hold.
 */
import "../packages/sdk/src/old-names.ts";
import { existsSync, readFileSync } from "node:fs";
import { SocialClient, memorySessions, verifyProof, type MessageProof } from "../packages/sdk/src/index.ts";

const SERVER = process.env.DOHYO_SERVER ?? "http://localhost:8787";
const what = process.argv[2] ?? "";
if (!/^\d+$/.test(what) && !existsSync(what)) {
  console.error("Usage: pnpm verify:message <message number>   or   pnpm verify:message <proof.json>");
  process.exit(2);
}

async function check() {
  let proof: MessageProof;
  let shown;
  if (existsSync(what)) proof = JSON.parse(readFileSync(what, "utf8")) as MessageProof;
  else {
    const client = new SocialClient({ server: SERVER, sessions: memorySessions() });
    proof = await client.proof(Number(what));
    shown = (await client.messages(proof.signed.body.channel, { around: proof.message, limit: 2 })).messages.find((m) => m.id === proof.message);
    if (!shown) throw new Error("The server has a signature for this message but doesn't show the message.");
  }
  const { ok, steps } = await verifyProof(proof, shown);
  const { body, at, key } = proof.signed;
  const says = [body.text && JSON.stringify(body.text), body.sticker && `sticker ${body.sticker}`, body.card && `card ${JSON.stringify(body.card)}`].filter(Boolean).join(", ");
  console.log(`Message ${proof.message} in ${body.channel}\nfrom ${proof.author}\n${says}\nsigned ${new Date(at).toISOString()} by the author's clock, on ${proof.home}, with chat key ${key}\n`);
  for (const s of steps) console.log(`${s.ok ? "✓" : "✗"} ${s.what}`);
  if (!shown) console.log("\nThis file says what was signed. It can't say what the app shows.");
  console.log(ok ? "\nSigned by this account." : "\nNOT proven.");
  return ok;
}

try {
  process.exitCode = (await check()) ? 0 : 1;
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
