/**
 * The live demo, on Stellar testnet: three browser contexts, each with its own
 * passkey account (Chrome's CDP virtual authenticator: real P-256 keys and real
 * WebAuthn ceremonies, verified on chain by the OZ WebAuthn verifier).
 *
 *   1. Clash: Ada opens XLM up vs XLM down, Bo takes the other corner, 5 minutes.
 *   2. Room: both fund room wallets; Ada plays on a session key (no passkey
 *      prompt), Bo with his passkey; the keeper settles the round.
 *   3. Royale: Ada, Bo and Cy, assets dealt by drand, one knockout per boundary.
 *   4. Squad: the three form a 2-of-3 vault; Ada proposes a clash, Ada and Bo
 *      sign in their own browsers, the relay submits.
 *
 * Every tx hash the app records goes to scripts/.live/demo-<stamp>.json. No step
 * is simulated; a failure stops the run with the page's own error.
 *
 *   AGON_WEB=http://localhost:5190 pnpm tsx e2e/demo.ts [--headed] [--only clash,room,royale,squad]
 *
 * AGON_SERVER is the Agon server the web app talks to (default http://localhost:8787,
 * or http://localhost:$AGON_SERVER_PORT); keep it equal to the web build's VITE_AGON_SERVER.
 */
import { chromium, type Browser, type Page } from "@playwright/test";
import { writeFileSync, mkdirSync } from "node:fs";
import { virtualAuthenticator } from "./authenticator.ts";
import { waitText } from "./wait.ts";

const WEB = process.env.AGON_WEB ?? "http://localhost:5190";
const SERVER = (process.env.AGON_SERVER ?? `http://localhost:${process.env.AGON_SERVER_PORT ?? 8787}`).replace(/\/$/, "");
const headed = process.argv.includes("--headed");
const onlyArg = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const only = new Set((onlyArg ?? "clash,room,royale,squad").split(","));
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outFile = `scripts/.live/demo-${stamp}.json`;
const record: Record<string, unknown> = { started: new Date().toISOString(), web: WEB, steps: [] as unknown[] };
const steps = record.steps as { at: string; who: string; what: string; detail?: string }[];

function log(who: string, what: string, detail?: string) {
  const at = new Date().toISOString();
  steps.push({ at, who, what, detail });
  console.log(`${at.slice(11, 19)} [${who}] ${what}${detail ? " " + detail : ""}`);
  save();
}
function save() {
  mkdirSync("scripts/.live", { recursive: true });
  writeFileSync(outFile, JSON.stringify(record, null, 2));
}

interface Player {
  name: string;
  page: Page;
  address: string;
}

async function player(browser: Browser, name: string, x: number): Promise<Player> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${name}] pageerror ${e.message}`));
  await virtualAuthenticator(page);
  if (headed) await page.evaluate(`window.moveTo(${x}, 0)`).catch(() => undefined);
  await page.goto(`${WEB}/me`);
  await page.getByLabel("Fighter name").fill(name);
  await page.getByRole("button", { name: "Create my passkey account" }).click();
  await waitText(page, "Room wallet", 180_000);
  // The profile links the account on stellar.expert; the wallet tab lists its transactions.
  const href = (await page.locator('a[href*="/contract/C"]').first().getAttribute("href")) ?? "";
  const address = href.split("/").pop() ?? "";
  await page.getByRole("tab", { name: "Wallet & keys" }).click();
  await waitText(page, "Funded from testnet friendbot", 120_000);
  log(name, "passkey account created and funded", address);
  return { name, page, address };
}

/** Every tx the app recorded for this player (the /me activity list, from localStorage). */
async function activity(p: Player) {
  return (await p.page.evaluate(`JSON.parse(localStorage.getItem("agon:activity:${p.address}") ?? "[]")`)) as { label: string; hash: string; at: number; via: string }[];
}

async function errorShown(p: Player): Promise<string | null> {
  const t = await p.page.locator(".toast").innerText().catch(() => "");
  return t || null;
}

async function clickAndWait(p: Player, name: string | RegExp, until: string | RegExp, ms = 150_000) {
  await p.page.getByRole("button", { name }).first().click();
  try {
    return await waitText(p.page, until, ms);
  } catch (e) {
    throw new Error(`[${p.name}] after "${name}": ${(await errorShown(p)) ?? (e as Error).message.slice(0, 800)}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nowSec = () => Math.floor(Date.now() / 1000);

