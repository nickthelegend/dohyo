/**
 * Agon server: the fee-sponsoring relay, the keeper, the house bots, and the
 * off-chain parts that are labelled as such in the app (room chat, the squad
 * signing inbox, display names, share cards, the optional Haiku coach).
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { StrKey, xdr } from "@stellar/stellar-sdk";
import { PRODUCT, credentialAddress, server as testnet } from "@agon/sdk";
import { Relay, visitorOf } from "./relay.ts";
import { Keeper } from "./keeper.ts";
import { Matches } from "./matches.ts";
import { Store, type ChatMessage, type Proposal, type Squad, type SquadMember, type Vote } from "./store.ts";
import { coach, coachAvailable } from "./coach.ts";
import { clashCard } from "./cards.ts";
import { checkSigned, deployVault, findSquad, houseSign } from "./squads.ts";
import { House } from "./house.ts";
import { Crowd } from "./crowd.ts";
import { ensureFunded, loadKeys } from "./keys.ts";
import { Reserve } from "./reserve.ts";
import { serveWeb } from "./web.ts";
import { openSocial } from "./social/index.ts";

// Env: apps/server/.env, then the optional Anthropic key file. Values are never logged.
const envFile = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const anthropicEnv = process.env.AGON_ANTHROPIC_ENV;
if (anthropicEnv && existsSync(anthropicEnv)) process.loadEnvFile(anthropicEnv);

const PORT = Number(process.env.AGON_SERVER_PORT ?? 8787);
const store = new Store(process.env.AGON_DATA ?? fileURLToPath(new URL("../data/agon.json", import.meta.url)));

/** The built web app, when this process serves it too (pnpm start, Docker). */
const webDist = process.env.AGON_WEB_DIST;

const crowd = new Crowd();

const keys = loadKeys(process.env.AGON_KEYS ?? fileURLToPath(new URL("../data/keys.json", import.meta.url)));
const relayKp = keys.RELAYER;
const keeperKp = keys.KEEPER;
const relay = new Relay(relayKp);
const house = process.env.AGON_HOUSE === "off" ? null : new House(keys);
relay.onPlayer = (address) => house?.meet(address);
const keeper = new Keeper(keeperKp, (a) => house?.has(a) ?? false);

/** Puts a vote in a squad's inbox. Its members have about an hour to sign. */
async function addVote(squad: string, v: Vote): Promise<Proposal> {
  const pr: Proposal = {
    id: randomUUID().slice(0, 8),
    squad,
    summary: clean(v.summary, 160),
    func: String(v.func),
    auth: String(v.auth),
    otherAuth: Array.isArray(v.otherAuth) ? v.otherAuth.map(String) : [],
    contextRuleIds: v.contextRuleIds,
    expiration: (await testnet.getLatestLedger()).sequence + 720,
    signers: [],
    status: "collecting",
    createdBy: String(v.createdBy),
    createdAt: Date.now(),
  };
  store.data.proposals.push(pr);
  store.save();
  return pr;
}
const matches = new Matches(
  (a) => house?.has(a) ?? false,
  addVote,
  (id, why) => {
    const pr = store.data.proposals.find((x) => x.id === id);
    if (pr?.status !== "collecting") return;
    Object.assign(pr, { status: "failed", error: why });
    store.save();
  },
);

/** Squads as servers, chat and people. It keeps its own database next to agon.json, and reads that file once. */
const social = openSocial({
  db: join(dirname(store.file), "social.db"),
  secrets: join(dirname(store.file), "social-keys.json"),
  old: store.file,
  house: () => new Map((house?.bots ?? []).map((b) => [b.address, b.name])),
  votes: () => store.data.proposals,
  visitor: (req) => visitor(req),
});

/** What the relay and keeper need before the server opens. The reserve fills up behind it. */
const FLOAT = 5_000;
const reserve = new Reserve({ relay: relayKp.publicKey(), keeper: keeperKp.publicKey(), talos: keys.TALOS.publicKey() });
/** Behind a proxy of ours (AGON_PROXY=on) the visitor is the last address it added. Anyone can fake the header otherwise. */
const visitor = (req: IncomingMessage) =>
  visitorOf((process.env.AGON_PROXY === "on" && String(req.headers["x-forwarded-for"] ?? "").split(",").pop()?.trim()) || (req.socket.remoteAddress ?? ""));

