import { isLate, lateWords } from "../lib/late";

/** One line where a result should be by now. Nothing while it's on time. */
export function Late({ due, now, yours, what }: { due: number; now: number; yours: boolean; what?: "result" | "deal" }) {
  if (!isLate(due, now)) return null;
  const [head, rest] = lateWords(due, now, yours, what);
  return (
    <p className="late" role="status">
      <b>{head}</b> {rest}
    </p>
  );
}
