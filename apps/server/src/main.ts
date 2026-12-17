/**
 * Agon server: the fee-sponsoring relay, the keeper, and the off-chain parts
 * that are labelled as such in the app (room chat, squad registry + signing
 * inbox, display names, share cards, the optional Haiku coach).
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { Relay } from "./relay.ts";
import { Keeper } from "./keeper.ts";
import { Store, type ChatMessage, type Proposal, type Squad, type SquadMember } from "./store.ts";
import { coach, coachAvailable } from "./coach.ts";
import { clashCard } from "./cards.ts";
import { deployVault } from "./squads.ts";

// Env: apps/server/.env, then the optional Anthropic key file. Values are never logged.
const envFile = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const anthropicEnv = process.env.AGON_ANTHROPIC_ENV;
if (anthropicEnv && existsSync(anthropicEnv)) process.loadEnvFile(anthropicEnv);

const PORT = Number(process.env.AGON_SERVER_PORT ?? 8787);
const store = new Store(process.env.AGON_DATA ?? fileURLToPath(new URL("../data/agon.json", import.meta.url)));

function key(name: string): Keypair | null {
  const s = process.env[name];
  return s ? Keypair.fromSecret(s) : null;
}
const relayKp = key("AGON_RELAYER_SECRET");
const keeperKp = key("AGON_KEEPER_SECRET");
const relay = relayKp ? new Relay(relayKp) : null;
const keeper = keeperKp ? new Keeper(keeperKp) : null;
if (keeper && process.env.AGON_KEEPER !== "off") keeper.start();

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
  const p = url.pathname;
  try {
    if (req.method === "OPTIONS") return send(res, 204, null);

    if (p === "/health") {
      return send(res, 200, {
        ok: true,
        relay: relayKp?.publicKey() ?? null,
        keeper: keeperKp?.publicKey() ?? null,
        coach: coachAvailable(),
      });
    }

    // --- relay (smart-account-kit RelayerClient protocol) ---
    if (p === "/relay" && req.method === "POST") {
      if (!relay) return send(res, 503, { success: false, error: "Setup required: AGON_RELAYER_SECRET is not set", code: "SETUP" });
      const r = await relay.handle(await body(req));
      console.log(`relay ${r.success ? "ok " + r.data?.hash : "refused " + r.code + ": " + String(r.error).slice(0, 4000)}`);
      return send(res, r.success ? 200 : 400, r);
    }

    if (p === "/keeper") return send(res, 200, { keeper: keeperKp?.publicKey() ?? null, log: keeper?.log ?? [] });

    // --- display names (off-chain) ---
    if (p === "/names" && req.method === "GET") return send(res, 200, store.data.names);
    if (p === "/names" && req.method === "POST") {
      const b = await body<{ address: string; name: string }>(req);
      if (!isAccount(b.address)) return send(res, 400, { error: "bad address" });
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

    // --- squads (registry + 2-of-3 signing inbox; the vault itself is on chain) ---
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
      if (!relayKp) return send(res, 503, { error: "Setup required: AGON_RELAYER_SECRET is not set" });
      const d = await deployVault(relayKp, squad.id, squad.members, squad.threshold);
      squad.vault = d.vault;
      squad.deployTx = d.hash;
      store.save();
      console.log(`squad ${squad.id} vault ${d.vault} ${d.hash}`);
      return send(res, 200, squad);
    }
    const sq = /^\/squads\/([\w-]+)(?:\/proposals(?:\/([\w-]+))?)?$/.exec(p);
    if (sq) {
      const squad = store.data.squads.find((s) => s.id === sq[1]);
      if (!squad) return send(res, 404, { error: "no such squad" });
      if (!p.includes("/proposals")) return send(res, 200, squad);
      if (!sq[2] && req.method === "GET") return send(res, 200, store.data.proposals.filter((x) => x.squad === squad.id).slice(-30).reverse());
      if (!sq[2] && req.method === "POST") {
        const b = await body<Proposal>(req);
        const pr: Proposal = {
          id: randomUUID().slice(0, 8),
          squad: squad.id,
          summary: clean(b.summary, 160),
          func: String(b.func),
          auth: String(b.auth),
          otherAuth: Array.isArray(b.otherAuth) ? b.otherAuth.map(String) : [],
          contextRuleIds: b.contextRuleIds,
          expiration: Number(b.expiration),
          signers: Array.isArray(b.signers) ? b.signers.map(String) : [],
          status: "collecting",
          createdBy: String(b.createdBy),
          createdAt: Date.now(),
        };
        store.data.proposals.push(pr);
        store.save();
        return send(res, 200, pr);
      }
      const pr = store.data.proposals.find((x) => x.id === sq[2] && x.squad === squad.id);
      if (!pr) return send(res, 404, { error: "no such proposal" });
      if (req.method === "GET") return send(res, 200, pr);
      if (req.method === "POST") {
        // A member adds a signature to the auth entry; at the threshold it is relayed.
        const b = await body<{ auth: string; signer: string }>(req);
        pr.auth = String(b.auth);
        if (!pr.signers.includes(b.signer)) pr.signers.push(b.signer);
        if (pr.signers.length >= squad.threshold && relay) {
          const r = await relay.handle({ func: pr.func, auth: [pr.auth, ...pr.otherAuth] });
          pr.status = r.success ? "submitted" : "failed";
          pr.hash = r.data?.hash;
          pr.error = r.error;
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
  console.log(`agon server on :${PORT} relay=${relayKp?.publicKey() ?? "SETUP REQUIRED"} keeper=${keeperKp?.publicKey() ?? "off"} coach=${coachAvailable() ? "on" : "off"}`);
});
