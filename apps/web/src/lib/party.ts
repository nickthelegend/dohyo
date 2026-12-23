/** Which of two pictures of a party game's table is the later one. */
import type { Party } from "@dohyo/sdk";

const STATE = { lobby: 0, on: 1, over: 2, off: 2 } as const;
const ROUND = { pick: 0, run: 1, done: 2, void: 2 } as const;
/** Everything here only grows while a game goes on: `closesAt` moves with every move in the lobby, `locked` with every line. */
const steps = (p: Party) => {
  const r = p.rounds.at(-1);
  return [STATE[p.state], p.rounds.length, r ? ROUND[r.state] : 0, r?.locked.length ?? 0, p.closesAt];
};

/**
 * The table to show once `next` has come in. The answer to your own move can arrive after the stream has already told of
 * somebody else's: then it is the older one, and only your own line in it is news.
 */
export function later(was: Party | undefined, next: Party): Party {
  if (!was) return next;
  const [a, b] = [steps(was), steps(next)];
  const at = a.findIndex((x, i) => x !== b[i]);
  const [show, other] = at >= 0 && b[at] < a[at] ? [was, next] : [next, was];
  const [r, o] = [show.rounds.at(-1), other.rounds.at(-1)];
  // Your own line is only ever in the answer to you, so it stays until the next round.
  const mine = r && o?.n === r.n ? (next.rounds.at(-1)!.mine ?? was.rounds.at(-1)!.mine) : undefined;
  return mine === undefined || r!.mine === mine ? show : { ...show, rounds: [...show.rounds.slice(0, -1), { ...r!, mine }] };
}