/** Waits until at least `need` seconds remain before the next 300 s boundary. */
async function roomInWindow(need: number) {
  const left = 300 - (nowSec() % 300);
  if (left < need) {
    console.log(`waiting ${left + 2}s for a fresh round window`);
    await sleep((left + 2) * 1000);
  }
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: !headed });
  const ada = await player(browser, "Ada", 0);
  const bo = await player(browser, "Bo", 640);
  const cy = only.has("royale") || only.has("squad") ? await player(browser, "Cy", 1280) : null;
  record.players = { Ada: ada.address, Bo: bo.address, Cy: cy?.address };
  save();

  // ---------------- Clash ----------------
  let clashPath = "";
  if (only.has("clash")) {
    await ada.page.goto(`${WEB}/play/clash`);
    await ada.page.getByRole("group", { name: "Stake" }).getByRole("button", { name: "2 XLM", exact: true }).click();
    await clickAndWait(ada, /Find a rival · 2 XLM/, /Waiting for a rival/);
    clashPath = new URL(ada.page.url()).pathname;
    log("Ada", "opened clash", clashPath);
    await bo.page.goto(`${WEB}${clashPath}`);
    await clickAndWait(bo, /Lock 2.00 XLM and fight/, /Bell in|Matched|Live/);
    log("Bo", "joined clash", clashPath);
  }

  // ---------------- Room ----------------
  if (only.has("room")) {
    for (const p of [ada, bo]) {
      await p.page.goto(`${WEB}/me`);
      await p.page.getByRole("tab", { name: "Wallet & keys" }).click();
      await clickAndWait(p, "Deposit", /Deposited 5 XLM/);
      log(p.name, "deposited 5 XLM to the room wallet");
    }
    await clickAndWait(ada, "Start a 2-hour session", /Session key added/);
    log("Ada", "added a Rooms session key (context rule scoped to the Rooms contract)");
    await roomInWindow(75);
    await ada.page.goto(`${WEB}/rooms/1`);
    await waitText(ada.page, "Room wallet");
    await ada.page.getByRole("button", { name: "Up", exact: true }).first().click();
    await clickAndWait(ada, /Bet 1 XLM Up/, /You're in/);
    log("Ada", "bet 1 XLM Up with the session key (no passkey prompt)");
    await bo.page.goto(`${WEB}/rooms/1`);
    await waitText(bo.page, "Room wallet");
    await bo.page.getByRole("button", { name: "Down", exact: true }).first().click();
    await clickAndWait(bo, /Bet 1 XLM Down/, /You're in/);
    log("Bo", "bet 1 XLM Down with his passkey");
  }

  // ---------------- Royale ----------------
  let royalePath = "";
  if (only.has("royale") && cy) {
    await ada.page.goto(`${WEB}/play/royale`);
    await ada.page.getByRole("group", { name: "Seats" }).getByRole("button", { name: "3", exact: true }).click();
    await ada.page.getByRole("button", { name: /Host · 1 XLM/ }).first().click();
    await ada.page.waitForURL(/\/royale\/\d+/, { timeout: 150_000 }).catch(async () => {
      throw new Error(`[Ada] royale did not open: ${(await errorShown(ada)) ?? "no page error"}`);
    });
    royalePath = new URL(ada.page.url()).pathname;
    log("Ada", "started royale", royalePath);
    for (const p of [bo, cy]) {
      await p.page.goto(`${WEB}${royalePath}`);
      await clickAndWait(p, /Enter for 1.00 XLM/, /Your fighter/);
      log(p.name, "entered royale", royalePath);
    }
  }

  // ---------------- Squad ----------------
  let squadPath = "";
  if (only.has("squad") && cy) {
    await ada.page.goto(`${WEB}/play/squads`);
    await ada.page.getByLabel("Squad name").fill("Iron Lotus");
    await clickAndWait(ada, "Start squad", /open slot/);
    squadPath = new URL(ada.page.url()).pathname;
    log("Ada", "formed squad", squadPath);
    for (const p of [bo, cy]) {
      await p.page.goto(`${WEB}${squadPath}`);
      await clickAndWait(p, "Join this squad", new RegExp(p.name));
      log(p.name, "joined squad");
    }
    await ada.page.goto(`${WEB}${squadPath}`);
    await clickAndWait(ada, "Deploy the vault", /Fund vault/, 120_000);
    log("Ada", "deployed the 2-of-3 vault");
    await ada.page.getByLabel("XLM to send to the vault").fill("5");
    await clickAndWait(ada, "Fund vault", /Sent 5 XLM to squad/i, 120_000).catch(async () => {
      await waitText(ada.page, /5\.00\s*XLM/, 60_000);
    });
    log("Ada", "funded the vault with 5 XLM");
    await ada.page.getByRole("button", { name: "Propose" }).click();
    await waitText(ada.page, /Proposal \w+ created/i, 60_000);
    log("Ada", "proposed: open a clash from the vault");
    await clickAndWait(ada, "Sign with my passkey", /1\/2 signed/, 120_000);
    log("Ada", "signed the proposal (1 of 2)");
    await bo.page.goto(`${WEB}${squadPath}`);
    await clickAndWait(bo, "Sign with my passkey", /\bsent\b/i, 180_000);
    log("Bo", "signed the proposal (2 of 2); relay submitted");
    const props = (await bo.page.evaluate(`fetch(${JSON.stringify(SERVER + squadPath + "/proposals")}).then(r => r.json())`)) as { hash?: string; status: string }[];
    record.squadProposal = props[0];
  }

  // ---------------- Outcomes ----------------
  if (clashPath) {
    await ada.page.goto(`${WEB}${clashPath}`);
    await waitText(ada.page, /You won|You lost|Draw|Dead heat|Void/, 15 * 60_000);
    log("Ada", "clash settled", (await ada.page.locator(".duel").innerText()).replace(/\s+/g, " ").slice(0, 200));
  }
  if (only.has("room")) {
    await ada.page.goto(`${WEB}/rooms/1`);
    await waitText(ada.page, /Up won|Down won|refunded/, 15 * 60_000);
    log("Ada", "room round settled");
  }
  if (royalePath) {
    await ada.page.goto(`${WEB}${royalePath}`);
    await waitText(ada.page, /Last one standing|Void|Cancelled/, 20 * 60_000);
    log("Ada", "royale finished", (await ada.page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 300));
  }

  record.activity = { Ada: await activity(ada), Bo: await activity(bo), Cy: cy ? await activity(cy) : [] };
  record.finished = new Date().toISOString();
  save();
  console.log(`saved ${outFile}`);
  await browser.close();
}

main().catch((e) => {
  record.error = String(e?.message ?? e);
  save();
  console.error(e);
  process.exit(1);
});
