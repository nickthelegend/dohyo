/** The bot, votes, notifications from the chain, and search. The fights are testnet's own, played again step by step. */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, expect, test } from "vitest";
import { TESTNET, contractFor } from "@dohyo/sdk";
import { movesOf, type ClashFact, type SquadFact } from "../../src/social/facts.ts";
import { openSocial } from "../../src/social/index.ts";
import type { Proposal } from "../../src/store.ts";
import { ADA, BO, CY, MILON, NIA, World, recorded } from "./harness.ts";

const votes: Proposal[] = [];
let w: World;
beforeEach(async () => {
  votes.length = 0;
  w = await new World({ votes: () => votes }).start();
});
afterEach(() => w.stop());
const code = (c: string) => expect.objectContaining({ code: c });

const clash = (id: string) => structuredClone(recorded.find((r) => r.kind === "clash" && r.id === id)!.value) as ClashFact;
const squad = (id: string) => w.social.x.facts.squads.get(id)!;
/** A fight as if this server had never heard of it, and as it was before its rival came and before its bell. */
function rewind(id: string) {
  const { facts } = w.social.x;
  facts.clashes.delete(id);
  facts.running.delete(id);
  const end = clash(id);
  const none = { start: "0", end: "0", score: "0" };
  const matched: ClashFact = { ...end, a: { ...end.a, ...none }, b: { ...end.b, ...none }, status: "Matched", winner: null, settledAt: 0 };
  return { open: { ...matched, joiner: null, status: "Open" as const }, matched, end };
}

test("history isn't news: a first start says nothing about old fights", () => {
  expect(w.db.get("SELECT COUNT(*) AS n FROM messages")).toEqual({ n: 0 });
});

test("a war is called and won in both squads' #wars, each once, and the card follows it", async () => {
  // Clash 85 on testnet: Tall Cranes (19) against River Rats (20), who won.
  const { open, matched, end } = rewind("85");
  const [crane, rat] = [await w.enter(squad("19").founder), await w.enter(squad("20").founder)];
  const live = w.listen(rat.client);
  await live.until("hello");
  const { facts } = w.social.x;
  facts.putClash(open, "tx-open");
  const call = (await live.until("message", (e) => e.message.channel === "squad:20:wars")).message;
  expect(call).toMatchObject({ by: "bot", author: "", name: "Bot", text: "Tall Cranes challenges River Rats.", hash: "tx-open", signed: true, card: { kind: "clash", id: "85", status: "Open", war: { a: { name: "Tall Cranes" }, b: { name: "River Rats" } } } });
  await live.until("notice", (e) => e.notice.kind === "challenge" && e.notice.squad === "20" && e.notice.clash === "85" && e.notice.text === "2 XLM each");

  facts.putClash(matched, "tx-join");
  await live.until("card", (e) => e.id === call.id && e.card.kind === "clash" && e.card.status === "Live");
  facts.putClash(end, "tx-end");
  facts.putClash(end, "tx-end");
  await live.until("card", (e) => e.id === call.id && e.card.kind === "clash" && e.card.status === "Settled" && e.card.winner === squad("20").vault);
  await live.until("notice", (e) => e.notice.kind === "fight_ended" && e.notice.text === "River Rats beat Tall Cranes.");
  expect((await crane.client.notices()).notices).toMatchObject([{ kind: "fight_ended", clash: "85", text: "River Rats beat Tall Cranes." }]);
  for (const [who, id] of [[crane, "19"], [rat, "20"]] as const) {
    const { messages } = await who.client.messages(`squad:${id}:wars`);
    expect(messages.map((m) => [m.text, m.hash])).toEqual([["Tall Cranes challenges River Rats.", "tx-open"], ["River Rats beat Tall Cranes.", "tx-end"]]);
    expect((await who.client.squad(id)).channels.map((c) => [c.name, c.unread])).toEqual([["general", 0], ["calls", 0], ["wars", 2]]);
  }
  await expect(rat.client.act("message.delete", { id: call.id })).resolves.toEqual({ ok: true }); // the captain may
});

