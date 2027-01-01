/**
 * Passkey accounts: an OpenZeppelin smart account per player, created and
 * signed with smart-account-kit. Every write is fee-sponsored by the Dohyo relay
 * (the player signs only the Soroban auth entry). Rooms can also run on a
 * session key: an Ed25519 key held by this browser, added to the account as a
 * context rule that only covers calls to the Rooms contract and expires.
 */
import { connectionError, OFFLINE } from "./connection";
import { actions, timeoutNotice } from "./action";
import { useSyncExternalStore, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Address, Keypair, rpc, xdr, type Transaction } from "@stellar/stellar-sdk";
import {
  SmartAccountKit,
  LocalStorageAdapter,
  Ed25519Signer,
  KNOWN_AUTH_DIGEST_SCHEMES,
  createCallContractContext,
  createEd25519Signer,
  signAuthEntryWithSigners,
  type ContextRule,
  type RelayerResponse,
} from "smart-account-kit";
import { DEPLOYMENT, NOT_ENOUGH, PRODUCT, TESTNET, birthOf, credentialAddress, fundFromFriendbot, fundFromKey, openGuest, takeBackGuest, networkFee, resultOf, returnOf, roomsFor, ruleIdsFor, hostCall, relay, stroopsToXlm, xlmBalance, xlmToStroops, type Tx } from "@dohyo/sdk";
import { SERVER, api } from "./server";
import { LEDGER_SECONDS, endsAt, keyState, nextLook } from "./session-key";
import { arrived, carriedBy, carry, nameNo, pick, unsigned, useMyName } from "./names";

export interface Activity {
  label: string;
  hash: string;
  at: number;
  via: "passkey" | "session" | "guest";
  /** The test key whose Live bouts this XLM came from. */
  liveOpener?: string;
  /** The same from before the Live bout. */
  quickOpener?: string;
}

export interface Session {
  secret: string;
  publicKey: string;
  ruleId: number;
  validUntil: number;
  account: string;
  /** The Rooms contract it may call. Missing on keys from before there was a second one. */
  rooms?: string;
}

interface WalletState {
  kit: SmartAccountKit;
  address: string | null;
  credentialId: string | null;
  name: string;
  balance: bigint | null;
  restoring: boolean;
  remembered: string | null;
  retrying: boolean;
  busy: string | null;
  signing: string | null;
  /** What the network asks for the call being signed, in XLM, from its simulation. The relay pays it. */
  fee: string | null;
  /** The relay is getting itself more test XLM before it can pay for this call. */
  more: boolean;
  error: string | null;
  activity: Activity[];
  session: Session | null;
  /** This browser has a session key, but for a Rooms contract that is no longer in use. A new one takes one passkey tap. */
  sessionMoved: boolean;
  /** This browser's session key has reached its last ledger. */
  sessionOver: boolean;
  /** When the session key ends, about, in this clock's milliseconds; null while the chain hasn't answered. */
  sessionEnds: number | null;
  /** Makes the account and returns its address. */
  create(name: string): Promise<string>;
  guest: string | null;
  guestFight(coin: string, stake: number): Promise<{ a: string; n: number }>;
  /** `quick`: out of the first quick contract. */
  reclaimGuest(quick?: boolean): Promise<void>;
  saveGuest(): Promise<void>;
  /** Fills the account with free test XLM and returns its address. */
  topUp(): Promise<string>;
  /** Signs in with a passkey made earlier and returns its account. */
  connect(): Promise<string>;
  disconnect(): Promise<void>;
  /** Signs with the passkey and sends through the relay. Returns the tx hash. */
  send(tx: Tx<unknown>, label: string): Promise<string>;
  /** Sends a call that makes something new, and returns the number the ledger gave it. */
  sendNew(tx: Tx<unknown>, label: (id: string) => string): Promise<string>;
  /** Signs with the Rooms session key (no passkey prompt) and relays. */
  sendWithSession(tx: Tx<unknown>, label: string): Promise<string>;
  startSession(hours: number): Promise<void>;
  /** Sends XLM from the account (passkey) to any address. */
  transfer(to: string, xlm: number, label: string): Promise<string>;
  endSession(): void;
  refresh(): void;
  clearError(): void;
  /** Shows any error from a page action (simulation failures happen before signing). */
  report(e: unknown): void;
}

const Ctx = createContext<WalletState | null>(null);
const SCHEME = KNOWN_AUTH_DIGEST_SCHEMES[TESTNET.oz.accountWasmHash];
const rpcServer = new rpc.Server(TESTNET.rpcUrl);

