import { describe, it } from "node:test";
import assert from "node:assert";
import { pickCandidate } from "../apple/pick.js";

const track = (artist, name, seconds) => ({
  artists: [{ name: artist }],
  name,
  durationMs: seconds * 1000,
});

const video = (id, title, duration, channel = "Some Channel") => ({
  id,
  title,
  duration,
  channel,
});

const picked = (wanted, ...candidates) => pickCandidate(wanted, candidates).videoId;

describe("pickCandidate accepts", () => {
  for (const [wanted, candidate] of [
    [track("BLOW", "Resentment", 259), video("a", "BLOW - Resentment (Audio)", 260)],
    [
      track("Robbie Williams", "Kids (Live at Knebworth)", 442),
      video("a", "Kids", 442, "Robbie Williams"),
    ],
    [track("The Breeders", "Cannonball", 214), video("a", "Cannonball (2023 Remaster)", 214, "The Breeders")],
    [track("The Breeders", "Cannonball", 214), video("a", "The Breeders - Cannonball (Official Visualiser)", 214)],
    [
      track("Purple Disco Machine & Sophie and the Giants", "In The Dark", 186),
      video("a", "Purple Disco Machine, Sophie and the Giants - In The Dark (Performance Video)", 188),
    ],
    [track("Hall & Oates", "Maneater", 270), video("a", "Maneater", 270, "Hall & Oates")],
    [track("!!!", "Slyd", 200), video("a", "!!! - Slyd", 200)],
    [track("Adele", "Hello", 295), video("a", "Hello", 295, "AdeleVEVO")],
    [track("Paul & Paula", "Hey Paula", 150), video("a", "Paul & Paula - Hey Paula", 150)],
    [track("Beta & Maston", "Song - Maston Remix", 200), video("a", "Beta & Maston - Song - Maston Remix", 200)],
    [track("Black Sabbath", "Black Sabbath", 380), video("a", "Black Sabbath", 380, "Black Sabbath")],
    [track("Prince", "?", 100), video("a", "Prince - ?", 100)],
    [track("Oasis", "Live Forever", 276), video("a", "Oasis - Live Forever (Official Video)", 276)],
    [track("Live", "Lightning Crashes", 325), video("a", "Live - Lightning Crashes", 325)],
    [track("Alpha", "Rain - Remastered 2011", 100), video("a", "Alpha - Rain", 100)],
    [track("Alpha", "Nero", 100), video("a", "Alpha - Το Νερό", 100)],
    [track("Alpha", "Song - Maston Remix", 200), video("a", "Alpha - Song (Maston Remix)", 200)],
  ]) {
    it(`"${candidate.title}" for ${wanted.name}`, () => {
      assert.deepStrictEqual(pickCandidate(wanted, [candidate]), {
        videoId: "a",
        thumbnails: [],
      });
    });
  }

  it("and passes its thumbnails through", () => {
    const thumbnails = [{ url: "u", width: 720, height: 404 }];
    const candidate = { ...video("a", "Alpha - Song", 200), thumbnails };

    assert.deepStrictEqual(pickCandidate(track("Alpha", "Song", 200), [candidate]), {
      videoId: "a",
      thumbnails,
    });
  });
});

describe("pickCandidate rejects", () => {
  for (const [why, wanted, candidate] of [
    ["artist", track("Adele", "Hello", 295), video("a", "Lionel Richie - Hello", 295)],
    ["artist", track("!!!", "Slyd", 200), video("a", "Wow!!! Slyd", 200)],
    ["title", track("Ram Jam", "Black Betty", 237), video("a", "Ram Jam - Black Dog", 237)],
    ["title", track("Alpha", "One Two Three Four", 100), video("a", "Alpha - One Two", 100)],
    ["title", track("Alpha", "Bang Bang", 180), video("a", "Alpha - Bang", 180)],
    ["title", track("Alpha", "Amy", 200), video("a", "Alpha - Valerie (feat. Amy)", 200)],
    ["title", track("Alpha", "Mirage: Part I", 200), video("a", "Alpha - Mirage: Part II", 200)],
    ["title", track("Muse", "Muse Madness", 280), video("a", "Muse - Uprising", 280)],
    ["title", track("Black Sabbath", "Black Sabbath", 380), video("a", "Black Sabbath - Paranoid", 380)],
    ["version", track("Alpha", "Song", 200), video("a", "Alpha - Song (Live)", 200)],
    ["version", track("Alpha", "Song", 200), video("a", "Alpha - Song Karaoke", 200)],
    ["version", track("Alpha", "Song (Live)", 200), video("a", "Alpha - Song (Acoustic)", 200)],
    ["version", track("Alpha", "Song (Live)", 200), video("a", "Alpha - Song", 203)],
    ["version", track("Alpha", "Song - Maston Remix", 200), video("a", "Alpha - Song (Other Remix)", 200)],
    ["version", track("Oasis", "Live Forever", 276), video("a", "Oasis - Live Forever (Live at Knebworth)", 276)],
    ["version", track("Live", "Lightning Crashes", 325), video("a", "Lightning Crashes (Live)", 325, "Live")],
    ["duration", track("Alpha", "Song", 200), video("a", "Alpha - Song", 260)],
  ]) {
    it(`"${candidate.title}" for ${wanted.name} on ${why}`, () => {
      // #when
      const { videoId, reason } = pickCandidate(wanted, [candidate]);

      // #then
      assert.deepStrictEqual(
        { videoId, failedCheck: reason.includes(why) },
        { videoId: null, failedCheck: true }
      );
    });
  }
});

describe("pickCandidate ranking", () => {
  it("prefers an agreeing version over a closer duration", () => {
    assert.strictEqual(
      picked(
        track("Alpha", "Song (Live)", 200),
        video("plain", "Alpha - Song", 200),
        video("live", "Alpha - Song (Live)", 203)
      ),
      "live"
    );
  });

  it("then prefers the closest duration", () => {
    assert.strictEqual(
      picked(
        track("Alpha", "Song", 200),
        video("far", "Alpha - Song", 204),
        video("near", "Alpha - Song", 201)
      ),
      "near"
    );
  });

  it("then prefers the earlier result", () => {
    assert.strictEqual(
      picked(
        track("Alpha", "Song", 200),
        video("first", "Alpha - Song", 201),
        video("second", "Alpha - Song", 199)
      ),
      "first"
    );
  });

  it("names the failed checks, URL and offset of the closest candidate", () => {
    // #when
    const result = pickCandidate(track("Alpha", "Song", 200), [
      video("far", "Other", 900),
      video("near", "Beta - Song", 260),
    ]);

    // #then
    assert.deepStrictEqual(result, {
      videoId: null,
      reason:
        'no confident YouTube match, artist and duration check failed (closest: "Beta - Song" https://www.youtube.com/watch?v=near, 60s off)',
    });
  });

  it("tolerates candidates with missing fields", () => {
    assert.strictEqual(picked(track("Alpha", "Song", 200), { id: "a" }), null);
  });

  it("reports when there are no results", () => {
    assert.deepStrictEqual(pickCandidate(track("Alpha", "Song", 200), []), {
      videoId: null,
      reason: "no YouTube results",
    });
  });
});
