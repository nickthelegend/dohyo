import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buzz, canBuzz, feel, setFeel } from "../src/lib/feel";

const vibrate = vi.fn();
let tapped = false;
beforeEach(() => {
  tapped = false;
  const kept = new Map<string, string>([["dohyo:sound", "off"]]);
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  vi.stubGlobal("navigator", { vibrate, userActivation: { get hasBeenActive() { return tapped; } } });
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("document", { visibilityState: "visible" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vibrate.mockClear();
});

it("a phone that nobody has touched yet doesn't vibrate when the bell rings, and one that was touched does", () => {
  feel("bell");
  buzz(14);
  expect(vibrate).not.toHaveBeenCalled();
  expect(canBuzz()).toBe(true); // the switch in Settings is there all the same
  tapped = true;
  feel("bell");
  expect(vibrate).toHaveBeenCalledExactlyOnceWith([30, 40, 60]);
});

it("the switch in Settings keeps it still, tap or not", () => {
  tapped = true;
  setFeel("buzz", false);
  buzz(14);
  expect(vibrate).not.toHaveBeenCalled();
});

it("a browser that doesn't say whether it was touched vibrates as before", () => {
  vi.stubGlobal("navigator", { vibrate });
  buzz(14);
  expect(vibrate).toHaveBeenCalledExactlyOnceWith(14);
});
