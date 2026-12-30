import { describe, it, beforeEach, afterEach, after, mock } from "node:test";
import assert from "node:assert";
import fs from "fs";
import os from "os";
import path from "path";
import axios from "axios";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "api-cache-"));
Object.assign(process.env, {
  NODE_ENV: "test",
  XDG_CACHE_HOME: dir,
  XDG_CONFIG_HOME: dir,
  YOUTUBE_API_KEY: "test-key",
});

const spotify = await import("../../api/spotify/index.js");
const youtube = await import("../../api/youtube/index.js");

const video = { id: "v", snippet: { title: "Song" }, contentDetails: { itemCount: 1 } };

let requests;

// The "test" environment disables all caching
beforeEach(() => {
  delete process.env.NODE_ENV;
  requests = mock.method(axios, "get", async () => ({ data: { items: [video] } }));
});

afterEach(() => {
  process.env.NODE_ENV = "test";
  mock.restoreAll();
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

const calls = [
  ["Spotify details", "album", (id) => spotify.fetchPlaylistDetails({ spotifyId: id })],
  ["Spotify tracks", "album", (id) => spotify.fetchTracks({ spotifyId: id })],
  ["YouTube details", "video", (id) => youtube.fetchPlaylistDetails({ youtubeId: id })],
  ["YouTube tracks", "video", (id) => youtube.fetchTracks({ youtubeId: id })],
];

describe("API caching", () => {
  for (const [name, cachedType, fetch] of calls) {
    async function requestsForTwoCalls(type) {
      const id = { type, value: name.replace(" ", "-") };
      await fetch(id);
      await fetch(id);
      return requests.mock.callCount();
    }

    it(`refetches ${name} of a playlist`, async () => {
      assert.strictEqual(await requestsForTwoCalls("playlist"), 2);
    });

    it(`serves ${name} of a ${cachedType} from cache`, async () => {
      assert.strictEqual(await requestsForTwoCalls(cachedType), 1);
    });
  }
});
