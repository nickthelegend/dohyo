/** One person, wherever they show up: their face with where they are, following them, writing to them, and the rest in a sheet. */
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { contractUrl, type Person, type Profile } from "@dohyo/sdk";
import { scriptedKind } from "../lib/demo";
import { usePoll, short } from "../lib/hooks";
import { presenceKnown, presenceOf, social, useStore, useTalk } from "../lib/social";
import { useWallet } from "../lib/wallet";
import { ErrorBox, KindTag, nameOf, useNames } from "./common";
import { useAct } from "./join";
import { Sheet } from "./sheet";
import { Avatar, Chips, Empty, SkeletonRows } from "./ui";
import { ART } from "../art";

/** The dot says where they are, and only when the server told you. */
export function Face({ p, size = 48 }: { p: Pick<Person, "address" | "presence">; size?: number }) {
  const s = useStore();
  const state = presenceOf(s, p);
  return (
    <span className="face">
      <Avatar address={p.address} size={size} />
      {presenceKnown(s, p) && state !== "offline" && <i className={`pres ${state}`} role="img" aria-label={state === "fighting" ? "in a fight" : state === "watching" ? "watching a fight" : "here"} />}
    </span>
  );
}

/** A row that leads to somebody's page. */
export function PersonRow({ p, sub, end }: { p: Pick<Person, "address" | "name" | "presence">; sub?: ReactNode; end?: ReactNode }) {
  const names = useNames();
  return (
    <li className="p-row">
      <Link to={`/u/${p.address}`}>
        <Face p={p} />
        <span className="grow">
          <b className="lines-1">
            {p.name || nameOf(names, p.address)} <KindTag a={p.address} />
          </b>
          {sub && <span className="lines-1">{sub}</span>}
        </span>
      </Link>
      {end}
    </li>
  );
}

export function FollowButton({ p, onChange, className = "btn" }: { p: Profile; onChange: (part: Partial<Profile>) => void; className?: string }) {
  const act = useAct();
  const talk = useTalk();
  const [busy, setBusy] = useState(false);
  const on = p.you !== "none";
  const go = act(async (me) => {
    setBusy(true);
    try {
      const { you } = await talk(me, () => social.act("person.follow", { who: p.address, on: !on }));
      onChange({ you, followers: Math.max(0, p.followers + Number(you === "following") - Number(p.you === "following")) });
    } finally {
      setBusy(false);
    }
  });
  return (
    <button className={`${className} ${on ? "ghost" : ""}`} aria-pressed={on} disabled={busy} onClick={go}>
      {busy && <span className="spinner" />} {p.you === "requested" ? "Requested" : on ? "Following" : p.them === "following" ? "Follow back" : "Follow"}
    </button>
  );
}

/** Accept or refuse somebody who asked to follow you. */
export function FollowAnswer({ who, onDone }: { who: string; onDone: (accepted: boolean) => void }) {
  const w = useWallet();
  const [busy, setBusy] = useState(false);
  const say = (accept: boolean) => {
    setBusy(true);
    void social
      .act("follow.answer", { who, accept })
      .then(() => onDone(accept), w.report)
      .finally(() => setBusy(false));
  };
  return (
    <span className="p-answer">
      <button className="btn sm" disabled={busy} onClick={() => say(true)}>
        Accept
      </button>
      <button className="btn sm ghost" disabled={busy} onClick={() => say(false)}>
        Decline
      </button>
    </span>
  );
}

/** A house bot can't read, and a script's account has nobody behind it who would. */
export const canWrite = (a: string) => scriptedKind(a) !== "house";

const WHY = ["Spam", "Insults", "Pretends to be somebody", "Something else"];
/** Mute, block, report and the account itself: what you rarely need, one tap away. */
export function PersonMenu({ p, onChange, onClose, open }: { p: Profile; onChange: (part: Partial<Profile>) => void; onClose: () => void; open: boolean }) {
  const act = useAct();
  const talk = useTalk();
  const w = useWallet();
  const [step, setStep] = useState<"menu" | "report" | "block" | "sent">("menu");
  const [why, setWhy] = useState(WHY[0]);
  const [more, setMore] = useState("");
  const close = () => (onClose(), setStep("menu"), setMore(""));
  const run = (f: () => Promise<unknown>, after: () => void) => act(async (me) => (await talk(me, f), after()))();
  const name = p.name || short(p.address);
  const real = canWrite(p.address);
  return (
    <Sheet small open={open} onClose={close} title={step === "report" ? `Report ${name}` : step === "block" ? `Block ${name}?` : name}>
      {step === "menu" && (
        <div className="menu">
          {real && (
            <>
              <button onClick={() => run(() => social.act("person.mute", { who: p.address, on: !p.muted }), () => (onChange({ muted: !p.muted }), close()))}>{p.muted ? "Unmute" : "Mute"}</button>
              <button onClick={() => (p.blocked ? run(() => social.act("person.block", { who: p.address, on: false }), () => (onChange({ blocked: false }), close())) : setStep("block"))}>{p.blocked ? "Unblock" : "Block"}</button>
              <button onClick={() => setStep("report")}>Report</button>
            </>
          )}
          <button onClick={() => void navigator.clipboard.writeText(`${location.origin}/u/${p.address}`).then(close, w.report)}>Copy link</button>
          <a href={contractUrl(p.address)} target="_blank" rel="noreferrer">
            On chain ↗
          </a>
        </div>
      )}
      {step === "block" && (
        <>
          <p>They can't follow you or write to you. Anybody can still see your fights on chain.</p>
          <button className="btn lg block" onClick={() => run(() => social.act("person.block", { who: p.address, on: true }), () => (onChange({ blocked: true, you: "none", them: "none" }), close()))}>
            Block
          </button>
        </>
      )}
      {step === "report" && (
        <>
          <Chips label="What is wrong" value={why} onChange={setWhy} items={WHY.map((x) => ({ key: x, label: x }))} />
          <textarea className="input call-text" aria-label="More about it" placeholder="Say more, if you like" maxLength={250} value={more} onChange={(e) => setMore(e.target.value)} />
          <button className="btn lg block" onClick={() => run(() => social.act("report", { who: p.address, why: more.trim() ? `${why}: ${more.trim()}` : why }), () => setStep("sent"))}>
            Send
          </button>
        </>
      )}
      {step === "sent" && (
        <>
          <Empty art={ART.shield}>Sent to whoever runs this server</Empty>
          {!p.blocked && (
            <button className="btn ghost lg block" onClick={() => setStep("block")}>
              Block {name} too
            </button>
          )}
        </>
      )}
    </Sheet>
  );
}

/** Followers, or who somebody follows. */
export function PeopleList({ of, kind }: { of: string; kind: "followers" | "following" }) {
  const list = usePoll(() => (kind === "followers" ? social.followers(of) : social.following(of)), [of, kind], 60_000);
  if (list.error && !list.data) return <ErrorBox error={list.error} onRetry={list.reload} />;
  if (!list.data) return <SkeletonRows n={3} h={60} />;
  if (!list.data.length) return <Empty art={ART.search}>{kind === "followers" ? "Nobody yet" : "Follows nobody yet"}</Empty>;
  return (
    <ul className="p-list">
      {list.data.map((p) => (
        <PersonRow key={p.address} p={p} />
      ))}
    </ul>
  );
}
