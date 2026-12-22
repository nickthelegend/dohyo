/**
 * Two faces at the ends of two lines. They are always at least `room` apart, also while they change places: then one walks
 * around the other, and its words are gone for as long as they would lie on the other's.
 */
export interface Places {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** How far apart the two middles have to stay: a face and a little air. */
  room: number;
  /** No face goes further left than this. */
  least: number;
}
export interface Passing {
  /** The middle between the two, how far apart they stand, and how far round: 0 with the first on top, 1 with the second. */
  mid: number;
  gap: number;
  turn: number;
  ax: number;
  bx: number;
  places: { ax: number; ay: number; bx: number; by: number; /** How much of the first one's words is seen. */ says: number };
}
/** Seconds for one to get around the other, and how quickly they follow their lines. */
const AROUND = 0.42;
const RATE = 11;
const damp = (a: number, b: number, dt: number) => b + (a - b) * Math.exp(-RATE * dt);
const goal = (to: Places) => ({ mid: (to.ay + to.by) / 2, gap: Math.max(to.room, Math.abs(to.ay - to.by)), turn: to.ay <= to.by ? 0 : 1 });

/** One step further, `dt` seconds later. Without a `was` they are there at once. */
export function passing(was: Passing | null, to: Places, dt: number): Passing {
  const g = goal(to);
  const on = was
    ? {
        mid: damp(was.mid, g.mid, dt),
        gap: Math.max(to.room, damp(was.gap, g.gap, dt)),
        turn: was.turn < g.turn ? Math.min(g.turn, was.turn + dt / AROUND) : Math.max(g.turn, was.turn - dt / AROUND),
        ax: damp(was.ax, to.ax, dt),
        bx: damp(was.bx, to.bx, dt),
      }
    : { ...g, ax: to.ax, bx: to.bx };
  // Half a turn, slow at both ends: as much to the side as it takes to stay `room` apart, whatever the gap was.
  const angle = on.turn * on.turn * (3 - 2 * on.turn) * Math.PI;
  const apart = (Math.cos(angle) * on.gap) / 2;
  const aside = angle % Math.PI ? Math.sin(angle) * to.room : 0;
  const ax = Math.max(to.least, on.ax - Math.max(0, aside - (on.bx - on.ax)) * Math.min(1, aside / 8));
  const bx = aside ? Math.max(on.bx, ax + aside) : on.bx;
  // Words are as high as a face, near enough: they go before they would touch.
  const face = to.room - 8;
  const says = Math.min(1, Math.max(0, (Math.abs(apart) * 2 - face * 0.95) / (face * 0.05 + 7)));
  return { ...on, places: { ax, ay: on.mid - apart, bx, by: on.mid + apart, says } };
}
export const settled = (p: Passing, to: Places) => {
  const g = goal(to);
  return p.turn === g.turn && Math.max(Math.abs(p.mid - g.mid), Math.abs(p.gap - g.gap), Math.abs(p.ax - to.ax), Math.abs(p.bx - to.bx)) < 0.3;
};
