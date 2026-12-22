/** Who sits in which squad, from the chain, for lists the social server sends without their members. */
import { usePoll } from "./hooks";
import { allSquads, type Squad } from "./squad";
import { hasPerson, kindOfAll } from "./demo";

/** A page that shows these also calls `useNames()`, which draws it again once the register of house bots has answered. */
export function useSquadPeople(on: boolean) {
  const all = usePoll(async () => (on ? new Map((await allSquads()).map((s) => [s.id, s])) : null), [on], 0).data;
  const of = (id: string) => all?.get(id)?.members.map((x) => x.address) ?? [];
  return {
    all: all && [...all.values()],
    squad: (id: string): Squad | undefined => all?.get(id),
    /** What to write beside a squad of only our own accounts. */
    kind: (id: string) => kindOfAll(of(id)),
    /** Somebody in it is a person, as far as this app knows. */
    people: (id: string) => hasPerson(of(id)),
  };
}
