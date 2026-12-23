import type { Card, SocialMessage } from "@dohyo/sdk";

/** A page of a channel that has just been read, and behind it what came in meanwhile: the stream's later messages, and yours still on their way (ids below zero). */
export function withNewer<M extends { id: number }>(page: M[], has: M[]): M[] {
  const last = page.at(-1)?.id ?? 0;
  return [...page, ...has.filter((m) => m.id < 0 || m.id > last)];
}

const CARDS: Record<Card["kind"], string> = { clash: "A fight", royale: "A royale", bet: "A bet", vote: "A vote", squad: "A squad", party: "A game" };
/** A message in a few words, for a list or a reply: the same words the server uses. */
export const preview = (m: Pick<SocialMessage, "text" | "sticker" | "card">) => m.text || (m.sticker ? "Sticker" : m.card ? CARDS[m.card.kind] : "");
