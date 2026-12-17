import { createContext, useContext, useState, type ReactNode } from "react";
import { FIGHT_MARKETS, txUrl, contractUrl, stroopsToXlm, type MarketInfo } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { api } from "../lib/server";
import { usePoll, short } from "../lib/hooks";
import { scriptedKind } from "../lib/demo";
import { AVATARS, Avatar, CoinToken, ErrorLine, Pending, SkeletonRows, ART } from "./ui";

export function Loading({ label = "Loading from testnet" }: { label?: string }) {
  return (
    <div className="page narrow">
      <div className="row" style={{ gap: 10, margin: "8px 0 14px" }} role="status" aria-live="polite">
        <span className="spinner" style={{ color: "var(--brand)" }} />
        <span className="t-small">{label}…</span>
      </div>
      <SkeletonRows n={3} h={96} />
    </div>
  );
}

export function Empty({ title, children, art = ART.empty, action }: { title: string; children?: ReactNode; art?: string; action?: ReactNode }) {
  return <Pending art={art} title={title} body={children} action={action} />;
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

export function Xlm({ v, shown = 2 }: { v: bigint | number; shown?: number }) {
  return (
    <span className="num">
      {stroopsToXlm(v, shown)} <span className="dim">XLM</span>
    </span>
  );
}

/* ---- display names (off-chain, set by each player on the Agon server) ---- */
const NamesCtx = createContext<Record<string, string>>({});
export function NamesProvider({ children }: { children: ReactNode }) {
  const names = usePoll(async () => {
    const [n, squads] = await Promise.all([api.names(), api.get<{ name: string; vault?: string }[]>("/squads").catch(() => [])]);
    // A squad's vault plays as one corner; show it under the squad's name.
    for (const s of squads) if (s.vault) n[s.vault] = `${s.name} (squad)`;
    return n;
  }, [], 30_000);
  return <NamesCtx.Provider value={names.data ?? {}}>{children}</NamesCtx.Provider>;
}
export function useNames() {
  return useContext(NamesCtx);
}
export function nameOf(names: Record<string, string>, a?: string | null) {
  if (!a) return "open seat";
  return names[a] ?? short(a);
}
/** A player's name; scripted demo/probe accounts carry a label, and you get a "you" chip. */
export function Who({ a, you, avatar, strong = true }: { a?: string | null; you?: string | null; avatar?: number; strong?: boolean }) {
  const names = useContext(NamesCtx);
  if (!a) return <span className="dim">open seat</span>;
  const n = names[a];
  const kind = scriptedKind(a);
  return (
    <span className="row" style={{ gap: 6, display: "inline-flex", maxWidth: "100%" }} title={a}>
      {avatar ? <Avatar address={a} size={avatar} /> : null}
      <span className="lines-1" style={{ fontWeight: strong ? 600 : 400 }}>
        {n ?? short(a)}
      </span>
      {kind === "demo" && (
        <span className="chip-tag demo" title="A browser player driven by pnpm demo (a real passkey account on testnet, not another person)">
          demo player
        </span>
      )}
      {kind === "probe" && (
        <span className="chip-tag demo" title="An account made by the relay probe script">
          probe
        </span>
      )}
      {you && a === you && <span className="chip-tag you">you</span>}
    </span>
  );
}

export function MarketSelect({ value, onChange, id, exclude, label }: { value: string; onChange: (s: string) => void; id?: string; exclude?: string[]; label?: string }) {
  const groups: [string, MarketInfo[]][] = [
    ["Crypto (Reflector CEX/DEX feed)", FIGHT_MARKETS.filter((m) => m.kind === "coin")],
    ["Gold + FX (Reflector FX feed)", FIGHT_MARKETS.filter((m) => m.kind !== "coin")],
  ];
  return (
    <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {groups.map(([g, ms]) => (
        <optgroup key={g} label={g}>
          {ms
            .filter((m) => !exclude?.includes(m.symbol))
            .map((m) => (
              <option key={m.symbol} value={m.symbol}>
                {m.symbol} · {m.name}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}

/** Clashy's coin pick grid (22-coin-clash-pick): the popular markets as logos, the rest in "More". */
const QUICK = ["XLM", "BTC", "ETH", "SOL", "XRP", "ADA", "AVAX", "LINK", "XAU", "EUR", "GBP"];
export function CoinPicker({ value, onChange, label, taken }: { value: string; onChange: (s: string) => void; label: string; taken?: string[] }) {
  const more = FIGHT_MARKETS.filter((m) => !QUICK.includes(m.symbol));
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="coin-grid" role="group" aria-label={label}>
        {QUICK.map((s) => (
          <button key={s} aria-pressed={value === s} disabled={taken?.includes(s)} onClick={() => onChange(s)}>
            <CoinToken sym={s} size={32} />
            {s}
          </button>
        ))}
      </div>
      <select className="select" aria-label={`${label}: more markets`} value={QUICK.includes(value) ? "" : value} onChange={(e) => e.target.value && onChange(e.target.value)}>
        <option value="">More markets…</option>
        {more.map((m) => (
          <option key={m.symbol} value={m.symbol} disabled={taken?.includes(m.symbol)}>
            {m.symbol} · {m.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Clashy's onboarding ("Pick your name"), shown where an action needs an account. */
export function AccountGate({ children, why }: { children: ReactNode; why: string }) {
  const w = useWallet();
  const [name, setName] = useState("");
  if (w.address) return <>{children}</>;
  if (w.restoring) return <SkeletonRows n={1} h={180} />;
  return (
    <section className="card pad stack" style={{ alignItems: "center", textAlign: "center", gap: 12 }}>
      <span className="av-ring">
        <img className="av" src={AVATARS[0]} width={84} height={84} alt="" />
      </span>
      <h2 className="t-title" style={{ fontSize: 26 }}>Pick your name</h2>
      <p className="t-small" style={{ maxWidth: "40ch" }}>
        {why} Your account is an OpenZeppelin smart account on Stellar testnet, unlocked by a passkey on this device. No seed phrase, no extension; Agon's relay pays the network fees.
      </p>
      <label className="input-at" style={{ width: "100%" }}>
        <span className="sr-only">Fighter name</span>
        <input className="input" maxLength={24} placeholder="your_name" value={name} onChange={(e) => setName(e.target.value)} />
        <span className="count">{name.length}/24</span>
      </label>
      <button className="btn block" disabled={!!w.busy} onClick={() => w.create(name.trim()).catch(() => undefined)}>
        {w.busy ? <span className="spinner" /> : null} Create my passkey account
      </button>
      <button className="btn ghost block" disabled={!!w.busy} onClick={() => w.connect().catch(() => undefined)}>
        I already have a passkey
      </button>
      {w.busy && <p className="t-small">{w.busy}… (deploys your smart account and funds it from the testnet friendbot)</p>}
      {w.error && <ErrorBox error={w.error} />}
    </section>
  );
}

/** One line telling the player what a button will do on chain. */
export function SignNote({ session }: { session?: boolean }) {
  return <p className="note">{session ? "Signed by your Rooms session key in this browser: no passkey prompt." : "One passkey tap. Agon's relay pays the network fee."}</p>;
}
