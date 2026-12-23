import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOTICE_KINDS, dmChannel, squadChannel, type Notice, type NoticeKind } from "@dohyo/sdk";

// Only who is signed in matters here, not the connection to the server.
const store = vi.hoisted(() => ({ account: "GME" as string | null }));
vi.mock("../src/lib/social", () => ({ store, social: {}, useStore: () => store }));
const { noticeOf, otherIn, pathOf } = await import("../src/lib/people");

const who = { address: "GTOM", name: "Tom", picture: "" };
/** What the server really puts into each kind (apps/server/src/social: notices, bot, people, posts, index). */
const SENT: Record<NoticeKind, Partial<Notice>> = {
  follow: { who },
  follow_request: { who },
  follow_accepted: { who },
  dm_request: { who, channel: dmChannel("GME", "GTOM") },
  reply: { who, channel: squadChannel(31), message: 7, text: "me" },
  mention: { who, channel: squadChannel(31, "wars"), message: 8, text: "@Kai look" },
  like: { who, post: 4, text: "XLM up" },
  challenge: { who, clash: "109", text: "2 XLM each" },
  fight_ended: { clash: "109", text: "You beat Iwao." },
  vote: { who, squad: "31", text: "Send 2 XLM" },
};
const notice = (kind: NoticeKind, more: Partial<Notice> = {}) => ({ id: 1, kind, at: 0, read: false, text: "", ...SENT[kind], ...more }) as Notice;

describe("where a notification leads", () => {
  beforeEach(() => void (store.account = "GME"));
  it.each([
    ["follow", "/u/GTOM"],
    ["follow_request", "/u/GTOM"],
    ["follow_accepted", "/u/GTOM"],
    ["dm_request", "/chats/GTOM"],
    ["reply", "/squads/31/general#m7"],
    ["mention", "/squads/31/wars#m8"],
    ["like", "/calls/4"],
    ["challenge", "/clash/109"],
    ["fight_ended", "/clash/109"],
    ["vote", "/squads/31/vault"],
  ] as [NoticeKind, string][])("%s goes to %s", (kind, to) => expect(noticeOf(notice(kind)).to).toBe(to));
  it("has words and a page without holes for every kind there is", () => {
    for (const k of NOTICE_KINDS) {
      const n = noticeOf(notice(k));
      expect(n.says, k).toBeTruthy();
      expect(n.to, k).not.toMatch(/undefined|null|\/$/);
    }
  });
  it("an answer under a call goes to the call, not to a channel", () => expect(noticeOf(notice("reply", { post: 9, channel: undefined, message: undefined })).to).toBe("/calls/9"));
  it("a squad's own fight says so", () => {
    expect(noticeOf(notice("challenge", { squad: "31" })).says).toBe("calls out your squad");
  });
  it("a fight that ended says how", () => {
    expect(noticeOf(notice("fight_ended")).says).toBe("You beat Iwao.");
    expect(noticeOf(notice("fight_ended", { squad: "31", text: "Night Shift beat River Rats." })).says).toBe("Night Shift beat River Rats.");
  });
});

describe("the page of a channel", () => {
  it("names the other person, whichever of the two you are", () => {
    const c = dmChannel("GME", "GTOM");
    store.account = "GME";
    expect(otherIn(c)).toBe("GTOM");
    store.account = "GTOM";
    expect(otherIn(c)).toBe("GME");
    expect(pathOf(c, 3)).toBe("/chats/GME#m3");
  });
  it("knows rooms and fights", () => {
    expect(pathOf("room:12")).toBe("/rooms/12");
    expect(pathOf("clash:107", 5)).toBe("/clash/107#m5");
  });
});