// The kit can turn a failed RPC into "not found" and invalidate the session. Keep
// its verification intact, but decide separately when a silent restore may erase it.
class WalletStorage extends LocalStorageAdapter {
  restoring = true;
  override async clearSession() {
    if (!this.restoring) await super.clearSession();
  }
}

async function missing(address: string) {
  const key = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(address).toScAddress(),
    key: xdr.ScVal.scvLedgerKeyContractInstance(),
    durability: xdr.ContractDataDurability.persistent,
  }));
  const { entries } = await rpcServer.getLedgerEntries(key);
  return entries.length === 0;
}

function makeKit(storage: WalletStorage) {
  const kit = new SmartAccountKit({
    rpcUrl: TESTNET.rpcUrl,
    networkPassphrase: TESTNET.passphrase,
    accountWasmHash: TESTNET.oz.accountWasmHash,
    webauthnVerifierAddress: TESTNET.oz.webauthnVerifier,
    ed25519VerifierAddress: TESTNET.oz.ed25519Verifier,
    relayerUrl: `${SERVER}/relay`,
    rpName: PRODUCT,
    storage,
    timeoutInSeconds: 60,
  });
  // Signing in on a new device: the account is looked up on the ledger, not in the kit's indexer (see birth.ts).
  const indexer = kit.indexer!;
  indexer.lookupWalletCandidates = async (credential) => {
    const { sequence } = await rpcServer.getLatestLedger();
    const born = await birthOf(credential, kit.deployerPublicKey, async (id) => (await indexer.getContractDetails(id))?.summary.first_seen_ledger);
    return { schema: 2, complete: true, indexedThroughLedger: sequence, candidates: born ? [{ ...born, currentWasmHash: born.birthWasmHash, derivedAddress: true, collision: false }] : [] };
  };
  // A name that travels with a signature goes to the relay beside it. The kit's own call has no place for one.
  const relayer = kit.relayer as unknown as { send(func: string, auth: string[], o?: object): Promise<RelayerResponse>; submit(body: string, o?: object): Promise<RelayerResponse> };
  const plain = relayer.send.bind(relayer);
  relayer.send = (func, auth, o) => {
    const named = carriedBy(auth);
    return named ? relayer.submit(JSON.stringify({ func, auth, named }), o) : plain(func, auth, o);
  };
  return kit;
}

// A temporary signer is scoped to this tab and never adopted as a smart account.
const GUEST = "dohyo:quick:test-key";
function guestKey() {
  try {
    const seed = sessionStorage.getItem(GUEST);
    return seed ? Keypair.fromSecret(seed) : null;
  } catch {
    return null;
  }
}

const actKey = (a: string) => `agon:activity:${a}`;
const sessKey = (a: string) => `agon:session:${a}`;

function loadActivity(a: string): Activity[] {
  try {
    return JSON.parse(localStorage.getItem(actKey(a)) ?? "[]");
  } catch {
    return [];
  }
}

function loadSession(a: string): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(sessKey(a)) ?? "null") as Session | null;
    return s && s.account === a ? s : null;
  } catch {
    return null;
  }
}

