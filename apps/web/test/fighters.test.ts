import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BELTS, DRAWN, PLAYABLE, pairOf } from "../src/fighters";
import { noteHouse } from "../src/lib/demo";

const A = "CDQO000000000000000000000000000000000000000000000000AAAA";
const B = "CDQO000000000000000000000000000000000000000000000000BBBB";
const belts = (pictures?: { a?: string; b?: string }) => {
  const p = pairOf(A, B, pictures);
  return [p.a.belt, p.b!.belt];
};

describe("the two of a bout", () => {
  it("cyan against white when nobody asked for a belt", () => {
    expect(belts()).toEqual(["", "-white"]);
    expect(belts({ a: "f1-sea", b: "f1-sea" })).toEqual(["", "-white"]);
  });
  it("a chosen gold or white belt stays, and the other side changes", () => {
    expect(belts({ a: "f1-gold" })).toEqual(["-gold", "-white"]);
    expect(belts({ a: "f1-marble-stone" })).toEqual(["-white", "-gold"]);
    expect(belts({ b: "f2-gold-sea" })).toEqual(["", "-gold"]);
    expect(belts({ b: "f2-marble" })).toEqual(["", "-white"]);
    expect(belts({ a: "f1-marble", b: "f2-gold" })).toEqual(["-white", "-gold"]);
  });
  it("never the same belt, whatever the two chose", () => {
    const all = [undefined, "", "junk", ...PLAYABLE.flatMap((_, i) => ["", "-gold", "-marble"].flatMap((c) => ["", "-sea", "-stone"].map((g) => `f${i + 1}${c}${g}`)))];
    for (const a of all) for (const b of all) expect(new Set(belts({ a, b })).size, `${a} ${b}`).toBe(2);
    // Both want gold: the first corner keeps it.
    expect(belts({ a: "f1-gold", b: "f1-gold" })).toEqual(["-gold", "-white"]);
  });
  it("fights as the picture somebody chose, or as the one their address gives them", () => {
    expect(pairOf(A, B, { a: "f4", b: "f6-gold" })).toMatchObject({ a: { drawing: "sen" }, b: { drawing: "taku" } });
    const own = pairOf(A, B).a.drawing;
    expect(PLAYABLE.map(([d]) => d)).toContain(own);
    expect(pairOf(A, B).a.drawing).toBe(own);
  });
  it("a house bot is himself, and an empty corner is nobody", () => {
    noteHouse("GTALOS", "Talos");
    noteHouse("GKASHI", "Kashi");
    expect(pairOf(A, "GTALOS").b!.drawing).toBe("iwao");
    expect(pairOf(A, "GKASHI", { b: "f1" }).b!.drawing).toBe("kashi");
    expect(pairOf(A).b).toBeNull();
  });
  it("gives no address of a picture that isn't there", () => {
    const file = (path: string) => new URL(`../public${path}`, import.meta.url);
    for (const [drawing, poses] of Object.entries(DRAWN))
      for (const belt of BELTS) for (const pose of [...poses, "face"]) expect(existsSync(file(`/art/fighters/${drawing}-${pose}${belt}.webp`)), `${drawing} ${pose} ${belt}`).toBe(true);
    const p = pairOf(A, B);
    for (const [k, v] of Object.entries(p.a)) if (k !== "drawing" && k !== "belt") expect(existsSync(file(v)), v).toBe(true);
    expect("win" in p.a).toBe(DRAWN[p.a.drawing].includes("win"));
  });
});
