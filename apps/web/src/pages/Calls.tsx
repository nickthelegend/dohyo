/** Calls: what people put XLM on, newest first, each with its fight. And one call with its answers. */
import { ART } from "../art";
import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { SOCIAL_LIMITS, type CardRef, type Post } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { useNow, usePoll } from "../lib/hooks";
import { clashEnd, pastFights, phaseOf, useClashes } from "../lib/arena";
import { isLate } from "../lib/late";
import { social } from "../lib/social-client";
import { useStore, useTalk } from "../lib/social";
import { useFeed, useThreadOf } from "../lib/calls";
import { CallPost } from "../components/CallCard";
import { FightList, SideText } from "../components/clash-bits";
import { Scene } from "../components/Scene";
import { useAct, useJoin } from "../components/join";
import { Bar } from "../components/shell";
import { Sheet } from "../components/sheet";
import { Avatar, Chips, CoinToken, Empty, SkeletonRows } from "../components/ui";
import { ErrorBox, nameOf, useNames } from "../components/common";

export default function Calls() {
  const w = useWallet();
  const now = useNow();
  const s = useStore();
  const join = useJoin();
  const [who, setWho] = useState<"all" | "following">("all");
  const [write, setWrite] = useState(false);
  const f = useFeed({ following: who === "following" });
  const list = useClashes(w.activity.length, 8_000);
  const on = (list.data ?? []).filter((c) => ["live", "waiting", "open"].includes(phaseOf(c, now)));
  const start = () => void join().then((a) => a && setWrite(true));
  const none = !!f.posts && !f.posts.length && !f.error;
  return (
    <div className="screen calls">
      <Bar title="Calls" />
      {none && (
        <Scene
          who="taku"
          says={
            <>
              <CoinToken sym="BTC" size={34} /> goes up!
            </>
          }
          line={who === "following" ? "Nobody you follow has called yet" : "Tell everyone what you bet on"}
        >
          <button className="btn lg" onClick={start}>
            Make the first one
          </button>
        </Scene>
      )}
      <div className={`calls-cols ${none ? "none" : ""}`}>
        <main>
          <div className="calls-top">
            {s.standing === "ready" ? (
              <Chips label="Whose calls" light value={who} onChange={setWho} items={[{ key: "all", label: "Everyone" }, { key: "following", label: "Following" }]} />
            ) : (
              <span />
            )}
            {!!f.posts?.length && (
              <button className="btn" onClick={start}>
                New call
              </button>
            )}
          </div>
          {f.fresh.length > 0 && (
            <button className="btn sm calls-new" onClick={f.showFresh}>
              {f.fresh.length === 1 ? "1 new call" : `${f.fresh.length} new calls`}
            </button>
          )}
          {f.error && <ErrorBox error={f.error} onRetry={f.reload} />}
          {!f.posts && !f.error && <SkeletonRows n={2} h={320} />}
          {f.posts?.map((p) => <CallPost key={p.id} p={p} />)}
          {f.more && (
            <button className="btn ghost block" disabled={f.loading} onClick={() => void f.older()}>
              {f.loading && <span className="spinner" />} Older calls
            </button>
          )}
        </main>
        <aside>{on.length > 0 && <FightList list={on} now={now} title="In the ring" max={8} />}</aside>
      </div>
      <Sheet open={write} onClose={() => setWrite(false)} title="New call">
        {write && <NewCall onDone={() => setWrite(false)} />}
      </Sheet>
    </div>
  );
}

