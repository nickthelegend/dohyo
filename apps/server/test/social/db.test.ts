import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { Db, importOld, nameKey } from "../../src/social/db.ts";

const dir = mkdtempSync(join(tmpdir(), "agon-social-"));
const A = "CB63TYEG2UBC6OBSZXEK6GQGWCHTV53DIXQZYB72GLQAMD7LUYSER6U6";
const B = "CBR2K65I4YU2QW2TAOKPHAXNCEEHVWJTP4XTARSLUE4RUGMN6XXYSKTT";

test("the old names and chat come over once, unsigned and in order, and the old file stays as it was", () => {
  const old = join(dir, "agon.json");
  const chat = [
    { id: 2, room: 1, author: B, name: "<b>Bo</b>", text: "second <script>alert(1)</script>", at: 2_000 },
    { id: 1, room: 1, author: A, name: "Ada", text: "first", at: 1_000 },
    { id: 3, room: 2, author: A, name: "Ada", text: " \u0000 ", at: 3_000 },
  ];
  writeFileSync(old, JSON.stringify({ chat, squads: [{ id: "x" }], proposals: [], names: { [A]: "Ada", [B]: "<b>Bo</b>", C: "🔥" }, nextChat: 4 }));
  const before = readFileSync(old, "utf8");
  const file = join(dir, "one.db");
  let db = new Db(file);
  expect(importOld(db, old)).toEqual({ messages: 2, names: 2 });
  db.close();

  db = new Db(file); // a restart
  expect(importOld(db, old)).toBeNull();
  expect(db.all("SELECT channel, author, at, text, proof FROM messages ORDER BY id")).toEqual([
    { channel: "room:1", author: A, at: 1_000, text: "first", proof: null },
    { channel: "room:1", author: B, at: 2_000, text: "second <script>alert(1)</script>", proof: null },
  ]);
  expect(db.all("SELECT address, name FROM people ORDER BY address")).toEqual([{ address: A, name: "Ada" }, { address: B, name: "bBob" }]);
  expect(readFileSync(old, "utf8")).toBe(before);
  db.close();
});

test("a broken old file stops the start instead of losing the chat, and works once it is mended", () => {
  const old = join(dir, "broken.json");
  writeFileSync(old, '{"chat":[{"room":1');
  const db = new Db(":memory:");
  expect(() => importOld(db, old)).toThrow();
  writeFileSync(old, JSON.stringify({ chat: [{ room: 1, author: A, text: "kept", at: 1 }], names: {} }));
  expect(importOld(db, old)).toEqual({ messages: 1, names: 0 });
});

test("a failed step leaves nothing half done", () => {
  const db = new Db(":memory:");
  expect(() =>
    db.tx(() => {
      db.setMeta("a", "1");
      db.tx(() => db.setMeta("b", "2"));
      throw new Error("no");
    }),
  ).toThrow("no");
  expect([db.meta("a"), db.meta("b")]).toEqual([undefined, undefined]);
  db.tx(() => db.setMeta("a", "3"));
  expect(db.meta("a")).toBe("3");
});

test("names that look the same are the same", () => {
  expect(nameKey("Ａda  Ｌ")).toBe(nameKey("ada l"));
  expect(nameKey("Ada")).not.toBe(nameKey("Eda"));
});
