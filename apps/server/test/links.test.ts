/** Pictures and titles of shared links, from fights, squads and rooms as testnet told them (social/testnet.json). */
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { BELTS, HOUSE_DRAWN, PLAYABLE } from "@dohyo/sdk";
import { canWrite, write } from "../src/letters.ts";
import { Links } from "../src/links.ts";
import { CRESTS, Pictures, WIDE, crestOf, draw, markOf, planFight, planRoom, planSquad, type Plan, type Who } from "../src/pictures.ts";
import { scripted } from "../src/scripted.ts";
import { GENERAL, linkOf, shared, smallPage, withTags, type Known } from "../src/share.ts";
import type { ClashFact, RoomFact, SquadFact } from "../src/social/facts.ts";

const file = (path: string) => new URL(path, import.meta.url);
const testnet = JSON.parse(readFileSync(file("./social/testnet.json"), "utf8")) as { kind: string; id: string; value: unknown }[];
const all = <T>(kind: string) => testnet.filter((f) => f.kind === kind).map((f) => f.value as T);
const fights = all<ClashFact>("clash");
const [squads, rooms] = [all<SquadFact>("squad"), all<RoomFact>("room")];
const settled = fights.find((c) => c.status === "Settled" && c.winner === c.creator)!;
const names = new Map<string, Partial<Who>>();
const known: Known = {
  clash: async (id) => fights.find((c) => c.id === id) ?? null,
  squad: async (id) => squads.find((s) => s.id === id) ?? null,
  room: (id) => rooms.find((r) => String(r.id) === id) ?? null,
  crest: () => "",
  who: async (address) => ({ address, name: "", ...names.get(address) }),
};
const art = (name: string) => file(`../art/${name}.webp`);

describe("the words of a link", () => {
  it("knows the addresses of fights, squads and rooms, and no others", () => {
    expect(linkOf("/clash/1145")).toEqual(["clash", "1145"]);
    expect(linkOf("/squads/7/general")).toEqual(["squads", "7"]);
    expect(linkOf("/rooms/1")).toEqual(["rooms", "1"]);
    for (const p of ["/", "/clash", "/clash/x", "/royale/1", "/clash/1/../../keys", "/squads/1234567890123", "/play/rooms"]) expect(linkOf(p), p).toBeNull();
  });
  it("says who beat whom with both scores, and that a bot is one", async () => {
    names.set(settled.creator, { name: "Mika" }).set(settled.joiner!, { name: "Iwao", bot: "Iwao" });
    const s = (await shared(known, "clash", settled.id))!;
    expect(s.title).toBe("Mika beat Iwao (bot)");
    expect(s.words).toMatch(/\+\d\.\d{3}%.*−\d\.\d{3}%.*test XLM paid out by a Stellar contract/);
    expect(s.final).toBe(true);
    names.clear();
  });
  it("says when nobody but our own scripts and bots was in it", async () => {
    const own = "Played by our own test accounts.";
    const words = async (a: Partial<Who>, b: Partial<Who>) => {
      names.set(settled.creator, a).set(settled.joiner!, b);
      return (await shared(known, "clash", settled.id))!.words;
    };
    expect(await words({ scripted: "Demo" }, { scripted: "Test" })).toContain(own);
    expect(await words({ scripted: "Demo" }, { bot: "Iwao" })).toContain(own);
    expect(await words({ scripted: "Demo" }, { name: "Mika" }), "a visitor was in it").not.toContain(own);
    expect(await words({ name: "Mika" }, { bot: "Iwao" }), "a visitor against a bot").not.toContain(own);
    names.clear();
  });
  it("says of a squad when one of our own scripts made it, whoever sits in it", async () => {
    const words = async () => (await shared(known, "squads", squads[0].id))!.words;
    names.set(squads[0].founder, { scripted: "Test" });
    expect(await words()).toContain("Made by our own test accounts.");
    names.set(squads[0].founder, { name: "Mika" });
    expect(await words(), "a visitor made it").not.toContain("test accounts");
    names.clear();
  });
  it("has something to say about every fight, squad and room there was", async () => {
    for (const [kind, list] of [["clash", fights], ["squads", squads], ["rooms", rooms]] as const) {
      expect(list.length, kind).toBeGreaterThan(0);
      for (const x of list) {
        const s = (await shared(known, kind, String(x.id)))!;
        expect(s.title, `${kind} ${x.id}`).toMatch(/\w/);
        expect(s.title + s.words).not.toMatch(/undefined|NaN|null/);
      }
    }
    expect(await shared(known, "clash", "999999")).toBeNull();
  });
  it("a name can't put anything but itself into the page", async () => {
    names.set(settled.creator, { name: `"><script>alert(1)</script>` });
    const s = (await shared(known, "clash", settled.id))!;
    for (const html of [smallPage({ ...s, picture: "/x.jpg" }, "https://play.example"), withTags("<head><title>A</title></head>", { ...s, picture: "/x.jpg" }, "https://play.example")]) {
      expect(html).not.toContain("<script>");
      expect(html).toContain("&quot;&gt;&lt;script&gt;");
    }
    names.clear();
  });
  it("takes the place of the app's own tags, and leaves everything else of the page", () => {
    const index = readFileSync(file("../../web/index.html"), "utf8");
    const out = withTags(index, { path: "/clash/4", title: "A beat B", words: "Four $& test XLM", picture: "/picture/clash/4.jpg" }, "https://play.example");
    expect(out.match(/<title>/g)).toHaveLength(1);
    for (const k of ["og:title", "og:description", "og:image", "twitter:card", `"description"`]) expect(out.split(k.includes('"') ? k : `"${k}"`), k).toHaveLength(2);
    expect(out).toContain('content="https://play.example/picture/clash/4.jpg"');
    expect(out).toContain("Four $&amp; test XLM");
    for (const rest of ['<div id="root">', "theme-color", "viewport", "modulepreload", "/src/main.tsx"].filter((x) => index.includes(x))) expect(out).toContain(rest);
  });
});

