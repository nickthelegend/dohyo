/**
 * Squad against squad on testnet, through the running server: two squads wait for a rival, the server pairs them, each
 * signs its own vote, and the clash runs to its verdict. Both squads are this script's: a throwaway key and two house
 * bots each, so it needs no keys.
 *
 *   pnpm start            (in another terminal)
 *   pnpm squads           DOHYO_SERVER=http://localhost:5190 by default
 */
import "../packages/sdk/src/old-names.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { Agon, TESTNET, statusOf, stroopsToXlm, xlmBalance } from "../packages/sdk/dist/index.js";
import { noteScriptAccount } from "./lib.ts";
import { enter, makeSquad, signVote, type Vote } from "./squad.ts";

const SERVER = process.env.DOHYO_SERVER ?? "http://localhost:5190";
const STAKE = 2;
const agon = new Agon();
const steps: { label: string; hash?: string }[] = [];
const log = (label: string, hash?: string) => {
  steps.push({ label, hash });
  console.log(`${new Date().toISOString().slice(11, 19)}  ${label}${hash ? `\n          ${hash}` : ""}`);
};
async function server<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(SERVER + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const j = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(`${path}: ${j.error}`);
  return j;
}
async function until<T>(what: string, seconds: number, fn: () => Promise<T | undefined | false>): Promise<T> {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 2000))) {
    const v = await fn();
    if (v) return v;
  }
  throw new Error(`${what} didn't happen in ${seconds} s`);
}
interface State {
  waiting?: object;
  pair?: { rival: { id: string; name: string }; yourTurn: boolean; startTs: number; clash?: string; done?: boolean; error?: string };
}

async function squad(name: string) {
  const me = Keypair.random();
  const fb = await fetch(`${TESTNET.friendbot}?addr=${me.publicKey()}`);
  if (!fb.ok) throw new Error(`friendbot ${fb.status}`);
  noteScriptAccount(me.publicKey(), "pnpm squads");
  const s = await makeSquad(me, name, 5n, server, log);
  const client = await enter(me, SERVER);
  /** Its page asks how the match stands, and a member signs when it is this squad's turn. */
  const signWhenAsked = async () => {
    const pr = await until(`${name}'s turn`, 120, async () => {
      const { pair } = await client.game<State>("GET", `/squads/${s.id}/match`);
      if (pair?.error) throw new Error(pair.error);
      return pair?.yourTurn && (await server<Vote[]>(`/squads/${s.id}/proposals`)).find((v) => v.status === "collecting");
    });
    log(pr.summary, await signVote(me, s.id, pr, client));
  };
  const wait = (symbol: string, up: boolean) => client.game<State>("POST", `/squads/${s.id}/match`, { symbol, up, stake: STAKE });
  return { ...s, name, signWhenAsked, wait };
}

const owls = await squad("Night Owls");
const foxes = await squad("Red Foxes");
if (!(await owls.wait("ETH", true)).waiting) throw new Error("another squad was already waiting: run this again");
log(`${owls.name} wait for a rival: ETH up, ${STAKE} XLM`);
const { pair } = await foxes.wait("BTC", true);
if (pair?.rival.id !== owls.id) throw new Error(`the Foxes were not paired with the Owls: ${JSON.stringify(pair)}`);
log(`${foxes.name} want BTC up for the same stake, and the server pairs them`);
await owls.signWhenAsked();
await foxes.signWhenAsked();
const { pair: set } = await until("the match being set", 30, async () => {
  const s = await server<State>(`/squads/${owls.id}/match`);
  return s.pair?.done && s;
});
const id = BigInt(set!.clash!);
const c = await until("the verdict", set!.startTs - Date.now() / 1000 + 480, async () => {
  const x = await agon.clash.get(id);
  return ["Settled", "Refunded"].includes(statusOf(x.status)) && x;
});
if (c.creator !== owls.vault || c.joiner !== foxes.vault) throw new Error("the clash is not between the two vaults");
const won = [owls, foxes].find((s) => s.vault === c.winner);
log(`Verdict on clash #${id}: ${won ? `${won.name} won` : "draw"}. Vaults: ${owls.name} ${stroopsToXlm(await xlmBalance(owls.vault))} XLM, ${foxes.name} ${stroopsToXlm(await xlmBalance(foxes.vault))} XLM`);

mkdirSync(new URL("./.live/", import.meta.url), { recursive: true });
const out = new URL(`./.live/squads-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`, import.meta.url);
writeFileSync(out, JSON.stringify({ clash: String(id), squads: [owls, foxes].map((s) => ({ id: s.id, name: s.name, vault: s.vault })), steps }, null, 2));
console.log(`\nsaved ${out.pathname}`);