test("what happened while the server was off is told when it comes back, as it ended", async () => {
  const { end } = rewind("85");
  w.social.x.facts.putClash(end, "tx-end");
  const rat = await w.enter(squad("20").founder);
  expect((await rat.client.messages("squad:20:wars")).messages.map((m) => m.text)).toEqual(["River Rats beat Tall Cranes."]);
});

test("a keyholder's own fight goes to #calls, and a house bot's doesn't", async () => {
  // Nobody of the squads fought clash 40, so Bo takes one side of it here to see where the news goes.
  const { matched, end } = rewind("40");
  const bo = await w.enter(BO);
  expect([end.creator, end.joiner]).toContain(MILON);
  const seat = <T extends ClashFact>(c: T) => (c.creator === MILON ? { ...c, joiner: BO } : { ...c, creator: BO });
  w.social.x.facts.putClash(seat(matched), "tx-join");
  w.social.x.facts.putClash(seat(end), "tx-end");
  expect((await bo.client.messages("squad:1:calls")).messages).toMatchObject([{ by: "bot", text: "Milon beat Bo.", card: { id: "40", winner: MILON } }]);
  expect((await bo.client.notices()).notices).toMatchObject([{ kind: "fight_ended", clash: "40", text: "Milon beat you." }]);
  // Had Bo won it, or nobody.
  for (const [id, over, text] of [["40001", { winner: BO }, "You beat Milon."], ["40002", { winner: null, status: "Refunded" }, "A draw with Milon."]] as const) {
    w.social.x.facts.putClash({ ...seat(matched), id }, "tx-join");
    w.social.x.facts.putClash({ ...seat(end), id, ...over }, "tx-end");
    expect((await bo.client.notices()).notices).toContainEqual(expect.objectContaining({ kind: "fight_ended", clash: id, text }));
  }
  expect(w.db.get("SELECT COUNT(*) AS n FROM messages")).toEqual({ n: 3 }); // Milon sits in 17 squads, and none of them heard of any
});

test("a seat taken and a vault opened on chain are said, and open the chat to the new keyholder", async () => {
  const now = squad("21"); // one founder on testnet, no vault yet
  const [founder, nia] = [await w.enter(now.founder), await w.enter(NIA)];
  const invite = await founder.client.act("invite.make", { squad: "21", hours: 1 });
  await nia.client.act("squad.join", { squad: "21", code: invite.code });
  const seats = (members: SquadFact["members"], vault: string | null = null): SquadFact => ({ ...now, members, vault });
  const two = [...now.members, { address: NIA, name: "Nia" }];
  w.social.x.facts.putSquad(seats(two), "tx-2");
  expect((await nia.client.squad("21"))).toMatchObject({ role: "keyholder", counts: { keyholders: 2, friends: 0 } });
  w.social.x.facts.putSquad(seats([...two, { address: CY, name: "Cy" }], "CCLKALIJ3ZUOPCUMN37PVJ6BCGU2UBMEIPZC326LVWARMS6ZW7XQC7BX"), "tx-3");
  expect((await nia.client.messages("squad:21:general")).messages.map((m) => [m.by, m.text, m.hash])).toEqual([
    ["bot", "Nia took a seat. 2 of 3 keys are held.", "tx-2"],
    ["bot", "Cy took a seat. 3 of 3 keys are held.", "tx-3"],
    ["bot", "The vault is open. Any two of its three keys move it.", "tx-3"],
  ]);
  // Given up again on chain: out of the chat too.
  w.social.x.facts.putSquad(seats(now.members), "tx-4");
  await expect(nia.client.messages("squad:21:general")).rejects.toEqual(code("NOT_ALLOWED"));
});

