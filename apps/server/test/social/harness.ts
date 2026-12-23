/**
 * The real social server on a local port, and the app's own client talking to it over HTTP. No network: what the chain
 * said is testnet.json, recorded from testnet by record.ts, and a card or squad that isn't in it can't be checked here.
 * `enter` starts where a sign-in ends, with a chat key the server knows. The sign-in itself is in test/testnet.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ed25519 } from "@noble/curves/ed25519.js";
import { Keypair } from "@stellar/stellar-sdk";
import { SocialClient, memorySessions, signedBytes, type Signed, type SocialEvent } from "@dohyo/sdk";
import { Db } from "../../src/social/db.ts";
import { Social, type SocialSetup } from "../../src/social/index.ts";
import { KEY_LIFE } from "../../src/social/sign-in.ts";
import * as people from "../../src/social/people.ts";

export const recorded = JSON.parse(readFileSync(new URL("./testnet.json", import.meta.url), "utf8")) as { kind: string; id: string; value: unknown }[];

/** Squad 1 on testnet, "Iron Lotus": Ada founded it, Bo and Cy hold the other two keys. */
export const SQUAD = "1";
export const ADA = "CB63TYEG2UBC6OBSZXEK6GQGWCHTV53DIXQZYB72GLQAMD7LUYSER6U6";
export const BO = "CAMMWIPIPOOUI7ERPJTXXXGSL3LUFQ7PRWAI25GV32HLNDEL7VQMRLE7";
export const CY = "CBWTIDNAYSPGB3TSJKPSL37YFQHX7C5VJ2NQ3YSXTTOZUGGPMKRYWSAC";
/** Founders of other squads there: strangers to squad 1. */
export const NIA = "CDRHF6CNLPQFVPOGCCN2QWZIG7TNSXKJN2IOSDUD5F2CG2EPCG2JFBVH";
export const JUNI = "CBYR47OSKTCSR2KJMHOAGOO22PQE4PY2VJDJ2HUQ5QB33OYDS7AZ5FSV";
/** A house bot's seat holder in squads 4 to 20. */
export const MILON = "GCNU4FYZS2SNAJUDF76WALO62YNCDM26JKVTXQGLPJZMQRYFDDTKSFIS";

const HOME = "localhost:5190";
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

export class World {
  social!: Social;
  http!: Server;
  base = "";
  readonly secrets = { web: Keypair.random(), token: randomBytes(32) };
  private readonly stops: (() => void)[] = [];

  constructor(readonly o: Partial<SocialSetup> & { file?: string; port?: number } = {}) {}

  async start() {
    const file = this.o.file ?? ":memory:";
    this.social = new Social({ chain: false, house: () => new Map([[MILON, "Milon"]]), secrets: this.secrets, visitor: (req) => String(req.headers["x-test-ip"] ?? "1.1.1.1"), ...this.o, db: file });
    const { facts } = this.social.x;
    for (const r of recorded) {
      if (r.kind === "squad") facts.putSquad(r.value as never);
      else if (r.kind === "clash") facts.putClash(r.value as never);
      else if (r.kind === "royale") facts.putRoyale(r.value as never);
      else if (r.kind === "room") facts.putRoom(r.value as never);
      else if (r.kind === "record") facts.putRecord(r.id, r.value as never);
    }
    this.http = createServer((req, res) => {
      const url = new URL(req.url!, "http://x");
      void this.social.handle(req, res, url.pathname, url).then((mine) => mine || res.writeHead(404).end());
    });
    await new Promise<void>((ok) => this.http.listen(this.o.port ?? 0, "127.0.0.1", ok));
    this.base = `http://127.0.0.1:${(this.http.address() as AddressInfo).port}`;
    this.social.start();
    return this;
  }
  async stop() {
    this.stops.splice(0).forEach((f) => f());
    this.social.stop();
    this.http.closeAllConnections();
    await new Promise((ok) => this.http.close(ok));
  }
  /** As if everybody had been quiet for a while. The limits have a test of their own. */
  rest() {
    (this.social.x.limits as unknown as { buckets: Map<string, unknown> }).buckets.clear();
  }
  get db(): Db {
    return this.social.x.db;
  }

  /** Somebody who has signed in, with the app's client. */
  async enter(account: string) {
    const seed = ed25519.utils.randomSecretKey();
    const key = hex(ed25519.getPublicKey(seed));
    const now = Date.now();
    this.db.run("INSERT INTO keys (key, account, home, made_at, expires_at, approval) VALUES (?, ?, ?, ?, ?, '')", key, account, HOME, now, now + KEY_LIFE);
    people.meet(this.social.x, account);
    const t = this.social.x.sign.token({ address: account, key, home: HOME });
    const sessions = memorySessions();
    await sessions.save(account, { session: { account, home: HOME, key, keyExpiresAt: now + KEY_LIFE, ...t }, kept: { seed } });
    const client = new SocialClient({ server: this.base, sessions, origin: `http://${HOME}` });
    await client.restore(account);
    return new Someone(this, account, client, seed, key, t.token);
  }
  visitor() {
    return new SocialClient({ server: this.base, sessions: memorySessions(), origin: `http://${HOME}` });
  }

  /** Opens a stream and keeps everything it says. */
  listen(client: SocialClient, since?: number) {
    const events: SocialEvent[] = [];
    const stop = client.listen({ onEvent: (e) => events.push(e) }, since);
    this.stops.push(stop);
    const until = async <T extends SocialEvent["type"]>(type: T, ok: (e: Extract<SocialEvent, { type: T }>) => boolean = () => true, ms = 4_000) => {
      for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) {
        const e = events.find((x) => x.type === type && ok(x as Extract<SocialEvent, { type: T }>));
        if (e) return e as Extract<SocialEvent, { type: T }>;
      }
      throw new Error(`no "${type}" came. What did: ${events.map((e) => e.type).join(", ") || "nothing"}`);
    };
    return { events, stop, until };
  }
}

export class Someone {
  constructor(
    readonly world: World,
    readonly address: string,
    readonly client: SocialClient,
    readonly seed: Uint8Array,
    readonly key: string,
    readonly token: string,
  ) {}
  /** An action signed by hand, to send it wrong. */
  sign(over: Partial<Signed> = {}, as = this.address): Signed {
    const bare = { type: "message.send", body: { channel: "squad:1:general", text: "by hand" }, key: this.key, at: Date.now(), nonce: hex(randomBytes(16)), ...over } as Omit<Signed, "sig">;
    return { ...bare, sig: hex(ed25519.sign(signedBytes(HOME, as, bare), this.seed)) } as Signed;
  }
  async post(path: string, body: unknown, token: string | null = this.token) {
    const res = await fetch(`${this.world.base}/social${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }
}
export const quiet = (ms = 250) => new Promise((ok) => setTimeout(ok, ms));
