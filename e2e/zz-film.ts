/**
 * rec.mts <take>: records one take of Dohyo's 5-minute film (../SCRIPT.md). The recorder is Zinuk's, which was Lathra's.
 * live.sh copies it into <repo>/e2e and runs it there. Chrome's own frames by their own times, 60 a second, straight into the
 * Mac's video encoder; the whole picture is the page, 1920 x 1080. Pointer and speed are the film's, all else is the page's.
 * Everybody has a browser folder of their own in $PEOPLE, with the passkey beside it, outside every repository. Neither is ever printed.
 * A new passkey gets an id that was drawn beforehand (accounts.mts), so its account is on the list of our own before it exists.
 * Clips and marks go to $RAW, what one take leaves for the next (addresses, numbers, hashes) to $RAW/film.json.
 * Copyright (c) 2026 Nivesh Gajengi. MIT License.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { noteScriptAccount, passkeyAddress } from "../scripts/lib.ts";
import { freeName } from "./names.ts";
import { sendAsItIs, sender } from "./zz-half.ts";

const { PEOPLE, RAW, PLAN } = process.env as Record<string, string>;
const WEB = process.env.DOHYO_WEB!, take = process.argv[2]!, LIVE = WEB.startsWith("https://dohyo-stellar.vercel.app");
for (const d of [PEOPLE!, RAW!, `${RAW}/stills`]) mkdirSync(d, { recursive: true });
const T0 = Date.now(), sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const say = (m: string) => console.log(`${((Date.now() - T0) / 1000).toFixed(1).padStart(6)}s  ${m}`);
setTimeout(() => (console.log("DEADLINE"), process.exit(1)), Number(process.env.LIMIT ?? 295) * 1000).unref(); // a ticket is five minutes; the live fight's one turn has its own limit
const FILM = `${RAW}/film.json`;
export const film: Record<string, any> = existsSync(FILM) ? JSON.parse(readFileSync(FILM, "utf8")) : {};
const keep = (o: object) => writeFileSync(FILM, JSON.stringify(Object.assign(film, o), null, 1));
const errors: string[] = [], contexts: BrowserContext[] = [];

type Rect = { x: number; y: number; width: number; height: number };
type Size = { w: number; h: number; dsf: number };
/** The two windows of the film. Both draw 1920 x 1080. */
const NEAR: Size = { w: 1024, h: 576, dsf: 1.875 }, WIDE: Size = { w: 1440, h: 810, dsf: 4 / 3 };
/** The landing's first screen is at least 620 high: in the small window either the logo or the two names are cut. This one shows both. */
const DOOR: Size = { w: 1152, h: 648, dsf: 5 / 3 };
/** Somebody's phone: its own picture, laid beside or over the other in the cut. */
const PHONE: Size = { w: 500, h: 900, dsf: 1.2 };