describe("the pictures", () => {
  const who = (address: string, more: Partial<Who> = {}): Who => ({ address, name: "", ...more });
  const jpg = async (p: Plan) => {
    const m = await sharp(await draw(p)).metadata();
    return [m.format, m.width, m.height];
  };
  it("has the art for everybody who can stand in one, in every belt, and each crest", () => {
    for (const f of [...PLAYABLE.map(([d]) => d), ...HOUSE_DRAWN]) for (const pose of ["ready", "push", "lost"]) for (const b of BELTS) expect(existsSync(art(`${f}-${pose}${b}`)), `${f} ${pose} ${b}`).toBe(true);
    for (const c of CRESTS) expect(existsSync(art(`crest-${c}`)), c).toBe(true);
    // The same order as the app's, or a squad would wear another crest in a chat.
    const web = readFileSync(file("../../web/src/art.ts"), "utf8");
    expect([...web.slice(web.indexOf("export const CRESTS"), web.indexOf("export const BANNERS")).matchAll(/\["(\w+)", "\w+", "#/g)].map((m) => m[1])).toEqual(CRESTS);
    expect(crestOf("3", "bell")).toBe("bell");
    expect(CRESTS).toContain(crestOf("41", "one that is gone"));
  });
  it("draws a fight in every state, a squad and a room as a JPG of the size chats ask for", async () => {
    const b = who(settled.joiner!, { name: "Iwao", bot: "Iwao" });
    for (const c of [settled, { ...settled, winner: settled.joiner }, { ...settled, status: "Refunded", winner: null }, { ...settled, status: "Refunded", winner: null, stale: true }, { ...settled, status: "Matched", winner: null }] as ClashFact[]) expect(await jpg(planFight(c, who(settled.creator), b))).toEqual(["jpeg", 1200, 630]);
    for (const status of ["Open", "Cancelled"] as const) expect(await jpg(planFight({ ...settled, status, joiner: null, winner: null }, who(settled.creator), null))).toEqual(["jpeg", 1200, 630]);
    expect(await jpg(planSquad(squads[0], "", squads[0].members.map((m) => who(m.address))))).toEqual(["jpeg", 1200, 630]);
    for (const r of rooms) expect(await jpg(planRoom(r))).toEqual(["jpeg", 1200, 630]);
  }, 30_000);
  it("marks our own scripts' players, by the list the app reads too, and nobody else", () => {
    const list = JSON.parse(readFileSync(file("../../../deployments/script-accounts.json"), "utf8")) as Record<string, string>;
    const by = (start: string) => Object.keys(list).find((a) => list[a].startsWith(start))!;
    expect(scripted(by("pnpm demo"))).toBe("Demo");
    expect(scripted(by("scripts/probe-account.ts"))).toBe("Test");
    expect(scripted("CAQ3NOTONTHELIST")).toBeUndefined();
    const plan = (x: Partial<Who>) => markOf(planFight(settled, who(settled.creator, { name: "Mika", ...x }), who(settled.joiner!)));
    expect(new Set([plan({}), plan({ scripted: "Demo" }), plan({ scripted: "Test" })]).size, "each looks different").toBe(3);
  });
  it("throws out the loser, whoever that is", () => {
    const [a, b] = [who(settled.creator, { picture: "f1" }), who(settled.joiner!, { picture: "f2" })];
    expect(planFight(settled, a, b).figures.map((f) => f.file)).toEqual(["hana-push", "goro-lost-white"]);
    expect(planFight({ ...settled, winner: settled.joiner }, a, b).figures.map((f) => f.file)).toEqual(["goro-push-white", "hana-lost"]);
  });
  it("shrinks a long name to its room, and writes an address for one it has no letters for", () => {
    const long = write("Kenjiro of Great Osaka Harbour", 0, 0, { size: 40, fill: "#fff", most: 222 });
    expect(long.width).toBeLessThanOrEqual(222.01);
    expect(["Mika", "Çağla", "Дмитрий", "Ελένη", "Nguyễn"].map(canWrite)).toEqual([true, true, true, true, true]);
    expect(canWrite("太郎")).toBe(false);
    expect(markOf(planFight(settled, who(settled.creator, { name: "太郎" }), who(settled.joiner!)))).toBe(markOf(planFight(settled, who(settled.creator), who(settled.joiner!))));
    expect(WIDE).toBe(1200);
  });
});

describe("keeping them", () => {
  const plan = (svg: string): Plan => ({ figures: [], marks: [], svg });
  const pictures = (most?: number, line?: number) => {
    const seen = { drawn: 0, atOnce: 0, now: 0 };
    const dir = join(mkdtempSync(join(tmpdir(), "dohyo-pictures-")), "pictures");
    const p = new Pictures(dir, most, async (x) => {
      seen.atOnce = Math.max(seen.atOnce, ++seen.now);
      await new Promise((r) => setTimeout(r, 5));
      seen.now--;
      seen.drawn++;
      if (x.svg === "broken") throw new Error("can't draw this");
      return Buffer.alloc(1_000, x.svg);
    }, line);
    return { p, dir, seen };
  };
  it("draws one at a time, and the same one once however many ask", async () => {
    const { p, seen } = pictures();
    let paid = 0;
    const ask = (id: string) => p.get({ id, plan: plan(id), final: true }, () => void paid++);
    await Promise.all([ask("a"), ask("a"), ask("b"), ask("a"), ask("c")]);
    expect(seen).toEqual({ drawn: 3, atOnce: 1, now: 0 });
    await ask("a");
    expect([seen.drawn, paid]).toEqual([3, 3]);
  });
  it("one that fails holds nobody up, and is tried again", async () => {
    const { p, seen } = pictures();
    const bad = { id: "x", plan: plan("broken"), final: true };
    const [first, second] = await Promise.allSettled([p.get(bad), p.get({ id: "y", plan: plan("y"), final: false })]);
    expect([first.status, second.status]).toEqual(["rejected", "fulfilled"]);
    await expect(p.get(bad)).rejects.toThrow("can't draw this");
    expect(seen.drawn).toBe(3);
  });
  it("only finished ones go to the disk, and no more than it may hold", async () => {
    const { p, dir } = pictures(3_500);
    await p.get({ id: "open", plan: plan("open"), final: false });
    expect(existsSync(dir)).toBe(false);
    for (let i = 0; i < 6; i++) await p.get({ id: `f${i}`, plan: plan(`f${i}`), final: true });
    expect(readdirSync(dir)).toHaveLength(3);
    expect(readdirSync(dir).some((f) => f.startsWith("f5-"))).toBe(true);
  });
  it("refuses when too many wait", async () => {
    const { p } = pictures(undefined, 2);
    const asks = await Promise.allSettled(["a", "b", "c"].map((id) => p.get({ id, plan: plan(id), final: true })));
    expect(asks.map((a) => a.status)).toEqual(["fulfilled", "fulfilled", "rejected"]);
  });
});

describe("the routes", () => {
  const links = (more: Partial<ConstructorParameters<typeof Links>[0]> = {}) => {
    const asked: string[] = [];
    const l = new Links({ known, pictures: new Pictures(mkdtempSync(join(tmpdir(), "dohyo-links-"))), ready: () => true, often: (_r, what) => void asked.push(what), page: "https://play.example", ...more });
    const get = async (path: string, headers: Record<string, string> = {}) => {
      const got = { code: 0, head: {} as Record<string, unknown>, body: "" as string | Buffer | undefined };
      const res = { writeHead: (code: number, head: Record<string, unknown>) => (Object.assign(got, { code, head }), res), end: (b?: string | Buffer) => void (got.body = b) };
      const took = await l.handle({ method: "GET", headers } as unknown as IncomingMessage, res as unknown as ServerResponse, path);
      return took ? got : null;
    };
    return { l, asked, get };
  };
  it("a chat's reader gets tags with full addresses, and the picture at that address is a JPG it may keep", async () => {
    const { get, asked } = links();
    const page = (await get(`/page/clash/${settled.id}`))!;
    expect(page.head["Content-Type"]).toContain("text/html");
    const at = /property="og:image" content="https:\/\/play\.example(\/picture\/clash\/\d+-[0-9a-f]{12}\.jpg)"/.exec(String(page.body))![1];
    const picture = (await get(at))!;
    expect(picture.head).toMatchObject({ "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400, s-maxage=86400" });
    expect((picture.body as Buffer).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect((picture.body as Buffer).length).toBeLessThan(300_000); // WhatsApp shows none that is much larger
    expect(asked).toEqual(["read", "read", "draw"]);
    // Without its mark, or with an old one, it's the picture of now, and not for long.
    expect((await get(`/picture/clash/${settled.id}.jpg`))!.head["Cache-Control"]).toContain("max-age=60");
    expect((await get(`/picture/clash/${settled.id}-0123456789ab.jpg`))!.head["Cache-Control"]).toContain("max-age=60");
  });
  it("a number that doesn't exist gets the general tags, and no picture is drawn for it", async () => {
    const { get, asked } = links();
    expect(String((await get("/page/clash/99999"))!.body)).toContain(GENERAL.title);
    await expect(get("/picture/clash/99999.jpg")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(asked).not.toContain("draw");
    for (const p of ["/picture/clash/1.png", "/picture/royale/1.jpg", "/page/royale/1", "/clash/1"]) expect(await get(p), p).toBeNull();
  });
  it("says it isn't ready instead of saying that there is nothing", async () => {
    await expect(links({ ready: () => false }).get("/picture/clash/1.jpg")).rejects.toMatchObject({ code: "STARTING" });
  });
});

describe("the hosted page's rules", () => {
  const rules = JSON.parse(readFileSync(file("../../../deploy/vercel.json"), "utf8")).rewrites as { source: string; destination: string; has?: { value: string }[] }[];
  const chats = new RegExp(`^${rules.find((r) => r.has)!.has![0].value}$`);
  it("send the readers of chats to the server, and people to the app", () => {
    for (const ua of [
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0", // iMessage
      "Twitterbot/1.0", "WhatsApp/2.23.20.0", "TelegramBot (like TwitterBot)", "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)", "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
    ]) expect(chats.test(ua), ua).toBe(true);
    for (const ua of [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0.0]",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Twitter for iPhone/10.60",
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36 Telegram-Android/11.2.0",
      "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36 [LinkedInApp]/4.1.9",
    ]) expect(chats.test(ua), ua).toBe(false);
  });
  it("come before the one that sends everything else to the app", () => {
    expect(rules.at(-1)).toMatchObject({ destination: "/index.html" });
    const [quick, live, ...rest] = rules.slice(0, -1).reverse();
    expect(rest.every((r) => r.destination.startsWith("https://"))).toBe(true);
    // These bouts have no picture of their own: a page of the site says what the link is, without who won or for how much.
    expect(live).toMatchObject({ source: "/live/:opener/:n(\\d+)", destination: "/live-link.html", has: rules.find((r) => r.has)!.has });
    expect(quick).toMatchObject({ source: "/quick/:opener/:n(\\d+)", destination: "/quick-link.html", has: rules.find((r) => r.has)!.has });
    for (const [page, title] of [["live", "Live bout on Dohyo"], ["quick", "Past bout on Dohyo"]]) {
      const said = readFileSync(file(`../../web/public/${page}-link.html`), "utf8");
      expect(said).toContain(`<meta property="og:title" content="${title}" />`);
      expect(said).not.toMatch(/\b(won|beat|luck|random)\b/);
    }
  });
});
