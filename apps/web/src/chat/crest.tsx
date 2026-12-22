/** A squad's crest and banner: the captain's pick from the game's own art, or one that follows from its number. */
import type { SquadBrief } from "@agon/sdk";

/** id, picture, and the ground it stands on. */
export const CRESTS: [id: string, file: string, ground: string][] = [
  ["shields", "tile-squads", "#0d3a43"],
  ["feather", "tab-squads", "#091c22"],
  ["bell", "bell", "#3a2f10"],
  ["chest", "escrow-chest", "#12222a"],
  ["crown", "tile-royale", "#36322a"],
  ["shield", "reflector-shield", "#0b2b33"],
  ["seal", "seal-ring", "#2a2412"],
  ["light", "oracle-lighthouse", "#0d3a43"],
  ["cup", "trophy", "#12222a"],
  ["amphora", "amphora-lots", "#36322a"],
  ["sundial", "sundial", "#0b2b33"],
  ["temple", "crest", "#091c22"],
];
export const BANNERS: [id: string, file: string, at: string][] = [
  ["stadium", "stadium", "78% 30%"],
  ["vault", "squad-vault", "78% 42%"],
  ["fists", "clash-scene", "50% 45%"],
  ["night", "arena-night", "50% 60%"],
  ["bell", "bell-strike", "60% 45%"],
  ["ring", "royale-ring", "60% 50%"],
  ["pot", "season-pot", "76% 45%"],
];
const pick = <T extends [string, ...unknown[]]>(list: T[], chosen: string, id: string) => list.find((x) => x[0] === chosen) ?? list[(Number(id) * 5 + Math.floor(Number(id) / list.length)) % list.length];

export function Crest({ s, size = 48, className = "" }: { s: Pick<SquadBrief, "id" | "crest">; size?: number; className?: string }) {
  const [, file, ground] = pick(CRESTS, s.crest, s.id);
  return (
    <span className={`crest ${className}`} style={{ width: size, height: size, background: ground, borderRadius: size * 0.3 }} aria-hidden="true">
      <img src={`/art/${file}.webp`} alt="" width={size} height={size} />
    </span>
  );
}
export function Banner({ s }: { s: Pick<SquadBrief, "id" | "banner"> }) {
  const [, file, at] = pick(BANNERS, s.banner, s.id);
  return <img className="srv-banner" src={`/art/${file}.webp`} alt="" style={{ objectPosition: at }} />;
}
