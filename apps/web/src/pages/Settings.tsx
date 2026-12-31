/** Settings: what makes noise, what you hear about, who may see and write, and the account behind it all. */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { contractUrl, exactXlm, xlmToStroops, type NoticeKind, type PlayLimits, type Settings as Mine, type SocialActions } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { short } from "../lib/hooks";
import { canBuzz, feel, feelOn, setFeel } from "../lib/feel";
import { social, store, useStore } from "../lib/social";
import { Unlock } from "../chat/Chat";
import { ErrorBox, KindTag, nameOf, useNames } from "../components/common";
import { Sheet } from "../components/sheet";
import { startTour } from "../components/Tour";
import { Bar } from "../components/shell";
import { Avatar, Seg, SkeletonRows, Switch } from "../components/ui";

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="set-block">
    <h2>{title}</h2>
    {children}
  </section>
);

export default function Settings() {
  const w = useWallet();
  const s = useStore();
  const nav = useNavigate();
  const [sound, setSound] = useState(() => feelOn("sound"));
  const [buzz, setBuzz] = useState(() => feelOn("buzz"));
  const me = s.standing === "ready" ? s.me : null;
  return (
    <div className="screen settings">
      <Bar back="/me" title="Settings" />
      <div className="col">
        <Block title="Feel">
          <Switch label="Sound" on={sound} onChange={(on) => (setFeel("sound", on), setSound(on), on && feel("ping"))} />
          {canBuzz() && <Switch label="Vibration" on={buzz} onChange={(on) => (setFeel("buzz", on), setBuzz(on), on && feel("ping"))} />}
        </Block>
        {me ? (
          <>
            <Privacy mine={me.settings} />
            <Notify mine={me.settings} />
            <Limits />
            {me.blocked.length > 0 && <Blocked />}
          </>
        ) : (
          w.address && (
            <Block title="Privacy and notifications">
              {s.error || (s.settled && s.standing !== "loading" && s.standing !== "ready") ? <Unlock /> : <SkeletonRows n={3} h={56} />}
            </Block>
          )
        )}
        <Block title="Help">
          <button className="set-go" onClick={() => startTour(nav)}>
            Show me around
          </button>
          <Link className="set-go" to="/help">
            Questions
          </Link>
        </Block>
        {w.address && (
          <Block title="Account">
            <a className="set-go" href={contractUrl(w.address)} target="_blank" rel="noreferrer">
              <span className="grow">Smart account</span>
              <span className="num dim">{short(w.address, 5)} ↗</span>
            </a>
            {me && (
              <button className="set-go" onClick={() => void store.signOut(true).then(() => nav("/me"))}>
                Close my chat on every device
              </button>
            )}
            <button className="set-go" disabled={!!w.busy} onClick={() => (w.disconnect(), nav("/home"))}>
              Sign out
            </button>
          </Block>
        )}
      </div>
    </div>
  );
}

/** Shows the new value at once, and the old one again if the server refused. */
function useSetting(mine: Mine) {
  const w = useWallet();
  const [on, set] = useState<Partial<Mine>>({});
  const change = (part: Partial<Mine>) => {
    set((was) => ({ ...was, ...part }));
    void store
      .settle(part)
      .catch(w.report)
      .finally(() => set((was) => Object.fromEntries(Object.entries(was).filter(([k]) => !(k in part)))));
  };
  return [{ ...mine, ...on }, change] as const;
}

function Privacy({ mine }: { mine: Mine }) {
  const [now, change] = useSetting(mine);
  return (
    <Block title="Privacy">
      <Switch
        label={
          <>
            <b>Private profile</b>
            <span>Only followers see your fights here. On chain they stay public.</span>
          </>
        }
        on={now.private}
        onChange={(on) => change({ private: on })}
      />
      <div className="set-pick">
        <b>Who can write to you</b>
        <Seg label="Who can write to you without asking" value={now.dms} onChange={(dms) => change({ dms })} items={[{ key: "following" as const, label: "People I follow" }, { key: "everyone" as const, label: "Everyone" }]} />
      </div>
    </Block>
  );
}

const TOLD: [label: string, kinds: NoticeKind[]][] = [
  ["Challenges", ["challenge"]],
  ["My fight is over", ["fight_ended"]],
  ["My squad needs my key", ["vote"]],
  ["Answers and mentions", ["reply", "mention"]],
  ["Message requests", ["dm_request"]],
  ["Follows", ["follow", "follow_request", "follow_accepted"]],
  ["Likes", ["like"]],
];
function Notify({ mine }: { mine: Mine }) {
  const [now, change] = useSetting(mine);
  return (
    <Block title="Notifications">
      {TOLD.map(([label, kinds]) => (
        <Switch key={label} label={label} on={kinds.some((k) => now.notify[k])} onChange={(on) => change({ notify: { ...now.notify, ...Object.fromEntries(kinds.map((k) => [k, on])) } })} />
      ))}
    </Block>
  );
}

