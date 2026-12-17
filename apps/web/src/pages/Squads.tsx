import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useWallet } from "../lib/wallet";
import { api } from "../lib/server";
import { myMember, type Squad } from "../lib/squad";
import { usePoll } from "../lib/hooks";
import { AccountGate, Empty, ErrorBox, Loading, Who } from "../components/common";

/** Squads lobby: forming squads and deployed vaults (registry is off-chain; vaults are on chain). */
export default function Squads() {
  const w = useWallet();
  const list = usePoll(() => api.get<Squad[]>("/squads"), [w.activity.length], 20_000);
  return (
    <div className="split">
      <div>
        {list.loading && !list.data ? (
          <Loading label="Loading squads" />
        ) : list.error ? (
          <ErrorBox error={list.error} onRetry={list.reload} />
        ) : list.data!.length === 0 ? (
          <div className="card">
            <Empty title="No squads yet" art="/art/squad.png">
              Form one: you plus two friends, each with their own passkey account. The vault needs two of your three signatures to move.
            </Empty>
          </div>
        ) : (
          <div className="grid cols-2">
            {list.data!
              .slice()
              .reverse()
              .map((s) => (
                <Link key={s.id} to={`/squads/${s.id}`} className="card" style={{ textDecoration: "none" }}>
                  <div className="card-body stack" style={{ gap: 10 }}>
                    <div className="row between">
                      <span style={{ fontFamily: "var(--display)", fontWeight: 800, fontSize: 24, textTransform: "uppercase" }}>{s.name}</span>
                      {s.vault ? <span className="tag live">vault live</span> : <span className="tag amber">forming {s.members.length}/3</span>}
                    </div>
                    <div className="stack" style={{ gap: 4, fontSize: 14 }}>
                      {s.members.map((m) => (
                        <Who key={m.address} a={m.address} you={w.address} />
                      ))}
                    </div>
                    <div className="dim" style={{ fontSize: 13 }}>2 of 3 passkeys sign</div>
                  </div>
                </Link>
              ))}
          </div>
        )}
      </div>
      <aside className="sticky">
        <AccountGate why="Squad members each need their own passkey account.">
          <CreateSquad />
        </AccountGate>
      </aside>
    </div>
  );
}

function CreateSquad() {
  const w = useWallet();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const create = async () => {
    setErr(null);
    try {
      const me = await myMember(w.kit, w.address!, w.name);
      const s = await api.post<Squad>("/squads", { name: name.trim(), member: me });
      nav(`/squads/${s.id}`);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <section className="card">
      <div className="card-head">
        <span className="label">Form a squad</span>
      </div>
      <div className="card-body stack" style={{ gap: 14 }}>
        <div className="field">
          <label className="label" htmlFor="squad-name">
            Squad name
          </label>
          <input id="squad-name" className="input" maxLength={32} placeholder="e.g. Iron Lotus" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <p className="dim" style={{ margin: 0, fontSize: 13 }}>
          Your passkey becomes the first of three vault signers. Share the squad link; when two friends join, anyone deploys the vault (an OpenZeppelin smart account with the threshold policy set to 2).
        </p>
        <button className="btn primary block" onClick={() => void create()}>
          Form squad
        </button>
        {err && <ErrorBox error={err} />}
      </div>
    </section>
  );
}