/** Somebody in the film: their browser, their passkey, a hand and a recorder. `role`: which of the drawn ids is theirs when the account is made. */
async function person(who: string, size: Size, role?: string) {
  const secret = `${PEOPLE}/${who}.json`;
  const mine: { address?: string; passkeys: any[] } = existsSync(secret) ? JSON.parse(readFileSync(secret, "utf8")) : { passkeys: [] };
  const store = () => writeFileSync(secret, JSON.stringify(mine), { mode: 0o600 });
  const ctx = await chromium.launchPersistentContext(`${PEOPLE}/${who}`, {
    channel: "chrome", headless: true, viewport: null, colorScheme: "dark", locale: "en-US", timezoneId: "UTC",
    args: [`--force-device-scale-factor=${size.dsf}`, "--mute-audio", "--hide-scrollbars"],
  });
  contexts.push(ctx);
  let authenticator: { cdp: any; id: string } | undefined;
  await ctx.exposeFunction("filmId", async (made: string) => {
    if (mine.passkeys.length || !role) return made;
    const { cdp, id: authenticatorId } = authenticator!, b64 = (s: string) => Buffer.from(s, "base64url").toString("base64");
    const plan = (JSON.parse(readFileSync(PLAN!, "utf8")) as { role: string; credentialId: string; address: string; used?: string }[]);
    const next = LIVE ? plan.find((x) => x.role === role && !x.used) : undefined;
    if (LIVE && !next) throw new Error(`no drawn id is left for ${role}`);
    const { credential } = await cdp.send("WebAuthn.getCredential", { authenticatorId, credentialId: b64(made) });
    const id = next?.credentialId ?? made, address = passkeyAddress(Buffer.from(id, "base64url"));
    if (next && next.address !== address) throw new Error("the drawn id gives another address");
    if (next) {
      await cdp.send("WebAuthn.removeCredential", { authenticatorId, credentialId: credential.credentialId });
      await cdp.send("WebAuthn.addCredential", { authenticatorId, credential: { ...credential, credentialId: b64(id) } });
      next.used = `${who}, ${new Date().toISOString()}`;
      writeFileSync(PLAN!, JSON.stringify(plan, null, 1) + "\n");
    } else noteScriptAccount(address, "pnpm demo");
    mine.address = address;
    mine.passkeys = [{ ...credential, credentialId: b64(id) }];
    store();
    say(`account  ${who} will be ${address}`);
    return id;
  });
  // The small window has its menu folded, with the page's own switch for it.
  if (size === NEAR) await ctx.addInitScript("try { localStorage.setItem('agon:sidebar', 'collapsed') } catch {}");
  await ctx.addInitScript("globalThis.__name ??= (f) => f"); // tsx names the functions it sends; the page doesn't know that helper
  await ctx.addInitScript(() => {
    if (window !== top) return;
    Clipboard.prototype.writeText = async (t: string) => void ((window as any).copied = t); // stays in this page, off the Mac's clipboard
    const real = CredentialsContainer.prototype.create;
    CredentialsContainer.prototype.create = async function (o?: CredentialCreationOptions) {
      const c = (await real.call(this, o)) as any;
      if (c?.type !== "public-key") return c;
      const id: string = await (window as any).filmId(c.id);
      if (id === c.id) return c;
      const to = Uint8Array.from(atob(id.replaceAll("-", "+").replaceAll("_", "/")), (x) => x.charCodeAt(0)), was = new Uint8Array(c.rawId), r = c.response;
      const swap = (b: ArrayBuffer) => {
        const a = new Uint8Array(b.slice(0));
        for (let i = 0; i + was.length <= a.length; i++) if (was.every((x, k) => a[i + k] === x)) return a.set(to, i), a.buffer;
        throw new Error("the passkey's id isn't in there");
      };
      return {
        id, rawId: to.buffer, type: c.type, authenticatorAttachment: c.authenticatorAttachment, getClientExtensionResults: () => c.getClientExtensionResults(),
        response: { clientDataJSON: r.clientDataJSON, attestationObject: swap(r.attestationObject), getAuthenticatorData: () => swap(r.getAuthenticatorData()), getPublicKey: () => r.getPublicKey(), getPublicKeyAlgorithm: () => r.getPublicKeyAlgorithm(), getTransports: () => r.getTransports() },
      } as never;
    };
    const make = () => {
      const d = document.createElement("div");
      d.setAttribute("aria-hidden", "true");
      d.id = "film-hand";
      d.style.cssText = "position:fixed;left:0;top:0;width:24px;height:24px;z-index:2147483647;pointer-events:none;transform:translate(-80px,-80px);filter:drop-shadow(0 2px 4px rgba(0,0,0,.6))";
      d.innerHTML = '<svg width="24" height="24" viewBox="0 0 26 26"><path d="M4 2.5V20.5L8.9 16.2 12 23.2 15.2 21.8 12.1 14.9 18.6 14.6Z" fill="#fff" stroke="#05080a" stroke-width="1.2" stroke-linejoin="round"/></svg>';
      document.documentElement.append(d);
      let x = -80, y = -80, s = 1;
      const put = () => (d.style.transform = `translate(${x - 3.4}px,${y - 2}px) scale(${s})`);
      addEventListener("mousemove", (e) => ((x = e.clientX), (y = e.clientY), put()), true);
      addEventListener("mousedown", () => ((s = 0.82), put()), true);
      addEventListener("mouseup", () => ((s = 1), put()), true);
    };
    document.readyState === "loading" ? addEventListener("DOMContentLoaded", make) : make();
  });
  const p = ctx.pages()[0] ?? (await ctx.newPage()), cdp = (await ctx.newCDPSession(p)) as any;
  p.setDefaultTimeout(60_000);
  p.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
  p.on("console", (m) => m.type() === "error" && p.url().startsWith(WEB) && errors.push(`${who}: ${m.text().slice(0, 200)}`));
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  authenticator = { cdp, id: authenticatorId };
  for (const credential of mine.passkeys) await cdp.send("WebAuthn.addCredential", { authenticatorId, credential });
  let signed = 0;
  cdp.on("WebAuthn.credentialAsserted", () => void signed++);

  const me = { who, p, ctx, size, hand: { x: size.w * 0.55, y: size.h * 0.8 }, address: () => mine.address, prompts: () => signed };
  /** Headless Chrome counts its bars into the window: it is set so that the page itself has the size, else 87 lines are missing. */
  const fit = async () => {
    const { windowId } = await cdp.send("Browser.getWindowForTarget"), now = () => p.evaluate(() => [innerWidth, innerHeight, devicePixelRatio, outerWidth, outerHeight]);
    let is = await now(), W = size.w + is[3]! - is[0]!, H = size.h + is[4]! - is[1]!;
    for (let i = 0; i < 8; i++) {
      await cdp.send("Browser.setWindowBounds", { windowId, bounds: { width: W, height: H } });
      await sleep(250);
      is = await now();
      if (is[0] === size.w && is[1] === size.h) return;
      W += size.w - is[0]!;
      H += size.h - is[1]!;
    }
    throw new Error(`the page is ${is.join(" x ")}, not ${size.w} x ${size.h}`);
  };

  // ---- the recorder
  let clip: any = null;
  cdp.on("Page.screencastFrame", (f: any) => {
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    if (!clip) return;
    const at = f.metadata.timestamp, buf = Buffer.from(f.data, "base64");
    clip.t0 ??= at;
    clip.gaps.push(at - (clip.last ?? at));
    clip.last = at;
    clip.fill(Math.round((at - clip.t0) * 60));
    clip.buf = buf;
  });
  const rec = async (name: string) => {
    const [w, h] = [Math.round(size.w * size.dsf), Math.round(size.h * size.dsf)];
    const ff = spawn("ffmpeg", ["-y", "-v", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-r", "60", "-i", "-", "-vf", `scale=${w}:${h}:in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv,format=yuv420p`,
      "-c:v", "h264_videotoolbox", "-b:v", "45M", "-maxrate", "70M", "-g", "60", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-movflags", "+faststart", `${RAW}/${name}.mp4`], { stdio: ["pipe", "inherit", "inherit"] });
    const c: any = { name, ff, n: 0, gaps: [], marks: {}, done: new Promise((r) => ff.on("close", r)) };
    c.fill = (to: number) => { while (c.buf && c.n < to) ff.stdin.write(c.buf), c.n++; };
    clip = c;
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 95, everyNthFrame: 1 });
    for (let i = 0; i < 60 && !c.buf; i++) await sleep(16);
    if (!c.buf) throw new Error("Chrome sent no picture");
    say(`rec      ${name}`);
  };
  const mark = (k: string) => {
    if (!clip || k in clip.marks) return;
    clip.marks[k] = +(Date.now() / 1000 - clip.t0).toFixed(3);
    say(`  ${clip.marks[k].toFixed(2).padStart(6)}  ${k}`);
  };
  const stop = async () => {
    const c = clip, end = Date.now() / 1000 - c.t0;
    await cdp.send("Page.stopScreencast");
    clip = null;
    c.fill(Math.round(end * 60));
    c.ff.stdin.end();
    const code = await c.done, g = c.gaps.slice(1).sort((x: number, y: number) => x - y);
    c.marks.end = +(c.n / 60).toFixed(3);
    c.marks.t0 = c.t0; // two clips of one moment are laid side by side by it
    writeFileSync(`${RAW}/${c.name}.json`, JSON.stringify(c.marks, null, 1));
    say(`stop     ${c.name}: ${c.marks.end} s, encoder ${code}, ${g.length} frames; half the gaps under ${((g[g.length >> 1] ?? 0) * 1000).toFixed(1)} ms, 95 % under ${((g[Math.floor(g.length * 0.95)] ?? 0) * 1000).toFixed(1)}, longest ${((g.at(-1) ?? 0) * 1000).toFixed(0)}`);
  };

  // ---- a hand
  const glide = async (x: number, y: number, ms?: number) => {
    const { x: x0, y: y0 } = me.hand, far = Math.hypot(x - x0, y - y0), t = Date.now();
    ms ??= Math.min(900, 360 + far * 0.7);
    for (let k = 0; k < 1; ) {
      k = Math.min(1, (Date.now() - t) / ms);
      const e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2, bow = Math.sin(Math.PI * e) * Math.min(22, far * 0.05);
      await p.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e - bow);
      await sleep(7);
    }
    me.hand = { x, y };
  };
  const point = async (x: number, y: number) => { await p.mouse.move(x, y); await p.mouse.move(x + 1, y); me.hand = { x: x + 1, y }; };
  /** Waits until it stands still: the page's things move on springs. */
  const still = async (l: Locator): Promise<Rect> => {
    await l.waitFor();
    let r = await l.boundingBox(), was: Rect | null;
    do { was = r; await sleep(90); r = await l.boundingBox(); } while (!r || !was || Math.hypot(r.x - was.x, r.y - was.y) > 0.5);
    return r;
  };
  const over = async (l: Locator, fx = 0.5, fy = 0.55, ms?: number) => { const r = await still(l); await glide(r.x + r.width * fx, r.y + r.height * fy, ms); };
  const tap = async (l: Locator, fx?: number, fy?: number) => { await over(l, fx, fy); await sleep(150); await p.mouse.down(); await sleep(90); await p.mouse.up(); };
  /** As a person types: not every letter alike. */
  const type = async (text: string) => { for (const c of text) { await p.keyboard.type(c); await sleep(70 + ((c.charCodeAt(0) * 37) % 70)); } };
  const wheel = async (by: number, ms: number) => {
    const t = Date.now();
    let was = 0;
    for (let k = 0; k < 1; ) { k = Math.min(1, (Date.now() - t) / ms); const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; await p.mouse.wheel(0, by * e - was); was = by * e; await sleep(14); }
  };
  const look = (name: string) => p.screenshot({ path: `${RAW}/stills/${name}.png` });
  /** Where things stand in the picture, in its own pixels: for measured moves. */
  const boxes = async (name: string, list: [string, Locator][]) => {
    const out: Record<string, number[] | null> = {};
    for (const [k, l] of list) { const r = await l.first().boundingBox({ timeout: 1_000 }).catch(() => null); out[k] = r && [r.x, r.y, r.width, r.height].map((v) => Math.round(v * size.dsf)); }
    say(`boxes    ${name} ${JSON.stringify(out)}`);
  };
  const open = async (path: string, ready: Locator) => { await p.goto(path.startsWith("http") ? path : WEB + path, { waitUntil: "load" }); await fit(); await ready.first().waitFor(); await p.evaluate(() => document.fonts.ready); await sleep(1_200); };
  /** Stops at once if the page complains. */
  const fine = async () => { const t = (await p.locator(".toast, [role=alert]").allInnerTexts()).filter((x) => x.trim()); if (t.length) throw new Error(`the page says: ${t.join(" | ")}`); };
  /** One transaction on stellar.expert. No pointer in the picture. */
  const expert = async (name: string, hash: string, { more = false, secs = 7, zoom = 1, to, over = 0, marks = [] as string[] }: { more?: boolean; secs?: number; zoom?: number; to?: string; over?: number; marks?: string[] } = {}) => {
    await p.goto(`https://stellar.expert/explorer/testnet/tx/${hash}`, { waitUntil: "domcontentloaded" });
    await fit();
    await p.mouse.move(size.w - 1, size.h - 1);
    await p.waitForFunction((h) => document.body.innerText.includes(h.slice(0, 6)) && /Status/.test(document.body.innerText), hash, { timeout: 45_000 });
    await sleep(1_500);
    if (more) { await p.locator(".icon-more").first().click(); await sleep(1_800); await p.mouse.move(size.w - 1, size.h - 1); }
    if (zoom !== 1) await p.evaluate((z) => (document.documentElement.style.zoom = z), String(zoom));
    if (to) await p.getByText(to).first().evaluate((e, o) => scrollBy({ top: e.getBoundingClientRect().top - o, behavior: "instant" }), over);
    await sleep(1_000);
    say(`${name}: ${(await p.evaluate(() => document.body.innerText)).replace(/\s+/g, " ").slice(0, 1_800)}`);
    await boxes(name, marks.map((m) => [m, p.getByText(m)]));
    await rec(name);
    await sleep(secs * 1000);
    await stop();
    await look(name);
  };
  return Object.assign(me, { fit, rec, mark, stop, glide, point, over, tap, type, wheel, look, boxes, open, fine, expert, still, on: () => !!clip });
}
type Person = Awaited<ReturnType<typeof person>>;
const button = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" });
const stage = (p: Page, ...is: string[]) => p.locator(is.map((x) => `.stage.quick.is-${x}`).join(", ")).first();
const text = async (l: Locator) => (await l.first().innerText()).replace(/\s+/g, " ").trim();

