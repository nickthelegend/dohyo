/**
 * The name a new player picks, from the sheet to everybody else's screen, with real passkeys on testnet: it goes along
 * with the signature for the first quick bout, and nobody opens the chat. Two players meet, a stranger without an
 * account looks on, and then one of them asks for a name that the other one has by now. Needs a page (DOHYO_WEB) and a
 * server (DOHYO_SERVER) that has never heard of the two.
 *   tsx e2e/named.ts <folder for pictures> [--keep=<file>]
 */
import { chromium, type Page } from "@playwright/test";
import { TransactionBuilder, xdr, type Transaction } from "@stellar/stellar-sdk";
import { Agon, TESTNET, hostCall, isNamed, namedBy, server, statusOf } from "../packages/sdk/dist/index.js";
import { noteScriptAccount } from "../scripts/lib.ts";
import { clearCorner } from "./quick-parts.ts";
import { DESK, WEB, out, player, say, type Player } from "./players.ts";
import { freeName } from "./names.ts";

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const agon = new Agon();
let bad = 0;
const check = (ok: boolean, what: string) => {
  if (!ok) bad++;
  say(ok ? "ok" : "BAD", what);
};
const main = async (p: Page) => ((await p.evaluate("document.body.innerText")) as string).replace(/\s+/g, " ");
/** An address as the app shortens it, "CBUF…5PUD" or "…5PUD" on a phone. The contract's own has five letters on each side. */
const ADDRESS = /(?<![A-Z2-7])(?:[CG][A-Z2-7]{3})?…[A-Z2-7]{4}(?![A-Z2-7])/;
/** Waits until this screen says a name, and holds that it shows nobody by their address. */
async function shows(p: Page, who: string, names: string[], picture: string, wait = 30_000) {
  for (const name of names) await p.waitForFunction(`document.body.innerText.includes(${JSON.stringify(name)})`, undefined, { timeout: wait }).catch(() => undefined);
  const text = await main(p);
  await p.screenshot({ path: `${out}/${picture}.png` });
  check(names.every((n) => text.includes(n)) && !ADDRESS.test(text), `${who} reads ${names.join(" and ")}${ADDRESS.test(text) ? `, and an address: ${ADDRESS.exec(text)![0]}` : ""}`);
}
/** What this page's next call takes to the relay. */
const sent = (p: Page) => p.waitForRequest((r) => r.url().endsWith("/relay") && r.method() === "POST", { timeout: 90_000 }).then((r) => r.postDataJSON() as { named?: unknown });
async function picks(p: Player, name: string) {
  // As the sheet leaves it: these accounts were made earlier, and this server hasn't heard of them.
  await p.page.evaluate(`localStorage.setItem("agon:name:${p.address}", ${JSON.stringify(name)})`);
  await p.page.goto(`${WEB}/play/quick`);
}
const stage = (p: Page, ...is: string[]) => p.locator(is.map((x) => `.stage.quick.is-${x}`).join(", ")).first();

