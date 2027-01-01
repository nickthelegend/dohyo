/**
 * Dohyo server: the fee-sponsoring relay, the keeper, the house bots, and the
 * off-chain parts that are labelled as such in the app (room chat, the squad
 * signing inbox, share cards, the optional Haiku coach).
 */
import "./http.ts"; // Has to stay, and first: without it Node 26 sends requests to testnet one after another.
import { oldNames } from "../../../packages/sdk/src/old-names.ts";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { StrKey } from "@stellar/stellar-sdk";
import { Agon, DEPLOYMENT, PRODUCT, TICKS_EVERY, botToday, hasLive, hasQuick, server as testnet, tickToWire, xlmBalance } from "@dohyo/sdk";
import { Relay, visitorOf } from "./relay.ts";
import { Keeper } from "./keeper.ts";
import { QuickBouts, onTestnet } from "./quick.ts";
import { LiveBouts, liveCall, onTestnet as liveOnTestnet } from "./live.ts";
import { Prices, TickBook } from "./ticks.ts";
import { Matches } from "./matches.ts";
import { Stillness } from "./still.ts";
import { Store } from "./store.ts";
import { Links } from "./links.ts";
import { Pictures } from "./pictures.ts";
import { chainAccepts, findSquad } from "./squads.ts";
import { Inbox } from "./inbox.ts";
import { Fights } from "./count.ts";
import { alwaysUntil, House } from "./house.ts";
import { Crowd } from "./crowd.ts";
import { ensureFunded, loadKeys } from "./keys.ts";
import { isLocal, mayWrite, pageSite } from "./origins.ts";
import { Reserve } from "./reserve.ts";
import { scripted } from "./scripted.ts";
import { serveWeb } from "./web.ts";
import { brief } from "./social/cards.ts";
import { person } from "./social/context.ts";
import { Refused } from "./social/errors.ts";
import { Limits } from "./social/limits.ts";
import { openSocial } from "./social/index.ts";
import { describeVote } from "./social/votes.ts";

// Env: apps/server/.env, then the optional Anthropic key file. Values are never logged.
const envFile = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
  oldNames();
}
const anthropicEnv = process.env.DOHYO_ANTHROPIC_ENV;
if (anthropicEnv && existsSync(anthropicEnv)) {
  process.loadEnvFile(anthropicEnv);
  oldNames();
}

const PORT = Number(process.env.DOHYO_SERVER_PORT ?? 8787);
const store = new Store(process.env.DOHYO_DATA ?? fileURLToPath(new URL("../data/agon.json", import.meta.url)));

/** The built web app, when this process serves it too (pnpm start, Docker). */
const webDist = process.env.DOHYO_WEB_DIST;

const crowd = new Crowd();

const keys = loadKeys(process.env.DOHYO_KEYS ?? fileURLToPath(new URL("../data/keys.json", import.meta.url)));
const relayKp = keys.RELAYER;
const keeperKp = keys.KEEPER;
const house = process.env.DOHYO_HOUSE === "off" ? null : new House(keys, alwaysUntil(process.env.DOHYO_HOUSE_ALWAYS_UNTIL));
const relay = new Relay(relayKp, undefined, undefined, (a) => house?.has(a) ?? false);
relay.onPlayer = (address) => house?.meet(address);
/** Which coins hardly move today. Nobody can start a fight on them here, and the bots don't either. */
const still = new Stillness();
relay.still = (func) => still.refusal(func);
if (house) house.moves = (a, b, rounds) => !still.why(a, b, rounds);
const keeper = new Keeper(keeperKp, (a) => house?.has(a) ?? false);
/** The signed prices of the last 70 minutes, and who gets them here. Null until the Live bout's contract is on testnet. */
const book = new TickBook(hasLive() ? join(dirname(store.file), "ticks.jsonl") : undefined);
const prices = hasLive() ? new Prices(DEPLOYMENT.live!, book) : null;
const live = hasLive() ? new LiveBouts(liveOnTestnet(keys.LIVE), book, { answer: (b, picks, joined) => house?.live(b, book.lastMinute(), picks, joined), finishes: process.env.DOHYO_KEEPER !== "off" }) : null;
/** A bout without prices would only give both stakes back after an hour, so none is started then. */
relay.noPrices = (func) => {
  const call = liveCall(func);
  if (!call?.coin) return null;
  return book.coins.includes(call.coin) ? null : book.coins.length ? `There is no live price for ${call.coin} right now. Pick another coin.` : "Live prices are down. Nothing was sent. Try again in a minute.";
};
/** The first quick bout (docs/LIVE.md). No page offers it any more. Its bouts, and those of older copies of our SDK, still end here. */
const quick = hasQuick() ? new QuickBouts(onTestnet(keys.QUICK), { answer: (b, joined) => house?.quick(b, joined), finishes: process.env.DOHYO_KEEPER !== "off" }) : null;