/** The four prices at the top of the picture, the payout below them. */
const PAID = { more: true, secs: 10, to: "price(", over: 36, marks: ["price(", "credited to", "debited from"] };
/** How many seconds the bell is away that the page would pick in `soon` seconds, if it wants at least `least`. */
const ahead = (least: number, soon: number) => { const t = Date.now() / 1000 + soon; return Math.ceil((t + least) / 300) * 300 - t; };
/** A take that waits for a bell. Too early: it gives its turn back and the runner takes the next one (75). Too late: it stops. */
class Early extends Error {}
const inTime = (left: number, late: number, early: number) => {
  if (left < late) throw new Error(`the bell is in ${left.toFixed(0)} s: too late for this ticket`);
  if (left > Number(process.env.EARLY ?? early)) throw new Early(`the bell is in ${left.toFixed(0)} s: too early for this ticket`);
};
const TAKES: Record<string, () => Promise<void>> = {
  /** Frames to look at before anything is recorded: the landing in the small window, from a second of video, not from a screenshot. */
  async look() {
    const me = await person("look", DOOR);
    await me.open("/", me.p.getByRole("link", { name: "Open app" }));
    await sleep(2_500);
    await me.rec("look-landing");
    await sleep(2_500);
    await me.stop();
    await me.boxes("landing", [["open app", me.p.getByRole("link", { name: "Open app" })], ["heading", me.p.locator("h1")]]);
  },
  /** 0:49 to 2:11. An empty browser: the landing, the look around, a quick bout from Fight to the payment, stellar.expert. */
  async first() {
    const me = await person("haru", NEAR, "visitor"), { p } = me;
    if (me.address()) throw new Error("this browser has an account already: a first visit needs an empty folder");
    if (LIVE && (await freeName(WEB, "Haru")) !== "Haru") throw new Error("Haru is taken");
    const go = p.getByRole("link", { name: "Open app" }).first();
    await me.open("/", go);
    await sleep(1_500);
    await me.rec("1a-landing");
    await sleep(13_000);
    me.mark("hand");
    await me.point(NEAR.w * 0.62, NEAR.h - 2);
    await me.tap(go);
    me.mark("open-app");
    await p.waitForURL(/\/home/);
    await p.evaluate(() => void (location.hash = "#tour")); // the page keeps its look around from a scripted browser, unless it is asked
    const card = p.getByRole("dialog", { name: "A look around" });
    await card.waitFor();
    me.mark("tour");
    await sleep(3_200);
    await me.boxes("tour", [["card", p.locator(".tour-card")]]);
    await me.tap(card.getByRole("button", { name: "Skip" }));
    me.mark("skip");
    await sleep(700);
    await me.tap(p.getByRole("link", { name: "Play", exact: true }).first());
    me.mark("play");
    const quick = p.locator('a[href="/play/quick"]').first();
    await quick.waitFor();
    await sleep(1_500);
    await me.tap(quick, 0.5, 0.5);
    me.mark("quick");
    const coin = (c: string) => p.getByRole("group", { name: /coin$/i }).getByRole("button", { name: c, exact: true });
    await coin("SOL").waitFor();
    await p.waitForFunction("Number(document.querySelector('[data-chart]')?.dataset.points) > 20");
    await sleep(1_400);
    await me.tap(coin("SOL"));
    me.mark("sol");
    await p.waitForFunction("Number(document.querySelector('[data-chart=\"SOL\"]')?.dataset.points) > 20");
    await sleep(900);
    await me.over(p.getByText("Pure luck").first());
    me.mark("luck");
    await sleep(2_600);
    const fight = p.locator("main .btn.lg", { hasText: /Fight/ }).first();
    say(`button   ${await text(fight)}`);
    await me.boxes("pick", [["chart", p.locator("[data-chart]")], ["luck", p.getByText("Pure luck")], ["fight", fight]]);
    await me.look("1-pick");
    await me.tap(fight);
    me.mark("fight");
    const name = p.getByLabel("Fighter name");
    await name.waitFor();
    await sleep(900);
    await me.tap(name, 0.3);
    await me.type(LIVE ? "Haru" : await freeName(WEB, "Haru"));
    await sleep(500);
    await me.look("1-name");
    await me.tap(button(p, "Create my passkey account"));
    me.mark("create");
    const begun = Date.now();
    await me.glide(NEAR.w * 0.93, NEAR.h * 0.62);
    await p.waitForURL(/\/quick\/C[A-Z2-7]{55}\/\d+/, { timeout: 120_000 });
    me.mark("ring");
    const path = new URL(p.url()).pathname, [, , haru, n] = path.split("/");
    if (haru !== me.address()) throw new Error("the ring is somebody else's");
    keep({ haru, quick: Number(n), quickPath: path });
    say(`bout     ${path}, ${me.prompts()} prompts to sign`);
    if (!LIVE) return void (await sleep(4_000), await me.look("1-ring"), await me.stop()); // my own server has no bots
    await stage(p, "drawing", "draw").waitFor({ timeout: 60_000 });
    me.mark("rival");
    await p.locator(".reel[data-reel=whole]").waitFor({ timeout: 90_000 });
    me.mark("drawn");
    keep({ reel: await p.locator(".reel").getAttribute("aria-label") });
    say(`drawn    ${film.reel}`);
    await me.look("1-drawn");
    await stage(p, "live").waitFor({ timeout: 20_000 });
    me.mark("minutes");
    await stage(p, "won", "even").waitFor({ timeout: 30_000 });
    me.mark("over");
    await sleep(8_000);
    await me.look("1-over");
    const paid = p.locator(".dock-end a, .dock-end button").first();
    say(`result   ${await text(p.locator("main"))}`.slice(0, 700));
    await me.over(paid, 0.8);
    await sleep(500);
    me.mark("press-paid");
    await sleep(1_200);
    await me.stop();
    const hash = (await p.locator('a[href*="/tx/"]').first().getAttribute("href"))!.match(/[0-9a-f]{64}/)![0];
    keep({ quickPaid: hash, quickBegun: new Date(begun).toISOString() });
    say(`paid     ${hash}`);
    await me.expert("1b-paid", hash, PAID);
  },
  /** 0:49 and 2:01 once more, without an account: the landing up to **Open app** in an empty browser, and the bout's payment with its four prices. */
  async landing() {
    const me = await person("look", DOOR), { p } = me, go = p.getByRole("link", { name: "Open app" }).first();
    await me.open("/", go);
    await sleep(2_500);
    await me.boxes("landing", [["open app", go], ["heading", p.locator("h1")], ["names", p.locator(".lx-hero").getByText(/ up| down/)]]);
    await me.rec("1c-landing");
    await sleep(15_000);
    me.mark("hand");
    await me.point(DOOR.w * 0.62, DOOR.h - 2);
    await me.tap(go);
    me.mark("open-app");
    await p.waitForURL(/\/home/);
    await sleep(1_500);
    await me.stop();
    const near = await person("nobody", NEAR);
    await near.expert("1b-paid", film.quickPaid, PAID);
  },
};
/** Off camera: an account made on the page as anybody makes one, named, and its chat opened with one prompt. */
async function enter(me: Person, name: string) {
  const { p } = me;
  if (!me.address()) {
    await me.open("/me", button(p, "Pick your name"));
    await button(p, "Pick your name").click();
    await p.getByLabel("Fighter name").fill(LIVE ? name : await freeName(WEB, name));
    await button(p, "Create my passkey account").click();
    await p.getByText("Room wallet").first().waitFor({ timeout: 180_000 });
    await p.waitForFunction("Object.values(localStorage).some((v) => /Funded /.test(v))", undefined, { timeout: 120_000 });
    say(`made     ${name} ${me.address()}`);
  }
  await p.goto(`${WEB}/chats`);
  const key = button(p, "Use passkey");
  await Promise.race([key.waitFor({ timeout: 30_000 }), p.locator(".chat-row, .chats-none").first().waitFor({ timeout: 30_000 })]).catch(() => undefined);
  if (await key.isVisible()) await key.click(), await key.waitFor({ state: "detached", timeout: 60_000 });
  say(`chat     ${name} is in, ${me.prompts()} prompts`);
}
const write = async (me: Person, words: string) => {
  const f = me.p.locator(".writer textarea");
  await f.waitFor();
  if (me.on()) await me.tap(f, 0.3); else await f.click();
  await me.type(words);
  await me.p.keyboard.press("Enter");
};
const said = (me: Person, words: string) => me.p.locator(".msg:not(.sending)", { hasText: words }).last();

