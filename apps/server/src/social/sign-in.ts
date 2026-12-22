/**
 * Who is speaking. One passkey approval (SEP-45) proves an account and approves a chat key made in that browser.
 *
 * The server hands out two authorization entries for the same call to SDF's web-auth contract: its own, signed, and the
 * account's, which the passkey signs. The call's arguments name this site, a one-time nonce, the chat key, what it may
 * do and until when, so the approval covers all of them. The server then simulates the call on testnet: the account's
 * own contract checks the passkey, exactly as it would for a payment. Nothing is sent, and nothing is paid.
 *
 * After that the browser holds a token for an hour, and the chat key renews it for a week without a prompt. The chat
 * key is known only here. No contract has heard of it, so whoever steals it can talk, and can't move anything.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Account, Keypair, Operation, StrKey, TransactionBuilder, authorizeEntry, rpc, xdr } from "@stellar/stellar-sdk";
import { TESTNET, WEB_AUTH, canonical, checkSignature, credentialAddress, patient, readEntries, server as testnet, webAuthArgs, webAuthEntry, writeEntries, type Signed, type SignInChallenge } from "@agon/sdk";
import type { Db } from "./db.ts";
import { Refused, refuse } from "./errors.ts";

const HOUR = 3_600_000;
export const TOKEN_LIFE = HOUR;
export const KEY_LIFE = 7 * 24 * HOUR;
/** How long somebody has to answer the passkey prompt. */
const CHALLENGE_LIFE = 5 * 60_000;
const CHALLENGE_LEDGERS = 60;
/** How far an action's time may be off, and so how long its nonce has to be remembered. */
export const CLOCK_SLACK = 2 * 60_000;

export interface Secrets {
  /** The server's half of the sign-in. Its account has to exist on testnet, and never holds more than its friendbot XLM. */
  web: Keypair;
  /** Signs the tokens. */
  token: Buffer;
}

/** Made on the first start and kept next to the database, readable by its owner only. Never logged. */
export function loadSecrets(file: string): Secrets {
  let saved: { web: string; token: string };
  if (existsSync(file)) saved = JSON.parse(readFileSync(file, "utf8"));
  else {
    saved = { web: Keypair.random().secret(), token: randomBytes(32).toString("hex") };
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(saved), { mode: 0o600 });
    chmodSync(file, 0o600);
  }
  return { web: Keypair.fromSecret(process.env.AGON_WEB_AUTH_SECRET || saved.web), token: Buffer.from(saved.token, "hex") };
}

/**
 * The sites that may sign people in: this computer, and what AGON_ORIGINS names (`https://a.example,https://b.example`).
 * A site is its host with its port, as in a browser's address bar.
 */
export function allowedHomes(env = process.env.AGON_ORIGINS): (home: string) => boolean {
  const named = new Set((env ?? "").split(",").map((o) => o.trim()).filter(Boolean).map((o) => new URL(o).host));
  return (home) => named.has(home) || /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/.test(home);
}

/** Who a request comes from, once its token has been checked. */
export interface Viewer {
  address: string;
  key: string;
  home: string;
}

interface KeyRow {
  key: string;
  account: string;
  home: string;
  expires_at: number;
  ended_at: number | null;
}

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const HEADER = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));

export class SignIn {
  private pinned = 0;
  constructor(
    private readonly db: Db,
    private readonly secrets: Secrets,
    readonly allowed = allowedHomes(),
    private readonly chain: rpc.Server = testnet,
  ) {}

