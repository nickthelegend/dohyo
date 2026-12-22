/**
 * Squad against squad. A war is a clash with a vault in both corners, and a vault moves on two of its three keys. So
 * calling a squad out and accepting are votes: whoever asks signs first, one more keyholder signs, and the relay sends it.
 */
import { scValToNative, xdr } from "@stellar/stellar-sdk";
import { market, nextBoundary, squadChannel, stroopsToXlm, xlmToStroops, type Clash } from "@agon/sdk";
import { agon } from "./arena";
import { sideOf } from "./fight";
import { store } from "./social";
import { propose, type Proposal, type Squad } from "./squad";

export const WAR_STAKES = ["2", "5", "10"];
/** Four people have to sign, in two browsers after two others, and be done four minutes before the bell. */
export const WAR_LEADS = [
  { key: 900, label: "15 min" },
  { key: 3_600, label: "1 hour" },
  { key: 21_600, label: "6 hours" },
];

/** Puts the vote where the squad talks, so the others can sign it there. The vote stands even if the chat is closed. */
async function tell(squad: Squad, vote: Proposal) {
  if (store.standing !== "ready" || !store.me?.squads.some((s) => s.id === squad.id)) return false;
  return store.say(squadChannel(squad.id, "wars"), { card: { kind: "vote", squad: squad.id, id: vote.id } }).then(
    () => true,
    () => false,
  );
}

/** "My squad calls yours out": opens a clash only the rival's vault can join. */
export async function callOut(mine: Squad, rival: Squad, me: string, t: { symbol: string; up: boolean; stake: string; lead: number }) {
  const side = sideOf(t.symbol, t.up);
  const tx = await agon.clash.open({ creator: mine.vault, a: side, b: { market: side.market, up: !t.up }, stake: xlmToStroops(t.stake), startTs: nextBoundary(t.lead), rounds: 1, invited: rival.vault });
  const vote = await propose(mine, tx, `Call out ${rival.name}: ${market(t.symbol).symbol} ${t.up ? "up" : "down"}, ${t.stake} XLM`, me);
  return { vote, told: await tell(mine, vote) };
}
/** The invited squad's answer. */
export async function acceptWar(mine: Squad, c: Clash, me: string) {
  const tx = await agon.clash.join(c.id, mine.vault, c.b);
  const vote = await propose(mine, tx, `Accept war #${c.id} for ${stroopsToXlm(c.stake)} XLM`, me);
  return { vote, told: await tell(mine, vote) };
}
/** Whether a vote would really join this clash. Read from the call it authorises, not from its title. */
export function joins(vote: Proposal, clash: bigint): boolean {
  try {
    const f = xdr.SorobanAuthorizationEntry.fromXDR(vote.auth, "base64").rootInvocation.function;
    if (f.type !== "sorobanAuthorizedFunctionTypeContractFn") return false;
    return String(f.contractFn.functionName) === "join" && BigInt(scValToNative(f.contractFn.args[0]) as bigint) === clash;
  } catch {
    return false;
  }
}
