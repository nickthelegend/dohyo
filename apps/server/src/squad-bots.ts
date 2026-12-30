import { StrKey } from "@stellar/stellar-sdk";
import type { SeasonApi, SquadMemberOnChain } from "@dohyo/sdk";
import published from "../../../deployments/server-accounts.json" with { type: "json" };

/** The contract stores the seat's address and vault key separately. Check both, counting each seat once. */
export async function squadBots(members: SquadMemberOnChain[], season: Pick<SeasonApi, "houseNames">, local: (address: string) => boolean = () => false) {
  const bots = new Set([published.talos, published.milon, published.atalanta]);
  const seats = members.map(({ address, key }) => key.length === 32 ? [address, StrKey.encodeEd25519PublicKey(Buffer.from(key))] : [address]);
  const unknown = [...new Set(seats.flat())].filter((a) => a.startsWith("G") && !bots.has(a) && !local(a));
  // Old servers and other clones register on Season. A failed read must never count as zero bots.
  for (let i = 0; i < unknown.length; i += 40) {
    const part = unknown.slice(i, i + 40);
    const names = await season.houseNames(part);
    if (names.length !== part.length) throw new Error("The house bot register returned an incomplete list.");
    names.forEach((name, n) => { if (name) bots.add(part[n]); });
  }
  return members.filter((_, i) => seats[i].some((a) => bots.has(a) || local(a)));
}
