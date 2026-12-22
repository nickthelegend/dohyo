import { describe, expect, it } from "vitest";
import { between, priceAt, type Tick } from "../src/games/ticks";
import { pCell, phi, pStay, pTouch, worth, zoneFor } from "../src/games/odds";
import { brokeAt, callOf, candleOf, dealMines, drawnAt, fireAt, judgeCell, minePoints, pathPoints, placeOf, potAfter, racePoints, rowBand, rowOf, shapeOf, shareInside, type Cell } from "../src/games/rules";

/** Prices at whole seconds from 0. */
const at = (...ps: number[]): Tick[] => ps.map((p, t) => ({ t, p }));
/** A repeatable stand-in for chance. */
const dice = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
/** Real walks of a coin that moves `sigma` a second, to check the odds against. */
const walks = (n: number, secs: number, sigma: number, f: (path: number[]) => boolean) => {
  const r = dice(7);
  const normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const path = [0];
    for (let t = 0; t < secs * 10; t++) path.push(path[t] + (sigma / Math.sqrt(10)) * normal());
    if (f(path)) hits++;
  }
  return hits / n;
};

describe("the price at a moment", () => {
  it("is the last trade before it", () => {
    expect(priceAt(at(10, 11, 12), 1.9)).toBe(11);
    expect(priceAt(at(10, 11, 12), 2)).toBe(12);
    expect(priceAt([], 2)).toBeUndefined();
  });
  it("brings the price it came in with into every window", () => {
    expect(between(at(10, 11, 12, 13), 1.5, 2.5)).toEqual([{ t: 1.5, p: 11 }, { t: 2, p: 12 }]);
  });
});

describe("quick calls", () => {
  it("compare the end with the start, and a price that didn't move is neither", () => {
    expect(callOf(at(10, 9, 11), 0, 2)).toBe("up");
    expect(callOf(at(10, 12, 9), 0, 2)).toBe("down");
    expect(callOf(at(10, 12, 10), 0, 2)).toBe("same");
  });
  it("double the pot", () => expect([0, 1, 2, 3, 4].map(potAfter)).toEqual([0, 10, 20, 40, 80]));
  it("pay a path by how many legs were right", () => expect([0, 1, 2, 3, 4].map(pathPoints)).toEqual([0, 10, 25, 50, 100]));
});

describe("Tap Grid", () => {
  const cell = (row: number): Cell => ({ col: 1, row, worth: 20, state: "open" });
  it("finds the row a price is in", () => {
    for (const row of [-3, 0, 2]) {
      const [lo, hi] = rowBand(100, 0.01, row);
      expect(rowOf(100, 0.01, (lo + hi) / 2)).toBe(row);
    }
  });
  it("counts a cell from its first second to its last", () => {
    const pts = at(100, 100, 100, 100, 100, 101, 100, 100, 100);
    expect(judgeCell(pts, cell(1), 100, 0.01, 3.9)).toBe("open");
    expect(judgeCell(pts, cell(1), 100, 0.01, 4.5)).toBe("open");
    expect(judgeCell(pts, cell(1), 100, 0.01, 5)).toBe("hit");
    expect(judgeCell(pts, cell(-1), 100, 0.01, 7.9)).toBe("open");
    expect(judgeCell(pts, cell(-1), 100, 0.01, 8)).toBe("miss");
  });
  it("counts a cell the price jumped across, and the one it came in with", () => {
    const pts = at(100, 100, 100, 100, 100, 103, 103, 103, 103);
    expect(judgeCell(pts, cell(2), 100, 0.01, 6)).toBe("hit");
    expect(judgeCell(pts, cell(0), 100, 0.01, 4.1)).toBe("hit");
  });
});

describe("Draw the Line", () => {
  const line = [{ t: 2, p: 100 }, { t: 6, p: 104 }];
  it("runs level before its first point and after its last", () => {
    expect([0, 2, 4, 6, 20].map((t) => drawnAt(line, t))).toEqual([100, 100, 102, 104, 104]);
  });
  it("scores the time the price spent beside the line", () => {
    const flat = [{ t: 0, p: 100 }];
    expect(shareInside(at(100, 100, 100, 100, 100), flat, 0, 4, 4, 0.001)).toBe(1);
    expect(shareInside(at(100, 100, 110, 110, 110), flat, 0, 4, 4, 0.001)).toBeCloseTo(0.45, 2);
    expect(shareInside(at(110), flat, 0, 4, 4, 0.001)).toBe(0);
  });
});

