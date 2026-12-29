import test from "node:test";
import assert from "node:assert/strict";
import { chargerEmotes, fusionner } from "./emotes.ts";

const VIDE = { sets: {}, default_sets: [] };

test("un service en panne n'empêche pas les autres", async () => {
  const lire = async (url: string) => {
    if (url.includes("7tv.io")) throw new Error("panne");
    if (url.includes("betterttv") && url.includes("global")) return [{ id: "b1", code: "catJAM" }];
    if (url.includes("betterttv")) return { channelEmotes: [], sharedEmotes: [{ id: "b2", code: "kashiHype" }] };
    return VIDE;
  };
  const r = await chargerEmotes("42", ["7tv", "bttv", "ffz"], lire);
  assert.deepEqual(r.rates, ["7tv"]);
  const emotes = fusionner(r.recues);
  assert.equal(emotes.get("catJAM"), "https://cdn.betterttv.net/emote/b1/2x");
  assert.equal(emotes.get("kashiHype"), "https://cdn.betterttv.net/emote/b2/2x");
});

test("7TV et FFZ, la chaîne gagne sur le global, 7TV gagne sur BTTV", async () => {
  const lire = async (url: string) => {
    if (url === "https://7tv.io/v3/emote-sets/global") return { emotes: [{ id: "g", name: "Clap" }, { id: "s1", name: "Meme" }] };
    if (url === "https://7tv.io/v3/users/twitch/42") return { emote_set: { emotes: [{ id: "c", name: "Clap" }] } };
    if (url === "https://api.betterttv.net/3/cached/emotes/global") return [{ id: "b", code: "Meme" }];
    if (url === "https://api.frankerfacez.com/v1/room/id/42") return { room: { set: 7 }, sets: { 7: { emoticons: [{ name: "Zreknarf", urls: { 1: "https://cdn.frankerfacez.com/a/1", 2: "https://cdn.frankerfacez.com/a/2" } }] } } };
    if (url.includes("frankerfacez")) return VIDE;
    return null; // 404 : aucun compte chez ce service
  };
  const r = await chargerEmotes("42", ["7tv", "bttv", "ffz"], lire);
  assert.deepEqual(r.rates, []);
  const emotes = fusionner(r.recues);
  assert.equal(emotes.get("Clap"), "https://cdn.7tv.app/emote/c/2x.webp");
  assert.equal(emotes.get("Meme"), "https://cdn.7tv.app/emote/s1/2x.webp");
  assert.equal(emotes.get("Zreknarf"), "https://cdn.frankerfacez.com/a/2");
});

test("BTTV relu après coup ne remplace pas 7TV", () => {
  const recues = { ...{ "7tv": new Map([["Meme", "sept"]]) }, ...{ bttv: new Map([["Meme", "bttv"]]) } };
  assert.equal(fusionner(recues).get("Meme"), "sept");
});
