import { actions } from "../lib/action";
/**
 * "Pick your name", asked once and only when the player acts. A button calls `join()`: it answers at once with the
 * account's address when there is one, and otherwise opens this sheet and answers when the passkey account exists.
 */
import { pic } from "../art";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { NameNo } from "@dohyo/sdk";
import { nameNo } from "../lib/names";
import { useWallet } from "../lib/wallet";
import { Sheet } from "./sheet";

type Ask = (address: string | null) => void;
const Ctx = createContext<() => Promise<string | null>>(async () => null);

export function JoinProvider({ children }: { children: ReactNode }) {
  const w = useWallet();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [name, setName] = useState("");
  /** Why the name can't be had, with a free one like it. */
  const [no, setNo] = useState<NameNo | null>(null);
  const [asking, setAsking] = useState(false);
  const { address, balance, topUp } = w;
  // An account with nothing in it (friendbot was down when it was made, or it lost everything) is filled first.
  const join = useCallback(
    () => (w.restoring ? Promise.resolve(null) : !address ? new Promise<string | null>((done) => setAsk(() => done)) : balance === 0n ? topUp() : Promise.resolve(address)),
    [w.restoring, address, balance, topUp],
  );
  const answer = (a: string | null) => {
    ask?.(a);
    setAsk(null);
  };
  // A returning player's account can come back a moment after they tapped.
  useEffect(() => {
    if (ask && w.address && !w.signing && !w.error) answer(w.address);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.address, w.signing]);
  // These controls continue the action that opened the sheet. Do not reacquire its lock.
  const submitting = useRef(false);
  const submit = async (fn: () => Promise<unknown>) => {
    if (!ask || submitting.current || w.restoring) return;
    submitting.current = true;
    try {
      await fn();
    } catch (e) {
      w.report(e);
      answer(null);
    } finally {
      submitting.current = false;
    }
  };
  const run = (p: Promise<string>) => p.then(answer);
  const make = async (wanted: string) => {
    setAsking(true);
    const why = await nameNo(wanted).finally(() => setAsking(false));
    setNo(why);
    if (!why) await run(w.create(wanted));
  };
  const busy = !!w.signing || w.restoring || asking;
  return (
    <Ctx.Provider value={join}>
      {children}
      <Sheet small open={!!ask} onClose={() => !submitting.current && answer(null)} title="Pick your name">
        <form
          className="join"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(() => w.address ? run(w.topUp()) : make(name.trim()));
          }}
        >
          <img className="join-art" {...pic("wave")} />
          <label className="input-at">
            <span className="sr-only">Fighter name</span>
            <input className="input" maxLength={24} placeholder="your_name" value={name} onChange={(e) => (setName(e.target.value), setNo(null))} autoComplete="off" aria-invalid={!!no} aria-describedby={no ? "join-no" : undefined} />
          </label>
          {no && (
            <p className="join-no" id="join-no" role="alert">
              {no.why}
            </p>
          )}
          {no?.free && (
            <button type="button" className="btn lg block" disabled={busy} onClick={() => (setName(no.free!), void submit(() => make(no.free!)))}>
              Use {no.free}
            </button>
          )}
          <button className={`btn lg block ${no?.free ? "ghost" : ""}`} disabled={busy || !!no}>
            {busy ? <span className="spinner" /> : null} {w.signing ? `${w.signing}…` : w.address ? "Get my test XLM" : "Create my passkey account"}
          </button>
          <button type="button" className="btn ghost block" disabled={busy} onClick={() => void submit(() => run(w.connect()))}>
            I already have a passkey
          </button>
          <p className="join-note">Free test XLM. No seed phrase.</p>
        </form>
      </Sheet>
    </Ctx.Provider>
  );
}

/** Resolves to the player's address, or null if they closed the sheet. */
export function useJoin() {
  const join = useContext(Ctx);
  const w = useWallet();
  return () => actions.run(join).catch(w.report);
}

/** Wraps a signed action for a button: asks for a name first if there is no account, then runs, and reports errors. */
export function useAct() {
  const w = useWallet();
  const join = useContext(Ctx);
  return (f: (who: string) => Promise<unknown>) => () =>
    void actions.run(async () => {
      const who = await join();
      if (who) await f(who);
    }).catch(w.report);
}
