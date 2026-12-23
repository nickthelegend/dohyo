/** What a captain can change: how the squad looks, who may walk in, its channels, and the links it gave out. */
import { ART, BANNERS, CRESTS } from "../art";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { SOCIAL_LIMITS, type Channel, type SquadServer } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { social, store } from "../lib/social";
import { usePoll } from "../lib/hooks";
import { Seg } from "../components/ui";
import { Crest } from "../chat/crest";
import { Icon } from "../chat/Message";

export const slow = (s: number) => (s === 0 ? "Off" : s < 60 ? `${s}s` : `${s / 60}m`);
const X = "M6 6l12 12M18 6L6 18";

export function SquadSettings({ s }: { s: SquadServer }) {
  const w = useWallet();
  const [about, setAbout] = useState(s.about);
  const [name, setName] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const links = usePoll(() => social.invites(s.id), [s.id], 0);
  const act = async (f: () => Promise<unknown>) => {
    setBusy(true);
    await f().then(() => store.loadSquad(s.id)).catch(w.report);
    setBusy(false);
  };
  const edit = (x: { about?: string; crest?: string; banner?: string; joining?: "open" | "invite" }) => act(() => social.act("squad.edit", { squad: s.id, ...x }));
  const extra = s.channels.filter((c) => !c.builtin).length;
  return (
    <div className="set" aria-busy={busy}>
      <section>
        <h3>Crest</h3>
        <div className="set-crests">
          {CRESTS.map(([id]) => (
            <button key={id} aria-label={id} aria-pressed={s.crest === id} onClick={() => void edit({ crest: id })}>
              <Crest s={{ id: s.id, crest: id }} size={56} />
            </button>
          ))}
        </div>
      </section>
      <section>
        <h3>Banner</h3>
        <div className="set-banners">
          {BANNERS.map(([id, slot, at]) => (
            <button key={id} aria-label={id} aria-pressed={s.banner === id} onClick={() => void edit({ banner: id })}>
              <img src={ART[slot]} alt="" loading="lazy" style={{ objectPosition: at }} />
            </button>
          ))}
        </div>
      </section>
      <section>
        <h3>Who can join the talk</h3>
        <Seg label="Who can join the talk" value={s.joining} onChange={(joining) => void edit({ joining })} items={[{ key: "invite", label: "With a link" }, { key: "open", label: "Everybody" }]} />
      </section>
      <section>
        <h3>About</h3>
        <form
          className="set-line"
          onSubmit={(e) => {
            e.preventDefault();
            void edit({ about });
          }}
        >
          <input className="input" value={about} maxLength={SOCIAL_LIMITS.topic} onChange={(e) => setAbout(e.target.value)} aria-label="About the squad" placeholder="One line about you" />
          {about.trim() !== s.about && <button className="btn">Save</button>}
        </form>
      </section>
      <section>
        <h3>Channels</h3>
        {s.channels.map((c) => (
          <Row key={c.id} c={c} open={open === c.id} onOpen={() => setOpen((x) => (x === c.id ? null : c.id))} act={act} />
        ))}
        {extra < SOCIAL_LIMITS.extraChannels && (
          <form
            className="set-line"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) void act(() => social.act("channel.add", { squad: s.id, name }).then(() => setName("")));
            }}
          >
            <input className="input" value={name} maxLength={SOCIAL_LIMITS.channel} onChange={(e) => setName(e.target.value)} aria-label="New channel" placeholder="new-channel" />
            <button className="btn ghost" disabled={!name.trim()}>
              Add
            </button>
          </form>
        )}
      </section>
      {!!links.data?.length && (
        <section>
          <h3>Links that still work</h3>
          {links.data.map((l) => (
            <div key={l.id} className="set-chan">
              <span className="grow num">
                {l.uses} joined, until {new Date(l.expiresAt).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}
              </span>
              <button className="btn sm ghost" onClick={() => void act(() => social.act("invite.revoke", { squad: s.id, id: l.id }).then(links.reload))}>
                End
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function Row({ c, open, onOpen, act }: { c: Channel; open: boolean; onOpen: () => void; act: (f: () => Promise<unknown>) => Promise<void> }) {
  const [sure, setSure] = useState(false);
  return (
    <div className="set-chan-in">
      <button className="set-chan" aria-expanded={open} onClick={onOpen}>
        <i aria-hidden="true">#</i>
        <span className="grow lines-1">{c.name}</span>
        <span className="num">{c.slowMode ? `Slow ${slow(c.slowMode)}` : ""}</span>
        <Icon d={open ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} />
      </button>
      {open && (
        <div className="set-more">
          <Seg label={`Wait between messages in ${c.name}`} value={c.slowMode} onChange={(slowMode) => void act(() => social.act("channel.edit", { channel: c.id, slowMode }))} items={SOCIAL_LIMITS.slowMode.map((n) => ({ key: n as number, label: slow(n) }))} />
          <span className="hint">Wait between messages</span>
          {!c.builtin && (
            <button className="btn sm ghost" onClick={() => (sure ? void act(() => social.act("channel.remove", { channel: c.id })) : setSure(true))}>
              <Icon d={X} /> {sure ? "Yes, remove it and its messages" : "Remove"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** A friend may go again. A keyholder's seat is on chain and stays. */
export function LeaveSquad({ s, onDone }: { s: SquadServer; onDone: () => void }) {
  const w = useWallet();
  const nav = useNavigate();
  return (
    <button
      className="btn lg block ghost"
      onClick={() =>
        void social.act("squad.leave", { squad: s.id }).then(async () => {
          onDone();
          await store.load();
          nav("/play/squads");
        }, w.report)
      }
    >
      <span className="lines-1">Leave {s.name}</span>
    </button>
  );
}