describe("Candle Call", () => {
  it("makes the candle the trades make", () => {
    expect(candleOf(at(9, 10, 14, 8, 11, 20), 1, 4)).toEqual({ t: 1, o: 10, h: 14, l: 8, c: 11 });
  });
  it("calls it a body from half of its height on, and nothing when nothing moved", () => {
    expect(shapeOf({ t: 0, o: 10, h: 14, l: 10, c: 12 })).toBe("body");
    expect(shapeOf({ t: 0, o: 10, h: 14, l: 10, c: 11.9 })).toBe("wick");
    expect(shapeOf({ t: 0, o: 10, h: 10, l: 10, c: 10 })).toBeNull();
  });
});

describe("Safe Zone and Rocket", () => {
  it("know the moment the price left", () => {
    expect(brokeAt(at(100, 100.5, 102, 100), 0, 3, 100, 0.01)).toBe(2);
    expect(brokeAt(at(100, 100.5, 101, 100), 0, 3, 100, 0.011)).toBeNull();
  });
  it("start above the fire, and the fire never waits", () => {
    expect(fireAt(0)).toBeLessThan(0);
    expect(fireAt(30)).toBeGreaterThan(fireAt(29));
  });
});

describe("Mines", () => {
  const day = new Map([5, 3, -2, 0.5, -8, 1, -4, 2].map((c, i) => [`C${i}`, c]));
  const pool = [...day.keys()];
  it("makes the day's worst the mines, whatever the order on the board", () => {
    for (let s = 1; s < 30; s++) {
      const b = dealMines(day, pool, 8, 2, dice(s))!;
      expect(b.filter((t) => t.mine).map((t) => t.symbol).sort()).toEqual(["C4", "C6"]);
    }
  });
  it("never deals a board where a mine and a safe coin did the same", () => {
    expect(dealMines(new Map([["A", 1], ["B", 1], ["C", 2]]), ["A", "B", "C"], 3, 1)).toBeNull();
    expect(dealMines(day, pool, 9, 2)).toBeNull();
  });
  it("pays by the odds of getting that far", () => {
    expect(minePoints(0, 16, 4)).toBe(0);
    expect(minePoints(1, 16, 4)).toBe(Math.round((10 * 16) / 12));
    expect(minePoints(2, 16, 4)).toBe(Math.round((10 * 16 * 15) / (12 * 11)));
  });
});

describe("Coin Race", () => {
  it("lets coins level with each other share the better place", () => {
    expect([0, 1, 2, 3].map((i) => placeOf([2, 1, 2, -1], i))).toEqual([1, 3, 1, 4]);
    expect([1, 2, 3, 4].map(racePoints)).toEqual([100, 40, 0, 0]);
  });
});

describe("the odds", () => {
  it("know the normal distribution", () => {
    expect(phi(0)).toBeCloseTo(0.5, 6);
    expect(phi(1.96)).toBeCloseTo(0.975, 4);
    expect(phi(-1)).toBeCloseTo(0.158655, 5);
  });
  it("agree with ten thousand walks, within what ten steps a second miss", () => {
    const [sigma, secs] = [1e-4, 20];
    const d = 4e-4;
    expect(Math.abs(pTouch(d, sigma, secs) - walks(10_000, secs, sigma, (p) => Math.max(...p) >= d))).toBeLessThan(0.05);
    expect(Math.abs(pStay(d, sigma, secs) - walks(10_000, secs, sigma, (p) => p.every((x) => Math.abs(x) < d)))).toBeLessThan(0.05);
  });
  it("find the zone that holds as often as asked", () => {
    for (const c of [0.1, 0.5, 0.9]) expect(pStay(zoneFor(c, 1e-4, 20), 1e-4, 20)).toBeCloseTo(c, 3);
  });
  it("price a cell of the grid close to how often it is really hit", () => {
    const sigma = 1e-4;
    for (const [a, b, t0] of [[2e-4, 6e-4, 8], [-2e-4, 2e-4, 12], [6e-4, 10e-4, 16]]) {
      const real = walks(10_000, t0 + 4, sigma, (p) => {
        const w = p.slice(t0 * 10);
        return Math.min(...w) <= b && Math.max(...w) >= a;
      });
      expect(Math.abs(pCell(a, b, sigma, t0, t0 + 4) - real)).toBeLessThan(0.07);
    }
  });
  it("are worth more the less likely they are", () => {
    expect(worth(1)).toBe(10);
    expect(worth(0.1)).toBe(100);
    expect(worth(0.001, 99)).toBe(99);
  });
});