/** Squads as servers, chat and people. It keeps its own database next to agon.json, and reads that file once. */
const social = openSocial({
  db: join(dirname(store.file), "social.db"),
  secrets: join(dirname(store.file), "social-keys.json"),
  old: store.file,
  house: () => new Map((house?.bots ?? []).map((b) => [b.address, b.name])),
  votes: () => store.data.proposals,
  visitor: (req) => visitor(req),
  days: () => still.days,
});
relay.plays = (func, auth) => social.plays(func, auth);
relay.named = (address, named, hash) => social.named(address, named, hash);
const fights = new Fights(() => ("x" in social ? social.x.facts.clashes.values() : []), (who) => new Agon().season.houseNames(who));

/** The squads' votes. */
const inbox = new Inbox({
  store,
  squad: findSquad,
  accepts: chainAccepts,
  ledger: async () => (await testnet.getLatestLedger()).sequence,
  balance: xlmBalance,
  still: (func) => still.refusal(func),
  describe: (auth) => describeVote((a) => social.nameOf(a), auth),
  relay: (call, who) => relay.handle(call, who),
  isHouse: (a) => house?.has(a) ?? false,
  bot: (members) => house?.signerIn(members),
  over: (vote) => void matches.sent(vote),
});
const matches = new Matches(
  (a) => house?.has(a) ?? false,
  (squad, by, call, words) => inbox.add(squad, by, call, words),
  (id, why) => inbox.drop(id, why),
  (squad, stake) => inbox.quick(squad, stake),
  (a, b, rounds) => still.why(a, b, rounds),
);

/** A server without a keeper says so, and its page then doesn't name one. */
const keeperOn = process.env.DOHYO_KEEPER !== "off";
const keeperKey = keeperOn ? keeperKp.publicKey() : null;
/** Per network address. The social server has its own. */
const limits = new Limits();
relay.often = (what, who) => {
  if (isLocal(who)) return null;
  try {
    limits.take(what, who);
    return null;
  } catch (e) {
    if (e instanceof Refused) return e.message;
    throw e;
  }
};

/** What the relay and keeper need before the server opens. The reserve fills up behind it. */
const FLOAT = 5_000;
const reserve = new Reserve({ relay: relayKp.publicKey(), keeper: keeperKp.publicKey(), talos: keys.TALOS.publicKey() });
/** Behind a proxy of ours (DOHYO_PROXY=on) the visitor is the last address it added. Anyone can fake the header otherwise. */
const visitor = (req: IncomingMessage) =>
  visitorOf((process.env.DOHYO_PROXY === "on" && String(req.headers["x-forwarded-for"] ?? "").split(",").pop()?.trim()) || (req.socket.remoteAddress ?? ""));

/** Pictures and titles of shared links. A fight made a moment ago may not be on the list yet: only the next few numbers are looked up. */
const next = (id: string, newest: Iterable<string>) => Number(id) <= Math.max(0, ...[...newest].map(Number)) + 5;
const links = new Links({
  page: pageSite(),
  pictures: new Pictures(join(dirname(store.file), "pictures")),
  ready: () => "x" in social && !!social.x.feed?.ready,
  often: (req, what) => !isLocal(visitor(req)) && limits.take(what === "draw" ? "chain" : "read", visitor(req)),
  known: {
    clash: async (id) => ("x" in social ? (social.x.facts.clashes.get(id) ?? (next(id, social.x.facts.clashes.keys()) ? ((await social.x.feed?.clash(id)) ?? null) : null)) : null),
    squad: async (id) => ("x" in social ? (social.x.facts.squads.get(id) ?? (next(id, social.x.facts.squads.keys()) ? ((await social.x.feed?.squad(id)) ?? null) : null)) : null),
    room: (id) => ("x" in social ? (social.x.facts.rooms.get(Number(id)) ?? null) : null),
    crest: (id) => ("x" in social ? brief(social.x, id).crest : ""),
    who: async (address) => {
      const p = "x" in social ? person(social.x, address, null) : { name: "", picture: "" };
      const bot = house?.bots.find((b) => b.address === address)?.name ?? botToday((await fights.bot(address)) ?? "");
      // A squad's vault belongs to whoever started the squad.
      const founder = "x" in social ? social.x.facts.squadOfVault(address)?.founder : undefined;
      return { address, name: bot || p.name, picture: p.picture, bot: bot || undefined, scripted: scripted(founder ?? address) };
    },
  },
});

