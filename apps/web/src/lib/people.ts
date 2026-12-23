/** Somebody's profile as the social server knows it, and where a notification leads. What is on chain isn't asked here. */
import { useEffect, useState } from "react";
import { dmChannel, type Notice, type Profile } from "@dohyo/sdk";
import { social, store, useStore } from "./social";
import { noteName } from "./names";

const says = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Asked again when your chat opens, because it also says what the two of you are to each other. */
export function useProfile(address: string | undefined) {
  const { standing } = useStore();
  const [got, set] = useState<{ p?: Profile; error: string | null }>({ error: null });
  const [n, again] = useState(0);
  useEffect(() => {
    if (!address || standing === "loading") return;
    let off = false;
    social.profile(address).then(
      (p) => {
        if (off) return;
        if (p.name) noteName(p.address, p.name, p.picture);
        set({ p, error: null });
      },
      (e) => !off && set((was) => ({ p: was.p?.address === address ? was.p : undefined, error: says(e) })),
    );
    return () => {
      off = true;
    };
  }, [address, standing, n]);
  // They say yes, or follow you, while their page is open: it shows at once.
  useEffect(
    () => store.onNews((e) => e.type === "notice" && e.notice.who?.address === address && e.notice.kind.startsWith("follow") && again((x) => x + 1)),
    [address],
  );
  const p = got.p?.address === address ? got.p : undefined;
  return { p, error: got.error, reload: () => again((x) => x + 1), change: (part: Partial<Profile>) => set((was) => (was.p ? { ...was, p: { ...was.p, ...part } } : was)) };
}

/** The other person in a conversation of yours. */
export const otherIn = (channel: string) => channel.slice(3).split("~").find((a) => a !== store.account) ?? "";
export const chatWith = (me: string, who: string) => dmChannel(me, who);

/** The page a channel is on, at one of its messages if there is one. */
export function pathOf(channel: string, message?: number): string {
  const [kind, id, slug] = channel.split(":");
  const at = kind === "squad" ? `/squads/${id}/${slug}` : kind === "dm" ? `/chats/${otherIn(channel)}` : kind === "room" ? `/rooms/${id}` : `/${kind}/${id}`;
  return message ? `${at}#m${message}` : at;
}

/** What happened, in words that go after the person's name (or stand alone), and the page it is about. */
export function noticeOf(n: Notice): { says: string; quote?: string; to: string } {
  const who = n.who?.address ?? "";
  switch (n.kind) {
    case "follow":
      return { says: "follows you", to: `/u/${who}` };
    case "follow_request":
      return { says: "wants to follow you", to: `/u/${who}` };
    case "follow_accepted":
      return { says: "lets you follow them", to: `/u/${who}` };
    case "dm_request":
      return { says: "wants to write to you", to: `/chats/${who}` };
    case "reply":
      return { says: "answered you", quote: n.text, to: n.post ? `/calls/${n.post}` : pathOf(n.channel!, n.message) };
    case "mention":
      return { says: "mentioned you", quote: n.text, to: pathOf(n.channel!, n.message) };
    case "like":
      return { says: "likes your call", quote: n.text, to: `/calls/${n.post}` };
    case "challenge":
      return { says: n.squad ? "calls out your squad" : "calls you out", quote: n.text, to: `/clash/${n.clash}` };
    case "fight_ended":
      return { says: n.text, to: `/clash/${n.clash}` };
    case "vote":
      return { says: "needs your key", quote: n.text, to: `/squads/${n.squad}/vault` };
  }
}
