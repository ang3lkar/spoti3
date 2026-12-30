import { describe, it, afterEach, after, mock } from "node:test";
import assert from "node:assert";
import fs from "fs";
import os from "os";
import path from "path";
import axios from "axios";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "youtube-errors-"));
Object.assign(process.env, {
  NODE_ENV: "test",
  XDG_CACHE_HOME: dir,
  XDG_CONFIG_HOME: dir,
  YOUTUBE_API_KEY: "test-key",
});

const { api } = await import("../../config/index.js");
const { searchYouTube, fetchTracks, fetchPlaylistDetails } = await import(
  "../../api/youtube/index.js"
);
const { getCachePath, writeCache } = await import("../../utils/cache.js");
const { QuotaExceededError } = await import("../../domain/errors.js");

const httpError = (status, reason) =>
  Object.assign(new Error(`Request failed with status code ${status}`), {
    response: { status, data: { error: { errors: [{ reason }] } } },
  });

const failWith = (error) =>
  mock.method(axios, "get", async () => {
    throw error;
  });

afterEach(() => {
  mock.restoreAll();
  api.YOUTUBE.API_KEY = "test-key";
  process.env.NODE_ENV = "test";
});

after(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("YouTube API without a key", () => {
  const youtubeId = { type: "video", value: "abc" };

  for (const [name, request] of [
    ["searchYouTube", () => searchYouTube("song")],
    ["fetchTracks", () => fetchTracks({ youtubeId })],
    ["fetchPlaylistDetails", () => fetchPlaylistDetails({ youtubeId })],
  ]) {
    it(`fails ${name} with a hint before any request`, async () => {
      // #given
      api.YOUTUBE.API_KEY = "";
      const requests = failWith(new Error("should not be requested"));

      // #when
      const error = await request().catch((err) => err);

      // #then
      assert.match(error.message, /^YouTube API key not configured \(YOUTUBE_API_KEY\)\. Add /);
      assert.deepStrictEqual(
        { name: error.name, requests: requests.mock.callCount() },
        { name: "Error", requests: 0 }
      );
    });
  }

  it("still serves cached results", async () => {
    // #given
    api.YOUTUBE.API_KEY = "";
    delete process.env.NODE_ENV;
    writeCache(getCachePath(youtubeId, "tracks"), ["cached"]);

    // #when
    const tracks = await fetchTracks({ youtubeId });

    // #then
    assert.deepStrictEqual(tracks, ["cached"]);
  });
});

describe("searchYouTube errors", () => {
  for (const [status, reason] of [
    [429, undefined],
    [403, "quotaExceeded"],
    [403, "dailyLimitExceeded"],
    [403, "rateLimitExceeded"],
  ]) {
    it(`reports ${status} ${reason ?? ""} as exceeded quota`, async () => {
      failWith(httpError(status, reason));

      await assert.rejects(searchYouTube("song"), QuotaExceededError);
    });
  }

  for (const [kind, original] of [
    ["a rejected key", httpError(400, "keyInvalid")],
    ["a forbidden request", httpError(403, "forbidden")],
    ["a network failure", new Error("getaddrinfo ENOTFOUND www.googleapis.com")],
  ]) {
    it(`rethrows ${kind} unchanged`, async () => {
      failWith(original);

      await assert.rejects(searchYouTube("song"), (error) => error === original);
    });
  }
});
