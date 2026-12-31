/**
 * The live demo, on Stellar testnet: three browser contexts, each with its own
 * passkey account (Chrome's CDP virtual authenticator: real P-256 keys and real
 * WebAuthn ceremonies, verified on chain by the OZ WebAuthn verifier).
 *
 *   1. Clash: Ada opens XLM up vs XLM down for a friend, Bo takes the other corner, 5 minutes.
 *   2. Room: both fund room wallets; Ada plays on a session key (no passkey
 *      prompt), Bo with his passkey; the keeper settles the round.
 *   3. Royale: Ada, Bo and Cy, assets dealt by drand, one knockout per boundary.
 *   4. Squad: Ada starts it on chain and shares the invite link, Bo and Cy join, the
 *      contract deploys the 2-of-3 vault; Ada proposes a clash, Ada and Bo sign in
 *      their own browsers, the relay submits. House bots stay out of all of it.
 *
 * Every tx hash the app records goes to scripts/.live/demo-<stamp>.json. No step
 * is simulated; a failure stops the run with the page's own error.
 *
 *   pnpm start                   (in another terminal)
 *   pnpm demo [--headed] [--only=clash,room,royale,squad]
 *
 * DOHYO_WEB is where the app runs (default http://localhost:5190). DOHYO_SERVER is its API, if that isn't
 * DOHYO_WEB/api.
 */
import "../packages/sdk/src/old-names.ts";
import { chromium, type Browser, type Page } from "@playwright/test";
import { writeFileSync, mkdirSync } from "node:fs";
import { freeName } from "./names.ts";
import { virtualAuthenticator } from "./authenticator.ts";
import { waitText } from "./wait.ts";
import { shut } from "./shut.ts";

