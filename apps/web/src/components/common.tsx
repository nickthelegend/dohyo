import { createContext, useContext, useMemo, type ReactNode } from "react";
import { canFight, txUrl, contractUrl } from "@agon/sdk";
import { api, type House } from "../lib/server";
import { usePoll, short } from "../lib/hooks";
import { useKnownNames, want } from "../lib/names";
import { agon } from "../lib/arena";
import { SCRIPTED, houseName, noteHouse, noteSquad, scriptedKind } from "../lib/demo";
import { Avatar, CoinToken, ErrorLine, SkeletonRows } from "./ui";
import { useWallet } from "../lib/wallet";
import { useOffer } from "../lib/prices";
import { MoreCoins } from "./Desk";
import { allSquads, type Squad } from "../lib/squad";

export function Loading({ label }: { label: string }) {
  return (
    <div className="screen loading" role="status" aria-label={label}>
      <SkeletonRows n={3} h={120} />
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return <ErrorLine msg={error} onRetry={onRetry} />;
}

export function TxLink({ hash, label }: { hash: string; label?: string }) {
  return (
    <a className="link num" href={txUrl(hash)} target="_blank" rel="noreferrer" title={hash}>
      {label ?? short(hash, 6)} ↗
    </a>
  );
}

export function ContractLink({ id }: { id: string }) {
  return (
    <a className="link num" href={contractUrl(id)} target="_blank" rel="noreferrer" title={id}>
      {short(id, 5)} ↗
    </a>
  );
}

/* ---- display names (off-chain, set by each player on the Agon server) ---- */
const NamesCtx = createContext<Record<string, string>>({});
const none = new Map<string, Squad>();
/** Every squad with a vault, by the vault's address: the account that fights for it. */
const VaultsCtx = createContext(none);
export const useVaults = () => useContext(VaultsCtx);
const HouseCtx = createContext<{ house?: House; error: string | null }>({ error: null });

/** House-bot labels come from the Season contract's register, so they hold even when the server is down. */
const asked = new Set<string>();
async function learnHouse(squads: Squad[]) {
  const [clashes, royales] = await Promise.all([agon.clash.list(0n, 25), agon.royale.list(0n, 10)]);
  // Forty a round, the recent fighters first. What a squad's member calls themselves proves nothing, so members are asked for too.
  const who = [...clashes.flatMap((c) => [c.creator, c.joiner]), ...royales.flatMap((r) => r.entries.map((e) => e.player)), ...squads.flatMap((s) => s.members.map((m) => m.address))];
  const fresh = [...new Set(who)].filter((a): a is string => !!a && a.startsWith("G") && !asked.has(a)).slice(0, 40);
  if (!fresh.length) return 0;
  const names = await agon.season.houseNames(fresh);
  fresh.forEach((a, i) => {
    asked.add(a);
    if (names[i]) noteHouse(a, names[i]!);
  });
  return fresh.length;
}

export function NamesProvider({ children }: { children: ReactNode }) {
  const known = useKnownNames();
  const squads = usePoll(async () => {
    const n: Record<string, string> = {};
    const vaults = new Map<string, Squad>();
    const [old, squads] = await Promise.all([
      api.get<{ name: string; vault?: string }[]>("/squads").catch(() => []),
      allSquads().catch(() => []),
    ]);
    // A squad's vault plays as one corner; show it under the squad's name.
    for (const s of old) if (s.vault) n[s.vault] = `${s.name} (squad)`;
    for (const s of squads) {
      if (!s.vault) continue;
      n[s.vault] = `${s.name} (squad)`;
      vaults.set(s.vault, s);
      noteSquad(s.vault, s.founder);
    }
    return { n, vaults, squads };
  }, [], 30_000);
  // The names don't wait for the register; whoever turns out to be a bot is drawn again.
  const learned = usePoll(async () => (squads.data ? { fresh: await learnHouse(squads.data.squads) } : null), [squads.data], 0);
  const house = usePoll(async () => {
    const h = await api.house();
    for (const b of h.bots) noteHouse(b.address, b.name);
    return h;
  }, [], 10_000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const names = useMemo(() => ({ ...known, ...squads.data?.n }), [known, squads.data, learned.data]);
  return (
    <NamesCtx.Provider value={names}>
      <VaultsCtx.Provider value={squads.data?.vaults ?? none}>
        <HouseCtx.Provider value={{ house: house.error ? undefined : house.data, error: house.error }}>{children}</HouseCtx.Provider>
      </VaultsCtx.Provider>
    </NamesCtx.Provider>
  );
}
export function useNames() {
  return useContext(NamesCtx);
}
/** The house bots of the server this page talks to; undefined while it is unreachable. */
export function useHouse() {
  return useContext(HouseCtx);
}
export function nameOf(names: Record<string, string>, a?: string | null) {
  if (!a) return "open seat";
  const said = houseName(a) ?? names[a];
  if (!said) want(a);
  return said ?? short(a);
}
/** The name where the picture or the page already says it is a squad. */
export const bare = (name: string) => name.replace(/ \(squad\)$/, "");
/** "Bot", "Demo" or "Script": an account that isn't a person says so, once per object. */
export function KindTag({ a }: { a?: string | null }) {
  // Who is a bot arrives after the page does: the tag asks again itself, wherever it stands.
  useNames();
  useHouse();
  const kind = scriptedKind(a);
  if (!kind) return null;
  return (
    <span className={`chip-tag ${kind === "house" ? "house" : "demo"}`} title={SCRIPTED[kind].what}>
      {SCRIPTED[kind].tag}
    </span>
  );
}
/** A player's name; scripted demo/probe accounts carry a label, and you get a "you" chip. */
export function Who({ a, you, avatar, strong = true }: { a?: string | null; you?: string | null; avatar?: number; strong?: boolean }) {
  const names = useContext(NamesCtx);
  if (!a) return <span className="dim">open seat</span>;
  return (
    <span className="row" style={{ gap: 6, display: "inline-flex", maxWidth: "100%" }} title={a}>
      {avatar ? <Avatar address={a} size={avatar} /> : null}
      <span className="lines-1" style={{ fontWeight: strong ? 600 : 400 }}>
        {nameOf(names, a)}
      </span>
      <KindTag a={a} />
      {you && a === you && <span className="chip-tag you">you</span>}
    </span>
  );
}

/** How far a price moved, and over how long. */
export function Move({ of }: { of: { move: number | null; over: string } }) {
  if (of.move === null) return null;
  return (
    <span className="move num">
      <b className={of.move >= 0 ? "up" : "down"}>
        {of.move >= 0 ? "+" : "−"}
        {Math.abs(of.move).toFixed(2)}%
      </b>{" "}
      {of.over}
    </span>
  );
}

/** The popular markets as logos, the rest in "More". */
const QUICK = ["XLM", "BTC", "ETH", "SOL", "XRP", "ADA", "AVAX", "LINK", "DOT", "UNI", "ATOM"].filter(canFight);
/** `few` keeps the first ones on screen and moves the rest into "More" too. */
export function CoinPicker({ value, onChange, offered, label, few = QUICK.length }: { value: string; onChange: (s: string) => void; offered: (s: string) => boolean; label: string; few?: number }) {
  const quick = QUICK.slice(0, few);
  const { why } = useOffer();
  return (
      <div className="coin-grid" role="group" aria-label={label}>
        {quick.map((s) => (
          <button key={s} aria-pressed={value === s} disabled={value !== s && !offered(s)} onClick={() => onChange(s)}>
            <CoinToken sym={s} size={32} />
            {s}
          </button>
        ))}
        <label className={`more-coins ${quick.includes(value) ? "" : "on"}`}>
          {quick.includes(value) ? <span className="dots" aria-hidden="true">•••</span> : <CoinToken sym={value} size={32} />}
          {quick.includes(value) ? "More" : value}
          <select aria-label={`${label}: more markets`} value={quick.includes(value) ? "" : value} onChange={(e) => e.target.value && onChange(e.target.value)}>
            <option value="">More markets…</option>
            <MoreCoins but={quick} offered={offered} why={why} />
          </select>
        </label>
      </div>
  );
}

/** What a tap costs: the passkey signs, Agon's relay pays the testnet fee. */
export function SignNote() {
  // While it is being signed the sheet shows the price itself.
  if (useWallet().fee) return null;
  return <p className="sign-note">Signed by your passkey. Fees are on us.</p>;
}
