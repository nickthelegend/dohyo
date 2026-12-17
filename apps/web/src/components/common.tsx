import { createContext, useContext, useState, type ReactNode } from "react";
import { FIGHT_MARKETS, txUrl, contractUrl, stroopsToXlm, type MarketInfo } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { api } from "../lib/server";
import { usePoll, short, clock } from "../lib/hooks";

export function Loading({ label = "Loading from testnet" }: { label?: string }) {
  return (
    <div className="state" role="status" aria-live="polite">
      <span className="spinner" />
      <p>{label}…</p>
    </div>
  );
}

export function Empty({ title, children, art = "/art/empty.png", action }: { title: string; children?: ReactNode; art?: string; action?: ReactNode }) {
  return (
    <div className="state">
      <img src={art} alt="" loading="lazy" />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="errbox" role="alert">
      <span className="dot red" style={{ marginTop: 6 }} />
      <div className="grow">
        <div>{error}</div>
        {onRetry && (
          <button className="btn sm ghost" style={{ marginTop: 8 }} onClick={onRetry}>
            Retry
          </button>
        )}
      </div>
    </div>
  );
}

export function TxLink({ hash, label }: { hash: string; label?: string }) {
  return (
    <a className="mono" href={txUrl(hash)} target="_blank" rel="noreferrer" title={hash}>
      {label ?? short(hash, 6)} ↗
    </a>
  );
}

export function ContractLink({ id }: { id: string }) {
  return (
    <a className="mono" href={contractUrl(id)} target="_blank" rel="noreferrer" title={id}>
      {short(id, 5)} ↗
    </a>
  );
}

export function Xlm({ v, shown = 2 }: { v: bigint | number; shown?: number }) {
  return (
    <span className="mono">
      {stroopsToXlm(v, shown)} <span className="dim">XLM</span>
    </span>
  );
}

export function Countdown({ to, now, label }: { to: number; now: number; label: string }) {
  return (
    <div className="stack" style={{ gap: 2, alignItems: "center" }}>
      <span className="label">{label}</span>
      <span className="timer">{clock(to - now)}</span>
    </div>
  );
}

/* ---- display names (off-chain, set by each player) ---- */
const NamesCtx = createContext<Record<string, string>>({});
export function NamesProvider({ children }: { children: ReactNode }) {
  const names = usePoll(() => api.names(), [], 30_000);
  return <NamesCtx.Provider value={names.data ?? {}}>{children}</NamesCtx.Provider>;
}
export function Who({ a, you }: { a?: string | null; you?: string | null }) {
  const names = useContext(NamesCtx);
  if (!a) return <span className="dim">open seat</span>;
  const n = names[a];
  return (
    <span title={a}>
      {n ? <b style={{ fontWeight: 600 }}>{n}</b> : <span className="mono">{short(a)}</span>}
      {you && a === you && <span className="tag live" style={{ marginLeft: 6, height: 20 }}>you</span>}
    </span>
  );
}

export function MarketSelect({ value, onChange, id, exclude }: { value: string; onChange: (s: string) => void; id?: string; exclude?: string[] }) {
  const groups: [string, MarketInfo[]][] = [
    ["Crypto (Reflector CEX/DEX feed)", FIGHT_MARKETS.filter((m) => m.kind === "coin")],
    ["Gold + FX (Reflector FX feed)", FIGHT_MARKETS.filter((m) => m.kind !== "coin")],
  ];
  return (
    <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)}>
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

/** Shown where an action needs an account. */
export function AccountGate({ children, why }: { children: ReactNode; why: string }) {
  const w = useWallet();
  const [name, setName] = useState("");
  if (w.address) return <>{children}</>;
  if (w.restoring) return <Loading label="Restoring your passkey session" />;
  return (
    <div className="card pad stack">
      <div className="label">Passkey account</div>
      <p style={{ margin: 0 }}>{why} Your account is an OpenZeppelin smart account on Stellar testnet, unlocked by a passkey on this device. No seed phrase, no extension; Agon's relay pays the network fees.</p>
      <div className="field">
        <label className="label" htmlFor="fighter-name">
          Fighter name
        </label>
        <input id="fighter-name" className="input" maxLength={24} placeholder="e.g. Vanta" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="row wrap-row">
        <button className="btn primary" disabled={!!w.busy} onClick={() => w.create(name.trim()).catch(() => undefined)}>
          {w.busy ? <span className="spinner" /> : null} Create account
        </button>
        <button className="btn ghost" disabled={!!w.busy} onClick={() => w.connect().catch(() => undefined)}>
          I have a passkey
        </button>
      </div>
      {w.busy && <p className="muted" style={{ margin: 0 }}>{w.busy}… (deploys your smart account and funds it from the testnet friendbot)</p>}
      {w.error && <ErrorBox error={w.error} />}
    </div>
  );
}

/** One line telling the player what a button will do on chain. */
export function SignNote({ session }: { session?: boolean }) {
  return (
    <p className="dim" style={{ margin: 0, fontSize: 13 }}>
      {session ? "Signed by your Rooms session key in this browser: no passkey prompt." : "One passkey tap. Agon's relay pays the network fee."}
    </p>
  );
}