const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
const SERVER = (process.env.DOHYO_SERVER ?? `${WEB}/api`).replace(/\/$/, "");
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
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${name}] pageerror ${e.message}`));
  await virtualAuthenticator(page);
  if (headed) await page.evaluate(`window.moveTo(${x}, 0)`).catch(() => undefined);
  await page.goto(`${WEB}/me`);
  await page.getByRole("button", { name: "Pick your name" }).click();
  await page.getByLabel("Fighter name").first().fill(await freeName(WEB, name));
  await page.getByRole("button", { name: /Create my passkey account/ }).first().click();
  await waitText(page, "Room wallet", 180_000);
  // The transactions sheet lists what the account did, and the app keeps that list under its address.
  await page.waitForFunction("Object.keys(localStorage).some((k) => k.startsWith('agon:activity:C'))", undefined, { timeout: 60_000 });
  const address = (await page.evaluate("Object.keys(localStorage).find((k) => k.startsWith('agon:activity:C')).slice(14)")) as string;
  await page.getByRole("button", { name: "Transactions" }).click();
  await waitText(page, "Funded from testnet friendbot", 120_000);
  log(name, "passkey account created and funded", address);
  return { name, page, address };
}

/** Every tx the app recorded for this player (the /me activity list, from localStorage). */
async function activity(p: Player) {
  return (await p.page.evaluate(`JSON.parse(localStorage.getItem("agon:activity:${p.address}") ?? "[]")`)) as { label: string; hash: string; at: number; via: string }[];
}

/** Waits until the app has recorded a transaction with this label. */
async function recorded(p: Player, label: string) {
  for (let i = 0; i < 80; i++) {
    if ((await activity(p)).some((a) => a.label.includes(label))) return;
    await p.page.waitForTimeout(1500);
  }
  throw new Error(`[${p.name}] "${label}" never landed: ${(await errorShown(p)) ?? "no page error"}`);
}

async function errorShown(p: Player): Promise<string | null> {
  const t = await p.page.locator(".toast").innerText().catch(() => "");
  return t || null;
}

async function clickAndWait(p: Player, name: string | RegExp, until: string | RegExp, ms = 150_000, root = "body") {
  try {
    await p.page.getByRole("button", { name }).first().click();
    return await waitText(p.page, until, ms, root);
  } catch (e) {
    await p.page.screenshot({ path: outFile.replace(".json", ".jpg"), type: "jpeg", quality: 85 }).catch(() => undefined);
    throw new Error(`[${p.name}] after "${name}": ${(await errorShown(p)) ?? (e as Error).message.slice(0, 800)}`);
  }
}

/** Waits for the page that shows what a player just made. */
async function opened(p: Player, url: RegExp) {
  await p.page.waitForURL(url, { timeout: 150_000 }).catch(async () => {
    throw new Error(`[${p.name}] ${url} did not open: ${(await errorShown(p)) ?? "no page error"}`);
  });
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
    await ada.page.getByRole("group", { name: "Stake" }).getByRole("button", { name: "2 XLM each", exact: true }).click();
    await ada.page.getByRole("button", { name: /Change/ }).last().click();
    await ada.page.getByRole("group", { name: "Your rival" }).getByRole("button", { name: "A friend" }).click();
    await ada.page.getByRole("button", { name: "Done" }).click();
    await ada.page.getByRole("button", { name: /Challenge anyone/ }).first().click();
    await opened(ada, /\/clash\/\d+/);
    clashPath = new URL(ada.page.url()).pathname;
    log("Ada", "opened clash", clashPath);
    await bo.page.goto(`${WEB}${clashPath}`);
    await bo.page.getByRole("button", { name: /Lock 2.00 XLM and fight|Fight for 2 XLM/ }).click();
    await bo.page.waitForFunction("/\\byou\\b/i.test(document.querySelector('.stage')?.innerText ?? '')", undefined, { timeout: 120_000 }).catch(async () => {
      throw new Error(`[Bo] joining: ${(await errorShown(bo)) ?? "no page error"}`);
    });
    log("Bo", "joined clash", clashPath);
  }

  // ---------------- Room ----------------
  if (only.has("room")) {
    for (const p of [ada, bo]) {
      await p.page.goto(`${WEB}/me`);
      await p.page.getByRole("button", { name: "Room wallet" }).click();
      await p.page.getByRole("button", { name: "Deposit" }).click();
      await recorded(p, "Deposited 5 XLM");
      log(p.name, "deposited 5 XLM to the room wallet");
    }
    await ada.page.goto(`${WEB}/me#session`);
    await ada.page.getByRole("button", { name: "Start a 2-hour session" }).click();
    await recorded(ada, "Session key added");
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
    await ada.page.getByRole("group", { name: "Seats" }).getByRole("button", { name: "3 players", exact: true }).click();
    await ada.page.getByRole("button", { name: "More", exact: true }).last().click();
    await ada.page.getByRole("group", { name: "Empty seats" }).getByRole("button", { name: "Friends first" }).click();
    // Two friends still have to sit down, so leave them a full window.
    await ada.page.getByRole("group", { name: "Joining closes" }).getByRole("button", { name: "+10 min" }).click();
    await ada.page.getByRole("button", { name: "Done" }).click();
    await ada.page.getByRole("button", { name: "Host for 1 XLM" }).first().dblclick();
    await opened(ada, /\/royale\/\d+/);
    royalePath = new URL(ada.page.url()).pathname;
    log("Ada", "started royale", royalePath);
    for (const p of [bo, cy]) {
      await p.page.goto(`${WEB}${royalePath}`);
      await p.page.getByRole("button", { name: /Take a seat/ }).click({ timeout: 60_000 });
      await clickAndWait(p, /Enter for 1.00 XLM/, /Your fighter/);
      log(p.name, "entered royale", royalePath);
    }
  }

  // ---------------- Squad ----------------
  let squadPath = "";
  if (only.has("squad") && cy) {
    await ada.page.goto(`${WEB}/play/squads`);
    await ada.page.getByLabel("Squad name").fill("Iron Lotus");
    await ada.page.getByRole("button", { name: "Start squad" }).click();
    await opened(ada, /\/squads\/\d+/);
    squadPath = new URL(ada.page.url()).pathname;
    await ada.page.getByRole("button", { name: "Copy the invite link" }).click();
    const invite = String(await ada.page.evaluate("navigator.clipboard.readText()"));
    log("Ada", "started squad and copied its invite link", squadPath);
    for (const p of [bo, cy]) {
      await p.page.goto(invite);
      await p.page.getByRole("button", { name: "Join this squad" }).click({ timeout: 60_000 });
      await p.page.waitForFunction("!!document.querySelector('.key.you')", undefined, { timeout: 120_000 }).catch(async () => {
        throw new Error(`[${p.name}] joining the squad: ${(await errorShown(p)) ?? "no page error"}`);
      });
      log(p.name, "took a seat with the link");
    }
    await waitText(ada.page, "Fund vault", 60_000);
    log("Cy", "third seat: the contract deployed the 2-of-3 vault");
    await ada.page.getByLabel("XLM to send to the vault").fill("5");
    await ada.page.getByRole("button", { name: "Fund vault" }).click();
    await ada.page.waitForFunction("/5\\s*\\.00/.test(document.querySelector('.squad-money')?.innerText ?? '')", undefined, { timeout: 120_000 });
    log("Ada", "funded the vault with 5 XLM");
    await ada.page.locator(".srv-acts a", { hasText: /^Fight$/ }).or(ada.page.getByRole("button", { name: "Pick a fight" })).first().click(); // in the squad's list on a desk, under the vault on a phone
    await ada.page.getByRole("button", { name: "Propose", exact: true }).click();
    await ada.page.getByRole("button", { name: "Sign with my passkey" }).waitFor({ timeout: 60_000 });
    log("Ada", "proposed: open a clash from the vault");
    await clickAndWait(ada, "Sign with my passkey", /1\/2 signed/, 120_000);
    log("Ada", "signed the proposal (1 of 2)");
    await bo.page.goto(`${WEB}${squadPath}`);
    // A squad with a vault opens in its chat. What is waiting for a signature is marked on the vault beside it.
    await bo.page.getByRole("link", { name: /^Vault.*to sign/ }).click({ timeout: 60_000 });
    await clickAndWait(bo, "Sign with my passkey", /\bsent\b/i, 180_000, ".a-top");
    log("Bo", "signed the proposal (2 of 2); relay submitted");
    const props = (await bo.page.evaluate(`fetch(${JSON.stringify(SERVER + squadPath + "/proposals")}).then(r => r.json())`)) as { hash?: string; status: string }[];
    record.squadProposal = props[0];
  }

  // ---------------- Outcomes ----------------
  if (clashPath) {
    await ada.page.goto(`${WEB}${clashPath}`);
    await waitText(ada.page, /paid out|pot to \w|Dead heat|No price/, 21 * 60_000, ".stage");
    log("Ada", "clash settled", (await ada.page.locator(".stage").innerText()).replace(/\s+/g, " ").slice(0, 200));
  }
  if (only.has("room")) {
    await ada.page.goto(`${WEB}/rooms/1`);
    await ada.page.getByRole("button", { name: "Recent rounds" }).click({ timeout: 60_000 });
    await waitText(ada.page, /Up won|Down won|Refunded/, 15 * 60_000);
    log("Ada", "room round settled");
  }
  if (royalePath) {
    await ada.page.goto(`${WEB}${royalePath}`);
    if (only.size === 1) {
      // A dedicated royale run gets here before the deal. A full demo can arrive after settlement.
      await ada.page.locator(".round-plot polyline").first().waitFor({ state: "attached", timeout: 30 * 60_000 }); // hosted up to 25 minutes before the deal
      for (const width of [390, 1440]) {
        await ada.page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await ada.page.waitForFunction(() => {
          const box = document.querySelector(".round-plot svg")?.getBoundingClientRect();
          return box && box.width > innerWidth / 2 && box.width <= innerWidth && box.height >= 200 && document.documentElement.scrollWidth <= innerWidth;
        });
        await ada.page.screenshot({ path: outFile.replace(".json", `-royale-${width}.jpg`), fullPage: true });
      }
    }
    if ((await activity(ada)).filter((a) => a.label.startsWith("Started royale #")).length !== 1) throw Error("A double press should host one royale.");
    await waitText(ada.page, /You win|\w wins\b|Every entry went back/, 20 * 60_000);
    log("Ada", "royale finished", (await ada.page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 300));
  }

  record.activity = { Ada: await activity(ada), Bo: await activity(bo), Cy: cy ? await activity(cy) : [] };
  record.finished = new Date().toISOString();
  save();
  console.log(`saved ${outFile}`);
  await shut(browser);
}

main().catch((e) => {
  record.error = String(e?.message ?? e);
  save();
  console.error(e);
  process.exit(1);
});