/** Why the server isn't ready to pay for or play anything yet, in words the app can show. */
let starting: string | null = "Funding the server's testnet accounts";
let tried = () => {};
const firstTry = new Promise<void>((done) => (tried = done));
/** A new server gets its accounts from Friendbot in some seconds. Whoever signs in that time waits for it, a minute at most. */
async function cantPay(): Promise<string | null> {
  if (starting) await Promise.race([firstTry, new Promise((r) => setTimeout(r, 60_000).unref())]);
  return starting;
}
async function boot() {
  for (let attempt = 1; starting; attempt++) {
    try {
      await Promise.all([ensureFunded(relayKp, FLOAT), ensureFunded(keeperKp, FLOAT)]);
      starting = null;
      tried();
      console.log("relay and keeper funded");
    } catch (e) {
      starting = "Stellar testnet isn't letting this server make its accounts, so nobody can sign yet. You can still look around. Trying again.";
      console.error(`Couldn't fund the server's testnet accounts yet: ${(e as Error).message.slice(0, 160)}. Trying again.`);
      tried();
      await new Promise((r) => setTimeout(r, Math.min(30_000, 3_000 * attempt)));
    }
  }
  if (keeperOn) keeper.start();
  if (quick) {
    if (keeperOn) await ensureFunded(keys.QUICK).catch((e) => console.error("[quick] the account that finishes has no test XLM yet:", (e as Error).message.slice(0, 160)));
    quick.start();
  }
  if (live) {
    if (keeperOn) await ensureFunded(keys.LIVE).catch((e) => console.error("[live] the account that finishes has no test XLM yet:", (e as Error).message.slice(0, 160)));
    live.start();
  }
  for (let attempt = 1; house && !house.ready; attempt++) {
    try {
      await house.start();
      console.log("house bots ready");
    } catch (e) {
      house.error = (e as Error).message.slice(0, 200);
      console.error("house bots not ready:", house.error);
      await new Promise((r) => setTimeout(r, Math.min(30_000, 3_000 * attempt)));
    }
  }
  if (house) {
    await reserve.check();
    setInterval(() => void reserve.check(), 5 * 60_000);
  }
}
void boot();
void prices?.start(() => new Agon().live.reporters());
still.start();
social.start();
setInterval(() => void ensureFunded(relayKp, FLOAT).catch((e) => console.error("relay top-up failed:", (e as Error).message)), 10 * 60_000);
setInterval(() => void ensureFunded(keeperKp, FLOAT).catch((e) => console.error("keeper top-up failed:", (e as Error).message)), 10 * 60_000);
if (quick && keeperOn) setInterval(() => void ensureFunded(keys.QUICK).catch((e) => console.error("[quick] top-up failed:", (e as Error).message)), 10 * 60_000);
if (live && keeperOn) setInterval(() => void ensureFunded(keys.LIVE).catch((e) => console.error("[live] top-up failed:", (e as Error).message)), 10 * 60_000);

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Name, X-Client-Version",
  });
  res.end(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}

async function body<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 512_000) throw new Error("body too large");
    chunks.push(c as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as T;
}