  /** Hands out a challenge for one account, one site and one chat key. */
  async challenge(q: { account?: string | null; home?: string | null; chatKey?: string | null; domain: string }): Promise<SignInChallenge> {
    const account = q.account ?? "";
    const chatKey = q.chatKey ?? "";
    const home = q.home ?? "";
    if (!StrKey.isValidContract(account) && !StrKey.isValidEd25519PublicKey(account)) refuse("BAD_INPUT", "That isn't a Stellar account.");
    if (!/^[0-9a-f]{64}$/.test(chatKey)) refuse("BAD_INPUT", "A chat key is 32 bytes in hex.");
    if (this.db.get("SELECT 1 FROM keys WHERE key = ?", chatKey)) refuse("BAD_INPUT", "That chat key has been used before. Make a new one.");
    if (!this.allowed(home)) refuse("NOT_ALLOWED", `Nobody can sign in at ${home.slice(0, 80) || "an unnamed site"} yet. Whoever runs this server has to add it to AGON_ORIGINS.`);
    await this.pin(); // before the passkey prompt, not after it
    const now = Date.now();
    const latest = (await this.reach(() => this.chain.getLatestLedger())).sequence;
    const args = {
      account,
      home_domain: home,
      web_auth_domain: q.domain,
      web_auth_domain_account: this.secrets.web.publicKey(),
      nonce: randomBytes(24).toString("base64url"),
      chat_key: chatKey,
      chat_key_scope: "chat",
      chat_key_expires: String(now + KEY_LIFE),
    };
    const nonce = () => randomBytes(8).readBigInt64BE();
    const ledger = latest + CHALLENGE_LEDGERS;
    const ours = await authorizeEntry(webAuthEntry(args.web_auth_domain_account, args, nonce()), this.secrets.web, ledger, TESTNET.passphrase);
    this.db.run("DELETE FROM challenges WHERE expires_at < ?", now);
    this.db.run("INSERT INTO challenges (nonce, args, entry, expires_at, ledger) VALUES (?, ?, ?, ?, ?)", args.nonce, canonical(args), ours.toXDR("base64"), now + CHALLENGE_LIFE, ledger);
    return {
      authorization_entries: writeEntries([ours, webAuthEntry(account, args, nonce())]),
      network_passphrase: TESTNET.passphrase,
      web_auth_contract: WEB_AUTH.contract,
      server_account: args.web_auth_domain_account,
      home_domain: home,
      web_auth_domain: q.domain,
      chat_key: chatKey,
      chat_key_expires: Number(args.chat_key_expires),
      server_time: now,
      expires_ledger: ledger,
    };
  }

  /** Takes the signed entries, has testnet check them, and opens a session. */
  async answer(entriesXdr: string): Promise<{ token: string; token_expires: number; viewer: Viewer }> {
    const wrong = (why: string) => new Refused("BAD_SIGNATURE", `That sign-in wasn't accepted: ${why}.`);
    let entries: xdr.SorobanAuthorizationEntry[];
    let args: Record<string, string>;
    try {
      entries = readEntries(entriesXdr);
      args = webAuthArgs(entries[0]);
    } catch {
      throw wrong("it isn't an answer to this server's request");
    }
    const said = canonical(args);
    const row = this.db.get<{ args: string; entry: string; expires_at: number; ledger: number; used: number }>("SELECT * FROM challenges WHERE nonce = ?", args.nonce ?? "");
    if (!row || row.args !== said) throw wrong("this server never asked for it");
    if (row.used) throw wrong("it has been used already");
    if (row.expires_at < Date.now()) throw wrong("it took too long, so try again");
    // Exactly two entries: ours as we signed it, and the account's for the very same call.
    const theirs = entries.find((e) => credentialAddress(e) === args.account);
    if (entries.length !== 2 || !theirs || !entries.some((e) => e.toXDR("base64") === row.entry)) throw wrong("something in it was changed");
    try {
      if (canonical(webAuthArgs(theirs)) !== said) throw 0;
    } catch {
      throw wrong("something in it was changed");
    }
    const c = theirs.credentials.type === "sorobanCredentialsAddress" ? theirs.credentials.address : theirs.credentials.type === "sorobanCredentialsAddressV2" ? theirs.credentials.addressV2 : null;
    if (!c || c.signatureExpirationLedger > row.ledger) throw wrong("it would be good for too long");
    const site = passkeySite(c.signature);
    if (site !== null && site !== args.home_domain) throw wrong("the passkey was used on another site");

    await this.pin();
    await this.simulate(theirs, [xdr.SorobanAuthorizationEntry.fromXDR(row.entry, "base64"), theirs]);

    const now = Date.now();
    this.db.tx(() => {
      if (!this.db.run("UPDATE challenges SET used = 1 WHERE nonce = ? AND used = 0", args.nonce)) throw wrong("it has been used already");
      this.db.run("INSERT INTO keys (key, account, home, made_at, expires_at, approval) VALUES (?, ?, ?, ?, ?, ?)", args.chat_key, args.account, args.home_domain, now, Number(args.chat_key_expires), writeEntries([theirs]));
    });
    const viewer = { address: args.account, key: args.chat_key, home: args.home_domain };
    const t = this.token(viewer, now);
    return { token: t.token, token_expires: t.tokenExpiresAt, viewer };
  }

