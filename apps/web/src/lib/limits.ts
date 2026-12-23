/** The limits a player sets for themselves, asked before the passkey prompt. The relay counts and asks again. */
import { playRefusal } from "@dohyo/sdk";
import { store } from "./social";
import { social } from "./social-client";

/** Throws the reason why this app won't start a fight with this stake now. Without an open chat only the relay knows. */
export async function mayPlay(stake: bigint) {
  if (store.standing !== "ready") return;
  const l = await social.limits().catch(() => null);
  const why = l && playRefusal(l, stake);
  if (why) throw new Error(why);
}
