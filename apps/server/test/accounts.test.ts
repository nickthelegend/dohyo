/** Our scripts and live tests act on the real contracts. So none of them makes an account whose key is lost, or that the page would take for a visitor. */
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { keepAccount } from "../../../scripts/accounts.ts";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const WHO = "GDKZEMUQTMRIQVC4DNIYBKSWAN2IYI7UNRCBCYIIEY27NFBAMMTQQLJN";
const place = () => {
  const dir = mkdtempSync(join(tmpdir(), "dohyo-keys-")), list = join(dir, "list.json"), keys = join(dir, "keys");
  writeFileSync(list, "{}");
  vi.stubEnv("DOHYO_SCRIPT_KEYS", keys);
  return { dir, list, keys, listed: () => JSON.parse(readFileSync(list, "utf8")) as Record<string, string> };
};
afterEach(() => void vi.unstubAllEnvs());

describe("an account of ours", () => {
  it("has its key in a file only we can read, and is on the list", () => {
    const { list, keys, listed } = place();
    expect(keepAccount(WHO, { secret: "one" }, "a test", list)).toBe(WHO);
    const file = join(keys, `${WHO}.json`);
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ address: WHO, by: "a test", secret: "one" });
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(listed()).toEqual({ [WHO]: "a test" });
  });
  it("keeps its first file and its first line when it comes by again", () => {
    const { list, keys, listed } = place();
    keepAccount(WHO, { secret: "one" }, "a test", list);
    keepAccount(WHO, { secret: "two" }, "another", list);
    expect(JSON.parse(readFileSync(join(keys, `${WHO}.json`), "utf8")).secret).toBe("one");
    expect(listed()).toEqual({ [WHO]: "a test" });
  });
  it("isn't made when its key can't be kept: not inside the repository, and not where nobody can write", () => {
    const { dir, list, listed } = place();
    for (const inside of [root, join(root, ".agon"), join(root, "..keys")]) {
      vi.stubEnv("DOHYO_SCRIPT_KEYS", inside);
      expect(() => keepAccount(WHO, {}, "a test", list), inside).toThrow("outside this repository");
      expect(existsSync(join(inside, `${WHO}.json`))).toBe(false);
    }
    writeFileSync(join(dir, "a-file"), "");
    vi.stubEnv("DOHYO_SCRIPT_KEYS", join(dir, "a-file", "keys"));
    expect(() => keepAccount(WHO, {}, "a test", list)).toThrow();
    expect(listed()).toEqual({});
  });
  it("isn't made when the list can't be written", () => {
    const { dir } = place();
    expect(() => keepAccount(WHO, {}, "a test", join(dir, "no-such-list.json"))).toThrow();
  });
});

it("no script and no live test makes an account past scripts/accounts.ts", () => {
  const folders = ["scripts", "e2e", "apps/server/test/testnet", "packages/sdk/test/testnet"];
  const files = folders.flatMap((f) => readdirSync(join(root, f)).filter((n) => /\.m?ts$/.test(n)).map((n) => `${f}/${n}`));
  expect(files.length).toBeGreaterThan(50);
  // A key that only gives an address nobody owns makes no account: such a line says so, or turns it into a contract's address.
  const nobody = /never an account|StrKey\.encodeContract\(Keypair\.random\(\)\.rawPublicKey\(\)\)/;
  const past = files.filter((f) => f !== "scripts/accounts.ts").flatMap((f) =>
    readFileSync(join(root, f), "utf8").split("\n").flatMap((line, i) =>
      (/Keypair\.random\(/.test(line) && !nobody.test(line)) || /friendbot\}\?addr=/.test(line) || (/addVirtualAuthenticator/.test(line) && f !== "e2e/authenticator.ts") ? [`${f}:${i + 1} ${line.trim()}`] : []),
  );
  expect(past).toEqual([]);
});
