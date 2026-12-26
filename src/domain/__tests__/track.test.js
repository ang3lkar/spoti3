import { describe, it, beforeEach, mock } from "node:test";
import assert from "node:assert";
import { getFinalFullTitle } from "../download/track.js";
import { promptForTrackMetadata, remembered } from "../download/prompt.js";
import { logger } from "../../utils/logger.js";

function ytTrack(fullTitle, artist, title) {
  return { videoId: "vid123", fullTitle, artist, title, tagSource: "youtube", thumbnails: null };
}

function spotifyTrack(fullTitle, artistName, title) {
  return { fullTitle, name: title, artists: [{ name: artistName }], album: { name: "Album" } };
}

describe("getFinalFullTitle", () => {
  it("uses the confirmed artist and title for YouTube tracks", () => {
    // #given — fullTitle is stale; confirmed values hold the correction
    const track = ytTrack("WrongArtist - Blue", "CorrectArtist", "Blue");

    // #when
    const result = getFinalFullTitle(
      track,
      { artist: "CorrectArtist", title: "Blue" },
      { ordinal: 1, total: 1 }
    );

    // #then
    assert.strictEqual(result, "CorrectArtist - Blue");
  });

  it("keeps the ordinal-prefixed fullTitle for Spotify tracks", () => {
    // #given — no videoId → Spotify track
    const track = spotifyTrack("01. Artist - Song", "Artist", "Song");

    // #when
    const result = getFinalFullTitle(
      track,
      { artist: "Artist", title: "Song" },
      { ordinal: 1, total: 12 }
    );

    // #then
    assert.strictEqual(result, "01. Artist - Song");
  });

  for (const [total, expected] of [
    [12, "02. Artist - Song"],
    [9, "2. Artist - Song"],
    [1, "Artist - Song"],
  ]) {
    it(`names a YouTube track "${expected}" in a list of ${total}`, () => {
      // #given
      const track = ytTrack("Artist - Song", "Artist", "Song");

      // #when
      const result = getFinalFullTitle(
        track,
        { artist: "Artist", title: "Song" },
        { ordinal: Math.min(2, total), total }
      );

      // #then
      assert.strictEqual(result, expected);
    });
  }
});

describe("promptForTrackMetadata", () => {
  beforeEach(() => {
    remembered.artist = null;
    remembered.thumbnail = null;
    remembered.thumbnailBytes = null;
    // Accept every prompt with its default — no TTY in the test runner
    mock.method(logger, "prompt", async () => undefined);
  });

  it("drops the thumbnail when remembered.thumbnail is false", async () => {
    // #given
    const track = ytTrack("Artist - Song", "Artist", "Song");
    remembered.thumbnail = false;
    const artBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

    // #when
    const result = await promptForTrackMetadata(
      track,
      { artist: "Artist", title: "Song", tagSource: "youtube" },
      artBytes
    );

    // #then
    assert.strictEqual(result.artBytes, null);
  });

  it("keeps the thumbnail when remembered.thumbnail is true", async () => {
    // #given
    const track = ytTrack("Artist - Song", "Artist", "Song");
    remembered.thumbnail = true;
    const artBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

    // #when
    const result = await promptForTrackMetadata(
      track,
      { artist: "Artist", title: "Song", tagSource: "youtube" },
      artBytes
    );

    // #then
    assert.strictEqual(result.artBytes, artBytes);
  });

  it("does not prompt for Spotify tracks", async () => {
    // #given — no videoId → Spotify track
    const track = spotifyTrack("01. Artist - Song", "Artist", "Song");

    // #when
    const result = await promptForTrackMetadata(
      track,
      { artist: "Artist", title: "Song", tagSource: "spotify" },
      null
    );

    // #then
    assert.strictEqual(logger.prompt.mock.callCount(), 0);
    assert.deepStrictEqual(result, { artist: "Artist", title: "Song", artBytes: null });
  });

  it("returns calculated metadata without prompting in yolo mode", async () => {
    // #given
    const track = ytTrack("Artist - Song", "Artist", "Song");
    const artBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

    // #when
    const result = await promptForTrackMetadata(
      track,
      { artist: "Artist", title: "Song", tagSource: "youtube" },
      artBytes,
      { yolo: true }
    );

    // #then
    assert.strictEqual(logger.prompt.mock.callCount(), 0);
    assert.deepStrictEqual(result, { artist: "Artist", title: "Song", artBytes });
  });

  it("still prompts for YouTube tracks when yolo is not set", async () => {
    // #given
    const track = ytTrack("Artist - Song", "Artist", "Song");
    const artBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

    // #when
    await promptForTrackMetadata(
      track,
      { artist: "Artist", title: "Song", tagSource: "youtube" },
      artBytes
    );

    // #then
    assert.ok(logger.prompt.mock.callCount() > 0);
  });

  describe("remember options", () => {
    const metadata = { artist: "Artist", title: "Song", tagSource: "youtube" };
    const artBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

    function rememberLabels() {
      return logger.prompt.mock.calls
        .flatMap((call) => call.arguments[1]?.options ?? [])
        .map(({ label }) => label)
        .filter((label) => /remember/i.test(label));
    }

    it("offers no remember options for a single track", async () => {
      // #given
      const track = ytTrack("Artist - Song", "Artist", "Song");

      // #when
      await promptForTrackMetadata(track, metadata, artBytes, { singleTrack: true });

      // #then
      assert.ok(logger.prompt.mock.callCount() > 0);
      assert.deepStrictEqual(rememberLabels(), []);
    });

    it("skips the remember confirm after editing the artist for a single track", async () => {
      // #given
      const track = ytTrack("Artist - Song", "Artist", "Song");
      logger.prompt.mock.mockImplementation(async (_message, opts) =>
        opts?.type === "select" ? "edit" : undefined
      );

      // #when
      await promptForTrackMetadata(track, metadata, artBytes, { singleTrack: true });

      // #then
      const confirms = logger.prompt.mock.calls.filter(
        (call) => call.arguments[1]?.type === "confirm"
      );
      assert.strictEqual(confirms.length, 0);
    });

    it("still offers remember options when not a single track", async () => {
      // #given
      const track = ytTrack("Artist - Song", "Artist", "Song");

      // #when
      await promptForTrackMetadata(track, metadata, artBytes);

      // #then
      assert.strictEqual(rememberLabels().length, 3);
    });
  });
});
