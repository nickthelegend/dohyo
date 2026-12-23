/** The server's word on one fight: the size of its ring and how it was won. Without a server the ring has its usual size. */
import { useEffect, useState } from "react";
import type { Bout } from "@dohyo/sdk";
import { social, store } from "../lib/social";
import { onReturn } from "../lib/wake";
import { NO_FACTS, type BoutFacts } from "./facts";

/** `paired`: a rival stands there, so the ring can be measured. `won`: the contract named a winner, so a name for it is on its way. */
export function useBout(clash: string, paired: boolean, won: boolean): BoutFacts {
  const [got, setGot] = useState<Bout | null>(null);
  const known = got?.clash === clash ? got : null;
  useEffect(() => store.onBout((b) => b.clash === clash && setGot(b)), [clash]);
  const waits = won && !known?.technique;
  useEffect(() => {
    if (!paired) return;
    let gone = false;
    const ask = () => social.bout(clash).then((b) => !gone && setGot(b), () => undefined);
    void ask();
    // The stream tells the moment it is known. Asking again covers a stream that broke off just then.
    const again = waits ? [6, 15, 40, 130].map((s) => setTimeout(ask, s * 1_000)) : [];
    const off = onReturn(ask);
    return () => {
      gone = true;
      again.forEach(clearTimeout);
      off();
    };
  }, [clash, paired, waits]);
  return known ?? NO_FACTS;
}
