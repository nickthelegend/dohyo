import { readFileSync, statSync } from "node:fs";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

/** Who is signed in, as the menu asks for it. */
const store = vi.hoisted(() => ({ me: undefined as unknown }));
vi.mock("../src/lib/social", () => ({ useStore: () => store }));
vi.mock("../src/lib/wallet", () => ({ useWallet: () => ({ address: null }) }));
vi.mock("../src/lib/wake", () => ({ onReturn: () => () => {} }));
vi.mock("../src/lib/arena", () => ({}));
vi.mock("../src/components/join", () => ({}));
vi.mock("../src/components/frame", () => ({}));
vi.mock("../src/components/ui", () => ({}));
vi.mock("../src/components/motion", () => ({ Dot: () => null, Pill: () => null }));
vi.mock("../src/bout/GoalStar", () => ({ GoalStar: () => null }));
// The little of a browser that these modules ask for as they load.
vi.stubGlobal("document", { documentElement: { style: { setProperty: () => undefined } } });
const { Sidebar, TabBar } = await import("../src/components/shell");

const FIVE = ["Home", "Squads", "Play", "Chats", "You"];
const draw = (menu: ComponentType, at = "/home") => {
  const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [at] }, createElement(menu)));
  return [...html.matchAll(/<a [^>]*data-tour[^>]*>.*?<\/a>/g)].map(([a]) => a);
};
const of = (a: string, name: string) => new RegExp(` ${name}="([^"]*)"`).exec(a)?.[1];
beforeEach(() => void (store.me = undefined));

it("the menu on a desk has five pictures and no words, and says every name to a pointer, the Tab key and a screen reader", () => {
  const tabs = draw(Sidebar);
  expect(tabs.map((a) => of(a, "aria-label"))).toEqual(FIVE);
  expect(tabs.map((a) => of(a, "data-tip"))).toEqual(FIVE);
  for (const a of tabs) expect(a).not.toMatch(/>[^<]+</); // no word between the tags
});

it("desk and phone show the same five pictures, each its own and small enough to be there at once", () => {
  const pictures = draw(Sidebar).map((a) => of(a, "src")!);
  // The phone's Play button is cyan, so the ring on it has a white band instead of a cyan one.
  const phone = draw(TabBar).map((a) => of(a, "src")!);
  expect(phone.map((p) => p.replace("-white", ""))).toEqual(pictures);
  const files = [...new Set([...pictures, ...phone])].map((p) => new URL(`../public${p}`, import.meta.url));
  expect(new Set(files.map((f) => readFileSync(f, "base64"))).size).toBe(6);
  for (const f of files) expect(statSync(f).size).toBeLessThan(60_000);
});

it("marks the one place you are in", () => {
  for (const [at, name] of [["/home", "Home"], ["/squads/3/general", "Squads"], ["/clash/8", "Play"], ["/chats", "Chats"], ["/settings", "You"]] as const)
    expect(draw(Sidebar, at).filter((a) => of(a, "aria-current") === "page").map((a) => of(a, "aria-label"))).toEqual([name]);
});

it("says how much is new behind a picture", () => {
  store.me = { unreadNotices: 2, dms: [{ muted: false, state: "open", unread: 1 }, { muted: true, state: "open", unread: 9 }], squads: [{ mentions: 4 }] };
  for (const menu of [Sidebar, TabBar]) {
    const names = draw(menu).map((a) => of(a, "aria-label"));
    expect(names[1]).toBe("Squads, 4 new");
    expect(names[3]).toBe("Chats, 3 new");
  }
});
