import { afterEach, describe, expect, it } from "vitest";
import { oldNames } from "../../src/old-names";

const before = { ...process.env };
afterEach(() => {
  for (const k of Object.keys(process.env)) if (!(k in before)) delete process.env[k];
});

describe("settings by their name from before Dec 23", () => {
  it("still count: a server that was told AGON_KEEPER=off has no keeper", () => {
    delete process.env.DOHYO_KEEPER;
    Object.assign(process.env, { AGON_KEEPER: "off", VITE_AGON_SERVER: "https://example.org" });
    oldNames();
    expect(process.env.DOHYO_KEEPER).toBe("off");
    expect(process.env.VITE_DOHYO_SERVER).toBe("https://example.org");
  });
  it("give way to the new name", () => {
    Object.assign(process.env, { AGON_KEEPER: "on", DOHYO_KEEPER: "off" });
    oldNames();
    expect(process.env.DOHYO_KEEPER).toBe("off");
  });
});