function message(e: unknown): string {
  const any = e as { message?: string; error?: { message?: string } };
  const text = String(any?.error?.message ?? any?.message ?? e);
  if (/NotAllowedError|The operation either timed out or was not allowed/.test(text)) return "The passkey prompt was cancelled or timed out.";
  // What browsers and the Stellar SDK say when nothing answered. A call that was on its way may still have arrived, so this doesn't claim otherwise.
  const lost = connectionError(text, !navigator.onLine);
  if (lost) return lost;
  return text.length > 400 ? text.slice(0, 400) + "…" : text;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const storage = useMemo(() => new WalletStorage(), []);
  const kit = useMemo(() => makeKit(storage), [storage]);
  const [remembered, setRemembered] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  if (import.meta.env.DEV) (window as unknown as { __agonKit: SmartAccountKit }).__agonKit = kit;
  const [guest, setGuest] = useState(() => guestKey()?.publicKey() ?? null);
  const [address, setAddress] = useState<string | null>(null);
  const [credentialId, setCredentialId] = useState<string | null>(null);
  const name = useMyName(address);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [fee, setFee] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(timeoutNotice);
  const acting = useSyncExternalStore(actions.subscribe, actions.busy);
  useEffect(() => {
    try { sessionStorage.removeItem("dohyo:action-timeout"); } catch { /* optional */ }
  }, []);
  useEffect(() => {
    const online = () => setError((e) => e === OFFLINE ? null : e);
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, []);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [held, setSession] = useState<Session | null>(null);
  const [seen, setSeen] = useState<{ key: string; ledger: number; at: number } | null>(null);
  const look = held && seen?.key === held.publicKey ? seen : null;
  const keyIs = keyState(held, DEPLOYMENT.rooms, look?.ledger ?? null, roomsFor(0));
  const session = keyIs === "on" ? held : null;
  // The key ends at a ledger. Without this look the page went on offering one that had ended days ago.
  useEffect(() => {
    if (!held) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const ask = () => rpcServer.getLatestLedger().then(
      ({ sequence }) => {
        if (!live) return;
        setSeen({ key: held.publicKey, ledger: sequence, at: Date.now() });
        if (sequence < held.validUntil) timer = setTimeout(ask, nextLook(held.validUntil, sequence));
      },
      () => { if (live) timer = setTimeout(ask, 15_000); },
    );
    void ask();
    return () => { live = false; clearTimeout(timer); };
  }, [held]);
  const addrRef = useRef<string | null>(null);

  const adopt = useCallback((contractId: string, cred: string) => {
    if (addrRef.current !== contractId) setBalance(null);
    addrRef.current = contractId;
    setAddress(contractId);
    setCredentialId(cred);
    setActivity(loadActivity(contractId));
    setSession(loadSession(contractId));
  }, []);

  const refresh = useCallback(() => {
    const a = addrRef.current;
    if (!a) return;
    void xlmBalance(a).then((amount) => {
      if (a === addrRef.current) setBalance(amount);
    }, () => { /* Retain the last known balance during a network loss. */ });
  }, []);

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    let delay = 1500;
    const finish = () => {
      storage.restoring = false;
      setRetrying(false);
      setRemembered(null);
      setRestoring(false);
    };
    const restore = async () => {
      const saved = await storage.getSession().catch(() => null);
      if (gone) return;
      if (!saved) return finish();
      setRemembered(saved.contractId);
      // An expired kit session needs a new passkey approval. Keep the credential.
      if (saved.expiresAt && saved.expiresAt < Date.now()) return finish();
      const slow = setTimeout(() => { if (!gone) setRetrying(true); }, 2500);
      const connected = await kit.connectWallet().catch(() => null).finally(() => clearTimeout(slow));
      if (gone) return;
      if (connected) {
        adopt(connected.contractId, connected.credentialId);
        return finish();
      }
      setRetrying(true);
      const absent = await missing(saved.contractId).catch(() => false);
      if (gone) return;
      if (absent) {
        const current = await storage.getSession();
        if (gone) return;
        if (current?.contractId === saved.contractId && current.credentialId === saved.credentialId) {
          storage.restoring = false;
          await storage.clearSession();
        }
        return finish();
      }
      timer = setTimeout(restore, delay);
      delay = Math.min(15_000, delay * 2);
    };
    void restore();
    return () => { gone = true; clearTimeout(timer); };
  }, [kit, storage, adopt]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 15_000);
    window.addEventListener("online", refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener("online", refresh);
    };
  }, [address, refresh]);

  const record = useCallback((a: Activity) => {
    const acct = addrRef.current;
    if (!acct) return;
    setActivity((prev) => {
      const next = [a, ...prev].slice(0, 50);
      localStorage.setItem(actKey(acct), JSON.stringify(next));
      return next;
    });
  }, []);

  const guard = useCallback(async <T,>(label: string, fn: () => Promise<T>): Promise<T> => {
    setBusy(label);
    setError(null);
    const asking = setInterval(() => void api.health().then((h) => setMore(h.toppingUp), () => undefined), 2500);
    try {
      return await fn();
    } catch (e) {
      const m = message(e);
      setError(m);
      throw new Error(m);
    } finally {
      clearInterval(asking);
      setMore(false);
      setBusy(null);
      setFee(null);
    }
  }, []);

  const fund = useCallback(
    async (who: string) => {
      setBusy("Getting your test XLM");
      const { hash, label } = await fundFromFriendbot(who).then(
        ({ hash }) => ({ hash, label: "Funded from testnet friendbot" }),
        (why) => api.welcome(who).then(({ data }) => ({ hash: data.hash, label: `Funded by ${PRODUCT}, friendbot was down` }), () => Promise.reject(why)),
      );
      record({ label, hash, at: Date.now(), via: "passkey" });
      setBalance(await xlmBalance(who).catch(() => null));
    },
    [record],
  );

  const create = useCallback(
    (display: string, saving = false) =>
      guard("Creating your passkey account", async () => {
        // A name that is somebody else's is refused here, while it can still be changed, and not silently at the first sign-in.
        const no = display ? await nameNo(display) : null;
        if (no) throw new Error(no.why);
        const r = await kit.createWallet(PRODUCT, display || `${PRODUCT} fighter`, {
          autoSubmit: true,
        });
        if (r.submitResult && !r.submitResult.success) throw r.submitResult.error;
        adopt(r.contractId, r.credentialId);
        if (r.submitResult?.success) record({ label: "Account created (OZ smart account)", hash: r.submitResult.hash, at: Date.now(), via: "passkey" });
        if (display) pick(r.contractId, display);
        if (!saving) await fund(r.contractId);
        return r.contractId;
      }),
    [kit, guard, adopt, record, fund],
  );

  const guestUrl = `${SERVER}/relay/guest`;
  const guestFight = (coin: string, stake: number) => guard("Test key in this browser", async () => {
    const key = guestKey() ?? Keypair.random();
    try {
      sessionStorage.setItem(GUEST, key.secret());
    } catch {
      throw new Error("Allow tab storage to keep your test key.");
    }
    setGuest(key.publicKey());
    return openGuest(guestUrl, key, coin, xlmToStroops(stake));
  });
  const requireGuest = () => {
    const key = guestKey();
    if (!key || key.publicKey() !== guest) throw new Error("This tab lost its test key.");
    return key;
  };
  const reclaimGuest = (quick = false) => guard("Taking back your stake", async () => {
    await takeBackGuest(guestUrl, requireGuest(), quick);
  });
  const saveGuest = async () => {
    const key = requireGuest();
    // If the transfer failed after deployment, retry into that same account.
    const to = addrRef.current ?? await create("", true);
    await guard("Moving your test XLM", async () => {
      const { hash } = await fundFromKey(to, key);
      sessionStorage.removeItem(GUEST);
      setGuest(null);
      record({ label: "Saved test XLM", hash, at: Date.now(), via: "guest", liveOpener: key.publicKey() });
      refresh();
    });
  };

  const topUp = useCallback(
    () =>
      guard("Getting your test XLM", async () => {
        const who = addrRef.current;
        if (!who) throw new Error("Connect your account first.");
        await fund(who);
        return who;
      }),
    [guard, fund],
  );

  const connect = useCallback(
    () =>
      guard("Waiting for your passkey", async () => {
        const r = await kit.connectWallet({ prompt: true });
        if (!r) throw new Error(`No ${PRODUCT} account was found for that passkey.`);
        adopt(r.contractId, r.credentialId);
        return r.contractId;
      }),
    [kit, guard, adopt],
  );

  const disconnect = useCallback(async () => {
    await kit.disconnect();
    addrRef.current = null;
    setAddress(null);
    setCredentialId(null);
    setBalance(null);
    setActivity([]);
    setSession(null);
  }, [kit]);

  /** Shows what a call will cost before anything is signed. Only the relay may refuse it, on the price of the signed call. */
  const price = useCallback((tx: Tx<unknown>) => setFee(stroopsToXlm(networkFee(tx))), []);

  /** One passkey prompt. A name that isn't public yet goes along with it. */
  const sign = useCallback(
    async (tx: Tx<unknown>) => {
      const who = addrRef.current;
      const named = !!who && !!unsigned(who);
      if (named) carry(tx, who);
      const r = await kit.signAndSubmit(tx);
      if (!r.success) throw r.error;
      if (named) void arrived(who).then((no) => no && setError(no));
      return r;
    },
    [kit],
  );

  const send = useCallback(
    (tx: Tx<unknown>, label: string) =>
      guard(label, async () => {
        price(tx);
        const r = await sign(tx);
        record({ label, hash: r.hash, at: Date.now(), via: "passkey" });
        refresh();
        return r.hash;
      }),
    [sign, guard, price, record, refresh],
  );

  const sendNew = useCallback(
    (tx: Tx<unknown>, label: (id: string) => string) => {
      const expected = String(resultOf<bigint>(tx));
      return guard(label(expected), async () => {
        price(tx);
        const r = await sign(tx);
        // Somebody else's may have landed first and taken the expected number.
        const id = String(await returnOf<bigint>(r.hash).catch(() => expected));
        record({ label: label(id), hash: r.hash, at: Date.now(), via: "passkey" });
        refresh();
        return id;
      });
    },
    [sign, guard, price, record, refresh],
  );

  const transfer = useCallback(
    (to: string, xlm: number, label: string) =>
      guard(label, async () => {
        if ((await xlmBalance(addrRef.current!)) < xlmToStroops(String(xlm))) throw new Error(NOT_ENOUGH);
        const r = await kit.transfer(TESTNET.xlm, to, xlm);
        if (!r.success) throw r.error;
        record({ label, hash: r.hash, at: Date.now(), via: "passkey" });
        refresh();
        return r.hash;
      }),
    [kit, guard, record, refresh],
  );

  const startSession = useCallback(
    (hours: number) =>
      guard("Adding a Rooms session key", async () => {
        const acct = addrRef.current;
        if (!acct) throw new Error("Connect your account first.");
        const kp = Keypair.random();
        const latest = await rpcServer.getLatestLedger();
        const validUntil = latest.sequence + Math.round((hours * 3600) / LEDGER_SECONDS);
        const tx = await kit.rules.add(
          createCallContractContext(DEPLOYMENT.rooms),
          "Rooms session",
          [createEd25519Signer(TESTNET.oz.ed25519Verifier, kp.rawPublicKey())],
          new Map(),
          validUntil,
        );
        price(tx);
        const rule = tx.result as ContextRule;
        const r = await kit.signAndSubmitAdmin(tx);
        if (!r.success) throw r.error;
        const s: Session = { secret: kp.secret(), publicKey: kp.publicKey(), ruleId: Number(rule.id), validUntil, account: acct, rooms: DEPLOYMENT.rooms };
        localStorage.setItem(sessKey(acct), JSON.stringify(s));
        setSession(s);
        record({ label: `Session key added (rule #${s.ruleId}, Rooms only)`, hash: r.hash, at: Date.now(), via: "passkey" });
      }),
    [kit, guard, price, record],
  );

  const endSession = useCallback(() => {
    const acct = addrRef.current;
    if (acct) localStorage.removeItem(sessKey(acct));
    setSession(null);
  }, []);

  const sendWithSession = useCallback(
    (tx: Tx<unknown>, label: string) =>
      guard(label, async () => {
        price(tx);
        const acct = addrRef.current;
        const s = session;
        if (!acct || !s) throw new Error("No session key: start one, or sign with your passkey.");
        const latest = await rpcServer.getLatestLedger();
        if (latest.sequence >= s.validUntil) {
          endSession();
          throw new Error("Your session key has expired. Start a new one.");
        }
        const built = tx.built as Transaction;
        const call = hostCall(built);
        const signer = new Ed25519Signer(Keypair.fromSecret(s.secret), TESTNET.oz.ed25519Verifier);
        const auth: string[] = [];
        for (const a of call.auth) {
          const entry = xdr.SorobanAuthorizationEntry.fromXDR(a, "base64");
          const mine = credentialAddress(entry) === acct;
          if (!mine) {
            auth.push(a);
            continue;
          }
          const signed = await signAuthEntryWithSigners(entry, [signer], {
            networkPassphrase: TESTNET.passphrase,
            authDigestScheme: SCHEME,
            contextRuleIds: ruleIdsFor(entry, s.ruleId),
            expiration: Math.min(latest.sequence + 60, s.validUntil),
          });
          auth.push(signed.toXDR("base64"));
        }
        const r = await relay(`${SERVER}/relay`, { func: call.func, auth });
        record({ label, hash: r.data.hash, at: Date.now(), via: "session" });
        refresh();
        return r.data.hash;
      }),
    [guard, price, session, endSession, record, refresh],
  );

  const value: WalletState = {
    kit,
    address,
    credentialId,
    name,
    balance,
    restoring, remembered, retrying,
    busy: busy ?? (restoring ? "Connecting" : acting ? "One moment" : null),
    signing: busy,
    fee,
    more,
    error,
    activity,
    session,
    sessionMoved: keyIs === "moved",
    sessionOver: keyIs === "over",
    sessionEnds: session && look ? endsAt(session.validUntil, look.ledger, look.at) : null,
    create,
    guest, guestFight, reclaimGuest, saveGuest,
    topUp,
    connect,
    disconnect,
    send,
    sendNew,
    sendWithSession,
    startSession,
    transfer,
    endSession,
    refresh,
    clearError: () => setError(null),
    report: (e: unknown) => setError(message(e)),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet outside WalletProvider");
  return v;
}