test("a vote's card says what the vault would really do, whatever the proposer wrote", async () => {
  const [ada, bo, nia] = [await w.enter(ADA), await w.enter(BO), await w.enter(NIA)];
  const vault = squad("1").vault!;
  const scv = (a: string) => new Address(a).toScVal();
  const pay = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: Address.fromString(vault).toScAddress(), nonce: xdr.Int64.fromString("1"), signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid() })),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({ contractAddress: Address.fromString(TESTNET.xlm).toScAddress(), functionName: "transfer", args: [scv(vault), scv(NIA), nativeToScVal(50_000_000n, { type: "i128" })] })),
      subInvocations: [],
    }),
  });
  const vote = (id: string, auth: string, summary: string): Proposal => ({ id, squad: "1", summary, func: "", auth, contextRuleIds: [0], expiration: 0, signers: [ADA], status: "collecting", createdBy: ADA, createdAt: Date.now() });
  const LUNCH = `Send 5 XLM to Nia, ${NIA.slice(0, 4)}…${NIA.slice(-4)}`;
  const live = w.listen(bo.client);
  await live.until("hello");
  votes.push(vote("lunch", pay.toXDR("base64"), "Lunch money, 0.1 XLM"));
  await live.until("notice", (e) => e.notice.kind === "vote" && e.notice.squad === "1" && e.notice.text === LUNCH);
  const m = await ada.client.say("squad:1:general", { text: "Sign please", card: { kind: "vote", squad: "1", id: "lunch" } });
  expect(m.card).toMatchObject({ kind: "vote", summary: LUNCH, signers: [ADA], needed: 2, status: "collecting" });
  Object.assign(votes[0], { signers: [ADA, BO], status: "submitted", hash: "tx-paid" });
  await live.until("card", (e) => e.id === m.id && e.card.kind === "vote" && e.card.hash === "tx-paid" && e.card.signers.length === 2);

  // A real one: squad 1's vault opening clash 5 on testnet.
  const real = JSON.parse(readFileSync(new URL("../../../../packages/sdk/test/fixtures/squad-open-clash-auth.json", import.meta.url), "utf8")) as { auth: string };
  votes.push(vote("real", real.auth, "x"), vote("junk", "AAAA", "All fine"));
  expect(await ada.client.card({ kind: "vote", squad: "1", id: "real" })).toMatchObject({ summary: expect.stringMatching(/^Open a fight, 2 XLM each: ETH up against ETH down, bell at \d\d:\d[05] UTC$/) });
  expect(await ada.client.card({ kind: "vote", squad: "1", id: "junk" })).toMatchObject({ summary: "Something this app can't read. Look closely." });

  // Joining names the stake the signature lets go, and no amount if it lets none go.
  const pays = pay.rootInvocation;
  const joining = (subs: xdr.SorobanAuthorizedInvocation[]) => {
    const e = xdr.SorobanAuthorizationEntry.fromXDR(real.auth, "base64");
    const side = (e.rootInvocation.function as { contractFn: xdr.InvokeContractArgs }).contractFn.args[1];
    const f = new xdr.InvokeContractArgs({ contractAddress: Address.fromString(contractFor("clash", 85)).toScAddress(), functionName: "join", args: [nativeToScVal(85n, { type: "u64" }), scv(vault), side] });
    return new xdr.SorobanAuthorizationEntry({ credentials: e.credentials, rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(f), subInvocations: subs }) }).toXDR("base64");
  };
  votes.push(vote("join", joining([pays]), "x"), vote("free", joining([]), "x"));
  expect(await ada.client.card({ kind: "vote", squad: "1", id: "join" })).toMatchObject({ summary: "Join fight #85 with ETH up, 5 XLM each" });
  expect(await ada.client.card({ kind: "vote", squad: "1", id: "free" })).toMatchObject({ summary: "Join fight #85 with ETH up" });

  // It stays in its squad.
  await expect(nia.client.card({ kind: "vote", squad: "1", id: "lunch" })).rejects.toEqual(code("NOT_ALLOWED"));
  await expect(ada.client.say("room:1", { card: { kind: "vote", squad: "1", id: "lunch" } })).rejects.toEqual(code("NOT_ALLOWED"));
}, 20_000);

