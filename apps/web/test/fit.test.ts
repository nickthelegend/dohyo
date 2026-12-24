import { describe, expect, it } from "vitest";
import { brief, fit, halves, nameIn, type Room } from "../src/lib/fit";

/** Letters of three widths, as in a real alphabet: an i is narrow and a W nearly as wide as it is high. */
const em = (s: string) => [...s].reduce((w, c) => w + (/[il.! ]/.test(c) ? 0.28 : /[MW]/.test(c) ? 1 : 0.6), 0);
/** The call at the end on a phone, in the ring of a desk, and the small words between the two names. */
const ROOMS: Record<string, Room> = {
  "call at 375": { w: 324, h: 60, most: 60, least: 20, edge: 0.17, askew: 0.122 },
  "call at 1440": { w: 600, h: 90, most: 90, least: 30, edge: 0.17, askew: 0.122 },
  "header at 375": { w: 161, h: 38, most: 21, least: 15 },
};
// 24 characters is the longest name of a person, 32 that of a squad.
const NAMES = ["Io", "GDDB…X3PN", "Thunderstruck", "the_quick_brown_fox_2026", "W".repeat(24), "The Iron Lotus Society of Osaka!", "W".repeat(32), "W W W W W W W W W W W W W W W W"];

describe("an address without the room for all of it", () => {
  it("is written one way on a phone and another on a computer, and a name is always whole", () => {
    expect([nameIn("CAQ3…TT7M", 390), nameIn("CAQ3…TT7M", 700)]).toEqual(["…TT7M", "CAQ3…TT7M"]);
    expect([nameIn("Iwao", 390), nameIn("You", 390), nameIn("", 390)]).toEqual(["Iwao", "You", ""]);
  });
  it("has two halves, and the last one tells players apart whose first letters are the same", () => {
    const [a, b] = ["GCHF…H3HE", "GCHF…Q4MY"].map(halves);
    expect(a).toEqual(["GCHF", "…H3HE"]);
    expect(b).toEqual(["GCHF", "…Q4MY"]);
  });
  it("is the only thing taken apart: a name stays one, however it is written", () => {
    for (const name of ["Iwao", "You", "Open corner", "GCHF", "wait…what", "gchf…h3he", "The Iron … of Osaka!", "GCHF…H3HE wins", ""]) expect(halves(name), name).toBeNull();
  });
});

describe("words that have to fit", () => {
  it.each(Object.entries(ROOMS))("keep any name and what it does inside: %s", (_, room) => {
    for (const name of NAMES)
      for (const does of ["wins!", "leads!"]) {
        const { lines, size, wide } = fit(`${name} ${does}`, em, room);
        const need = Math.max(...lines.map(em)) + (room.edge ?? 0) + lines.length * (room.askew ?? 0);
        expect(size * need, `${name}, across`).toBeLessThanOrEqual(room.w + 1e-6);
        expect(wide).toBeCloseTo(size * need, 6);
        expect(size * lines.length, `${name}, down`).toBeLessThanOrEqual(room.h + 1e-6);
        expect(size).toBeLessThanOrEqual(room.most);
        expect(size, `${name} can be read`).toBeGreaterThanOrEqual(room.least);
        expect(lines.join(" ").endsWith(does)).toBe(true);
      }
  });
  it("leave a name alone for as long as it can be read, and then only lose its middle", () => {
    const call = ROOMS["call at 375"];
    expect(fit("GDDB…X3PN wins!", em, call).lines.join(" ")).toBe("GDDB…X3PN wins!");
    expect(fit("the_quick_brown_fox_2026 wins!", em, call).lines).toEqual(["the_quick_brown_fox_2026", "wins!"]);
    expect(fit(`${"W".repeat(24)} wins!`, em, call).lines[0]).toMatch(/^W{5,}…W{5,}$/);
    // A name of several words loses whole ones.
    expect(fit("The Iron Lotus Society of Osaka! won", em, { w: 143, h: 38, most: 19, least: 14 }).lines.join(" ")).toBe("The Iron Lotus … of Osaka! won");
  });
  it("stay on one line when a second one gains little", () => {
    expect(fit("On the edge!", em, { w: 330, h: 99, most: 64, least: 20 }).lines).toHaveLength(1);
    expect(fit("Fight!", em, ROOMS["call at 375"])).toMatchObject({ lines: ["Fight!"], size: 60 });
  });
});

it("cuts a long name at its end, never in the middle like an address", () => {
  expect(["Iwao", "Twelve chars", "Haruto the great", "Haruto and Ed B."].map(brief)).toEqual(["Iwao", "Twelve chars", "Haruto the…", "Haruto and…"]);
});