/** Words and one of your own fights. Without a fight there is nothing to post: talk belongs in the chats. */
export function NewCall({ onDone, clash }: { onDone: () => void; clash?: string }) {
  const w = useWallet();
  const now = useNow();
  const names = useNames();
  const talk = useTalk();
  const act = useAct();
  const nav = useNavigate();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<string | null>(clash ?? null);
  const [busy, setBusy] = useState(false);
  const mine = usePoll(async () => (w.address ? (await pastFights(w.address)).filter((c) => !clash || String(c.id) === clash).slice(0, 12) : []), [w.address, clash]);
  // The fight you are in is almost always the one you want to talk about.
  const id = picked ?? (mine.data?.[0] ? String(mine.data[0].id) : null);
  const send = act(async (who) => {
    setBusy(true);
    try {
      const call: Extract<CardRef, { kind: "clash" }> = { kind: "clash", id: id! };
      const p = await talk(who, () => social.post(text, call));
      onDone();
      nav(`/calls/${p.id}`);
    } finally {
      setBusy(false);
    }
  });
  if (mine.error) return <ErrorBox error={mine.error} onRetry={mine.reload} />;
  if (!mine.data) return <SkeletonRows n={3} />;
  if (!mine.data.length)
    return (
      <div className="calls-none">
        <Empty art={ART.think}>A call needs a fight behind it</Empty>
        <button className="btn lg" onClick={() => (onDone(), nav("/home"))}>
          Pick your side
        </button>
      </div>
    );
  return (
    <>
      <textarea className="input call-text" aria-label="What do you say?" placeholder="What do you say?" maxLength={SOCIAL_LIMITS.post} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="mine-list" role="group" aria-label="Your fight">
        {mine.data.map((c) => {
          const you = c.creator === w.address ? c.a : c.b;
          const foe = c.creator === w.address ? c.joiner : c.creator;
          const ph = phaseOf(c, now);
          return (
            <button key={String(c.id)} aria-pressed={String(c.id) === id} onClick={() => setPicked(String(c.id))}>
              <CoinToken sym={you.market.symbol} size={40} />
              <span className="grow">
                <b>
                  <SideText s={you} />
                </b>
                <span className="lines-1">{foe ? `vs ${nameOf(names, foe)}` : "Open corner"}</span>
              </span>
              <span className="num">{ph === "won" ? (c.winner === w.address ? "Won" : "Lost") : ph === "settling" && isLate(clashEnd(c), now) ? "Late" : ph === "live" || ph === "settling" ? "Live" : ph === "open" || ph === "waiting" ? "Soon" : "Over"}</span>
            </button>
          );
        })}
      </div>
      <button className="btn lg block" disabled={busy || !id} onClick={send}>
        {busy && <span className="spinner" />} Post
      </button>
    </>
  );
}

export function CallPage() {
  const { id = "" } = useParams();
  if (!/^\d{1,15}$/.test(id)) return <Navigate to="/calls" replace />;
  return <OneCall key={id} id={Number(id)} />;
}

function OneCall({ id }: { id: number }) {
  const w = useWallet();
  const act = useAct();
  const talk = useTalk();
  const t = useThreadOf(id);
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [sent, setSent] = useState<Post[]>([]);
  const [busy, setBusy] = useState(false);
  const replies = [...t.replies, ...sent.filter((x) => !t.replies.some((y) => y.id === x.id))];
  useEffect(() => setSent((was) => was.filter((x) => !t.replies.some((y) => y.id === x.id))), [t.replies]);
  const answer = act(async (who) => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const p = await talk(who, () => social.post(text, undefined, id));
      setSent((was) => [...was, p]);
      setText("");
    } finally {
      setBusy(false);
    }
  });
  return (
    <div className="screen calls">
      <Bar back="/calls" title="Call" />
      <div className="calls-cols one">
        <main>
          {t.error && !t.post && <ErrorBox error={t.error} onRetry={t.reload} />}
          {t.gone ? <Empty art={ART.think}>This call was deleted</Empty> : t.post ? <CallPost p={t.post} full onAnswer={() => field.current?.focus()} /> : !t.error && <SkeletonRows n={1} h={320} />}
          {!t.gone && replies.map((p) => <CallPost key={p.id} p={p} />)}
          {t.post && !t.gone && (
            <form className="answer" onSubmit={(e) => (e.preventDefault(), answer())}>
              {w.address && <Avatar address={w.address} size={38} />}
              <input ref={field} className="input grow" aria-label="Your answer" placeholder="Answer" maxLength={SOCIAL_LIMITS.post} value={text} onChange={(e) => setText(e.target.value)} />
              <button className="btn" disabled={busy || !text.trim()}>
                {busy ? <span className="spinner" /> : "Send"}
              </button>
            </form>
          )}
        </main>
      </div>
    </div>
  );
}
