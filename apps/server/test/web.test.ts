import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { pick } from "../src/web.ts";

const base = mkdtempSync(join(tmpdir(), "agon-web-"));
const dist = join(base, "dist");
mkdirSync(join(dist, "assets"), { recursive: true });
writeFileSync(join(dist, "index.html"), "<!doctype html>");
writeFileSync(join(dist, "assets", "app.js"), "1");
writeFileSync(join(base, "keys.json"), "{}");
const HTML = "text/html,application/xhtml+xml";

test("files, pages and API calls go to the right place", () => {
  expect(pick(dist, "/assets/app.js", "*/*")).toBe(join(dist, "assets", "app.js"));
  // The app's own addresses load the app, even where the API has a route of the same name.
  expect(pick(dist, "/squads/4", HTML)).toBe(join(dist, "index.html"));
  expect(pick(dist, "/", HTML)).toBe(join(dist, "index.html"));
  expect(pick(dist, "/", "*/*")).toBe(join(dist, "index.html"));
  expect(pick(dist, "/squads/4", "*/*")).toBeNull();
  expect(pick(dist, "/api/squads/4", HTML)).toBeNull();
});

test("nothing outside the build can be read", () => {
  for (const p of ["/../keys.json", "/..%2fkeys.json", "/assets/../../keys.json", "/%2e%2e/keys.json", "/%00", "/%zz"]) {
    expect(pick(dist, p, "*/*")).toBeNull();
  }
});
