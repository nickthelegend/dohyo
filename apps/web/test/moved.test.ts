import { readFileSync } from "node:fs";
import { createRoutesFromElements, matchRoutes, Route } from "react-router-dom";
import { createElement } from "react";
import { expect, it } from "vitest";
import { MOVED } from "../src/lib/moved";

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const pages = [...app.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]);
const pageAt = (address: string) => matchRoutes(createRoutesFromElements(pages.map((path) => createElement(Route, { key: path, path }))), address)?.at(-1)?.route.path;

it("sends /app to Home and /squads to the squads page", () => {
  expect(MOVED).toEqual({ "/app": "/home", "/squads": "/play/squads" });
});

it("only moves addresses that aren't pages, and only to pages", () => {
  expect(pages.length).toBeGreaterThan(20);
  for (const [from, to] of Object.entries(MOVED)) {
    expect(pageAt(from), from).toBe("*");
    expect(pageAt(to), to).toBe(to);
  }
});
