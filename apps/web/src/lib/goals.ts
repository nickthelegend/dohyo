/**
 * Today's three small goals (the SDK's goals.ts) as this page knows them. The server keeps them. The page reports only
 * what it alone can see, and only while the chat is open: nobody is asked for a passkey because of a goal.
 */
import { useEffect, useSyncExternalStore } from "react";
import { goalDay, type GoalId } from "@dohyo/sdk";
import { NO_DAY, after, untilNext, type Day } from "./goal-day";
import { social, store } from "./social";
import { onReturn } from "./wake";

let day = NO_DAY;
let whose: string | null = null;
let turn = 0;
const subs = new Set<() => void>();
/** Done, but the server couldn't be told yet. */
const owed = new Set<Exclude<GoalId, "say">>();
const clock = () => Date.now() + store.skew;
function put(next: Day) {
  if (next === day) return;
  day = next;
  subs.forEach((f) => f());
}

async function read() {
  const mine = ++turn;
  const who = store.standing === "ready" ? store.account : null;
  if (who !== whose) {
    // What was done while the page was still finding out who is here is owed to whoever that turns out to be.
    if (whose) owed.clear();
    whose = who;
    put({ ...day, goals: null, fresh: [] });
  }
  if (store.settled && !who) owed.clear();
  const said = await social.goals().catch(() => null);
  if (mine !== turn) return;
  if (!said) return void (day.goals || put({ ...NO_DAY, off: true }));
  if (day.goals && day.goals.day !== said.day) owed.clear();
  put(after(day, said));
  await report();
}
async function report() {
  if (!whose) return;
  for (const goal of [...owed]) {
    if (!day.goals) return;
    if (day.goals.goals.some((g) => g.id === goal && !g.done)) {
      const who: string | null = whose;
      const said = await social.act("goal.done", { goal }).catch(() => null);
      // It stays owed, and the next look at the goals tries again.
      if (!said || who !== whose) return;
      put(after(day, said));
    }
    owed.delete(goal);
  }
}

/** Something happened that may be one of today's three. Without an open chat it isn't counted, and nobody is asked. */
export async function did(goal: Exclude<GoalId, "say">) {
  if (store.standing !== "ready") {
    // Right after the page has opened it isn't known yet. The watch below reads, and then reports, once it is.
    if (!store.settled) owed.add(goal);
    return;
  }
  if (!day.goals || whose !== store.account || day.goals.day !== goalDay(clock())) await read();
  owed.add(goal);
  await report();
}
/** The card has shown what was reached. */
export const seen = () => day.fresh.length && put({ ...day, fresh: [] });

/* ---- one watch for the whole page, for as long as something shows the goals ---- */
let users = 0;
let stop = () => {};
function watch() {
  let as = "";
  let timer = 0;
  const look = () => {
    const now = `${store.standing} ${store.account}`;
    if (!store.settled || store.standing === "loading" || now === as) return;
    as = now;
    void read();
  };
  const next = () => {
    timer = window.setTimeout(() => (void read(), next()), untilNext(clock()) + 1_500);
  };
  const off = [
    store.subscribe(look),
    onReturn(() => void read()),
    // What you say in a squad is counted by the server, so the page only has to ask.
    store.onNews((e) => {
      if (e.type === "message" && e.message.author === store.account && e.message.channel.startsWith("squad:") && day.goals?.goals.some((g) => g.id === "say" && !g.done)) void read();
    }),
  ];
  look();
  next();
  return () => (off.forEach((f) => f()), clearTimeout(timer));
}
const hear = (f: () => void) => (subs.add(f), () => void subs.delete(f));
/** A guest sees the day's three with nothing done. */
export function useGoals(): Day {
  useEffect(() => {
    if (!users++) stop = watch();
    return () => {
      if (!--users) stop();
    };
  }, []);
  return useSyncExternalStore(hear, () => day);
}
