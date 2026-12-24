/** Which accounts are our own scripts' players, so that a shared picture says so, as the app does (lib/demo.ts). */
import { readFileSync } from "node:fs";

const FILE = new URL("../../../deployments/script-accounts.json", import.meta.url);
let list: Record<string, string> | undefined;
export function scripted(address: string): "Demo" | "Test" | undefined {
  try {
    list ??= JSON.parse(readFileSync(FILE, "utf8")) as Record<string, string>;
  } catch (e) {
    list = {};
    console.error("deployments/script-accounts.json can't be read, so pictures don't mark our own players:", (e as Error).message);
  }
  const by = list[address];
  return by === undefined ? undefined : by.startsWith("pnpm demo") ? "Demo" : "Test";
}