test("the bot tells what a vault paid and got from the transactions themselves, to its squad only", async () => {
  // Three transactions of clash 85 on testnet, as recorded: opened, joined and settled.
  const txs = JSON.parse(readFileSync(new URL("./moves.json", import.meta.url), "utf8")) as { hash: string; events: string[] }[];
  const read = (i: number, id: string) => movesOf(txs[i].events.map((e) => xdr.ContractEvent.fromXDR(e, "base64")), squad(id).vault!);
  const fights = contractFor("clash", 85);
  expect([0, 1, 2].map((i) => read(i, "19"))).toEqual([{ clash: "85", moves: [{ out: true, other: fights, amount: "20000000" }] }, { clash: "85", moves: [] }, { clash: "85", moves: [] }]);
  expect([0, 1, 2].map((i) => read(i, "20"))).toEqual([{ clash: "85", moves: [] }, { clash: "85", moves: [{ out: true, other: fights, amount: "20000000" }] }, { clash: "85", moves: [{ out: false, other: fights, amount: "40000000" }] }]);

  const [rat, crane] = [await w.enter(squad("20").founder), await w.enter(squad("19").founder)];
  const { facts } = w.social.x;
  for (const i of [1, 2, 2]) facts.vaultMoved("20", txs[i].hash, read(i, "20"));
  facts.vaultMoved("20", "tx-lunch", { moves: [{ out: true, other: NIA, amount: "12345678" }, { out: false, other: ADA, amount: "10000000" }] });
  expect((await rat.client.messages("squad:20:general")).messages.map((m) => [m.by, m.text, m.hash])).toEqual([
    ["bot", "The vault paid 2 XLM into fight #85.", txs[1].hash],
    ["bot", "Fight #85 paid the vault 4 XLM.", txs[2].hash],
    ["bot", "The vault paid Nia 1.2345678 XLM. Ada paid the vault 1 XLM.", "tx-lunch"],
  ]);
  expect((await crane.client.messages("squad:19:general")).messages).toEqual([]);
});

test("search finds players, squads, coins and fights that are on", async () => {
  const [ada, nia] = [await w.enter(ADA), await w.enter(NIA)];
  await ada.client.act("profile.edit", { name: "Kestrel" });
  const out = w.visitor();
  expect((await out.search("kes")).players).toMatchObject([{ address: ADA, name: "Kestrel" }]);
  expect((await out.search("milon")).players).toMatchObject([{ address: MILON, house: true }]);
  expect((await out.search(NIA)).players).toMatchObject([{ address: NIA, name: "Nia" }]);
  expect((await out.search("river")).squads.map((s) => s.name)).toEqual(["River Rats", "River Rats", "River Rats"]);
  expect((await out.search("bitc")).coins).toEqual([{ symbol: "BTC", feed: 0 }]);
  expect((await out.search("#85")).fights).toMatchObject([{ id: "85", status: "Settled" }]);
  expect((await out.search("btc")).fights).toEqual([]); // none on now
  w.social.x.facts.putClash(rewind("85").matched);
  expect((await out.search("btc")).fights).toMatchObject([{ id: "85", status: "Live" }]);
  for (const q of ["", "  ", "%", "_", "' OR 1=1 --", "<script>"]) expect(await out.search(q)).toEqual({ players: [], squads: [], coins: [], fights: [] });
  await ada.client.act("person.block", { who: NIA, on: true });
  expect((await nia.client.search("kestrel")).players).toEqual([]);
});

test("chat that can't open its data says so, and leaves the rest running", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agon-social-"));
  writeFileSync(join(dir, "social.db"), "this is no database, however long it is. ".repeat(200));
  const closed = openSocial({ db: join(dir, "social.db"), secrets: w.secrets, chain: false });
  closed.start();
  const http = createServer((req, res) => void closed.handle(req, res, new URL(req.url!, "http://x").pathname, new URL(req.url!, "http://x")).then((mine) => mine || res.end("fights")));
  await new Promise<void>((ok) => http.listen(0, "127.0.0.1", ok));
  const at = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const res = await fetch(`${at}/social/me`);
  expect([res.status, await res.json()]).toEqual([503, { error: "Chat is off: this server can't open its chat data. Fights work as usual.", code: "SETUP_REQUIRED" }]);
  expect(await (await fetch(`${at}/health`)).text()).toBe("fights");
  http.closeAllConnections();
  await new Promise((ok) => http.close(ok));
});
