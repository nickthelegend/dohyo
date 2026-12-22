/** Settings: what makes noise, what you hear about, who may see and write, and the account behind it all. */
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { contractUrl, type NoticeKind, type Settings as Mine } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { short } from "../lib/hooks";
import { canBuzz, feel, feelOn, setFeel } from "../lib/feel";
import { social, store, useStore } from "../lib/social";
import { Unlock } from "../chat/Chat";
import { nameOf, useNames } from "../components/common";
import { startTour } from "../components/Tour";
import { Bar } from "../components/shell";
import { Avatar, Seg, Switch } from "../components/ui";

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
            {me.blocked.length > 0 && <Blocked />}
          </>
        ) : (
          w.address && (
            <Block title="Privacy and notifications">
              <Unlock />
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
            <button className="set-go" onClick={() => (w.disconnect(), nav("/home"))}>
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

function Blocked() {
  const w = useWallet();
  const s = useStore();
  const names = useNames();
  return (
    <Block title="Blocked">
      {s.me!.blocked.map((p) => (
        <div key={p.address} className="set-go">
          <Avatar address={p.address} size={40} />
          <b className="grow lines-1">{p.name || nameOf(names, p.address)}</b>
          <button className="btn sm ghost" onClick={() => void social.act("person.block", { who: p.address, on: false }).then(() => store.again()).catch(w.report)}>
            Unblock
          </button>
        </div>
      ))}
    </Block>
  );
}
