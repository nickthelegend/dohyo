/** Who sits in which squad, from the chain, for lists the social server sends without their members. */
import { useMemo } from "react";
import { usePoll } from "./hooks";
import { allSquads, knownSquads, type Squad } from "./squad";
import { hasPerson, kindOfAll } from "./demo";

/** A page that shows these also calls `useNames()`, which draws it again once the register of house bots has answered. */
export function useSquadPeople(on: boolean) {
  const list = usePoll(async () => (on ? allSquads() : null), [on], 0).data ?? (on ? knownSquads : undefined);
  const all = useMemo(() => (list ? new Map(list.map((s) => [s.id, s])) : undefined), [list]);
  const of = (id: string) => {
    const s = all?.get(id);
    return s?.members.filter((x) => x.address !== s.secondKey).map((x) => x.address) ?? [];
  };
  return {
    all: list ?? undefined,
    squad: (id: string): Squad | undefined => all?.get(id),
    /** What to write beside a squad of only our own accounts. */
    kind: (id: string) => kindOfAll(of(id)),
    /** Somebody in it is a person, as far as this app knows. */
    people: (id: string) => hasPerson(of(id)),
  };
}
