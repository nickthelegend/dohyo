import { describe, expect, it } from "vitest";
import { leadIn, stanceOf } from "../src/bout/facts";

const at = (x: Partial<Parameters<typeof stanceOf>[0]>) => stanceOf({ ph: "live", left: 100, decided: false, known: true, feed: true, ...x });
describe("what the two in the ring do", () => {
  it("wait, get ready in the last five seconds, fight, hold, and one flies", () => {
    expect(at({ ph: "open", left: 400 })).toBe("rest");
    expect(at({ ph: "waiting", left: 6 })).toBe("rest");
    expect(at({ ph: "waiting", left: 5 })).toBe("ready");
    expect(at({ ph: "live" })).toBe("live");
    expect(at({ ph: "settling", left: 0 })).toBe("hold");
    expect(at({ ph: "settling", left: 0, decided: true })).toBe("over");
    expect(at({ ph: "won", left: 0, decided: true })).toBe("over");
  });
  it("nobody is thrown without a winner", () => {
    for (const ph of ["draw", "void", "cancelled", "expired"] as const) expect(at({ ph, left: 0 })).toBe("even");
  });
  it("stand still when there is no price to push by", () => {
    expect(at({ feed: false })).toBe("rest");
    expect(at({ known: false })).toBe("rest");
    expect(at({ ph: "settling", left: 0, feed: false })).toBe("rest");
  });
  it("level while a score is missing, and the measured gap is three quarters of the way", () => {
    expect(leadIn(null, 1, 0.1)).toBe(0);
    expect(leadIn(0.3, 0.1, 0.2)).toBeCloseTo(0.7616, 4);
    expect(leadIn(0.1, 0.3, 0.2)).toBeCloseTo(-0.7616, 4);
    expect(leadIn(0.12, 0, null)).toBeCloseTo(0.7616, 4);
  });
});
