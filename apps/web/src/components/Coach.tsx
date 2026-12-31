import { actions } from "../lib/action";
import type { CoachAnswer } from "@dohyo/sdk";
import { useEffect, useRef, useState } from "react";
import { ART } from "../art";
import { Unlock } from "../chat/Chat";
import { usePoll } from "../lib/hooks";
import { api } from "../lib/server";
import { useStore, useTalk } from "../lib/social";
import { social } from "../lib/social-client";
import { useWallet } from "../lib/wallet";
import { ErrorBox } from "./common";
import { Landed } from "./motion";

/**
 * Optional coach: Claude Haiku on this game's server, answering from live Reflector and contract reads. Its tool calls
 * are shown as they ran. It has no key or wallet, so it can't play for you. Each question costs the server money, so
 * it answers signed-in players only, a set number of times a day.
 */
export function Coach({ context, suggestions }: { context: Record<string, unknown>; suggestions: string[] }) {
  const health = usePoll(() => api.health(), [], 0);
  const w = useWallet();
  const s = useStore();
  const talk = useTalk();
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<CoachAnswer | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const off = health.data?.coachOff;
  const list = useRef<HTMLDivElement>(null);
  // On a low screen the answer comes in under the fold.
  useEffect(() => {
    if (reply?.answer) list.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [reply]);
  const ask = async (question: string) => {
    if (!w.address) return;
    setBusy(true);
    setErr(null);
    setReply(null);
    setAsked(question);
    setQ("");
    try {
      const r = await talk(w.address, () => social.coach(question, context));
      if (!r.ok) setErr(r.error ?? "The coach could not answer.");
      setReply(r);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="coach">
      <p className="coach-h">
        <img src={health.error ? ART.storm : off ? ART.setup : busy ? ART.think : ART.mascot} alt="" width={48} height={48} />
        <span>An AI, Claude Haiku. It reads the chain and can't bet.</span>
      </p>
      {health.error ? (
        <ErrorBox error={`The coach is off. ${health.error}`} />
      ) : off ? (
        <ErrorBox error={off} />
      ) : !health.data ? null : s.standing !== "ready" ? (
        <Unlock />
      ) : (
        <>
          <div className="coach-list" aria-live="polite" ref={list}>
            {asked && <div className="bubble mine">{asked}</div>}
            {reply?.steps?.map((s, i) => (
              <div key={i} className="bubble tool">
                <div className="who">tool · {s.tool}</div>
                <code>{JSON.stringify(s.input)}</code>
                <div className="dim lines-2">
                  → {s.output.slice(0, 220)}
                  {s.output.length > 220 ? "…" : ""}
                </div>
              </div>
            ))}
            {busy && (
              <div className="bubble">
                <span className="spinner" /> Reading the oracle and the contract…
              </div>
            )}
            {reply?.answer && <Landed key={reply.answer} className="bubble"><span style={{ whiteSpace: "pre-wrap" }}>{reply.answer}</span></Landed>}
          </div>
          {!asked && (
            <div className="chips suggest">
              {suggestions.map((s) => (
                <button key={s} disabled={busy} onClick={() => actions.run(() => ask(s))}>
                  {s}
                </button>
              ))}
            </div>
          )}
          {err && <ErrorBox error={err} />}
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              if (q.trim()) void actions.run(() => ask(q.trim()));
            }}
          >
            <input className="input grow" placeholder={"room" in context ? "Ask about this room" : "Ask about this fight"} value={q} maxLength={600} onChange={(e) => setQ(e.target.value)} aria-label="Question for the coach" />
            <button className="send" disabled={busy || !q.trim()} aria-label="Ask the coach">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10.2 15 12 3.4 13.8z" />
              </svg>
            </button>
          </form>
        </>
      )}
    </section>
  );
}
