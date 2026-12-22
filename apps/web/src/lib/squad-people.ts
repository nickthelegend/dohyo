/** Who sits in which squad, from the chain, for lists the social server sends without their members. */
import { usePoll } from "./hooks";
import { allSquads } from "./squad";
import { hasPerson, kindOfAll } from "./demo";

export function useSquadPeople(on: boolean) {
  const all = usePoll(async () => (on ? new Map((await allSquads()).map((s) => [s.id, s.members.map((x) => x.address)])) : null), [on], 0).data;
  const of = (id: string) => all?.get(id) ?? [];
  return {
    /** What to write beside a squad of only our own accounts. */
    kind: (id: string) => kindOfAll(of(id)),
    /** Somebody in it is a person, as far as this app knows. */
    people: (id: string) => hasPerson(of(id)),
  };
}
