import { describe, it } from "node:test";
import assert from "node:assert";
import { pickResult } from "../apple/matching.js";

const song = (extra = {}) => ({
  artistName: "Alpha",
  trackName: "Song",
  collectionName: "Record",
  artworkUrl100: "cover",
  ...extra,
});

const pick = (results, title = "Song") =>
  pickResult({ artist: "Alpha", albumArtist: "Alpha", title, album: null }, results);

const various = { collectionArtistName: "Various Artists", artworkUrl100: "various" };

describe("title-only matching", () => {
  it("prefers the artist's own release over compilations, in Apple's order", () => {
    const results = [
      song(various),
      song({ artworkUrl100: "own" }),
      song({ artworkUrl100: "later" }),
    ];

    assert.strictEqual(pick(results).artworkUrl100, "own");
  });

  it("accepts a compilation when there is nothing else", () => {
    assert.strictEqual(pick([song(various)]).artworkUrl100, "various");
  });

  for (const [title, extra] of [
    ["Song", { trackName: "Song (Live)" }],
    ["Song", { trackName: "Song - Remix" }],
    ["Song (Live)", {}],
    ["Song (Official Live Video)", {}],
    ["Song ft. Beta (Live)", {}],
    ["Song feat. Beta - Remix", {}],
    ["Song", { trackName: "Song (Live / 2011 Remaster)" }],
    ["Song (Part I)", { trackName: "Song (Part II)" }],
    ["Song", { collectionName: "Record (Live)" }],
    ["Song", { collectionName: "MTV Unplugged" }],
    ["Song", { trackName: "Song (Acoustic)" }],
    ["Song", { trackName: "Song (Karaoke Version)" }],
    ["Song", { artistName: "Beta" }],
  ]) {
    it(`rejects ${JSON.stringify(extra)} for "${title}"`, () => {
      assert.strictEqual(pick([song(extra)], title), undefined);
    });
  }

  for (const [title, extra] of [
    ["Song", { trackName: "Song (2011 Remaster)" }],
    ["Song (Official Video)", { trackName: "Song (feat. Beta)" }],
    ["Song - Live", { trackName: "Song (Live)", collectionName: "Record (Live)" }],
  ]) {
    it(`accepts ${extra.trackName} for "${title}"`, () => {
      assert.strictEqual(pick([song(extra)], title)?.artworkUrl100, "cover");
    });
  }
});
