import { describe, expect, it } from "vitest";
import { Crowd } from "../src/crowd.ts";

describe("the crowd at a clash", () => {
  it("counts a browser once and drops it after 15 quiet seconds", () => {
    const c = new Crowd();
    c.see("4", "a", 0);
    c.see("4", "a", 1_000);
    expect(c.see("4", "b", 2_000).watching).toBe(2);
    expect(c.see("5", "b", 2_000).watching).toBe(1);
    expect(c.see("4", "b", 17_000).watching).toBe(1);
  });
  it("counts cheers per corner and caps one browser at 40", () => {
    const c = new Crowd();
    for (let i = 0; i < 60; i++) c.cheer("4", "a", 0, i);
    expect(c.cheer("4", "b", 1, 100).cheers).toEqual([40, 1]);
  });
});
