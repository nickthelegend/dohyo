/** Names that pass for somebody else's: letters of another alphabet, digits for letters, dots and spaces between them. */
import { afterEach, beforeEach, expect, test } from "vitest";
import { captainLike, imitates, looks, oneAlphabet } from "../../src/social/names.ts";
import { ADA, BO, CY, MILON, NIA, SQUAD, World } from "./harness.ts";

let w: World;
beforeEach(async () => void (w = await new World().start()));
afterEach(() => w.stop());

test("a name keeps to one alphabet, or to a mix people write every day", () => {
  for (const ok of ["Kestrel", "Zoë O'Neil", "Łukasz", "Нина", "Νίκη", "ニック Nick", "渡辺 ゆき", "민준 Kim", "नीवेश", "محمد", "שרה", "Ana 7", "42", "Nick-san"]) expect([ok, oneAlphabet(ok)]).toEqual([ok, true]);
  for (const no of ["Таlos", "Milоn", "Kεstrel", "Aԁa", "Ꭺda", "ᴀda", "tɑlos", "Нина K", "ᛏalos"]) expect([no, oneAlphabet(no)]).toEqual([no, false]);
});

test("a name that looks like a house bot or the app is nobody's to take", async () => {
  const nia = await w.enter(NIA);
  const take = (name: string) => nia.client.act("profile.edit", { name });
  for (const name of ["Milon", "MILON", "MiIon", "Mi1on", "M1L0N", "M i l o n", "M.i.l.o.n", "Mílon", "Milon bot", "the_milon", "Ｍｉｌｏｎ", "Мilon", "rnilon"]) await expect(take(name), name).rejects.toMatchObject({ code: "BAD_INPUT" });
  await expect(take("Mi1on")).rejects.toThrow("That name looks like Milon, one of the house bots. Pick another one.");
  await expect(take("Ta1os")).rejects.toThrow("That name looks like Talos, a house bot's name from before. Pick another one.");
  await expect(take("Мilon")).rejects.toThrow("Keep to one alphabet in a name.");
  for (const name of ["Dohyo", "D0hyo", "Dohyo Support", "Adm1n", "M0d", "house b0t", "Coach"]) expect(imitates(w.social.x, name), name).toBe("That name looks like the app itself. Pick another one.");
  for (const name of ["Million", "Milo", "Modesta", "Hereward", "Botan", "Нина", "Talon"]) expect(imitates(w.social.x, name), name).toBeNull();
  expect((await take("Milo")).name).toBe("Milo");
});

test("nor is a captain's, for anybody else", async () => {
  const [ada, bo, cy] = [await w.enter(ADA), await w.enter(BO), await w.enter(CY)];
  await ada.client.act("profile.edit", { name: "Nadia" });
  for (const name of ["nadia", "Nad1a", "N.a.d.i.a", "Nádia", "NADlA"]) await expect(bo.client.act("profile.edit", { name }), name).rejects.toThrow("That name looks like Nadia, the captain of Iron Lotus. Pick another one.");
  // The captain keeps theirs, and may write it another way.
  expect((await ada.client.act("profile.edit", { name: "Nadia" })).name).toBe("Nadia");
  expect((await ada.client.act("profile.edit", { name: "Nádia" })).name).toBe("Nádia");
  // Somebody who isn't a captain has only the name itself.
  expect((await bo.client.act("profile.edit", { name: "Oskar Vale" })).name).toBe("Oskar Vale");
  await expect(cy.client.act("profile.edit", { name: "oskar vale" })).rejects.toThrow("That name is taken.");
  expect((await cy.client.act("profile.edit", { name: "Oskar" })).name).toBe("Oskar");
});

test("a name can be asked for before there is an account", async () => {
  const ada = await w.enter(ADA);
  await ada.client.act("profile.edit", { name: "Nadia" });
  const [guest, bo] = [w.visitor(), await w.enter(BO)];
  await bo.client.act("profile.edit", { name: "Oskar" });
  expect(await guest.whyNot("Rin")).toBeNull();
  for (const [name, why, free] of [
    ["nad1a", "looks like Nadia, the captain of Iron Lotus", "nad1a 2"], ["oskar", "is taken", "oskar 2"], ["J@ne", "letters, numbers", "Jne"],
    ["Mi1on", "looks like Milon", null], ["\u041dina", "one alphabet", null], ["", "letters, numbers", null], ["A name that is far too long here", "letters, numbers", "A name that is far too l"],
  ])
    expect(await guest.whyNot(name!), name!).toEqual({ why: expect.stringContaining(why!), free });
  // What is offered can be had, and then it is the next one.
  await (await w.enter(CY)).client.act("profile.edit", { name: "Oskar 2" });
  expect(await guest.whyNot("Oskar")).toMatchObject({ free: "Oskar 3" });
  expect(await bo.client.whyNot("Oskar")).toBeNull(); // their own
});

test("a seat signed for on the contract as a house bot isn't shown as one", () => {
  const { x } = w.social;
  const s = x.facts.squads.get(SQUAD)!;
  const called = (name: string) => {
    x.facts.putSquad({ ...s, members: s.members.map((m) => (m.address === CY ? { ...m, name } : m)) });
    return w.social.nameOf(CY);
  };
  expect(called("Rin")).toBe("Rin");
  for (const name of ["Milon", "Milon (house bot)", "Мilon", "Mi1on (house bot)", "House Bot", "Dohyo Support"]) expect([name, called(name)]).toEqual([name, ""]);
  expect(w.social.nameOf(MILON)).toBe("Milon"); // the real one
});

test("compared by what is seen", () => {
  expect(looks("Tаlos")).toBe(looks("Talos"));
  expect(looks("...")).toBe("");
  expect([imitates(w.social.x, "..."), captainLike(w.social.x, "...", NIA)]).toEqual([null, null]);
});
