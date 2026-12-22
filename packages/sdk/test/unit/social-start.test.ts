/** What the client does while a server that was just set up reads testnet. */
import { expect, it, vi } from "vitest";
import { SocialClient, memorySessions } from "../../src/index.js";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const NOT_YET = () => json(503, { error: "This server is still reading the squads and fights from testnet. Try again in a few seconds.", code: "STARTING", retryAfter: 1 });
const setup = (answer: () => Response) => {
  const client = new SocialClient({ server: "http://game.test/api", sessions: memorySessions(), fetch: async () => answer() });
  const heard: boolean[] = [];
  client.onStarting = (yes) => heard.push(yes);
  return { client, heard };
};

it("waits for a server's first read of testnet, says so once, and then answers", async () => {
  vi.useFakeTimers();
  let ready = false;
  const { client, heard } = setup(() => (ready ? json(200, { messages: [], before: false, after: false }) : NOT_YET()));
  const both = Promise.all([client.messages("room:1"), client.messages("room:2")]);
  await vi.advanceTimersByTimeAsync(2_500);
  expect(heard).toEqual([true]);
  ready = true;
  await vi.advanceTimersByTimeAsync(1_000);
  expect((await both).map((p) => p.messages)).toEqual([[], []]);
  expect(heard).toEqual([true, false]);
  vi.useRealTimers();
});

it("gives up after a minute with the server's own words, and doesn't wait for any other refusal", async () => {
  vi.useFakeTimers();
  const { client, heard } = setup(NOT_YET);
  const why = client.messages("room:1").catch((e) => e);
  await vi.advanceTimersByTimeAsync(62_000);
  expect(await why).toMatchObject({ code: "STARTING", message: expect.stringContaining("still reading the squads") });
  expect(heard).toEqual([true, false]);
  vi.useRealTimers();

  const down = setup(() => json(503, { error: "Stellar testnet isn't answering.", code: "CHAIN_DOWN", retryAfter: 5 }));
  await expect(down.client.messages("room:1")).rejects.toMatchObject({ code: "CHAIN_DOWN" });
  expect(down.heard).toEqual([]);
});