const chrome = await chromium.launch({ channel: "chrome", args: ["--mute-audio"] });
let failed: unknown;
const pages: Page[] = [];
try {
  const quiet = "try{localStorage.setItem('dohyo:tour','1')}catch{}";
  const enter = async (how: object) => {
    const c = await chrome.newContext(how);
    await c.addInitScript(quiet);
    return c;
  };
  const a = await player(await enter(PHONE), "Mio");
  const b = await player(await enter({ viewport: DESK }), "Toma");
  const guest = await (await enter({ viewport: DESK })).newPage();
  pages.push(a.page, b.page, guest);
  for (const p of [a, b]) noteScriptAccount(p.address, "pnpm demo");
  for (const p of [a, b]) await clearCorner(p.page, p.address);
  const [haru, emi] = [await freeName(WEB, "Haru"), await freeName(WEB, "Emi")];

  await picks(a, haru);
  const prompts = a.approvals();
  await a.page.getByRole("button", { name: "1 XLM each", exact: true }).click();
  const body = sent(a.page);
  await a.page.getByRole("button", { name: /Challenge a friend/ }).click();
  const { named } = await body;
  check(isNamed(named) && named.name === haru, `the call to the relay carries "${haru}"`);
  await a.page.waitForURL(/\/quick\/C[A-Z2-7]{55}\/\d+/, { timeout: 90_000 });
  check(a.approvals() - prompts === 1, `one passkey prompt opened the bout and gave the name (${a.approvals() - prompts})`);
  const path = new URL(a.page.url()).pathname;
  const n = Number(path.split("/")[3]);
  const [, hash] = (await a.page.evaluate(`(() => { const l = JSON.parse(localStorage.getItem("agon:activity:${a.address}")); return [l[0].label, l[0].hash]; })()`)) as [string, string];
  const tx = await server.getTransaction(hash);
  if (tx.status !== "SUCCESS") throw new Error(`the transaction that opened it is ${tx.status}`);
  const call = hostCall(TransactionBuilder.fromXDR(tx.envelopeXdr.toXDR("base64"), TESTNET.passphrase) as Transaction);
  check(isNamed(named) && namedBy(call.auth.map((e) => xdr.SorobanAuthorizationEntry.fromXDR(e, "base64")), named) === a.address, `the signature on testnet was made for that name: ${hash}`);

  // The rival comes by the link and hasn't been anywhere near the chat either.
  await b.page.goto(WEB + path);
  await stage(b.page, "open").waitFor({ timeout: 40_000 });
  await shows(b.page, "the rival, by the link,", [haru], "1-rival-desk");
  await b.page.evaluate(`localStorage.setItem("agon:name:${b.address}", ${JSON.stringify(emi)})`);
  await guest.goto(WEB + path);
  await stage(guest, "open").waitFor({ timeout: 40_000 });
  await b.page.reload();
  await stage(b.page, "open").waitFor({ timeout: 40_000 });
  await b.page.getByRole("button", { name: /Fight for 1 XLM/ }).click({ timeout: 40_000 });
  await stage(a.page, "drawing", "draw").waitFor({ timeout: 90_000 });
  await shows(a.page, "the opener, while the light runs,", [emi], "2-opener-phone", 25_000);
  await shows(guest, "a stranger without an account", [haru, emi], "3-stranger-desk", 25_000);
  for (const p of pages) await stage(p, "won", "even").waitFor({ timeout: 120_000 });
  await a.page.waitForTimeout(3_600);
  await shows(a.page, "the opener, at the end,", [emi], "4-end-phone");
  await shows(guest, "the stranger, at the end,", [haru, emi], "5-end-desk");
  for (const [p, who, size] of [[a.page, "the opener", "phone"], [guest, "the stranger", "desk"]] as const) {
    await p.getByRole("button", { name: "Details" }).first().click();
    await p.waitForTimeout(900);
    await shows(p, `${who}, under Details,`, [haru, emi], `6-details-${size}`);
    await p.goto(`${WEB}/play/quick`);
    await p.getByText("Last quick bouts").first().waitFor({ timeout: 30_000 });
    await p.waitForTimeout(1_500);
    const last = (await main(p)).split("Last quick bouts")[1]!.split(" XLM pot")[0]!;
    check(last.includes(haru) && last.includes(emi) && !ADDRESS.test(last), `${who}, on the list of the last bouts, reads "${last.trim()}"`);
    await p.screenshot({ path: `${out}/7-list-${size}.png` });
  }

  // Somebody else has it by now, and this page missed that: the server decides.
  await clearCorner(b.page, b.address);
  const third = await player(await enter(PHONE), "Third");
  pages.push(third.page);
  noteScriptAccount(third.address, "pnpm demo");
  await picks(third, haru);
  await third.page.getByRole("button", { name: "1 XLM each", exact: true }).click();
  await third.page.getByRole("button", { name: /Challenge a friend/ }).click();
  await third.page.waitForURL(/\/quick\/C[A-Z2-7]{55}\/\d+/, { timeout: 90_000 });
  await third.page.locator(".toast", { hasText: "That name is taken." }).waitFor({ timeout: 15_000 }).then(() => check(true, `"${haru}" is taken, and the page says so once the stake is in`), () => check(false, "nobody said that the name is taken"));
  await third.page.screenshot({ path: `${out}/8-taken-phone.png` });
  const kept = await third.page.evaluate(`localStorage.getItem("agon:name:${third.address}")`);
  check(kept === null, "and doesn't show it to them any longer");
  await guest.goto(WEB + new URL(third.page.url()).pathname);
  await stage(guest, "open").waitFor({ timeout: 40_000 });
  await guest.waitForTimeout(3_000);
  check(!(await main(guest)).includes(haru), "a stranger doesn't read it there either");
  await third.page.getByRole("button", { name: "Take it back" }).click();
  await third.page.locator(".off").waitFor({ timeout: 90_000 });
  const b1 = await agon.quick.get(a.address, n);
  say("all", `bout ${n}: ${statusOf(b1.status)}`);
} catch (e) {
  failed = e;
  console.error((e as Error).message.slice(0, 1500));
  for (const [i, p] of pages.entries()) await p.screenshot({ path: `${out}/failed-${i}.png` }).catch(() => undefined);
} finally {
  await chrome.close().catch(() => undefined);
}
console.log(failed || bad ? `FAILED (${bad} bad)` : "all of it holds: one signature, and everybody reads the name");
process.exit(failed || bad ? 1 : 0);