/** Why the server isn't ready to pay for or play anything yet, in words the app can show. */
let starting: string | null = "Funding the server's testnet accounts";
async function boot() {
  for (let attempt = 1; starting; attempt++) {
    try {
      await ensureFunded(relayKp, FLOAT);
      await ensureFunded(keeperKp, FLOAT);
      starting = null;
      console.log("relay and keeper funded");
    } catch (e) {
      starting = "Stellar testnet isn't letting this server make its accounts, so nobody can sign yet. You can still look around. Trying again.";
      console.error(`Couldn't fund the server's testnet accounts yet: ${(e as Error).message.slice(0, 160)}. Trying again.`);
      await new Promise((r) => setTimeout(r, Math.min(30_000, 3_000 * attempt)));
    }
  }
  if (process.env.AGON_KEEPER !== "off") keeper.start();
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
social.start();
setInterval(() => void ensureFunded(relayKp, FLOAT).catch((e) => console.error("relay top-up failed:", (e as Error).message)), 10 * 60_000);
setInterval(() => void ensureFunded(keeperKp, FLOAT).catch((e) => console.error("keeper top-up failed:", (e as Error).message)), 10 * 60_000);

function memberOf(m: Partial<SquadMember> | undefined): SquadMember | null {
  if (!m || !isAccount(String(m.address)) || !/^[0-9a-f]{130}$/.test(String(m.publicKey)) || !/^[\w-]{16,512}$/.test(String(m.credentialId))) return null;
  return { address: String(m.address), name: clean(String(m.name ?? ""), 24), credentialId: String(m.credentialId), publicKey: String(m.publicKey) };
}

const streams = new Map<number, Set<ServerResponse>>();

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, X-Client-Name, X-Client-Version",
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
  if (webDist && serveWeb(webDist, url.pathname, req, res)) return;
  const p = url.pathname.replace(/^\/api(?=\/)/, "");
  try {
    if (await social.handle(req, res, p, url)) return;
    if (req.method === "OPTIONS") return send(res, 204, null);

    if (p === "/health") {
      return send(res, 200, {
        ok: true,
        starting,
        toppingUp: relay.toppingUp,
        reserve: { firstFights: reserve.fights, storagePrice: reserve.price, error: reserve.error },
        relay: relayKp.publicKey(),
        keeper: keeperKp.publicKey(),
        house: house ? { ready: house.ready, error: house.error } : null,
        coach: coachAvailable(),
      });
    }

    // --- relay (smart-account-kit RelayerClient protocol) ---
    if (p === "/relay" && req.method === "POST") {
      if (starting) return send(res, 503, { success: false, error: starting, code: "STARTING" });
      const r = await relay.handle(await body(req), visitor(req));
      console.log(`relay ${r.success ? "ok " + r.data?.hash : "refused " + r.code + ": " + String(r.error).slice(0, 4000)}`);
      return send(res, r.success ? 200 : 400, r);
    }

    // Test XLM for a new account when Friendbot has none to give.
    if (p === "/relay/welcome" && req.method === "POST") {
      if (starting) return send(res, 503, { success: false, error: starting, code: "STARTING" });
      const r = await relay.welcome(String((await body<{ address?: string }>(req)).address), visitor(req));
      console.log(`welcome ${r.success ? "ok " + r.data?.hash : "refused " + r.code + ": " + String(r.error).slice(0, 400)}`);
      return send(res, r.success ? 200 : 400, r);
    }

    if (p === "/keeper") return send(res, 200, { keeper: keeperKp.publicKey(), log: keeper.log });

    // --- house bots ---
    if (p === "/house") return send(res, 200, house ? { ...house.status(), out: reserve.out } : { ready: false, error: "House bots are switched off on this server.", bots: [], log: [] });
    const hold = /^\/house\/hold\/(clash|royale)\/(\d+)$/.exec(p);
    if (hold && req.method === "POST") {
      house?.hold(hold[1] as "clash" | "royale", hold[2]);
      return send(res, 200, { ok: true });
    }
    if (p === "/house/meet" && req.method === "POST") {
      const b = await body<{ address?: string }>(req);
      if (!isAccount(b.address)) return send(res, 400, { error: "address must be a Stellar account or contract" });
      house?.meet(b.address);
      return send(res, 200, { ok: true });
    }
    const fill = /^\/house\/squad\/(\d+)$/.exec(p);
    if (fill && req.method === "POST") {
      if (!house?.ready) return send(res, 503, { error: house?.error ?? "The house bots aren't ready yet. Try again in a few seconds." });
      const b = await body<{ passes: Record<string, string> }>(req);
      return send(res, 200, { hashes: await house.fillSquad(BigInt(fill[1]), b.passes ?? {}) });
    }

    // --- who is watching a clash (off-chain, in memory) ---
    const watch = /^\/watch\/(\d{1,12})$/.exec(p);
    if (watch && req.method === "POST") {
      const b = await body<{ viewer?: string; cheer?: number }>(req);
      if (!/^[a-z0-9]{8,32}$/.test(b.viewer ?? "")) return send(res, 400, { error: "bad viewer id" });
      return send(res, 200, b.cheer === 0 || b.cheer === 1 ? crowd.cheer(watch[1], b.viewer!, b.cheer) : crowd.see(watch[1], b.viewer!));
    }

    // --- display names (off-chain) ---
    if (p === "/names" && req.method === "GET") return send(res, 200, store.data.names);
    if (p === "/names" && req.method === "POST") {
      const b = await body<{ address: string; name: string }>(req);
      if (!isAccount(b.address)) return send(res, 400, { error: "bad address" });
      if (social.speaksFor(b.address)) return send(res, 403, { error: "This player signs what they do now. Sign in to chat and change the name in your profile." });
      store.data.names[b.address] = clean(b.name, 24);
      store.save();
      return send(res, 200, { ok: true });
    }

    // --- room chat (off-chain) ---
    const chat = /^\/chat\/(\d+)(\/stream)?$/.exec(p);
    if (chat) {
      const room = Number(chat[1]);
      if (chat[2]) {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "Access-Control-Allow-Origin": "*" });
        res.write(`retry: 3000\n\n`);
        let set = streams.get(room);
        if (!set) streams.set(room, (set = new Set()));
        set.add(res);
        const ping = setInterval(() => res.write(`: ping\n\n`), 25_000);
        req.on("close", () => {
          clearInterval(ping);
          set!.delete(res);
        });
        return;
      }
      if (req.method === "POST") {
        const b = await body<{ author: string; text: string }>(req);
        if (!isAccount(b.author)) return send(res, 400, { error: "bad author" });
        if (social.speaksFor(b.author)) return send(res, 403, { error: "This player signs what they say now. Sign in to chat and write there." });
        const text = clean(b.text, 280);
        if (!text) return send(res, 400, { error: "empty message" });
        const m: ChatMessage = { id: store.data.nextChat++, room, author: b.author, name: store.data.names[b.author] ?? "", text, at: Date.now() };
        store.data.chat.push(m);
        if (store.data.chat.length > 5_000) store.data.chat.splice(0, 1_000);
        store.save();
        for (const s of streams.get(room) ?? []) s.write(`data: ${JSON.stringify(m)}\n\n`);
        return send(res, 200, m);
      }
      return send(res, 200, store.data.chat.filter((m) => m.room === room).slice(-100));
    }

    // --- squads v1: the registry before the Squads contract, kept for links made then ---
    if (p === "/squads" && req.method === "GET") return send(res, 200, store.data.squads);
    if (p === "/squads" && req.method === "POST") {
      // A forming squad: the creator's passkey signer goes in first.
      const b = await body<{ name: string; member: SquadMember }>(req);
      const m = memberOf(b.member);
      if (!m) return send(res, 400, { error: "a member is an account address, a display name, a passkey credential id and its 65-byte public key (hex)" });
      const s: Squad = { id: randomUUID().slice(0, 8), name: clean(b.name, 32) || "Unnamed squad", vault: "", members: [m], threshold: 2, deployTx: "", createdAt: Date.now() };
      store.data.squads.push(s);
      store.save();
      return send(res, 200, s);
    }
    const sqj = /^\/squads\/([\w-]+)\/(join|deploy)$/.exec(p);
    if (sqj && req.method === "POST") {
      const squad = store.data.squads.find((s) => s.id === sqj[1]);
      if (!squad) return send(res, 404, { error: "no such squad" });
      if (squad.vault) return send(res, 400, { error: "this squad's vault is already deployed" });
      if (sqj[2] === "join") {
        const m = memberOf((await body<{ member: SquadMember }>(req)).member);
        if (!m) return send(res, 400, { error: "bad member" });
        if (squad.members.some((x) => x.address === m.address || x.credentialId === m.credentialId)) return send(res, 400, { error: "already a member" });
        if (squad.members.length >= 3) return send(res, 400, { error: "squad is full" });
        squad.members.push(m);
        store.save();
        return send(res, 200, squad);
      }
      if (squad.members.length !== 3) return send(res, 400, { error: "a squad needs exactly 3 members before its vault is deployed" });
      const d = await deployVault(relay, visitor(req), squad.id, squad.members, squad.threshold);
      squad.vault = d.vault;
      squad.deployTx = d.hash;
      store.save();
      console.log(`squad ${squad.id} vault ${d.vault} ${d.hash}`);
      return send(res, 200, squad);
    }
    // --- squad against squad ---
    if (p === "/squads/waiting") return send(res, 200, matches.list());
    const sm = /^\/squads\/([\w-]+)\/match$/.exec(p);
    if (sm) {
      if (req.method === "GET") return send(res, 200, matches.state(sm[1], url.searchParams.get("by") ?? undefined));
      const b = await body<{ by: string; leave?: boolean; symbol?: string; up?: boolean; stake?: number }>(req);
      const squad = await findSquad(sm[1], store.data.squads);
      if (!squad?.vault) return send(res, 404, { error: "no such squad, or it has no vault yet" });
      if (!squad.members.includes(String(b.by))) return send(res, 403, { error: "only this squad's members can do that" });
      if (b.leave) matches.leave(squad.id);
      else await matches.wait(squad, String(b.by), String(b.symbol), !!b.up, Number(b.stake));
      return send(res, 200, matches.state(squad.id, String(b.by)));
    }
    const sq = /^\/squads\/([\w-]+)(?:\/proposals(?:\/([\w-]+))?)?$/.exec(p);
    if (sq) {
      if (!p.includes("/proposals")) {
        const v1 = store.data.squads.find((s) => s.id === sq[1]);
        return v1 ? send(res, 200, v1) : send(res, 404, { error: "no such squad" });
      }
      // --- the 2-of-3 signing inbox, for squads in either registry ---
      const squad = await findSquad(sq[1], store.data.squads);
      if (!squad) return send(res, 404, { error: "no such squad" });
      if (!sq[2] && req.method === "GET") return send(res, 200, store.data.proposals.filter((x) => x.squad === squad.id).slice(-30).reverse());
      if (!sq[2] && req.method === "POST") {
        const b = await body<Vote>(req);
        if (!squad.vault) return send(res, 400, { error: "this squad has no vault yet" });
        if (!squad.members.includes(String(b.createdBy))) return send(res, 403, { error: "only this squad's members can propose" });
        if (credentialAddress(xdr.SorobanAuthorizationEntry.fromXDR(String(b.auth), "base64")) !== squad.vault) return send(res, 400, { error: "that call isn't for this squad's vault" });
        return send(res, 200, await addVote(squad.id, b));
      }
      const pr = store.data.proposals.find((x) => x.id === sq[2] && x.squad === squad.id);
      if (!pr) return send(res, 404, { error: "no such proposal" });
      if (req.method === "GET") return send(res, 200, pr);
      if (req.method === "POST") {
        // A member adds a signature to the auth entry; at the threshold it is relayed.
        if (pr.status !== "collecting") return send(res, 400, { error: "this proposal has already been sent" });
        const b = await body<{ auth: string; signer: string }>(req);
        if (!squad.members.includes(b.signer)) return send(res, 403, { error: "only this squad's members can sign" });
        let count = checkSigned(pr.auth, String(b.auth));
        pr.auth = String(b.auth);
        if (!pr.signers.includes(b.signer)) pr.signers.push(b.signer);
        // A house bot with a seat follows a human member's lead, never the other way round.
        const bot = count < squad.threshold ? house?.signerIn(squad.members) : undefined;
        if (bot && !house!.has(b.signer)) {
          const signed = await houseSign(pr, bot.kp);
          count = checkSigned(pr.auth, signed);
          pr.auth = signed;
          pr.signers.push(bot.address);
        }
        if (count >= squad.threshold) {
          const r = await relay.handle({ func: pr.func, auth: [pr.auth, ...pr.otherAuth] }, visitor(req));
          pr.status = r.success ? "submitted" : "failed";
          pr.hash = r.data?.hash;
          pr.error = r.error;
          void matches.sent(pr);
        }
        store.save();
        return send(res, 200, pr);
      }
    }

    // --- coach (optional, Claude Haiku with visible tool calls) ---
    if (p === "/coach" && req.method === "POST") {
      const b = await body<{ question: string; context?: Record<string, unknown> }>(req);
      return send(res, 200, await coach(clean(b.question, 600), b.context ?? {}));
    }

    // --- share cards (SVG built from on-chain data) ---
    const card = /^\/card\/clash\/(\d+)\.svg$/.exec(p);
    if (card) {
      const svg = await clashCard(BigInt(card[1]), store.data.names);
      res.writeHead(200, { "Content-Type": "image/svg+xml", "Access-Control-Allow-Origin": "*", "Cache-Control": "max-age=30" });
      return res.end(svg);
    }

    return send(res, 404, { error: "not found" });
  } catch (e) {
    return send(res, 500, { error: (e as Error).message });
  }
});

server.listen(PORT, () => {
  console.log(`${PRODUCT} server on :${PORT}${webDist ? " (app and API)" : ""} relay=${relayKp.publicKey()} keeper=${keeperKp.publicKey()} house=${house ? "on" : "off"} coach=${coachAvailable() ? "on" : "off"}`);
});

function stop() {
  // Open chat streams would otherwise hold the process; everything that matters is on chain or already saved.
  social.stop();
  server.closeAllConnections();
  server.close(() => process.exit(0));
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
