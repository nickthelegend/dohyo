/**
 * Screenshots of every route, signed out and signed in, at 1440 and 390 px, plus the QA numbers that go
 * with them (horizontal overflow, words cut off or out of their box, console and page errors, contrast, text size, touch targets). The signed-in pass creates one real passkey
 * account on testnet with Chrome's virtual authenticator.
 *
 *   DOHYO_WEB=http://localhost:5190 npx tsx e2e/shots.ts <out-dir> [--only=home,play] [--signed-in] [--widths=1440,390] [--phone=664] [--dpr=2]
 */
import "../packages/sdk/src/old-names.ts";
import { chromium, type BrowserContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { AUDIT, LAPS } from "./audit.ts";
import { virtualAuthenticator } from "./authenticator.ts";
import { freeName } from "./names.ts";
import { waitText } from "./wait.ts";
import { shut } from "./shut.ts";

const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
const out = process.argv[2];
if (!out || out.startsWith("--")) throw new Error("usage: tsx e2e/shots.ts <out-dir> [--only=a,b] [--signed-in]");
mkdirSync(out, { recursive: true });
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const only = arg("only")?.split(",");
const signedIn = process.argv.includes("--signed-in");
/** How high a phone's page is: 844 is the whole screen of one, 664 is what the browser's bars leave of it. */
const phone = Number(arg("phone") ?? 844);
const widths = (arg("widths") ?? "1440,390").split(",").map(Number);
const SQUAD = arg("squad") ?? process.env.DOHYO_SHOT_SQUAD ?? "";

const ROUTES: [string, string][] = [
  ["landing", "/"],
  ["home", "/home"],
  ["play", "/play"],
  ["play-clash", "/play/clash"],
  ["play-rooms", "/play/rooms"],
  ["play-royale", "/play/royale"],
  ["play-squads", "/play/squads"],
  ["clash-4", "/clash/4"],
  ["clash-8", "/clash/8"],
  ["rooms-1", "/rooms/1"],
  ["royale-4", "/royale/4"],
  ...(SQUAD ? ([["squad", `/squads/${SQUAD}`]] as [string, string][]) : []),
  ["me", "/me"],
  ["player", "/u/CB63TYEG2UBC6OBSZXEK6GQGWCHTV53DIXQZYB72GLQAMD7LUYSER6U6"],
  ["leaderboard", "/leaderboard"],
  ["calls", "/calls"],
  ["practice", "/practice"],
  ["chats", "/chats"],
  ["notices", "/notices"],
  ["search", "/search"],
  ["settings", "/settings"],
  ["help", "/help"],
  ["404", "/nowhere/at-all"],
  ...((arg("extra") ?? "").split(",").filter(Boolean).map((x) => x.split("=") as [string, string])),
];

async function shoot(ctx: BrowserContext, w: number, tag: string) {
  const page = await ctx.newPage();
  await page.setViewportSize({ width: w, height: w < 600 ? phone : 900 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console ${m.text().slice(0, 200)}`));
  for (const [name, path] of ROUTES) {
    if (only && !only.includes(name)) continue;
    errors.length = 0;
    await page.goto(WEB + path, { waitUntil: "domcontentloaded" });
    // Keep the renderer busy while the testnet reads land, then settle.
    for (let i = 0; i < 9; i++) {
      await page.waitForTimeout(1000);
      await page.evaluate("1");
    }
    // A picture in the wrong font is worse than none.
    const missing = await page.evaluate("document.fonts.ready.then((f) => [...f].filter((x) => x.status === 'error').map((x) => x.family + ' ' + x.unicodeRange.slice(0, 12)))");
    if ((missing as string[]).length) throw new Error(`${name} at ${w}: fonts didn't load: ${(missing as string[]).join(", ")}`);
    const over = await page.evaluate("document.documentElement.scrollWidth - innerWidth");
    const file = `${out}/${name}${tag}-${w}.jpg`;
    await page.screenshot({ path: file, type: "jpeg", quality: 88 });
    const { lap, hid, tight, bent } = (await page.evaluate(LAPS)) as Record<"lap" | "hid" | "tight" | "bent", string[]>;
    for (const [what, list] of [["on each other", lap], ["words under something", hid], ["no gap", tight], ["out of shape", bent]] as const) if (list.length) console.log(`   ${what}: ${list.slice(0, 8).join("; ")}`);
    // Reveal-on-scroll items only appear once they have been on screen.
    await page.evaluate("(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } scrollTo(0, 0); })()");
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/${name}${tag}-${w}-full.jpg`, type: "jpeg", quality: 80, fullPage: true });
    console.log(`${name}${tag}-${w}: overflow ${over}, errors ${errors.length}${errors.length ? " " + errors.slice(0, 3).join(" | ") : ""}`);
    const a = (await page.evaluate(AUDIT)) as Record<"wide" | "cut" | "spill" | "low" | "tiny" | "small", [string, string][]>;
    for (const k of ["wide", "cut", "spill", "low", "tiny", "small"] as const) if (a[k].length) console.log(`   ${k}: ${a[k].slice(0, 12).map(([t, v]) => `"${t}" ${v}`).join(", ")}`);
  }
  await page.close();
}

async function signIn(ctx: BrowserContext): Promise<Page> {
  const page = await ctx.newPage();
  await virtualAuthenticator(page, "e2e/shots.ts");
  await page.goto(`${WEB}/me`);
  await page.getByRole("button", { name: "Pick your name" }).click();
  await page.getByLabel("Fighter name").first().fill(await freeName(WEB, "Ada"));
  await page.getByRole("button", { name: /Create my passkey account/ }).first().click();
  await waitText(page, "Room wallet", 180_000);
  await page.waitForTimeout(4000);
  return page;
}

const browser = await chromium.launch({ channel: "chrome" });
for (const w of widths) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w < 600 ? phone : 900 }, deviceScaleFactor: Number(arg("dpr") ?? (w < 600 ? 2 : 1)), hasTouch: w < 600 });
  let keep: Page | null = null;
  if (signedIn) keep = await signIn(ctx);
  await shoot(ctx, w, signedIn ? "-in" : "");
  await keep?.close();
  await ctx.close();
}
await shut(browser);