Object.assign(TAKES, {
  /** Off camera. Emi's account; the two follow each other; the first two messages of 0:12. */
  async friends() {
    const [me, emi] = [await person("haru", NEAR), await person("emi", NEAR, "friend")];
    await Promise.all([enter(me, "Haru"), enter(emi, "Emi")]);
    keep({ emi: emi.address() });
    for (const [a, b] of [[me, emi], [emi, me]] as const) {
      await a.p.goto(`${WEB}/u/${b.address()}`);
      const follow = button(a.p, "Follow");
      await Promise.race([follow.waitFor(), button(a.p, "Following").waitFor()]);
      if (await follow.isVisible()) await follow.click();
      await button(a.p, "Following").waitFor();
    }
    await me.p.goto(`${WEB}/chats/${emi.address()}`);
    await emi.p.goto(`${WEB}/chats/${me.address()}`);
    await write(emi, "btc is grandpa money");
    const yes = button(me.p, "Accept");
    await Promise.race([yes.waitFor(), said(me, "btc is grandpa money").waitFor()]);
    if (await yes.isVisible()) await yes.click();
    await write(me, "eth can't beat it for five minutes");
    await said(emi, "eth can't beat it").waitFor();
    await Promise.all([me.look("0-haru"), emi.look("0-emi")]);
  },
  /** 0:12, 0:20, 2:11 to 2:28. A message, the terms, the link, Emi's side, the clock. */
  async challenge() {
    const [me, emi] = [await person("haru", NEAR), await person("emi", PHONE)], { p } = me, q = emi.p;
    if (!process.env.AGAIN) {
    await emi.open(`/chats/${film.haru}`, q.locator(".writer textarea"));
    await me.open(`/chats/${film.emi}`, said(me, "eth can't beat it"));
    await sleep(1_500);
    await me.rec("2a-chat");
    await sleep(2_200);
    await write(emi, "five minutes? deal");
    await said(me, "five minutes? deal").waitFor();
    me.mark("deal");
    await sleep(8_000);
    await me.boxes("chat", [["last", said(me, "five minutes? deal")], ["first", p.locator(".msg").first()]]);
    await me.look("2-chat");
    await me.stop();
    }

    const coin = p.locator(".desk").getByRole("group", { name: /coin/i }).first().getByRole("button", { name: "BTC", exact: true });
    await me.open("/play/clash", button(p, /Fight Iwao|Challenge anyone/));
    // Since the last release a friend's bell is 9:10 or more away: Emi has time, whenever this is pressed.
    await me.rec("2b-terms");
    await sleep(700);
    await me.tap(coin);
    me.mark("btc");
    await sleep(2_600);
    await me.tap(p.locator(".terms"));
    me.mark("change");
    const sheet = p.getByRole("dialog", { name: "Set the fight" });
    await sheet.waitFor();
    await me.tap(sheet.getByRole("button", { name: "A friend" }));
    await me.tap(sheet.getByRole("button", { name: /Coin against coin/ }));
    me.mark("against");
    const eth = sheet.getByRole("group", { name: "Their coin" }).getByRole("button", { name: "ETH", exact: true });
    await me.tap(eth);
    me.mark("eth");
    const up = sheet.getByRole("group", { name: "Direction" }).getByRole("button").first();
    if ((await up.getAttribute("aria-pressed")) !== "true") await me.tap(up);
    await sleep(700);
    await me.tap(button(p, "Done"));
    me.mark("done");
    await sleep(1_100);
    say(`terms    ${await text(p.locator(".terms"))}`);
    await me.look("2-terms");
    const go = button(p, /Challenge anyone/);
    await me.tap(go);
    me.mark("press");
    await p.waitForURL(/\/clash\/\d+/, { timeout: 90_000 });
    me.mark("open");
    const id = Number(new URL(p.url()).pathname.split("/")[2]);
    keep({ fight: id });
    say(`fight    #${id}`);
    await me.tap(button(p, /Copy challenge link|Copy link/).first());
    me.mark("copied");
    await sleep(1_800);
    await me.look("2-open");
    // Emi opens what was copied.
    await emi.open((await p.evaluate("window.copied")) as string, q.locator(".dock .btn.lg"));
    await emi.rec("2c-emi");
    await sleep(2_400);
    await emi.look("2-emi");
    const lock = q.locator(".dock .btn.lg");
    say(`emi      ${await text(lock)}`);
    await emi.tap(lock);
    emi.mark("press");
    await p.locator(".ring[data-ring]").first().waitFor();
    await p.waitForFunction("/Emi/.test(document.querySelector('.clash-main')?.innerText ?? '')", undefined, { timeout: 60_000 });
    me.mark("emi-there");
    await sleep(2_500);
    emi.mark("in");
    await emi.look("2-emi-in");
    await emi.stop();
    await me.glide(NEAR.w * 0.9, NEAR.h * 0.86);
    await sleep(6_000);
    me.mark("waits");
    await me.boxes("waits", [["ring", p.locator(".stage").first()], ["clock", p.locator(".st-clock, [role=timer]").first()]]);
    await me.look("2-waits");
    say(`page     ${(await text(p.locator(".clash-main"))).slice(0, 300)}`);
    keep({ bell: (await fightOf(id)).start });
    say(`bell     ${new Date(film.bell * 1000).toISOString().slice(11, 19)}`);
    await sleep(9_000);
    await me.stop();
  },
  /** 2:28 and 0:36. From a few seconds before the bell, two and a half minutes. */
  async bell() {
    const me = await person("haru", NEAR), { p } = me;
    await me.open(`/clash/${film.fight}`, p.locator(".ring[data-ring]").first());
    const { start } = (await fightOf(film.fight));
    const left = start - Date.now() / 1000;
    inTime(left, 4, 130);
    await sleep(Math.max(0, left - 9) * 1000);
    await me.point(NEAR.w * 0.95, NEAR.h * 0.9);
    await me.rec("3a-bell");
    await sleep(Math.max(0, start * 1000 - Date.now()));
    me.mark("bell");
    const seen = watchRing(me, 145);
    await sleep(30_000);
    const throwIt = p.getByRole("group", { name: "Throw a sticker over the ring" }).getByRole("button").nth(1);
    if (await throwIt.isVisible()) await me.tap(throwIt), me.mark("sticker");
    await sleep(14_000);
    const rule = p.getByText("These lines decide").first();
    if (await rule.isVisible()) await me.over(rule), me.mark("decides"), await me.boxes("live", [["ring", p.locator(".stage").first()], ["chart", p.locator(".race").first()], ["decides", rule]]);
    await me.look("3-live");
    await seen;
    await me.stop();
  },
  /** 0:00, 0:04, 0:28, 2:42 to 3:07. The last twenty seconds, the price, the throw, the details, and once more from the bell. */
  async end() {
    const me = await person("haru", NEAR), { p } = me, { end } = await fightOf(film.fight);
    await me.open(`/clash/${film.fight}`, p.locator(".ring[data-ring]").first());
    const left = end - Date.now() / 1000;
    inTime(left, 5, 110);
    await sleep(Math.max(0, left - 45) * 1000);
    await me.point(NEAR.w * 0.95, NEAR.h * 0.9);
    await me.rec("3b-end");
    const seen = watchRing(me, 200, true);
    await sleep(Math.max(0, end * 1000 - Date.now()));
    me.mark("last-bell");
    await seen;
    me.mark("thrown");
    await sleep(6_500);
    await me.look("3-thrown");
    const more = button(p, "Details");
    await p.getByText(/paid out|pot to|XLM to/).first().waitFor({ timeout: 60_000 }).catch(() => undefined);
    me.mark("paid");
    await sleep(3_000);
    await me.tap(more);
    me.mark("details");
    await p.locator(".steps").waitFor();
    await sleep(4_500);
    await me.boxes("details", [["steps", p.locator(".steps")], ["last step", p.locator(".steps li").last()], ["bells", p.locator(".bells")], ["score a", p.locator(".bells .sc").nth(0)], ["score b", p.locator(".bells .sc").nth(1)]]);
    say(`details  ${await text(p.locator(".steps"))} | ${await text(p.locator(".bells"))}`);
    await me.look("3-details");
    await me.over(p.locator(".bells .sc").nth(0));
    me.mark("scores");
    await sleep(3_500);
    const pay = p.getByRole("link", { name: /Payout transaction/ });
    await pay.waitFor({ timeout: 60_000 });
    await me.over(pay);
    me.mark("payout");
    keep({ fightPaid: (await pay.getAttribute("href"))!.match(/[0-9a-f]{64}/)![0] });
    await sleep(2_000);
    await me.stop();
    await me.open(`/clash/${film.fight}`, button(p, "Watch again"));
    await me.point(NEAR.w * 0.95, NEAR.h * 0.92);
    await me.rec("3c-again");
    await button(p, "Watch again").click();
    me.mark("again");
    await watchRing(me, 40, true);
    me.mark("over");
    await sleep(8_000);
    await me.stop();
  },
});
/** Off camera, nothing is sent: is every button there that the takes with a clock press? What isn't gets a picture and the page's own words. */
async function probe(me: Person) {
  const { p } = me;
  const see = async (what: string, go: () => Promise<string | void>) => {
    p.setDefaultTimeout(12_000);
    try { say(`probe    ok  ${what}${((x) => (x ? `: ${x.slice(0, 160)}` : ""))(await go())}`); }
    catch (e) {
      say(`probe    NOT ${what}: ${(e as Error).message.split("\n")[0]!.slice(0, 200)} | ${(await p.evaluate(() => document.body.innerText)).replace(/\s+/g, " ").slice(0, 400)}`);
      await me.look(`probe-${what.replace(/\W+/g, "-")}`).catch(() => undefined);
    }
    p.setDefaultTimeout(60_000);
  };
  await see("challenge", async () => {
    await me.open("/play/clash", button(p, /Fight Iwao|Challenge anyone/));
    await p.locator(".desk").getByRole("group", { name: /coin/i }).first().getByRole("button", { name: "BTC", exact: true }).click();
    await p.locator(".terms").click();
    const sheet = p.getByRole("dialog", { name: "Set the fight" });
    await sheet.getByRole("button", { name: "A friend" }).click();
    await sheet.getByRole("button", { name: /Coin against coin/ }).click();
    await sheet.getByRole("group", { name: "Their coin" }).getByRole("button", { name: "ETH", exact: true }).click();
    const up = await sheet.getByRole("group", { name: "Direction" }).getByRole("button").first().getAttribute("aria-pressed");
    await button(p, "Done").click();
    await button(p, /Challenge anyone/).waitFor();
    return `${await text(p.locator(".terms"))}, up ${up}`;
  });
  await see("open fight", async () => {
    await me.open("/clash/1263", p.locator(".ring[data-ring]").first());
    await button(p, "Watch again").waitFor();
    await button(p, "Details").click();
    await p.locator(".steps").waitFor();
    return `${await text(p.locator(".steps"))} | ${await text(p.locator(".bells"))} | ${await p.locator(".bells .sc").count()} scores, lines ${await p.getByText("These lines decide").count()}`;
  });
  await see("royale", async () => {
    await me.open("/play/royale", button(p, /^Host for/));
    await p.getByRole("group", { name: "Seats" }).getByRole("button", { name: "6", exact: true }).click();
    await button(p, "More").click();
    const sheet = p.getByRole("dialog", { name: "Set the table" });
    await sheet.getByRole("button", { name: "Friends first" }).click();
    await sheet.getByRole("button", { name: "Done" }).click();
    return text(button(p, /^Host for/));
  });
  await see("squad", async () => { await me.open("/play/squads", p.getByLabel("Squad name")); return text(button(p, "Start squad")); });
  await see("vault", async () => { await me.open("/squads/99/vault", p.locator(".squad-money")); return `${await p.locator(".keys-row .key").count()} keys`; });
  await see("room", async () => { await me.open(`/rooms/${process.env.ROOM ?? 1}`, button(p, /^Bet 1/)); return text(button(p, /^Bet 1/)); });
  await see("purse", async () => { await me.open("/me", button(p, "Room wallet")); await button(p, "Room wallet").click(); await button(p, "Deposit").waitFor(); await me.open("/me#session", button(p, /Start a 2-hour session/)); return text(p.getByRole("dialog")); });
  await see("rocket", async () => { await me.open("/practice/rocket", button(p, "Launch")); });
  await see("ranking", async () => { await me.open("/leaderboard", p.getByRole("group", { name: "Which week" })); await button(p, "Last week").click(); await sleep(1_500); return text(p.locator(".board-pot")); });
}
Object.assign(TAKES, {
  /** Off camera. The third friend's account, and its chat. */
  async third() {
    const jin = await person("jin", WIDE, "third");
    await enter(jin, "Jin");
    keep({ jin: jin.address() });
    await probe(jin);
  },
  /** 3:07 to 3:36. A squad, two seats taken, five XLM, a few words, a vote: one key alone, then two. */
  async squad() {
    const [me, emi, jin] = [await person("haru", WIDE), await person("emi", WIDE), await person("jin", WIDE)], { p } = me;
    for (const x of [me, emi, jin]) if (!x.address()) throw new Error(`${x.who} has no account yet`);
    const name = p.getByLabel("Squad name");
    await me.open("/play/squads", name);
    await me.rec("4a-squad");
    await sleep(1_200);
    await me.tap(name, 0.3);
    await me.type("Soft Landing");
    await me.tap(button(p, "Start squad"));
    me.mark("start");
    await p.waitForURL(/\/squads\/\d+/, { timeout: 60_000 });
    const id = /squads\/(\d+)/.exec(p.url())![1]!;
    keep({ squad: Number(id) });
    say(`squad    #${id}`);
    await me.tap(p.getByRole("link", { name: /^Vault/ }).first());
    const copy = button(p, "Copy the invite link");
    await copy.waitFor();
    me.mark("seats");
    await sleep(900);
    await me.look("4-seats");
    await me.tap(copy);
    me.mark("copied");
    const link = (await p.evaluate("window.copied")) as string;
    const faces = (n: number) => p.waitForFunction((k) => document.querySelectorAll(".keys-row .key:not(.empty)").length >= k, n, { timeout: 60_000 });
    for (const [x, n] of [[emi, 2], [jin, 3]] as const) {
      await x.p.goto(link);
      await button(x.p, "Join this squad").click();
      await faces(n);
      me.mark(`${x.who}-sits`);
      await sleep(900);
    }
    const amount = p.getByLabel("XLM to send to the vault");
    await amount.waitFor({ timeout: 60_000 });
    me.mark("vault");
    await sleep(1_500);
    await me.look("4-vault");
    await me.tap(button(p, "Fund vault"));
    me.mark("fund");
    await p.waitForFunction("/5\\s*\\.00/.test(document.querySelector('.squad-money')?.innerText ?? '')", undefined, { timeout: 60_000 });
    me.mark("five");
    await sleep(3_200);
    await me.look("4-five");
    await me.stop();

    // The talk. The vote is Emi's, proposed on Emi's own page.
    await Promise.all([emi.p.goto(`${WEB}/squads/${id}/vault#fight`), jin.p.goto(`${WEB}/squads/${id}/general`)]);
    await me.open(`/squads/${id}/general`, p.locator(".writer textarea"));
    await me.rec("4b-talk");
    await sleep(500);
    await write(jin, "so we share the shame now");
    await said(me, "share the shame").waitFor();
    me.mark("jin");
    const sheet = emi.p.getByRole("dialog", { name: "Fight as the squad" });
    await sheet.waitFor();
    await emi.p.keyboard.press("Escape");
    await emi.p.goto(`${WEB}/squads/${id}/general`);
    await emi.p.locator(".writer textarea").waitFor();
    await button(emi.p, "Stickers and emoji").click();
    await emi.p.getByRole("button", { name: /^Send / }).nth(2).click();
    await p.locator(".msg").nth(1).waitFor();
    me.mark("emi");
    await emi.p.goto(`${WEB}/squads/${id}/vault#fight`);
    await sheet.getByRole("button", { name: "Propose" }).click();
    await p.locator(".card.vc").last().waitFor();
    me.mark("vote");
    await sleep(3_000);
    await me.look("4-talk");
    await me.stop();

    // One key.
    await emi.p.goto(`${WEB}/squads/${id}/vault`);
    const mine = p.locator(".votes").getByRole("button", { name: "Sign with my passkey" });
    await me.open(`/squads/${id}/vault`, mine);
    const payer = sender();
    await me.rec("4c-keys");
    await sleep(800);
    const answer = p.waitForResponse((r) => /\/proposals\/[^/]+$/.test(r.url()) && r.request().method() === "POST", { timeout: 60_000 });
    await me.tap(mine);
    me.mark("sign");
    const vote = (await (await answer).json()) as { func: string; auth: string; contextRuleIds: number[]; signers: string[]; status: string };
    await p.locator(".key.signed").first().waitFor();
    me.mark("one");
    if (vote.status !== "collecting" || vote.signers.length !== 1) throw new Error(`the vote is ${vote.status} with ${vote.signers.length} signatures`);
    await me.look("4-one");
    const no = await sendAsItIs(await payer, vote);
    me.mark("refused");
    keep({ oneKey: no.hash });
    say(`one key  ${no.status} ${no.hash} ${JSON.stringify(no.why)}`);
    if (no.status !== "FAILED" || !no.why.rule || no.why.missing) throw new Error("not refused by the vault's own rule");
    const done = emi.p.waitForResponse((r) => /\/proposals\/[^/]+$/.test(r.url()) && r.request().method() === "POST", { timeout: 60_000 });
    await emi.p.locator(".votes").getByRole("button", { name: "Sign with my passkey" }).click();
    me.mark("emi-signs");
    const yes = (await (await done).json()) as { status: string; hash?: string; error?: string };
    if (yes.status !== "submitted" || !yes.hash) throw new Error(`with two keys: ${yes.status} ${yes.error ?? ""}`);
    keep({ twoKeys: yes.hash });
    say(`two keys ${yes.hash}`);
    await p.locator(".vote.is-submitted").first().waitFor({ timeout: 30_000 });
    me.mark("sent");
    await sleep(2_500);
    await me.look("4-sent");
    await me.boxes("keys", [["faces", p.locator(".keys-row")], ["vote", p.locator(".vote").first()]]);
    await me.stop();
    const fight = p.locator('.fight-row[href^="/clash/"], a[href^="/clash/"]').first();
    await fight.waitFor();
    keep({ squadFight: Number((await fight.getAttribute("href"))!.split("/")[2]) });
    keep({ squadEnd: (await fightOf(film.squadFight)).end });
    say(`fight    #${film.squadFight}, over at ${new Date(film.squadEnd * 1000).toISOString().slice(11, 16)}`);
  },
  /** 3:36. Both transactions, the same part of the same page, for one picture. */
  async explorer() {
    const me = await person("look", { w: 960, h: 1080, dsf: 1 });
    await me.expert("5-one", film.oneKey, { marks: ["Status", "Signatures"] });
    await me.expert("5-two", film.twoKeys, { marks: ["Status", "Signatures"] });
  },
  /** 3:44. The squad's fight once more. */
  async "squad-fight"() {
    const me = await person("haru", NEAR), again = button(me.p, "Watch again");
    await me.open(`/clash/${film.squadFight}`, again);
    await me.point(NEAR.w * 0.95, NEAR.h * 0.92);
    await me.rec("6-squad-fight");
    await again.click();
    me.mark("again");
    await watchRing(me, 40, true);
    me.mark("over");
    await sleep(5_000);
    await me.look("6-over");
    const c = await clashOf(film.squadFight), { Agon } = await import("../packages/sdk/dist/index.js");
    keep({ squadWon: c.winner === (await new Agon(film.haru).squads.get(BigInt(film.squad))).vault });
    say(`squad    ${film.squadWon ? "won" : "lost"}`);
    await me.stop();
  },
});
/** A royale as it stands now, from testnet. */
async function royaleOf(id: number) {
  const { Agon } = await import("../packages/sdk/dist/index.js");
  return new Agon(film.haru).royale.get(BigInt(id));
}
/** One knockout, from ten seconds before its bell to six after the stands have changed. */
const knock = (n: number) => async () => {
  const me = await person("haru", WIDE), { p } = me, r = await royaleOf(film.royale), bell = Number(r.start_ts) + n * 300;
  await me.open(`/royale/${film.royale}`, p.locator(".oval"));
  const left = bell - Date.now() / 1000;
  inTime(left, 5, 120);
  const out = () => p.locator(".os.ko").count(), was = await out();
  await sleep(Math.max(0, left - 10) * 1000);
  await me.point(WIDE.w - 2, WIDE.h - 2);
  await me.rec(`7-bell-${n}`);
  await sleep(Math.max(0, bell * 1000 - Date.now()));
  me.mark("bell");
  await p.waitForFunction((k) => document.querySelectorAll(".os.ko").length > k || !!document.querySelector(".oval.over"), was, { timeout: 110_000 });
  me.mark("down");
  await sleep(6_000);
  await me.look(`7-bell-${n}`);
  say(`stands   ${was} then ${await out()}, ${await text(p.locator(".oval-mid"))}`);
  await me.stop();
};
Object.assign(TAKES, {
  /** Off camera. A royale for six, friends first; Emi and Jin sit down, our three bots take what is left. */
  async table() {
    const [me, emi, jin] = [await person("haru", WIDE), await person("emi", WIDE), await person("jin", WIDE)], { p } = me;
    await me.open("/play/royale", button(p, /^Host for/));
    await p.getByRole("group", { name: "Seats" }).getByRole("button", { name: "6", exact: true }).click();
    await button(p, "More").click();
    const sheet = p.getByRole("dialog", { name: "Set the table" });
    await sheet.getByRole("button", { name: "Friends first" }).click();
    await sheet.getByRole("button", { name: "Done" }).click();
    if (ahead(285, 1) < 380) throw new Error("the bell is too near for two friends to sit down");
    await button(p, /^Host for/).click();
    await p.waitForURL(/\/royale\/\d+/, { timeout: 90_000 });
    const id = Number(p.url().split("/").pop());
    keep({ royale: id });
    for (const x of [emi, jin]) {
      await x.p.goto(`${WEB}/royale/${id}`);
      await button(x.p, /^Take a seat/).click();
      await x.p.getByRole("dialog", { name: "Pick your coin" }).locator(".btn.lg").last().click();
      await x.p.locator(".your-fighter").waitFor({ timeout: 60_000 });
      say(`seat     ${x.who}`);
    }
    const r = await royaleOf(id);
    keep({ royaleStart: Number(r.start_ts) });
    say(`royale   #${id}, bells at ${[0, 1, 2, 3, 4, 5].map((n) => new Date((Number(r.start_ts) + n * 300) * 1000).toISOString().slice(11, 16)).join(", ")}`);
  },
  "bell-1": knock(1), "bell-2": knock(2), "bell-5": knock(5),
  /** Off camera. Five XLM in the room wallet and a key for two hours, so that a bet asks for nothing. */
  async purse() {
    const me = await person("haru", WIDE), { p } = me;
    await me.open("/me", button(p, "Room wallet"));
    await button(p, "Room wallet").click();
    await button(p, "Deposit").click();
    await p.waitForFunction("Object.values(localStorage).some((v) => /Deposited /.test(v))", undefined, { timeout: 90_000 });
    await me.open("/me#session", button(p, /Start a 2-hour session/));
    await button(p, /Start a 2-hour session/).click();
    await button(p, /Start a 2-hour session/).waitFor({ state: "detached", timeout: 90_000 });
    say(`session  ${me.prompts()} prompts`);
  },
  /** 4:03, 4:06, 4:09. A room, the rocket, the ranking. */
  async small() {
    const me = await person("haru", WIDE), { p } = me;
    const bet = button(p, /^Bet 1/);
    await me.open(`/rooms/${process.env.ROOM ?? 1}`, bet);
    await p.waitForFunction("Number(document.querySelector('[data-chart]')?.dataset.points) > 20");
    await me.rec("8a-room");
    await sleep(900);
    const asked = me.prompts();
    say(`button   ${await text(bet)}`);
    await me.tap(bet);
    me.mark("bet");
    await p.getByText(/You're in/).waitFor({ timeout: 45_000 });
    me.mark("in");
    if (me.prompts() !== asked) throw new Error("the bet asked for the passkey");
    await sleep(2_500);
    await me.look("8-room");
    await me.stop();

    await me.open("/practice/rocket", button(p, "Launch"));
    await p.waitForFunction("!document.querySelector('.g-dock .btn.lg')?.disabled", undefined, { timeout: 60_000 });
    await me.rec("8b-rocket");
    for (let n = 1; n <= 4; n++) {
      await me.tap(button(p, /Launch|Again/).first());
      const land = button(p, /^Land with/);
      if (!(await land.waitFor({ timeout: 2_000 }).then(() => true, () => false))) { await me.tap(button(p, "Launch")); await land.waitFor(); }
      me.mark(`up-${n}`);
      await me.over(land);
      // The fire's own line and the price's dot: down when they are close, or after 16 seconds.
      const near = await p.waitForFunction("(() => { const f = document.querySelector('.g-fire-line')?.getBoundingClientRect(), d = [...document.querySelectorAll('.board circle')].at(-1)?.getBoundingClientRect(), b = document.querySelector('.board')?.getBoundingClientRect(); return document.querySelector('.g-end') || (f && d && b && f.top - d.bottom < b.height * 0.05); })()", undefined, { timeout: 16_000, polling: 50 }).then(() => true, () => false);
      if (await land.isVisible()) { await p.mouse.down(); await sleep(60); await p.mouse.up(); }
      await p.locator(".g-end").waitFor();
      const got = await text(p.locator(".g-end"));
      me.mark(`down-${n}`);
      say(`rocket   ${got}${near ? ", close" : ""}`);
      if (!/^0 /.test(got)) break;
      await sleep(900);
    }
    await sleep(2_000);
    await me.stop();

    const week = p.getByRole("group", { name: "Which week" });
    await me.open("/leaderboard", week);
    await sleep(1_500);
    await me.rec("8c-ranking");
    await sleep(2_600);
    say(`this     ${(await text(p.locator(".board-pot"))).slice(0, 200)}`);
    await me.tap(button(p, "Last week"));
    me.mark("last");
    await sleep(6_500);
    say(`last     ${(await text(p.locator(".board-pot"))).slice(0, 200)}`);
    await me.look("8-ranking");
    await me.stop();
  },
  /** 4:19. The one question. */
  async coach() {
    const me = await person("haru", WIDE), { p } = me;
    if (film.asked) throw new Error("the coach has been asked: one question for this film");
    await me.open(`/squads/${film.squad}/general`, p.locator(".writer textarea"));
    await me.rec("8d-coach");
    await sleep(400);
    keep({ asked: new Date().toISOString() });
    await write(me, `@coach why did we ${film.squadWon ? "win" : "lose"} #${film.squadFight}?`);
    me.mark("asked");
    const look = button(p, /^\d+ lookups?$/).last();
    await look.waitFor({ timeout: 90_000 });
    me.mark("answer");
    await sleep(1_500);
    await me.tap(look);
    me.mark("lookups");
    await sleep(5_000);
    await me.look("8-coach");
    say(`coach    ${(await text(p.locator(".msg").last())).slice(0, 900)}`);
    await me.stop();
  },
  /** 4:33 to 5:00. The landing down and up again, then its first screen. */
  async close() {
    const me = await person("look", WIDE), { p } = me, top = p.getByRole("link", { name: "Open app" }).first();
    await me.open("/", top);
    await me.point(WIDE.w - 2, WIDE.h - 2);
    await sleep(1_500);
    await me.rec("8e-landing");
    await sleep(900);
    const to = async (sel: string, k: string, ms: number) => { const y = await p.locator(sel).evaluate((e) => e.getBoundingClientRect().top); await me.wheel(y - 40, ms); me.mark(k); await sleep(2_200); };
    await to("#fight", "fight", 1_600);
    await to("#modes", "modes", 1_900);
    const y = await p.evaluate("scrollY");
    await me.wheel(-Number(y), 2_600);
    me.mark("top");
    await sleep(15_000);
    await me.look("8-landing");
    await me.stop();
  },
});
/** A fight's bells, from the page's own picture of it: the clock on the contract, in seconds. */
async function clashOf(id: number) {
  const { Agon } = await import("../packages/sdk/dist/index.js");
  return new Agon(film.haru).clash.get(BigInt(id));
}
async function fightOf(id: number): Promise<{ start: number; end: number }> {
  const c = await clashOf(id);
  return { start: Number(c.start_ts), end: Number(c.start_ts) + c.rounds * 300 };
}
/** Marks every word that is called over the ring and every change of its state, until it is over or the time is up. */
async function watchRing(me: Person, secs: number, untilOver = false) {
  let was = "", n = 0;
  for (const stop = Date.now() + secs * 1000; Date.now() < stop; await sleep(50)) {
    const [state, shout] = (await me.p.evaluate("[document.querySelector('.ring')?.dataset.ring ?? '', document.querySelector('.ring .shout')?.textContent ?? '']")) as [string, string];
    const now = `${state}${shout ? `: ${shout}` : ""}`;
    if (now !== was) me.mark(`${String(++n).padStart(2, "0")} ${now}`), (was = now);
    if (untilOver && (state === "over" || state === "even")) return;
  }
  if (untilOver) throw new Error(`the ring still says "${was}" after ${secs} s`);
}
Object.assign(TAKES, {
  /** After a release, off camera. One quick bout by a new visitor, whose name a second, empty browser reads; and the payout against our own sum. */
  async check() {
    const me = await person("check", NEAR, "visitor"), guest = await person("nobody", NEAR), { p } = me, q = guest.p;
    if (me.address()) throw new Error("this visitor has an account already");
    await me.open("/play/quick", p.locator("main .btn.lg", { hasText: /Fight/ }));
    await p.locator("main .btn.lg", { hasText: /Fight/ }).first().click();
    const name = await freeName(WEB, "Nao");
    await p.getByLabel("Fighter name").fill(name);
    await button(p, "Create my passkey account").click();
    await p.waitForURL(/\/quick\/C[A-Z2-7]{55}\/\d+/, { timeout: 120_000 });
    const path = new URL(p.url()).pathname;
    say(`bout     ${path}, ${me.prompts()} prompts to sign, name ${name}`);
    await stage(p, "drawing", "draw").waitFor({ timeout: 60_000 });
    await guest.open(path, q.locator(".stage.quick"));
    const reads = async (when: string) => { const t = await text(q.locator("main")); say(`second   ${when}: ${t.slice(0, 260)}`); if (!t.includes(name) || !/Demo/.test(t)) bad++; };
    await reads("on arrival");
    await stage(p, "won", "even").waitFor({ timeout: 120_000 });
    await stage(q, "won", "even").waitFor({ timeout: 40_000 });
    await sleep(4_000);
    await reads("at the end");
    await Promise.all([me.look("check-visitor"), guest.look("check-second")]);
    say(`visitor  ${(await text(p.locator("main"))).slice(0, 300)}`);
    const link = p.locator('main a[href*="/tx/"]').first();
    if (!(await link.count())) await button(p, "Details").first().click();
    await link.waitFor({ timeout: 60_000 });
    const tx = /[0-9a-f]{64}/.exec((await link.getAttribute("href"))!)![0];
    const eff = (await (await fetch(`https://horizon-testnet.stellar.org/transactions/${tx}/effects?limit=50`)).json()) as { _embedded: { records: any[] } };
    say(`payment  ${tx}: ${eff._embedded.records.map((e) => `${e.type} ${e.amount ?? ""} ${(e.contract ?? e.account ?? "").slice(0, 6)}`).join(", ")}`);
    const all = (await (await fetch(`${process.env.DOHYO_SERVER}/quick`)).json()) as { over: any[] }, b = all.over.find((x) => x.a === me.address());
    say(`contract ${b.status}, stake ${b.stake}, winner ${b.winner === b.a ? name : b.winner}, owed ${JSON.stringify(b.owed)}, scores ${b.a_score} and ${b.b_score}`);
  },
  /** After a release, off camera, without an account. What the pages say about our own older tests, and whether the names stand there. */
  async labels() {
    const me = await person("nobody", { w: 1440, h: 900, dsf: 1 }), { p } = me;
    for (const [k, path] of [["98", "/squads/98"], ["99", "/squads/99"], ["98-vault", "/squads/98/vault"], ["99-vault", "/squads/99/vault"], ["1254", "/clash/1254"], ["1263", "/clash/1263"], ["bout", "/quick/GCB2UU5OUVGDK4O7UQA43LFGDNBMUGQBQGOKNGOINCZXJQWEEO6SOTF3/1"], ["squads", "/play/squads"]] as const) {
      await me.open(path, p.locator("main"));
      await sleep(5_000);
      say(`${k.padEnd(9)}tags ${JSON.stringify([...new Set((await p.locator("main .chip-tag, main .kind-tag").allInnerTexts()).map((x) => x.trim()))])} | ${(await text(p.locator("main"))).slice(0, 330)}`);
      await me.look(`label-${k}`);
    }
  },
});
let bad = 0;
try {
  if (!TAKES[take]) throw new Error(`takes: ${Object.keys(TAKES).join(", ")}`);
  await TAKES[take]!();
} catch (e) {
  bad = e instanceof Early ? 75 : 1;
  console.log("STOPPED", (e as Error).message.slice(0, 1_200));
  for (const [i, c] of contexts.entries()) for (const p of c.pages()) await p.screenshot({ path: `${RAW}/stills/stopped-${take}-${i}.png` }).catch(() => undefined);
} finally {
  if (errors.length) say(`errors   ${[...new Set(errors)].slice(0, 6).join(" | ")}`);
  // A browser that doesn't close by itself may not hold the line: what it has to write is written after a few seconds, then it ends with this script.
  await sleep(LIVE && bad !== 75 ? 5_000 : 0);
  await Promise.race([Promise.all(contexts.map((c) => c.close().catch(() => undefined))), sleep(8_000)]);
}
process.exit(bad);
