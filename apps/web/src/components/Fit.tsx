/** Words in the big letters that are never cut off (lib/fit.ts): smaller, on more lines, or without a long name's middle. */
import { useEffect, useMemo, useState } from "react";
import { emOf, fit } from "../lib/fit";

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
      {lines.map((line) => (
        <span key={line}>{line} </span>
      ))}
    </span>
  );
}