const FIGHTS = [3, 5, 10, 20];
const XLM = [10, 25, 50, 100];
const when = (ms: number) => new Date(ms).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The most a day, and a break. The server counts, and its relay won't pay for a fight beyond it. */
function Limits() {
  const w = useWallet();
  const [l, setL] = useState<PlayLimits | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState(0);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => social.limits().then((x) => (setL(x), setError(null)), (e) => setError((e as Error).message)), []);
  useEffect(() => void load(), [load]);
  const change = async <K extends "play.limits" | "play.break">(what: K, body: SocialActions[K]["in"]) => {
    setBusy(true);
    try {
      setL((await social.act(what, body)) as PlayLimits);
      setDays(0);
    } catch (e) {
      w.report(e);
    } finally {
      setBusy(false);
    }
  };
  if (error) return <ErrorBox error={error} onRetry={() => void load()} />;
  if (!l) return null;
  const xlm = l.xlm.most === null ? null : Number(exactXlm(l.xlm.most));
  const items = (all: number[], now: number | null) => [...new Set([...all, ...(now === null ? [] : [now])])].sort((a, b) => a - b).map((n) => ({ key: n, label: n }));
  const NONE = -1;
  return (
    <Block title="Play limits">
      <div className="set-pick">
        <b>Most fights a day</b>
        <Seg label="Most fights a day" value={l.fights.most ?? NONE} onChange={(n) => void change("play.limits", { fights: n === NONE ? null : n })} items={[{ key: NONE, label: "Any", disabled: busy }, ...items(FIGHTS, l.fights.most).map((x) => ({ ...x, disabled: busy }))]} />
        {l.fights.next && <Later to={l.fights.next.most === null ? "Any" : String(l.fights.next.most)} at={l.fights.next.at} />}
      </div>
      <div className="set-pick">
        <b>Most test XLM a day</b>
        <Seg label="Most test XLM a day" value={xlm ?? NONE} onChange={(n) => void change("play.limits", { xlm: n === NONE ? null : String(xlmToStroops(n)) })} items={[{ key: NONE, label: "Any", disabled: busy }, ...items(XLM, xlm).map((x) => ({ ...x, disabled: busy }))]} />
        {l.xlm.next && <Later to={l.xlm.next.most === null ? "Any" : `${exactXlm(l.xlm.next.most)} XLM`} at={l.xlm.next.at} />}
      </div>
      {(l.fights.most !== null || l.xlm.most !== null) && (
        <p className="set-note num">
          Today: {l.fights.today === 1 ? "1 fight" : `${l.fights.today} fights`}, {exactXlm(l.xlm.today)} XLM. At the limit, this app won't start more until {new Date(l.dayEnds).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}.
        </p>
      )}
      {l.breakUntil === null ? (
        <div className="set-pick">
          <b>Take a break</b>
          <div className="pair">
            {[1, 7, 30].map((n) => (
              <button key={n} className="btn ghost" onClick={() => setDays(n)}>
                {n === 1 ? "1 day" : `${n} days`}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="set-go">
          <span className="grow">On a break until {when(l.breakUntil)}</span>
          {l.breakUntil > Date.now() + 86_400_000 && (
            <button className="btn sm ghost" disabled={busy} onClick={() => void change("play.break", { days: 0 })}>
              End in 24 h
            </button>
          )}
        </div>
      )}
      <Sheet open={days > 0} onClose={() => setDays(0)} title={days === 1 ? "A day off" : `${days} days off`}>
        <p className="sheet-say">This app won't start a fight for you until {when(Date.now() + days * 86_400_000)}. Ending it early takes 24 hours.</p>
        <button className="btn lg block" disabled={busy} onClick={() => void change("play.break", { days })}>
          {busy && <span className="spinner" />} Start the break
        </button>
      </Sheet>
    </Block>
  );
}
/** A looser limit waits a day before it counts. */
const Later = ({ to, at }: { to: string; at: number }) => (
  <span className="set-note num">
    {to} from {when(at)}
  </span>
);

function Blocked() {
  const w = useWallet();
  const s = useStore();
  const names = useNames();
  return (
    <Block title="Blocked">
      {s.me!.blocked.map((p) => (
        <div key={p.address} className="set-go">
          <Avatar address={p.address} size={40} />
          <b className="grow lines-1">{p.name || nameOf(names, p.address)} <KindTag a={p.address} /></b>
          <button className="btn sm ghost" onClick={() => void social.act("person.block", { who: p.address, on: false }).then(() => store.again()).catch(w.report)}>
            Unblock
          </button>
        </div>
      ))}
    </Block>
  );
}
