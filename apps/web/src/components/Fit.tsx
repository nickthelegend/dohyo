/** Words in the big letters that are never cut off (lib/fit.ts): smaller, on more lines, or without a long name's middle. */
import { useEffect, useMemo, useState } from "react";
import { emOf, fit, halves } from "../lib/fit";

const SPACING = -0.033;
export function Fit({ text, w, h, most, least }: { text: string; w: number; h: number; most: number; least: number }) {
  // Before the letters have arrived the widths are those of others.
  const [fonts, setFonts] = useState(() => document.fonts.status);
  useEffect(() => {
    let here = true;
    void document.fonts.ready.then(() => here && setFonts("loaded"));
    return () => void (here = false);
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { lines, size } = useMemo(() => fit(text, emOf(600, SPACING), { w, h, most, least }), [text, w, h, most, least, fonts]);
  return (
    <span className="fit" title={lines.join(" ") === text ? undefined : text} style={{ fontSize: size, lineHeight: `${h / lines.length}px`, letterSpacing: `${SPACING}em` }}>
      {lines.map((line, i) => (
        <span key={i}>{line} </span>
      ))}
    </span>
  );
}

/** A name on one line. A long one ends in "…"; an address without the room keeps its last letters, "…H3HE", since the first ones are much alike. */
export function Name({ name, as: As = "b" }: { name: string; as?: "b" | "i" }) {
  const [first, last] = halves(name) ?? [];
  if (!last) return <As className="lines-1">{name}</As>;
  return (
    <As className="lines-1 addr">
      <span>{first}</span>
      <span>{last}</span>
    </As>
  );
}
