/** The key to the white line, because that one decides who wins. A tap says whose price it is. */
import { useState } from "react";
import { hhmm } from "../lib/prices";
import { Sheet } from "./sheet";

/** `from`: the coin has no live price, so the time its last one was published is said instead. */
export function Decides({ lines, from, down }: { lines?: boolean; from?: number; down?: boolean }) {
  const [open, setOpen] = useState(false);
  const says = lines ? "These lines decide" : "This line decides";
  return (
    <>
      <button type="button" className={`pc-src ${down ? "down" : ""}`} onClick={() => setOpen(true)}>
        {from ? `Price from ${hhmm(from)}` : lines ? "Higher line wins" : "Deciding price"}
      </button>
      <Sheet small open={open} onClose={() => setOpen(false)} title={says}>
        <p className="sheet-say">Reflector publishes this price on Stellar every five minutes: the average of the five minutes before. At both bells the contract reads it, and nothing else counts.</p>
        {down && <p className="sheet-say">Coinbase isn't answering, so there is no live price between two of them.</p>}
        {from && !down && <p className="sheet-say">No exchange feeds this one live, so the chart moves every five minutes.</p>}
      </Sheet>
    </>
  );
}
