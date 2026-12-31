import { expect, it, vi } from "vitest";
import { actionLock } from "../src/lib/action";

it("takes one press synchronously, drops competitors and accepts the next after completion", async () => {
  const lock = actionLock(1000, vi.fn());
  const work = vi.fn(async () => 1);
  const a = lock.run(work);
  expect(lock.busy()).toBe(true);
  const b = lock.run(work);
  expect(work).toHaveBeenCalledTimes(1);
  expect(await Promise.all([a, b])).toEqual([1, undefined]);
  expect(await lock.run(work)).toBe(1);
});
it("releases after a throw, refusal and closing the join sheet", async () => {
  const lock = actionLock(1000, vi.fn());
  await expect(lock.run(() => { throw Error("build"); })).rejects.toThrow("build");
  await expect(lock.run(() => Promise.reject(Error("refused")))).rejects.toThrow("refused");
  let close!: () => void;
  const sheet = lock.run(() => new Promise<null>((resolve) => { close = () => resolve(null); }));
  close();
  expect(await sheet).toBeNull();
  expect(await lock.run(async () => true)).toBe(true);
});
it("expires a stuck promise without letting its late completion release another owner", async () => {
  vi.useFakeTimers();
  try {
    const expire = vi.fn();
    const lock = actionLock(20, expire);
    let finish!: () => void;
    const stuck = lock.run(() => new Promise<void>((resolve) => { finish = resolve; }));
    vi.advanceTimersByTime(20);
    expect(expire).toHaveBeenCalledOnce();
    expect(lock.busy()).toBe(false);
    const next = lock.run(async () => { await stuck; await Promise.resolve(); });
    finish();
    await stuck;
    expect(lock.busy()).toBe(true);
    await next;
    expect(lock.busy()).toBe(false);
  } finally { vi.useRealTimers(); }
});
