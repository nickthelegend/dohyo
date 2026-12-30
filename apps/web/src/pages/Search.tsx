/** One box for players, squads, coins and the fights that are on. Empty, it shows what is happening now. */
import { ART } from "../art";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FIGHT_MARKETS, stroopsToXlm, type SearchResult } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { useNow } from "../lib/hooks";
import { useSquadPeople } from "../lib/squad-people";
import { clashOf } from "../lib/calls";
import { phaseOf, useClashes } from "../lib/arena";
import { social } from "../lib/social-client";
import { useStore } from "../lib/social";
import { Crest } from "../chat/crest";
import { Icon } from "../chat/Message";
import { ErrorBox, useNames } from "../components/common";
import { FightList } from "../components/clash-bits";
import { PersonRow } from "../components/person";
import { Bar } from "../components/shell";
import { CoinToken, Empty } from "../components/ui";

const POPULAR = ["XLM", "BTC", "ETH", "SOL", "XRP", "ADA"];

export default function Search() {
  const w = useWallet();
  const now = useNow();
  const { standing } = useStore();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [got, set] = useState<{ q: string; r?: SearchResult; error?: string }>({ q: "" });
  const [tries, again] = useState(0);
  const list = useClashes(w.activity.length, 8_000);
  const on = (list.data ?? []).filter((c) => ["live", "waiting", "open"].includes(phaseOf(c, now)));
  const typed = q.trim();
  useEffect(() => {
    if (!typed) return;
    let off = false;
    const t = setTimeout(() => {
      setParams({ q: typed }, { replace: true });
      social.search(typed).then(
        (r) => !off && set({ q: typed, r }),
        (e: Error) => !off && set({ q: typed, error: e.message }),
      );
    }, 180);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [typed, standing, setParams, tries]);
  // The last answer stays while the next one is on its way.
  const r = typed ? got.r : undefined;
  const fights = useMemo(() => r?.fights.map(clashOf) ?? [], [r]);
  // Who is in them, from the chain: people's squads come first, and one of only our own accounts says so.
  const { kind, people } = useSquadPeople(!!r?.squads.length);
  useNames();
  const none = r && got.q === typed && !r.players.length && !r.squads.length && !r.coins.length && !r.fights.length;
  const coins = r ? r.coins.map((c) => c.symbol) : typed ? [] : POPULAR;
  return (
    <div className="screen search">
      <Bar back="/chats" title="Search" />
      <div className="col">
        <label className="search-box">
          <Icon d="M20 20l-4.200-4.200M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14z" size={24} w={2.2} />
          <input type="search" autoFocus aria-label="Search" placeholder="Fighter, squad or coin" maxLength={80} value={q} onChange={(e) => (setQ(e.target.value), e.target.value.trim() || setParams({}, { replace: true }))} />
        </label>
        {typed && got.error && <ErrorBox error={got.error} onRetry={() => (set({ q: "" }), again((n) => n + 1))} />}
        {none && <Empty art={ART.search}>Nothing called "{typed}"</Empty>}
        {!!r?.players.length && (
          <section>
            <h2>Fighters</h2>
            <ul className="p-list">
              {r.players.map((p) => (
                <PersonRow key={p.address} p={p} />
              ))}
            </ul>
          </section>
        )}
        {!!r?.squads.length && (
          <section>
            <h2>Squads</h2>
            <ul className="p-list">
              {/* Many squads can have one name: people's first, then the furthest on, then the fullest vault. */}
              {[...r.squads].sort((a, b) => Number(people(b.id)) - Number(people(a.id)) || b.level - a.level || Number(BigInt(b.facts.balance) - BigInt(a.facts.balance))).map((s) => (
                <li key={s.id} className="p-row">
                  <Link to={`/squads/${s.id}`}>
                    <Crest s={s} size={48} />
                    <span className="grow">
                      <b className="lines-1">
                        {s.name} {kind(s.id) && <i className="chip-tag">{kind(s.id)}</i>}
                      </b>
                      <span className="num">{s.members === 1 ? "1 member" : `${s.members} members`}{s.secondKey && " · Second key"}</span>
                    </span>
                    <span className="num p-end">{stroopsToXlm(BigInt(s.facts.balance), 0)} XLM</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {coins.length > 0 && (
          <section>
            <h2>Coins</h2>
            <div className="coin-links">
              {coins.map((c) => (
                <Link key={c} to={`/play/clash?coin=${c}`}>
                  <CoinToken sym={c} size={40} />
                  <b>{FIGHT_MARKETS.find((x) => x.symbol === c)?.name.replace(" Lumens", "") ?? c}</b>
                </Link>
              ))}
            </div>
          </section>
        )}
        {(r ? fights : typed ? [] : on).length > 0 && <FightList list={r ? fights : on} now={now} title={r ? "Fights" : "In the ring"} max={8} />}
      </div>
    </div>
  );
}
