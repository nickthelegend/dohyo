/** The players of a scripted run: passkey accounts in their own browsers, and what each of them does with the chat. */
import "../packages/sdk/src/old-names.ts";
import type { BrowserContext, Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { SocialClient, memorySessions } from "../packages/sdk/dist/index.js";
import { noteScriptAccount, passkeyAddress } from "../scripts/lib.ts";
import { virtualAuthenticator } from "./authenticator.ts";
import { freeName } from "./names.ts";
import { waitText } from "./wait.ts";

export const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
export const out = process.argv[2];
if (!out || out.startsWith("--")) throw new Error(`usage: tsx ${process.argv[1]} <out-dir> [--keep=<file>]`);
const keep = process.argv.find((a) => a.startsWith("--keep="))?.slice(7);
mkdirSync(out, { recursive: true });
interface Kept {
  squad?: string;
  /** The number behind the names of the two people e2e/people.ts brought together, for its second part. */
  pair?: number;
  players: Record<string, { address: string; passkeys: unknown[] }>;
  /** Passkeys by the address they will have, from the moment they are made until their account is there. */
  begun?: Record<string, unknown>;
}
export const kept: Kept = keep && existsSync(keep) ? (JSON.parse(readFileSync(keep, "utf8")) as Kept) : { players: {} };
export const save = () => keep && writeFileSync(keep, JSON.stringify(kept), { mode: 0o600 });
const t0 = Date.now();
export const say = (who: string, what: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s [${who}] ${what}`);
/** Where a test speaks when it only tries the chat: at a fight that was over long ago. A room is where visitors read. */
export const QUIET = { path: "/clash/1", channel: "clash:1" };
export const DESK = { width: 1440, height: 900 };

export interface Player {
  /** What the others see: the name asked for, or with a number behind it. */
  name: string;
  page: Page;
  address: string;
  /** How often the passkey signed something, counted by the authenticator itself. */
  approvals(): number;
}
export async function player(ctx: BrowserContext, name: string): Promise<Player> {
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  page.on("pageerror", (e) => say(name, `pageerror ${e.message}`));
  const { cdp, authenticatorId } = await virtualAuthenticator(page);
  let signed = 0;
  cdp.on("WebAuthn.credentialAsserted", () => void signed++);
  const approvals = () => signed;
  const had = kept.players[name];
  await page.goto(`${WEB}/me`);
  await page.getByRole("button", { name: "Pick your name" }).click();
  if (had) {
    for (const credential of had.passkeys) await cdp.send("WebAuthn.addCredential", { authenticatorId, credential: credential as never });
    await page.evaluate(`localStorage.setItem("agon:name:${had.address}", ${JSON.stringify(name)})`);
    await page.getByRole("button", { name: "I already have a passkey" }).click();
    await waitText(page, "Room wallet", 90_000);
    say(name, `back as ${had.address}`);
    const called = (await new SocialClient({ server: process.env.DOHYO_SERVER ?? `${WEB}/api`, sessions: memorySessions() }).profile(had.address).catch(() => null))?.name;
    return { name: called || name, page, address: had.address, approvals };
  }
  // Its key is kept and its address is on the list of our own accounts before the account is on testnet.
  let listed = "";
  cdp.on("WebAuthn.credentialAdded", ({ credential }) => {
    listed = passkeyAddress(Buffer.from(credential.credentialId, "base64"));
    (kept.begun ??= {})[listed] = credential;
    save();
    noteScriptAccount(listed, "pnpm demo");
  });
  const called = await freeName(WEB, name);
  await page.getByLabel("Fighter name").first().fill(called);
  await page.getByRole("button", { name: /Create my passkey account/ }).first().click();
  await waitText(page, "Room wallet", 180_000);
  await page.waitForFunction("Object.values(localStorage).some((v) => /Funded /.test(v))", undefined, { timeout: 120_000 });
  const address = (await page.evaluate("Object.keys(localStorage).find((k) => k.startsWith('agon:activity:C')).slice(14)")) as string;
  if (address !== listed) throw new Error(`${name}'s account is ${address}, and ${listed || "nothing"} was put on the list`);
  delete kept.begun![address];
  kept.players[name] = { address, passkeys: (await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials };
  save();
  say(called, `account ${address}`);
  return { name: called, page, address, approvals };
}
/** How the app writes somebody's name after an @: with a line where a space was, as its list of names does. */
export const at = (p: Player) => `@${p.name.replace(/\s+/g, "_")}`;
export const fail = async (p: Player, what: string, e: unknown): Promise<never> => {
  await p.page.screenshot({ path: `${out}/failed-${p.name}.jpg`, type: "jpeg", quality: 80 });
  throw new Error(`[${p.name}] ${what}: ${(await p.page.locator(".toast").innerText().catch(() => "")) || (e as Error).message.slice(0, 600)}`);
};
/** The prompt that opens the chat, wherever it stands. */
export async function open(p: Player) {
  const b = p.page.getByRole("button", { name: "Use passkey" });
  await b.waitFor({ timeout: 40_000 }).catch((e) => fail(p, "no passkey button", e));
  await b.click();
  await p.page.locator(".writer textarea").waitFor({ timeout: 60_000 }).catch((e) => fail(p, "opening the chat", e));
  say(p.name, "chat open");
}
export async function type(p: Player, text: string) {
  const f = p.page.locator(".writer textarea");
  await f.pressSequentially(text, { delay: 12 });
  // On a phone Enter is a new line, and the arrow sends.
  if (await p.page.evaluate("matchMedia('(pointer: coarse)').matches")) await p.page.getByRole("button", { name: "Send", exact: true }).click();
  else await f.press("Enter");
  await p.page.locator(".msg:not(.sending) .say, .msg:not(.sending) .jumbo", { hasText: text.replace(/^@\S+ /, "") }).last().waitFor({ timeout: 20_000 }).catch((e) => fail(p, `saying "${text}"`, e));
}
/** Opens a channel of the squad on a desk, and waits until the text field is that channel's and not the last one's. */
export async function channel(p: Player, name: string) {
  await p.page.getByRole("link", { name: new RegExp(name) }).first().click({ timeout: 20_000 }).catch((e) => fail(p, `the channel ${name}`, e));
  await p.page.locator(`.writer textarea[placeholder$="#${name}"]`).waitFor({ timeout: 15_000 }).catch((e) => fail(p, `writing in ${name}`, e));
}
export async function sticker(p: Player, name: string) {
  await p.page.getByRole("button", { name: "Stickers and emoji" }).click();
  await p.page.getByRole("button", { name: `Send ${name}` }).first().click();
}
export const messageOf = (p: Player, text: string) => p.page.locator(".msg", { hasText: text }).last();
export async function bar(p: Player, text: string, button: string) {
  const m = messageOf(p, text);
  await m.hover();
  await m.getByRole("button", { name: button }).click();
}
