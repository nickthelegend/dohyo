/** `pnpm start` must not take a port that another app has on any address of this computer. */
import { createServer, type AddressInfo } from "node:net";
import { expect, test } from "vitest";
import { portFree } from "../../../scripts/port.ts";

const hold = (host: string | undefined) =>
  new Promise<{ port: number; close: () => Promise<void> } | null>((ok) => {
    const s = createServer();
    s.once("error", (e: NodeJS.ErrnoException) => ok(e.code === "EADDRNOTAVAIL" ? null : Promise.reject(e))); // no IPv6 here
    s.listen(0, host, () => ok({ port: (s.address() as AddressInfo).port, close: () => new Promise((r) => s.close(() => r())) }));
  });

test.each(["127.0.0.1", "::1", "0.0.0.0", "::", undefined])("an app on %s is noticed, and a port that is given back is free", async (host) => {
  const other = await hold(host);
  if (!other) return;
  expect(await portFree(other.port)).toBe(false);
  await other.close();
  expect(await portFree(other.port)).toBe(true);
});