const isAccount = (a: unknown): a is string => typeof a === "string" && (StrKey.isValidContract(a) || StrKey.isValidEd25519PublicKey(a));
const clean = (s: unknown, max: number) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const p = url.pathname.replace(/^\/api(?=\/)/, "");
  try {
    if (await links.handle(req, res, p)) return;
    if (webDist && ((await links.inPage(req, res, url.pathname, webDist)) || serveWeb(webDist, url.pathname, req, res))) return;
    if (!mayWrite(req, visitor(req))) return void res.writeHead(403, { "Content-Type": "application/json" }).end(JSON.stringify({ error: `This server only takes writes from ${PRODUCT}'s own page.`, code: "NOT_ALLOWED" }));
    if (await social.handle(req, res, p, url)) return;
    if (req.method === "OPTIONS") return send(res, 204, null);
    const post = req.method === "POST";

    if (p === "/health") {
      return send(res, 200, {
        ok: true,
        starting,
        toppingUp: relay.toppingUp,
        reserve: { firstFights: reserve.fights, storagePrice: reserve.price, error: reserve.error },
        relay: relayKp.publicKey(),
        keeper: keeperKey,
        commit: process.env.DOHYO_COMMIT || null,
        live: prices?.status() ?? null,
        house: house ? { ready: house.ready, error: house.error, always: house.always } : null,
        coach: !social.coachOff(),
        coachOff: social.coachOff(),
      });
    }

    // --- relay (smart-account-kit RelayerClient protocol) ---
    if ((p === "/relay" || p === "/relay/guest" || p === "/relay/quick") && req.method === "POST") {
      const why = await cantPay();
      if (why) return send(res, 503, { success: false, error: why, code: "STARTING" });
      const sent = await body<{ func?: string }>(req);
      const r = await relay.handle(sent, visitor(req), p !== "/relay");
      if (r.success && live && sent.func && liveCall(sent.func)) live.nudge();
      console.log(`relay ${r.success ? "ok " + r.data?.hash : "refused " + r.code + ": " + String(r.error).slice(0, 4000)}`);
      return send(res, r.success ? 200 : 400, r);
    }

    // Test XLM for a new account when Friendbot has none to give.
    if (p === "/relay/welcome" && req.method === "POST") {
      const why = await cantPay();
      if (why) return send(res, 503, { success: false, error: why, code: "STARTING" });
      const r = await relay.welcome(String((await body<{ address?: string }>(req)).address), visitor(req));
      console.log(`welcome ${r.success ? "ok " + r.data?.hash : "refused " + r.code + ": " + String(r.error).slice(0, 400)}`);
      return send(res, r.success ? 200 : 400, r);
    }

    // Null until the first measurement, about ten seconds after the start.
    if (p === "/still" && !post) return send(res, 200, still.latest);

    if (p === "/keeper") return send(res, 200, { keeper: keeperKey, log: keeper.log });

    // --- Live bouts and the signed prices that decide them (docs/LIVE.md). ---
    if (p === "/live" && !post) return send(res, 200, live ? { contract: DEPLOYMENT.live, coins: book.coins, ...live.list(), error: prices?.error ?? live.error } : { contract: null });
    if (p === "/live/ticks/stream" && !post) {
      if (!live) return send(res, 404, { error: "not found" });
      return book.stream(res) ? undefined : send(res, 503, { error: "Too many are watching the live prices. Try again in a minute.", code: "BUSY" });
    }
    if (p === "/live/ticks" && !post) {
      const [from, to] = ["from", "to"].map((k) => Number(url.searchParams.get(k) ?? NaN));
      const at = book.newest?.at ?? 0;
      return send(res, 200, { contract: DEPLOYMENT.live ?? null, every: TICKS_EVERY, ticks: book.between(Number.isFinite(from) ? from : at, Number.isFinite(to) ? Math.min(to, at) : at).map(tickToWire) });
    }

    // --- the first quick bout: only what older links and copies of the SDK still ask for. ---
    if (p === "/quick" && !post) return send(res, 200, quick ? { contract: DEPLOYMENT.quick, ...quick.list() } : { contract: null });

    // --- fights, without those of bots among themselves ---
    if (p === "/fights" || p === "/fights/list") {
      if (!("x" in social) || !social.x.feed?.ready) return send(res, 503, { error: "This server is still reading the fights.", code: "STARTING" });
      if (p === "/fights") return send(res, 200, await fights.counts());
      const who = url.searchParams.get("who") ?? undefined;
      if (who !== undefined && !isAccount(who)) return send(res, 400, { error: "who must be a Stellar account or contract" });
      return send(res, 200, await fights.list(who));
    }

    // --- house bots ---
    if (p === "/house") return send(res, 200, house ? { ...house.status(), out: reserve.out } : { ready: false, error: "House bots are switched off on this server.", bots: [], log: [] });
    const hold = /^\/house\/hold\/(?:(clash|royale)\/(\d{1,12})|(quick|live)\/([CG][A-Z2-7]{55}:\d{1,9}))$/.exec(p);
    if (hold && req.method === "POST") {
      if (house && !house.hold((hold[1] ?? hold[3]) as "clash" | "royale" | "quick" | "live", hold[2] ?? hold[4], visitor(req))) return send(res, 429, { error: "You're keeping a lot of fights for friends already. Try again later." });
      return send(res, 200, { ok: true });
    }
    if (p === "/house/meet" && req.method === "POST") {
      limits.take("other", visitor(req)); // it is remembered
      const b = await body<{ address?: string }>(req);
      if (!isAccount(b.address)) return send(res, 400, { error: "address must be a Stellar account or contract" });
      house?.meet(b.address);
      return send(res, 200, { ok: true });
    }
    const fill = /^\/house\/squad\/(\d+)$/.exec(p);
    if (fill && req.method === "POST") {
      if (!house?.ready) return send(res, 503, { error: house?.error ?? "The house bots aren't ready yet. Try again in a few seconds." });
      const b = await body<{ passes: Record<string, string> }>(req);
      const often = relay.often?.("send", visitor(req));
      if (often) return send(res, 429, { error: often, code: "SLOW_DOWN" });
      return send(res, 200, { hashes: await house.fillSquad(BigInt(fill[1]), b.passes ?? {}) });
    }

    // --- who is watching a clash (off-chain, in memory) ---
    const watch = /^\/watch\/(\d{1,12})$/.exec(p);
    if (watch && req.method === "POST") {
      const b = await body<{ viewer?: string; cheer?: number }>(req);
      if (!/^[a-z0-9]{8,32}$/.test(b.viewer ?? "")) return send(res, 400, { error: "bad viewer id" });
      return send(res, 200, b.cheer === 0 || b.cheer === 1 ? crowd.cheer(watch[1], b.viewer!, b.cheer) : crowd.see(watch[1], b.viewer!));
    }

    // --- squads v1: the registry before the Squads contract. Nothing is added to it any more. ---
    if (p === "/squads" && !post) return send(res, 200, store.data.squads);

    // --- squad against squad ---
    if (p === "/squads/waiting" && !post) return send(res, 200, matches.list());
    const sm = /^\/squads\/(\d{1,9})\/match$/.exec(p);
    if (sm) {
      // Asking as a member says that the squad is still here, so that takes a sign-in too.
      if (!post) return send(res, 200, matches.state(sm[1], social.caller(req) ?? undefined));
      const who = social.mustBe(req);
      const squad = await inbox.squadOf(sm[1], who);
      const b = await body<{ leave?: boolean; symbol?: string; up?: boolean; stake?: number }>(req);
      if (b.leave) matches.leave(squad.id);
      else await matches.wait(squad, who, String(b.symbol), !!b.up, Number(b.stake));
      return send(res, 200, matches.state(squad.id, who));
    }

    // --- a squad's votes: only its members, signed in, and only checked signatures (inbox.ts) ---
    const sq = /^\/squads\/([\w-]+)\/proposals(?:\/([\w-]+))?$/.exec(p);
    if (sq) {
      const [, squad, vote] = sq;
      if (!post) return send(res, 200, vote ? await inbox.review(inbox.get(squad, vote)) : await Promise.all(inbox.list(squad).map((v) => inbox.review(v))));
      const who = social.mustBe(req);
      if (!vote) return send(res, 200, await inbox.propose(squad, who, await body(req)));
      return send(res, 200, await inbox.sign(squad, vote, who, String((await body<{ auth?: string }>(req)).auth), visitor(req)));
    }
    const v1 = /^\/squads\/([\w-]+)$/.exec(p);
    if (v1 && !post) {
      const old = store.data.squads.find((s) => s.id === v1[1]);
      return old ? send(res, 200, old) : send(res, 404, { error: "no such squad" });
    }

    // --- coach (optional, Claude Haiku with visible tool calls): only for players who signed in, see social/coach.ts ---
    if (p === "/coach" && req.method === "POST") return void (await social.handle(req, res, "/social/coach", url));

    // --- the old address of a fight's picture ---
    const card = /^\/card\/clash\/(\d{1,12})\.svg$/.exec(p);
    if (card) return void res.writeHead(302, { Location: `${url.pathname.startsWith("/api/") ? "/api" : ""}/picture/clash/${card[1]}.jpg`, "Access-Control-Allow-Origin": "*" }).end();

    return send(res, 404, { error: "not found" });
  } catch (e) {
    if (e instanceof Refused) return send(res, e.status, { error: e.message, code: e.code, ...e.more });
    return send(res, (e as { name_?: string }).name_ === "Busy" ? 503 : 500, { error: (e as Error).message });
  }
});

/**
 * The proxy in front has to be the one who closes an idle connection. Traefik does after 90 s, Node after 6, and a call that
 * Traefik sent in that moment came back to the player as "502 Bad Gateway" without ever getting here.
 */
server.keepAliveTimeout = 120_000;
server.listen(PORT, () => {
  console.log(`${PRODUCT} server on :${PORT}${webDist ? " (app and API)" : ""} relay=${relayKp.publicKey()} keeper=${keeperKey ?? "off"} house=${house ? "on" : "off"} coach=${social.coachOff() ? "off" : "on"}`);
});

function stop() {
  // Open chat streams would otherwise hold the process; everything that matters is on chain or already saved.
  prices?.stop();
  social.stop();
  server.closeAllConnections();
  server.close(() => process.exit(0));
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