  /** The account's own contract decides, on testnet. */
  private async simulate(entry: xdr.SorobanAuthorizationEntry, auth: xdr.SorobanAuthorizationEntry[]) {
    const f = entry.rootInvocation.function;
    if (f.type !== "sorobanAuthorizedFunctionTypeContractFn") throw new Error("unreachable");
    const tx = new TransactionBuilder(new Account(TESTNET.readAccount, "0"), { fee: "100", networkPassphrase: TESTNET.passphrase })
      .addOperation(Operation.invokeHostFunction({ func: xdr.HostFunction.hostFunctionTypeInvokeContract(f.contractFn), auth }))
      .setTimeout(60)
      .build();
    const sim = await this.reach(() => this.chain.simulateTransaction(tx));
    if (rpc.Api.isSimulationError(sim)) {
      const missing = /MissingValue|does not exist|Storage/i.test(sim.error) && !/Auth/.test(sim.error);
      throw new Refused("BAD_SIGNATURE", missing ? "That account isn't on testnet yet." : "That sign-in wasn't accepted: the account didn't approve it.");
    }
  }

  /** The contract belongs to somebody else and can be upgraded, so its code is checked against the one that was read. */
  private async pin() {
    if (Date.now() - this.pinned < 10 * 60_000) return;
    const entry = await this.reach(() => this.chain.getContractData(WEB_AUTH.contract, xdr.ScVal.scvLedgerKeyContractInstance()));
    const data = entry.val;
    const val = data.type === "contractData" ? data.contractData.val : null;
    const exe = val?.type === "scvContractInstance" ? val.instance.executable : null;
    const code = exe?.type === "contractExecutableWasm" ? Buffer.from(exe.wasmHash.toBytes()).toString("hex") : "none";
    if (code !== WEB_AUTH.wasmHash) {
      console.error(`[social] the web-auth contract ${WEB_AUTH.contract} runs ${code} now, not the code that was read. Sign-in stays off until WEB_AUTH in packages/sdk/src/social.ts names it.`);
      refuse("SETUP_REQUIRED", "Nobody can sign in to chat right now: the contract that checks it was changed, and the change has to be looked at first. You can still read, and fights work as usual.");
    }
    this.pinned = Date.now();
  }

