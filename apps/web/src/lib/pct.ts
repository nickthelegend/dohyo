/** A move with its sign. What rounds to nothing has none: "−0.000%" isn't a number. */
export const pct = (m: number | null) => {
  if (m === null) return "–";
  const n = Math.abs(m).toFixed(3);
  return `${Number(n) === 0 ? "" : m > 0 ? "+" : "−"}${n}%`;
};
