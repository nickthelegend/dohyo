import { useState } from "react";
import { checkBout, readBout, type FinishedBout } from "@dohyo/sdk";

export function CheckBout({ bout }: { bout: FinishedBout }) {
  const [result, setResult] = useState<ReturnType<typeof checkBout>>();
  const [busy, setBusy] = useState(false);
  async function check() {
    setBusy(true);
    setResult(undefined);
    try {
      const id = "id" in bout ? String(bout.id) : `${"seen" in bout ? "" : "quick:"}${bout.a}:${bout.n}`;
      setResult(checkBout(await readBout(id), bout));
    } catch {
      setResult({ ok: null, lines: ["Stellar didn’t answer. Try again."] });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <button className="btn ghost block" disabled={busy} onClick={check}>{busy ? "Checking Stellar…" : "Check it yourself"}</button>
      <div role="status" className="bout-check num" data-check={result?.ok ?? undefined}>
        {result?.lines.map((line) => <div key={line}>{line}</div>)}
      </div>
    </div>
  );
}
