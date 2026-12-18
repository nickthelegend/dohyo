import { useState } from "react";
import { api, type CoachReply } from "../lib/server";
import { usePoll } from "../lib/hooks";
import { ErrorBox } from "./common";
import { ART } from "./ui";
import { Landed } from "./motion";

/**
 * Optional coach, laid out as Clashy's bot chat: Claude Haiku on the Agon server, answering from live
 * Reflector and contract reads. Its tool calls are shown as they ran. It has no key or wallet, so it
 * can't play for you.
 */
export function Coach({ context, suggestions }: { context: Record<string, unknown>; suggestions: string[] }) {
  const health = usePoll(() => api.health(), [], 0);
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<CoachReply | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ask = async (question: string) => {
    setBusy(true);
    setErr(null);
    setReply(null);
    setAsked(question);
    setQ("");
    try {
      const r = await api.coach(question, context);
      if (!r.ok) setErr(r.error ?? "The coach could not answer.");
      setReply(r);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card pad">
      <div className="row" style={{ gap: 10 }}>
        <img src={busy ? ART.think : ART.mascot} alt="" width={40} height={40} />
        <span className="grow">
          <span className="t-h2" style={{ display: "block" }}>Coach</span>
          <span className="t-small">Claude Haiku · read-only tools</span>
        </span>
      </div>
      {health.error ? (
        <div style={{ marginTop: 10 }}>
          <img className="state-art float" src={ART.storm} alt="" width={96} height={96} loading="lazy" />
          <ErrorBox error={`The Agon server isn't reachable, so the coach is off: ${health.error}`} />
        </div>
      ) : health.data && !health.data.coach ? (
        <div style={{ marginTop: 10 }}>
          <img className="state-art float" src={ART.setup} alt="" width={96} height={96} loading="lazy" />
          <ErrorBox error="Setup required: the server has no ANTHROPIC_API_KEY, so the coach is off. Everything else works without it." />
        </div>
      ) : (
        <>
          <div className="chat-list" style={{ marginTop: 10, maxHeight: 420 }} aria-live="polite">
            {asked && <div className="bubble mine">{asked}</div>}
            {reply?.steps?.map((s, i) => (
              <div key={i} className="bubble" style={{ fontSize: 12.5 }}>
                <div className="who">tool · {s.tool}</div>
                <code style={{ overflowWrap: "anywhere" }}>{JSON.stringify(s.input)}</code>
                <div className="dim" style={{ overflowWrap: "anywhere", marginTop: 2 }}>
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
            <div className="chips suggest" style={{ marginTop: 6 }}>
              {suggestions.map((s) => (
                <button key={s} disabled={busy} onClick={() => ask(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
          {err && (
            <div style={{ marginTop: 8 }}>
              <ErrorBox error={err} />
            </div>
          )}
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              if (q.trim()) void ask(q.trim());
            }}
          >
            <input className="input grow" placeholder="Ask about this fight" value={q} maxLength={600} onChange={(e) => setQ(e.target.value)} aria-label="Question for the coach" />
            <button className="send" disabled={busy || !q.trim()} aria-label="Ask the coach">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10.2 15 12 3.4 13.8z" />
              </svg>
            </button>
          </form>
          <p className="note">The coach explains the data; it never picks a side or signs anything.</p>
        </>
      )}
    </section>
  );
}
