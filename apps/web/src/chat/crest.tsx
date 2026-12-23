/** A squad's crest and banner: the captain's pick from the game's own art, or one that follows from its number. */
import type { SquadBrief } from "@dohyo/sdk";
import { ART, BANNERS, CRESTS } from "../art";

const pick = <T extends [string, ...unknown[]]>(list: T[], chosen: string, id: string) => list.find((x) => x[0] === chosen) ?? list[(Number(id) * 5 + Math.floor(Number(id) / list.length)) % list.length];

export function Crest({ s, size = 48, className = "" }: { s: Pick<SquadBrief, "id" | "crest">; size?: number; className?: string }) {
  const [, slot, ground] = pick(CRESTS, s.crest, s.id);
  return (
    <span className={`crest ${className}`} style={{ width: size, height: size, background: ground, borderRadius: size * 0.3 }} aria-hidden="true">
      <img src={ART[slot]} alt="" width={size} height={size} />
    </span>
  );
}
export function Banner({ s }: { s: Pick<SquadBrief, "id" | "banner"> }) {
  const [, slot, at] = pick(BANNERS, s.banner, s.id);
  return <img className="srv-banner" src={ART[slot]} alt="" style={{ objectPosition: at }} />;
}
