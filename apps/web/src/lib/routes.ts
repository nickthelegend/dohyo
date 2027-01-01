import legacy from "../../../../deployments/squads-v1.json";

export type NumberedPage = "clash" | "royale" | "rooms" | "squads" | "live" | "quick" | "party" | "calls";

export function validNumber(page: NumberedPage, id: string) {
  if (page === "squads" && legacy.squads.some((s) => s.id === id)) return true;
  if (!/^[1-9]\d{0,14}$/.test(id)) return false;
  switch (page) {
    case "rooms": return Number(id) <= 0xffff_ffff;
    case "squads":
    case "live":
    case "quick": return id.length <= 9;
    case "royale":
    case "clash": return id.length <= 12;
    default: return true;
  }
}
