/**
 * A solo player on testnet, with a second browser key for the squad vault,
 * by clicking the real pages. The passkey is Chrome's virtual authenticator (a real P-256 key and a real
 * WebAuthn ceremony, checked on chain). Prints how long each step took and every transaction the app sent.
 *
 *   pnpm start                       (in another terminal)
 *   pnpm test:browser [--shots=dir] [--width=390]
 */
import "../packages/sdk/src/old-names.ts";
import { chromium, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { virtualAuthenticator } from "./authenticator.ts";
import { freeName } from "./names.ts";
import { waitText } from "./wait.ts";
import { Agon, TESTNET, returnOf, statusOf, xlmBalance } from "../packages/sdk/src/index.ts";
import { fillAlone } from "./squad-seats.ts";
import { noteScriptAccount } from "../scripts/lib.ts";
import { shut } from "./shut.ts";

const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const shots = arg("shots");
const width = Number(arg("width") ?? 1440);
if (shots) mkdirSync(shots, { recursive: true });

const t0 = Date.now();
const steps: { step: string; seconds: number }[] = [];
const errors: string[] = [];
let last = t0;
function done(step: string) {
  const now = Date.now();
  steps.push({ step, seconds: Math.round((now - last) / 1000) });
  console.log(`${String(Math.round((now - t0) / 1000)).padStart(4)} s  ${step} (${Math.round((now - last) / 1000)} s)`);
  last = now;
}
async function shot(page: Page, name: string) {
  if (!shots) return;
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${shots}/${name}-${width}.jpg`, type: "jpeg", quality: 88 });
  await page.screenshot({ path: `${shots}/${name}-${width}-full.jpg`, type: "jpeg", quality: 80, fullPage: true });
}
const go = (page: Page, path: string) => page.goto(WEB + path, { waitUntil: "domcontentloaded" });

/** Capture the inbox response to the tap, including the actual transaction hash after relay. */
async function tapVote(page: Page, squad: string, button: string) {
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && new RegExp(`/squads/${squad}/proposals/[^/]+$`).test(new URL(r.url()).pathname), { timeout: 150_000 }),
    page.getByRole("button", { name: button, exact: true }).click({ timeout: 90_000 }),
  ]);
  const vote = await response.json() as { status: string; hash?: string; error?: string; signers: string[] };
  if (!response.ok() || vote.status === "failed") throw new Error(vote.error ?? "The vote failed.");
  return vote;
}

const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: width < 600 ? 2 : 1, hasTouch: width < 600 });
const page = await ctx.newPage();
page.on("pageerror", (e) => errors.push(e.message));
let blockingRpc = false;
page.on("console", (m) => {
  if (blockingRpc && m.location().url.startsWith(TESTNET.rpcUrl)) return;
  if (m.type() === "error") errors.push(m.text().slice(0, 200));
});
await virtualAuthenticator(page, "pnpm test:browser");
try {
  // 1. The headline: from a cold page to a matched fight. The name is asked once, when the player acts.
  // Two addresses people type: /app is Home, /squads is the squads page.
  await go(page, "/app");
  await page.waitForURL(`${WEB}/home`, { timeout: 60_000 });
  const fightButton = page.getByRole("button", { name: /^Fight Iwao/ });
  await fightButton.dblclick({ timeout: 60_000 });
  await page.getByLabel("Fighter name").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await fightButton.click();
  await page.getByLabel("Fighter name").fill(await freeName(WEB, "Ada"));
  await shot(page, "alone-name");
  await page.getByRole("button", { name: "Create my passkey account" }).click();
  await page.waitForURL(/\/clash\/\d+/, { timeout: 180_000 });
  const fight = page.url();
  const countWrites = (prefix: string) => page.evaluate((prefix) =>
    Object.keys(localStorage).filter((k) => k.startsWith("agon:activity:"))
      .flatMap((k) => JSON.parse(localStorage.getItem(k)!)).filter((a) => a.label.startsWith(prefix)).length, prefix);
  done(`a name made an account and opened ${new URL(fight).pathname}`);
  await waitText(page, /starts in|to the bell|bell/i, 60_000);
  await page.waitForFunction("document.querySelector('.stage')?.innerText.includes('Iwao')", undefined, { timeout: 60_000 });
  done("Iwao took the other corner");
  if (await countWrites("Opened fight #") !== 1) throw Error("Expected exactly one fight.");
  await shot(page, "alone-clash");

  // A lost RPC at startup must not turn a returning player into a visitor.
  const rpc = (url: URL) => url.href.startsWith(TESTNET.rpcUrl);
  blockingRpc = true;
  await page.route(rpc, (route) => route.abort());
  await go(page, "/home");
  await page.getByText(/Stellar isn’t answering/).waitFor();
  if (await page.getByRole("button", { name: "Sign in", exact: true }).count()) throw Error("Lost the returning player.");
  await page.waitForTimeout(5_000);
  await page.unroute(rpc);
  blockingRpc = false;
  await page.getByRole("link", { name: "Your account balance" }).first().waitFor({ timeout: 60_000 });
  done("recovered the saved wallet after an RPC outage");

  // 2. A room round while the clash runs.
  await go(page, "/rooms/1");
  await page.getByRole("button", { name: "Deposit 5 XLM" }).dblclick({ timeout: 60_000 });
  await page.getByRole("button", { name: "Bet 1 XLM Up" }).dblclick({ timeout: 90_000 });
  await waitText(page, "You're in", 90_000);
  const roomWrites = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("agon:activity:"))
    .flatMap((k) => JSON.parse(localStorage.getItem(k)!)).filter((a) => /^(Deposited|Bet )/.test(a.label)).length);
  if (roomWrites !== 2) throw Error("Expected one deposit and one bet.");
  done("bet a room round");
  await shot(page, "alone-room");

  // 3. A squad vault with one bot and a second key, and a fight the vault opens.
  await go(page, "/squads");
  await page.waitForURL(`${WEB}/play/squads`, { timeout: 60_000 });
  await page.getByLabel("Squad name").fill("Night Owls");
  await page.getByRole("button", { name: "Start squad" }).dblclick();
  await page.waitForURL(/\/squads\/\d+/, { timeout: 90_000 });
  done("started a squad on chain");
  if (await countWrites("Started squad #") !== 1) throw Error("Expected exactly one squad.");
  await shot(page, "alone-squad-forming");
  // A desk opens the vault beside the squad's channels. A phone shows the channels first, and the seats are one tap further.
  if (width < 900) await page.getByRole("link", { name: "Fill the seats" }).click();
  const squad = await fillAlone(page);
  noteScriptAccount(squad.second, "pnpm test:browser");
  done(`squad #${squad.id} opened with one bot and the founder’s second key`);
  await page.getByRole("button", { name: "Fund vault" }).dblclick();
  await page.waitForFunction("/5\\s*\\.00/.test(document.querySelector('.squad-money')?.innerText ?? '')", undefined, { timeout: 90_000 });
  await page.locator(".srv-acts a", { hasText: /^Fight$/ }).or(page.getByRole("button", { name: "Pick a fight" })).first().click(); // in the squad's list on a desk, under the vault on a phone
  await page.getByRole("button", { name: "Anyone", exact: true }).click();
  await page.getByRole("button", { name: "Propose", exact: true }).click();
  const opened = await tapVote(page, squad.id, "Sign with my passkey");
  if (!opened.hash || opened.signers.join() !== [squad.founder, squad.bot].join()) throw new Error("The bot should follow the passkey.");
  const squadFight = await returnOf<bigint>(opened.hash);
  await waitText(page, "sent", 120_000, ".a-top");
  done(`the vault opened clash #${squadFight} in ${opened.hash}`);
  await shot(page, "alone-squad");

  // Leave a real opening vote unsigned. It should expire while the two fights run.
  await page.locator(".srv-acts a", { hasText: /^Fight$/ }).or(page.getByRole("button", { name: "Pick a fight" })).first().click();
  await page.getByRole("button", { name: "Anyone", exact: true }).click();
  await page.getByRole("button", { name: "Propose", exact: true }).dblclick();
  await page.getByRole("button", { name: "Sign with my passkey" }).waitFor({ timeout: 60_000 });

  // 4. The season pot.
  await go(page, "/leaderboard");
  await page.getByRole("button", { name: "Add to the pot" }).click({ timeout: 60_000 });
  await page.getByRole("button", { name: /^Add \d+ XLM$/ }).dblclick();
  await page.waitForFunction("Object.keys(localStorage).some((k) => k.startsWith('agon:activity:') && localStorage.getItem(k).includes('tournament pot'))", undefined, { timeout: 90_000 });
  if (await countWrites("Added ") !== 1) throw Error("Expected exactly one prize contribution.");
  done("added to the season pot");
  await shot(page, "alone-season");

  // 5. The bell: Reflector decides, the contract pays, and the rematch is one tap.
  await page.goto(fight, { waitUntil: "domcontentloaded" });
  // Up to nine and a half minutes to the first bell, five to the last, and one or two for the keeper.
  await page.getByRole("button", { name: "Rematch" }).waitFor({ timeout: 1_080_000 });
  done("Reflector decided and the contract paid");
  await shot(page, "alone-decided");
  await page.getByRole("button", { name: "Rematch" }).dblclick();
  await page.waitForURL((u) => /\/clash\/\d+/.test(u.pathname) && u.href !== fight, { timeout: 120_000 });
  if (await countWrites("Opened fight #") !== 2) throw Error("Expected one original fight and one rematch.");
  done(`rematch open at ${new URL(page.url()).pathname}`);
  await go(page, "/me");
  await page.waitForTimeout(6000);
  await shot(page, "alone-me");

  // 6. Read the actual vault fight, not the player's earlier verdict. A stale refund did not decide a fight.
  const agon = new Agon();
  const until = Date.now() + 1_080_000;
  for (;;) {
    const c = await agon.clash.get(squadFight);
    if (c.creator !== squad.vault || Date.now() > until || c.stale || statusOf(c.status) === "Cancelled") throw new Error("The squad fight did not settle.");
    if (c.joiner && ["Settled", "Refunded"].includes(statusOf(c.status))) break;
    await page.waitForTimeout(5_000);
  }
  done(`squad fight #${squadFight} settled with a rival`);

  // 7. The passkey alone leaves the payout pending. Only the next tap supplies the other key.
  await page.goto(squad.url);
  await page.locator(".vote.is-failed").getByText("Vote expired", { exact: true }).first().waitFor({ timeout: 16 * 60_000 });
  if (await page.getByRole("button", { name: "Sign with my passkey" }).count()) throw Error("An expired vote still asks for a key.");
  if (await page.getByText("No fight yet", { exact: true }).count()) throw Error("The vault forgot its fight.");
  const before = await xlmBalance(squad.vault);
  const pending = await tapVote(page, squad.id, "Withdraw all test XLM");
  if (!before || pending.status !== "collecting" || pending.signers.join() !== squad.founder) throw new Error("Expected one passkey signature.");
  await page.reload();
  await page.getByRole("button", { name: "Sign with second key" }).waitFor({ timeout: 60_000 });
  if (await xlmBalance(squad.vault) !== before) throw new Error("The vault moved before the second tap.");
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("The vote scrolls sideways.");
  const paid = await tapVote(page, squad.id, "Sign with second key");
  if (!paid.hash || paid.signers.join() !== [squad.founder, squad.second].join() || await xlmBalance(squad.vault) !== 0n) throw new Error("The two member keys did not pay out.");
  done(`passkey and second key paid out in ${paid.hash}`);
} catch (e) {
  await page.screenshot({ path: `${shots ?? "."}/alone-failed.png` }).catch(() => undefined);
  throw e;
} finally {
  const sent = (await page
    .evaluate("Object.keys(localStorage).filter((k) => k.startsWith('agon:activity:')).flatMap((k) => JSON.parse(localStorage.getItem(k)))")
    .catch(() => [])) as { label: string; hash: string }[];
  mkdirSync("scripts/.live", { recursive: true });
  const file = `scripts/.live/alone-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.json`;
  writeFileSync(file, JSON.stringify({ web: WEB, steps, sent, errors }, null, 2));
  for (const s of sent) console.log(`      ${s.hash}  ${s.label}`);
  console.log(`page errors: ${errors.length}${errors.length ? "\n  " + [...new Set(errors)].join("\n  ") : ""}\nsaved ${file}`);
  await shut(browser);
}
