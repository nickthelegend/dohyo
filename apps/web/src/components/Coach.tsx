import { useState } from "react";
import { api, type CoachReply } from "../lib/server";
import { usePoll } from "../lib/hooks";
import { ErrorBox } from "./common";

/**
 * Optional coach: Claude Haiku on the Agon server, answering from live
 * Reflector and contract reads. Its tool calls are shown as they ran. It has no
 * key or wallet, so it can't play for you.
 */
export function Coach({ context, suggestions }: { context: Record<string, unknown>; suggestions: string[] }) {
  const health = usePoll(() => api.health(), [], 0);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<CoachReply | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ask = async (question: string) => {
    setBusy(true);
    setErr(null);
    setReply(null);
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
    <section className="card">
      <div className="card-head">
        <span className="label">Coach</span>
        <span className="dim" style={{ fontSize: 12 }}>Claude Haiku · read-only tools</span>
      </div>
      <div className="card-body stack" style={{ gap: 10 }}>
        {health.data && !health.data.coach ? (
          <ErrorBox error="Setup required: the server has no ANTHROPIC_API_KEY, so the coach is off. Everything else works without it." />
        ) : (
          <>
            <div className="row wrap-row" style={{ gap: 6 }}>
              {suggestions.map((s) => (
                <button key={s} className="btn sm ghost" style={{ textTransform: "none", letterSpacing: 0, fontFamily: "var(--body)", fontWeight: 500 }} disabled={busy} onClick={() => ask(s)}>
                  {s}
                </button>
              ))}
            </div>
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                if (q.trim()) void ask(q.trim());
              }}
            >
              <input className="input grow" style={{ fontFamily: "var(--body)" }} placeholder="Ask about this fight" value={q} maxLength={600} onChange={(e) => setQ(e.target.value)} aria-label="Question for the coach" />
              <button className="btn sm" disabled={busy || !q.trim()}>
                {busy ? <span className="spinner" /> : "Ask"}
              </button>
            </form>
            {busy && <p className="dim" style={{ margin: 0, fontSize: 13 }}>Reading the oracle and the contract…</p>}
            {reply?.steps?.map((s, i) => (
              <div key={i} className="coach-step">
                <code>{s.tool}</code> <span className="dim mono">{JSON.stringify(s.input)}</span>
                <div className="dim mono" style={{ fontSize: 11, overflowWrap: "anywhere" }}>
                  → {s.output.slice(0, 220)}
                  {s.output.length > 220 ? "…" : ""}
                </div>
              </div>
            ))}
            {reply?.answer && <p style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 14 }}>{reply.answer}</p>}
            {err && <ErrorBox error={err} />}
            <p className="dim" style={{ margin: 0, fontSize: 12 }}>The coach explains the data; it never picks a side or signs anything.</p>
          </>
        )}
      </div>
    </section>
  );
}
