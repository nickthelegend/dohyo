import { Keypair } from "@stellar/stellar-sdk";
import { namedBy, webAuthEntry, type Tx } from "@dohyo/sdk";
import { afterEach, expect, test, vi } from "vitest";

const people = vi.fn();
const whyNot = vi.fn();
vi.mock("../src/lib/social-client", () => ({ social: { people, whyNot } }));
const kept = new Map<string, string>([["agon:name:CBEFORE", "Aki"], ["agon:activity:CBEFORE", "[]"]]);
vi.stubGlobal("localStorage", {
  getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k),
  key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size; },
});
const { arrived, carriedBy, carry, nameFor, namesNow, noteName, pick, want } = await import("../src/lib/names");

afterEach(() => vi.useRealTimers());

const HARU = "CB63TYEG2UBC6OBSZXEK6GQGWCHTV53DIXQZYB72GLQAMD7LUYSER6U6";
const RIN = "CAMMWIPIPOOUI7ERPJTXXXGSL3LUFQ7PRWAI25GV32HLNDEL7VQMRLE7";
/** A simulated call that this account and a stranger have to sign. */
const call = (who: string) => {
  const auth = [webAuthEntry(Keypair.random().publicKey(), { a: "1" }, 7n), webAuthEntry(who, { a: "1" }, 8n)];
  return { auth, tx: { simulationData: { result: { auth } } } as unknown as Tx<unknown> };
};

test("you see the name you picked at once, on every list, and only what a signature carries leaves this browser", async () => {
  expect(namesNow()).toEqual({ CBEFORE: "Aki" });
  pick(HARU, "Haru");
  expect(namesNow()).toEqual({ CBEFORE: "Aki", [HARU]: "Haru" });
  const { auth, tx } = call(HARU);
  const before = auth.map((e) => e.toXDR("base64"));
  expect(carriedBy(before)).toBeUndefined();
  carry(tx, HARU);
  const signed = auth.map((e) => e.toXDR("base64"));
  expect(signed[0]).toBe(before[0]); // the stranger's isn't ours to touch
  const named = carriedBy(signed)!;
  expect(named).toEqual({ name: "Haru", salt: expect.stringMatching(/^[0-9a-f]{32}$/) });
  expect(namedBy(auth, named)).toBe(HARU);
  // Somebody without a picked name signs what the network simulated.
  const plain = call(RIN);
  carry(plain.tx, RIN);
  expect(carriedBy(plain.auth.map((e) => e.toXDR("base64")))).toBeUndefined();
});

test("once the server has it, it isn't only yours any more", async () => {
  people.mockResolvedValueOnce([{ address: HARU, name: "Haru", picture: "" }]);
  expect(await arrived(HARU)).toBeNull();
  expect(kept.has(`agon:name:${HARU}`)).toBe(false);
  expect(namesNow()[HARU]).toBe("Haru");
});

test("a name that somebody else got first is taken off your own screens too, and you hear why", async () => {
  pick(RIN, "Haru");
  people.mockResolvedValueOnce([{ address: RIN, name: "", picture: "" }]);
  whyNot.mockResolvedValueOnce({ why: "That name is taken.", free: "Haru 2" });
  expect(await arrived(RIN)).toBe("That name is taken. Until you pick another one under You, others see your address.");
  expect(namesNow()[RIN]).toBeUndefined();
  // Without an answer it stays, and goes along with the next signature.
  pick(RIN, "Haru 2");
  people.mockRejectedValueOnce(new Error("offline"));
  expect(await arrived(RIN)).toBeNull();
  expect(kept.get(`agon:name:${RIN}`)).toBe("Haru 2");
  noteName(RIN, "Haru 2");
  people.mockReset();
});

test("a name the server didn't answer for is asked again after ten seconds, a missing one after ten, twenty and more", async () => {
  vi.useFakeTimers();
  const [lost, nobody] = ["CLOST", "CNOBODY"];
  people.mockRejectedValueOnce(new Error("offline"));
  want(lost);
  await vi.advanceTimersByTimeAsync(50);
  expect(people).toHaveBeenCalledTimes(1);
  want(lost);
  await vi.advanceTimersByTimeAsync(9_000);
  expect(people).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1_100);
  people.mockResolvedValue([{ address: lost, name: "Mio", picture: "" }, { address: nobody, name: "", picture: "" }]);
  want(lost);
  want(nobody);
  await vi.advanceTimersByTimeAsync(50);
  expect(people).toHaveBeenLastCalledWith([lost, nobody]);
  expect(await nameFor(lost)).toBe("Mio");
  // A new player's name comes a moment after their first fight does. After that it is asked for less and less often.
  let calls = 2;
  for (const s of [10, 20, 40, 80, 160, 300, 300]) {
    await vi.advanceTimersByTimeAsync((s - 2) * 1_000);
    want(nobody);
    await vi.advanceTimersByTimeAsync(50);
    expect([s, people.mock.calls.length]).toEqual([s, calls]);
    await vi.advanceTimersByTimeAsync(2_000);
    want(nobody);
    await vi.advanceTimersByTimeAsync(50);
    expect([s, people.mock.calls.length]).toEqual([s, ++calls]);
  }
});
