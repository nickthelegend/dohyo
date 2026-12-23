/** The calls feed: posts that carry a real fight or bet, loaded a page at a time and kept true by the stream. */
import { useEffect, useMemo, useState } from "react";
import { market, type CardSide, type Clash, type ClashCard, type Post, type SocialEvent } from "@dohyo/sdk";
import { social, store, useStore } from "./social";

export type PostEvent = Extract<SocialEvent, { type: "post" | "post_changed" }>;
const says = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A card is what the server read from the chain, so it draws the same way as the clash itself. */
export function clashOf(c: ClashCard): Clash {
  const side = (s: CardSide) => ({ market: { feed: s.symbol ? market(s.symbol).feed : 0, symbol: s.symbol }, up: s.up });
  return {
    id: BigInt(c.id), creator: c.a.player ?? "", a: side(c.a), b: side(c.b), b_open: !c.b.symbol, invited: c.invited, joiner: c.b.player,
    stake: BigInt(c.stake), start_ts: BigInt(c.startTs), rounds: c.rounds, created_at: 0n, status: { tag: c.status === "Live" ? "Matched" : c.status },
    a_start: BigInt(c.a.start ?? 0), a_end: BigInt(c.a.end ?? 0), b_start: BigInt(c.b.start ?? 0), b_end: BigInt(c.b.end ?? 0),
    a_score: BigInt(c.a.score ?? 0), b_score: BigInt(c.b.score ?? 0), winner: c.winner, stale: c.stale, settled_at: 0n,
  };
}

/** One post brought up to date by an event, or null when it was deleted. */
function patched(p: Post, e: PostEvent): Post | null {
  if (e.type !== "post_changed" || e.id !== p.id) return p;
  return e.deleted ? null : { ...p, likes: e.likes, replies: e.replies, call: e.call ?? p.call };
}
const patchAll = (list: Post[], e: PostEvent) => list.map((p) => patched(p, e)).filter((p): p is Post => !!p);

export interface Feed {
  posts?: Post[];
  /** Came in while you were reading; they wait above the list instead of pushing it down. */
  fresh: Post[];
  more: boolean;
  error: string | null;
  loading: boolean;
}
const empty: Feed = { fresh: [], more: false, error: null, loading: true };

/** Everybody's calls, one person's (`of`), or those of the people you follow. */
export function useFeed({ of, following = false }: { of?: string; following?: boolean } = {}) {
  const { standing } = useStore();
  const [f, set] = useState<Feed>(empty);
  const [n, again] = useState(0);
  useEffect(() => {
    if (standing === "loading") return;
    let off = false;
    set((was) => ({ ...was, loading: true, error: null }));
    social.feed({ of, following }).then(
      (p) => !off && set({ posts: p.posts, fresh: [], more: p.more, error: null, loading: false }),
      (e) => !off && set((was) => ({ ...was, loading: false, error: says(e) })),
    );
    const stop = store.onPost((e) =>
      set((was) => {
        if (!was.posts) return was;
        if (e.type === "post_changed") return { ...was, posts: patchAll(was.posts, e), fresh: patchAll(was.fresh, e) };
        const p = e.post;
        const mine = p.author.address === store.account;
        if (p.parent || (of && p.author.address !== of) || (following && !mine) || [...was.posts, ...was.fresh].some((x) => x.id === p.id)) return was;
        return mine ? { ...was, posts: [p, ...was.posts] } : { ...was, fresh: [p, ...was.fresh] };
      }),
    );
    return () => {
      off = true;
      stop();
    };
  }, [of, following, standing, n]);
  return {
    ...f,
    reload: () => again((x) => x + 1),
    showFresh: () => set((was) => ({ ...was, posts: [...was.fresh, ...(was.posts ?? [])], fresh: [] })),
    older: async () => {
      const last = f.posts?.at(-1);
      if (!last || f.loading) return;
      set((was) => ({ ...was, loading: true }));
      try {
        const p = await social.feed({ of, following, before: last.id });
        set((was) => ({ ...was, posts: [...(was.posts ?? []), ...p.posts.filter((x) => !was.posts?.some((y) => y.id === x.id))], more: p.more, loading: false }));
      } catch (e) {
        set((was) => ({ ...was, loading: false, error: says(e) }));
      }
    },
  };
}

/** One post with its answers. */
export function useThreadOf(id: number) {
  const { standing } = useStore();
  const [t, set] = useState<{ post?: Post; replies: Post[]; error: string | null; gone?: boolean }>({ replies: [], error: null });
  const [n, again] = useState(0);
  useEffect(() => {
    if (standing === "loading") return;
    let off = false;
    social.thread(id).then(
      (x) => !off && set({ ...x, error: null }),
      (e) => !off && set((was) => ({ ...was, error: says(e) })),
    );
    const stop = store.onPost((e) =>
      set((was) => {
        if (!was.post) return was;
        if (e.type === "post") return e.post.parent === id && !was.replies.some((x) => x.id === e.post.id) ? { ...was, replies: [...was.replies, e.post] } : was;
        const post = patched(was.post, e);
        return post ? { ...was, post, replies: patchAll(was.replies, e) } : { ...was, gone: true };
      }),
    );
    return () => {
      off = true;
      stop();
    };
  }, [id, standing, n]);
  return { ...t, reload: () => again((x) => x + 1) };
}

export const useClashOf = (c: ClashCard | undefined) => useMemo(() => (c ? clashOf(c) : undefined), [c]);
