import { afterEach, expect, test, vi } from "vitest";

const people = vi.fn();
vi.mock("../src/lib/social-client", () => ({ social: { people } }));
const { nameFor, want } = await import("../src/lib/names");

afterEach(() => vi.useRealTimers());

test("a name the server didn't answer for is asked again after ten seconds, one it doesn't know only after five minutes", async () => {
  vi.useFakeTimers();
  const [lost, nobody] = ["CLOST", "CNOBODY"];
  people.mockRejectedValueOnce(new Error("offline"));
  want(lost);
  await vi.advanceTimersByTimeAsync(50);
  expect(people).toHaveBeenCalledTimes(1);
  want(lost);
  await vi.advanceTimersByTimeAsync(9_000);
  expect(people).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1_100);
  people.mockResolvedValue([{ address: lost, name: "Mio", picture: "" }, { address: nobody, name: "", picture: "" }]);
  want(lost);
  want(nobody);
  await vi.advanceTimersByTimeAsync(50);
  expect(people).toHaveBeenLastCalledWith([lost, nobody]);
  expect(await nameFor(lost)).toBe("Mio");
  await vi.advanceTimersByTimeAsync(20_000);
  want(nobody);
  await vi.advanceTimersByTimeAsync(50);
  expect(people).toHaveBeenCalledTimes(2);
});
