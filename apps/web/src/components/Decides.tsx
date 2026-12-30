/** The key to the white line, because that one decides who wins. A tap says whose price it is. */
import { useState } from "react";
import { hhmm } from "../lib/prices";
import { Sheet } from "./sheet";

/** `from`: the coin has no live price, so the time its last one was published is said instead. */
export function Decides({ lines, final, from, down }: { lines?: boolean; final?: boolean; from?: number; down?: boolean }) {
  const [open, setOpen] = useState(false);
  const says = lines ? "How the lines work" : "This line decides";
  return (
    <>
      <button type="button" className={`pc-src ${down ? "down" : ""}`} onClick={() => setOpen(true)}>
        {from ? `Price from ${hhmm(from)}` : lines ? final ? "Reflector prices" : "5 min estimate" : "Deciding price"}
      </button>
      <Sheet small open={open} onClose={() => setOpen(false)} title={says}>
        <p className="sheet-say">Reflector weights five minutes by trading volume. Coinbase gives a live estimate. Reflector sets both prices on Stellar.</p>
        {down && <p className="sheet-say">Coinbase isn't answering, so there is no live price between two of them.</p>}
        {from && !down && <p className="sheet-say">No exchange feeds this one live, so the chart moves every five minutes.</p>}
      </Sheet>
    </>
  );
}
