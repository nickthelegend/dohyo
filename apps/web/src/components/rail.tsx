/** Your squads, as one strip of pictures. On a desk it stands beside the menu on every page; on a phone beside a squad's channels. */
import { Link } from "react-router-dom";
import type { SquadRail } from "@dohyo/sdk";
import { Crest } from "../chat/crest";
import { WRITE } from "../chat/layout";
import { Icon } from "../chat/Message";
import { usePoll } from "../lib/hooks";
import { useStore } from "../lib/social";
import { allSquads, loadSquad } from "../lib/squad";
import { useWallet } from "../lib/wallet";

/** Before the chat is open they come from the chain, which knows only the ones you hold a key in. */
export function useMySquads(): SquadRail[] {
  const w = useWallet();
  const s = useStore();
  const known = s.me?.squads;
  const chain = usePoll(async () => (known || !w.address ? [] : (await allSquads()).filter((x) => x.members.some((m) => m.address === w.address))), [w.address, !!known], 60_000);
  return known ?? (chain.data ?? []).map((x) => ({ id: x.id, name: x.name, crest: "", banner: "", level: 1, role: x.founder === w.address ? "captain" : "keyholder", unread: 0, mentions: 0 }));
}

/** `on`: the squad that is open, or "all" for the page with every squad. */
export function Rail({ on }: { on?: string }) {
  const own = useMySquads();
  // A squad you only look at stands here too, for as long as you do.
  const guest = !!on && on !== "all" && !own.some((x) => x.id === on);
  const seen = usePoll(() => (guest ? loadSquad(on).catch(() => undefined) : Promise.resolve(undefined)), [on, guest]);
  const mine: SquadRail[] = guest && seen.data ? [...own, { id: on, name: seen.data.name, crest: "", banner: "", level: 1, role: "friend", unread: 0, mentions: 0 }] : own;
  return (
    <nav className="srv-rail" aria-label="Your squads">
      <Link to="/play/squads" className={`rail-item ${on === "all" ? "on" : ""}`} aria-label="All squads" data-tip="All squads" aria-current={on === "all" ? "page" : undefined}>
        <span className="rail-ic">
          <Icon size={24} d="M20 20l-4.2-4.200M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14z" w={2.2} />
        </span>
      </Link>
      {mine.length > 0 && <hr />}
      {mine.map((s) => (
        <Link key={s.id} to={`/squads/${s.id}`} state={WRITE} className={`rail-item ${on === s.id ? "on" : ""} ${s.unread ? "unread" : ""}`} aria-label={`${s.name}${s.unread ? `, ${s.unread} unread` : ""}`} data-tip={s.name} aria-current={on === s.id ? "page" : undefined}>
          <Crest s={s} size={48} />
          {s.mentions > 0 && <span className="badge num">{s.mentions}</span>}
        </Link>
      ))}
      <Link to="/play/squads#start" className="rail-item" aria-label="Start a squad" data-tip="Start a squad">
        <span className="rail-ic">
          <Icon size={24} d="M12 5v14M5 12h14" w={2.2} />
        </span>
      </Link>
    </nav>
  );
}
