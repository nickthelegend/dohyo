/**
 * The chat key in a real Chrome: one passkey approval opens the chat, the key can't be taken out of the browser, it is
 * still there after a reload without asking again, and signing out leaves nothing behind.
 *
 *   pnpm start                        (in another terminal)
 *   npx tsx e2e/chat-key.ts <out-dir>
 */
import "../packages/sdk/src/old-names.ts";
import { chromium, type Page } from "@playwright/test";
import { noteScriptAccount } from "../scripts/lib.ts";
import { SocialClient, memorySessions, verifyProof } from "../packages/sdk/dist/index.js";
import { DESK, QUIET, WEB, open, out, player, say, type } from "./players.ts";
import { shut } from "./shut.ts";

function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(`It doesn't hold: ${what}`);
  console.log(`  ✓ ${what}`);
}
/** What the browser has kept, as the page itself could read it, and what happens when it tries to take the key out. */
const kept = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, no) => {
      const o = indexedDB.open("agon-social");
      [o.onsuccess, o.onerror] = [() => ok(o.result), () => no(o.error)];
    });
    if (!db.objectStoreNames.contains("sessions")) return [];
    const rows = await new Promise<{ session: { account: string }; kept: { pair?: CryptoKeyPair; seed?: Uint8Array } }[]>((ok, no) => {
      const r = db.transaction("sessions").objectStore("sessions").getAll();
      [r.onsuccess, r.onerror] = [() => ok(r.result), () => no(r.error)];
    });
    db.close();
    return Promise.all(
      rows.map(async ({ session, kept }) => {
        const key = kept.pair?.privateKey;
        const taken: string[] = [];
        for (const format of ["pkcs8", "jwk", "raw"] as const) if (key) await crypto.subtle.exportKey(format, key).then(() => taken.push(format), () => undefined);
        return { account: session.account, seed: !!kept.seed, algorithm: key?.algorithm.name, extractable: key?.extractable, uses: key?.usages, taken };
      }),
    );
  });

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const p = await player(await browser.newContext({ viewport: DESK }), "Kai");
    noteScriptAccount(p.address, "e2e/chat-key.ts");
    const before = p.approvals();
    await p.page.goto(WEB + QUIET.path);
    await open(p);
    check(p.approvals() === before + 1, "one passkey approval opens the chat");
    const first = `hello from Chrome ${Date.now() % 100_000}`;
    await type(p, first);
    const [k, ...others] = await kept(p.page);
    say("Kai", JSON.stringify(k));
    check(k && !others.length && k.account === p.address, "the browser keeps one chat key, for this account");
    check(k.algorithm === "Ed25519" && k.uses?.join() === "sign", "it is an Ed25519 key that can only sign");
    check(k.extractable === false && !k.seed && !k.taken.length, "the page can't take it out, in any format");

    // Somebody else, with no session, checks who wrote it.
    const reader = new SocialClient({ server: process.env.DOHYO_SERVER ?? `${WEB}/api`, sessions: memorySessions() });
    const m = (await reader.messages(QUIET.channel)).messages.findLast((x) => x.text === first);
    check(m?.signed && m.author === p.address, "the server has the message as signed by this account");
    const proof = await verifyProof(await reader.proof(m.id), m);
    check(proof.steps.every((s) => s.ok), `anybody can check that: ${proof.steps.length} of ${proof.steps.length} steps hold`);

    await p.page.reload();
    await p.page.locator(".writer textarea").waitFor({ timeout: 60_000 });
    await type(p, `${first}, still here`);
    check(p.approvals() === before + 1, "after a reload the chat is open, without another approval");
    await p.page.screenshot({ path: `${out}/chat-key.jpg`, type: "jpeg", quality: 88 });

    await p.page.goto(`${WEB}/settings`);
    await p.page.getByRole("button", { name: "Sign out", exact: true }).click({ timeout: 60_000 });
    await p.page.waitForTimeout(3_000);
    check(!(await kept(p.page)).length, "signing out removes the key from the browser");
    console.log(JSON.stringify({ account: p.address, message: m.id }));
  } finally {
    await shut(browser);
  }
}
main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
