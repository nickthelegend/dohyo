import { describe, expect, it } from "vitest";
import { BUSY, patient } from "../../src/chain.js";

describe("patient", () => {
  it("tries again when the RPC says its queue is full", async () => {
    let calls = 0;
    const v = await patient(async () => {
      calls++;
      if (calls < 3) throw { code: -32004, message: "preflight queue full; retry later" };
      return "ok";
    });
    expect([v, calls]).toEqual(["ok", 3]);
  });

  it("says in plain words when it stays full", async () => {
    let calls = 0;
    const full = () => (calls++, Promise.reject({ code: -32004, message: "preflight queue full; retry later" }));
    await expect(patient(full, 2)).rejects.toMatchObject({ message: BUSY, name_: "Busy" });
    expect(calls).toBe(2);
  });

  it("does not repeat a real refusal", async () => {
    let calls = 0;
    await expect(
      patient(async () => {
        calls++;
        throw new Error("Error(Contract, #5)");
      }),
    ).rejects.toThrow("#5");
    expect(calls).toBe(1);
  });
});