  private async reach<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await patient(fn);
    } catch (e) {
      console.error("sign-in couldn't reach testnet:", (e as Error).message?.slice(0, 200));
      throw new Refused("CHAIN_DOWN", "Stellar testnet isn't answering, so nobody can sign in to chat right now. You can still read. Try again in a moment.", { retryAfter: 5 });
    }
  }

  /* ---- tokens ---- */

  private mac(body: string) {
    return createHmac("sha256", this.secrets.token).update(body).digest();
  }

  token(v: Viewer, now = Date.now()): { token: string; tokenExpiresAt: number } {
    const row = this.key(v.key);
    const exp = Math.min(now + TOKEN_LIFE, row.expires_at);
    const body = `${HEADER}.${b64(JSON.stringify({ iss: `https://${v.home}`, sub: v.address, iat: Math.floor(now / 1000), exp: Math.floor(exp / 1000), jti: randomBytes(12).toString("base64url"), home_domain: v.home, chat_key: v.key }))}`;
    return { token: `${body}.${this.mac(body).toString("base64url")}`, tokenExpiresAt: Math.floor(exp / 1000) * 1000 };
  }

  /** Who a token belongs to. Throws if it is forged, run out, or its chat key was ended. */
  read(token: string, now = Date.now()): Viewer {
    const [h, p, s, more] = token.split(".");
    const sig = Buffer.from(s ?? "", "base64url");
    const want = this.mac(`${h}.${p}`);
    if (more !== undefined || h !== HEADER || sig.length !== want.length || !timingSafeEqual(sig, want)) refuse("SIGN_IN", "Sign in again.");
    const c = JSON.parse(Buffer.from(p, "base64url").toString("utf8")) as { sub: string; exp: number; home_domain: string; chat_key: string };
    this.key(c.chat_key, now);
    if (c.exp * 1000 <= now) refuse("TOKEN_EXPIRED", "Your session needs renewing.");
    return { address: c.sub, key: c.chat_key, home: c.home_domain };
  }

  /** A chat key that still works. */
  private key(key: string, now = Date.now()): KeyRow {
    const row = this.db.get<KeyRow>("SELECT * FROM keys WHERE key = ?", key);
    if (!row) throw new Refused("SIGN_IN", "Sign in first.");
    if (row.ended_at) throw new Refused("KEY_EXPIRED", "You signed out here. Sign in again.");
    if (row.expires_at <= now) throw new Refused("KEY_EXPIRED", "It has been a week. Sign in again.");
    return row;
  }

  /** A new token for a chat key that signs for it. */
  renew(s: Signed<"session.renew">, now = Date.now()): { token: string; tokenExpiresAt: number } {
    const row = this.key(String(s?.key), now);
    const v = { address: row.account, key: row.key, home: row.home };
    this.check(v, s, now);
    this.spend(v, s, now);
    return this.token(v, now);
  }

  /** The keys an account signed in with, newest first. */
  keysOf(account: string, now = Date.now()) {
    return this.db.all<KeyRow & { made_at: number }>("SELECT * FROM keys WHERE account = ? AND ended_at IS NULL AND expires_at > ? ORDER BY made_at DESC", account, now);
  }
  end(account: string, key: string | null, now = Date.now()) {
    if (key) this.db.run("UPDATE keys SET ended_at = ? WHERE key = ? AND account = ? AND ended_at IS NULL", now, key, account);
    else this.db.run("UPDATE keys SET ended_at = ? WHERE account = ? AND ended_at IS NULL", now, account);
  }
  alive(key: string, now = Date.now()): boolean {
    return !!this.db.get("SELECT 1 FROM keys WHERE key = ? AND ended_at IS NULL AND expires_at > ?", key, now);
  }

  /* ---- signed actions ---- */

  /** The signature, the clock, and that it hasn't been here before. */
  check(v: Viewer, s: Signed, now = Date.now()) {
    if (typeof s !== "object" || s === null || typeof s.type !== "string" || typeof s.body !== "object" || s.body === null || typeof s.at !== "number") refuse("BAD_INPUT", "That isn't a signed action.");
    // Everything in it is signed, or it isn't taken.
    if (Object.keys(s).some((k) => !["type", "body", "key", "at", "nonce", "sig"].includes(k))) refuse("BAD_INPUT", "That isn't a signed action.");
    if (typeof s.nonce !== "string" || !/^[0-9a-f]{16,64}$/.test(s.nonce)) refuse("BAD_INPUT", "An action needs a random nonce.");
    if (s.key !== v.key || !checkSignature(v.home, v.address, s)) refuse("BAD_SIGNATURE", "The signature doesn't match, so nothing was done.");
    const before = this.db.get<{ result: string | null }>("SELECT result FROM done WHERE key = ? AND nonce = ?", s.key, s.nonce);
    if (before) refuse("REPLAYED", "This has been done already.", { result: before.result ? JSON.parse(before.result) : undefined });
    if (Math.abs(now - s.at) > CLOCK_SLACK) refuse("CLOCK", "This was signed too long ago, or this device's clock is wrong.");
  }
  /** Uses up its nonce. In one transaction with what the action does. */
  spend(v: Viewer, s: Signed, now = Date.now()) {
    // Two copies can pass the check together while one waits for testnet. Only the first gets here.
    if (!this.db.run("INSERT INTO done (key, nonce, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", v.key, s.nonce, now)) refuse("REPLAYED", "This has been done already.");
  }
  /** Keeps the answer for a client that lost it. */
  remember(v: Viewer, s: Signed, result: unknown) {
    this.db.run("UPDATE done SET result = ? WHERE key = ? AND nonce = ?", JSON.stringify(result), v.key, s.nonce);
  }
  /** Nonces older than any time that would still be accepted. */
  tidy(now = Date.now()) {
    this.db.run("DELETE FROM done WHERE at < ?", now - 3 * CLOCK_SLACK);
    this.db.run("DELETE FROM challenges WHERE expires_at < ?", now);
  }
}

/**
 * The site in a passkey's own record of what it signed, or null when no passkey signed (a script's plain key). The
 * verifier contract checks the challenge in that record but not the site, so the server does.
 */
export function passkeySite(signature: xdr.ScVal): string | null {
  const field = (m: xdr.ScVal, name: string) => (m.type === "scvMap" ? m.map?.find((e) => e.key.type === "scvSymbol" && String(e.key.sym) === name)?.val : undefined);
  const signers = field(signature, "signers");
  if (signers?.type !== "scvMap") return null;
  for (const e of signers.map ?? []) {
    if (e.val.type !== "scvBytes") continue;
    let data: xdr.ScVal | undefined;
    try {
      data = field(xdr.ScVal.fromXDR(Buffer.from(e.val.bytes.toBytes())), "client_data");
    } catch {
      continue; // a plain 64-byte signature
    }
    if (data?.type !== "scvBytes") continue;
    try {
      return new URL((JSON.parse(Buffer.from(data.bytes.toBytes()).toString("utf8")) as { origin: string }).origin).host;
    } catch {
      return "";
    }
  }
  return null;
}
