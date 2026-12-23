/** What the ring lends to the rest of a fight's page: the round faces of the two, and the stickers that fly over them. */
import { faceOf } from "../fighters";
import { usePicture } from "../lib/names";
import { useReducedMotion } from "motion/react";
import { AnimatePresence, m } from "./motion";
import { stickerById } from "../chat/stickers";
import type { Taunt } from "../lib/social";
import { leadIn } from "../bout/facts";

/** How far the pair stands from the middle, -1 to 1, for a gap between two scores in %, where nothing was measured. */
export const pushOf = (a: number | null, b: number | null) => leadIn(a, b, null);

/** The face of whoever stands in the ring, for every other place on a fight's page that means the same fighter. */
export function RingFace({ who, src, corner, size, ring }: { who?: string | null; /** A face from the bout, looking right like all of those. */ src?: string; corner: "a" | "b"; size: number; ring?: "you" | "opp" | "gold" }) {
  const picture = usePicture(who ?? "");
  const face = <img className={`ring-face ${corner === "b" ? "b" : ""}`} src={src ?? faceOf(who, picture)} width={size} height={size} alt="" />;
  return ring ? <span className={`av-ring ${ring === "gold" ? "" : ring}`}>{face}</span> : face;
}

/** Stickers thrown by the two and by the crowd: up from the thrower's side, and gone. */
export function Taunts({ list }: { list: Taunt[] }) {
  const still = useReducedMotion();
  return (
    <div className="taunts" role="status">
      <AnimatePresence>
        {list.map((t) => {
          const s = stickerById(t.sticker);
          if (!s) return null;
          const lane = (t.key * 37) % 11;
          const x = t.side === 0 ? 8 + lane : t.side === 1 ? 82 - lane : 40 + lane * 1.8;
          return (
            <m.figure key={t.key} style={{ left: `${x}%` }} initial={{ opacity: 0, y: still ? -120 : 40, scale: still ? 1 : 0.5 }} animate={{ opacity: 1, y: -120, scale: 1 }} exit={{ opacity: 0, y: still ? -120 : -210 }} transition={{ type: "spring", stiffness: 150, damping: 17 }}>
              <img src={s.src} alt={`${s.name} sticker`} width={132} height={132} />
              <figcaption className="lines-1">{t.name || "Fighter"}</figcaption>
            </m.figure>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
