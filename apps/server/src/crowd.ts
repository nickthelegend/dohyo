/**
 * The crowd at a clash: how many browsers have it open and how many cheers each corner got.
 * Off-chain, in memory, and only for show: nothing here touches a stake or a result.
 */
const FRESH = 15_000;
const MAX_CHEERS = 40;

interface Room {
  seen: Map<string, number>;
  cheers: [number, number];
  by: Map<string, number>;
}

export class Crowd {
  private rooms = new Map<string, Room>();

  private room(id: string, now: number): Room {
    let r = this.rooms.get(id);
    if (!r) this.rooms.set(id, (r = { seen: new Map(), cheers: [0, 0], by: new Map() }));
    for (const [who, at] of r.seen) if (now - at > FRESH) r.seen.delete(who);
    return r;
  }

  /** A browser says it is still watching. */
  see(id: string, viewer: string, now = Date.now()) {
    const r = this.room(id, now);
    r.seen.set(viewer, now);
    // Forget clashes nobody has open, so the map can't grow for ever.
    if (this.rooms.size > 500) for (const [k, v] of this.rooms) if (k !== id && [...v.seen.values()].every((at) => now - at > 600_000)) this.rooms.delete(k);
    return { watching: r.seen.size, cheers: r.cheers };
  }

  /** One cheer for a corner; each browser gets a limited number per clash. */
  cheer(id: string, viewer: string, corner: 0 | 1, now = Date.now()) {
    const r = this.room(id, now);
    const used = r.by.get(viewer) ?? 0;
    if (used < MAX_CHEERS) {
      r.by.set(viewer, used + 1);
      r.cheers[corner]++;
    }
    return this.see(id, viewer, now);
  }
}
