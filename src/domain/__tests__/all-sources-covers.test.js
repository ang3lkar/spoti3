import { describe, it, beforeEach, afterEach, after, mock } from "node:test";
import assert from "node:assert";
import { EventEmitter } from "node:events";
import https from "node:https";
import fs from "fs";
import os from "os";
import path from "path";
import axios from "axios";
import MP3Tag from "mp3tag.js";
import sharp from "sharp";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apple-sources-"));
Object.assign(process.env, {
  NODE_ENV: "test",
  XDG_CACHE_HOME: dir,
  DOWNLOADS_DIR: dir,
  SPOTIFY_CLIENT_ID: "", SPOTIFY_CLIENT_SECRET: "",
});

const { downloadTrack } = await import("../download/track.js");
const { promptForTrackMetadata, remembered } = await import("../download/prompt.js");
const { createArtworkFinder } = await import("../../services/apple/artwork.js");
const { createItunesClient } = await import("../../services/apple/itunes.js");
const { parseTag } = await import("../tag/frames.js");
const { logger } = await import("../../utils/logger.js");
const { run } = await import("../index.js");

const image = (background) =>
  sharp({ create: { width: 64, height: 64, channels: 3, background } }).jpeg().toBuffer();
const APPLE = await image("#c33");
const OWN = await image("#33c");
const AUDIO = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(8000)]);
const HEADER = Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]);

const song = (extra = {}) => ({
  artistName: "Alpha",
  trackName: "Song",
  collectionName: "Record",
  artworkUrl100: "https://a/100x100bb.jpg",
  ...extra,
});

/** An artwork finder over a fake iTunes; records the requests it makes */
function apple(results = [song()]) {
  const requests = [];
  const findCoverUrl = createItunesClient({
    sleep: async () => {},
    cache: { read: () => null, write: () => {} },
    rateLimitWarning: null,
    get: async (_url, { params }) => {
      requests.push(params);
      if (results instanceof Error) throw results;
      return { data: { results } };
    },
  });
  const finder = createArtworkFinder({ findCoverUrl, get: async () => ({ data: APPLE }) });
  return { finder, requests };
}

let fetched;
let folderName;
let count = 0;

beforeEach(() => {
  folderName = `case-${(count += 1)}`;
  fs.mkdirSync(path.join(dir, folderName));
  Object.assign(remembered, { artist: null, thumbnail: null, thumbnailBytes: null });
  fetched = [];
  mock.method(https, "get", (url, onResponse) => {
    fetched.push(url);
    const response = new EventEmitter();
    setImmediate(() => {
      onResponse(response);
      response.emit("data", OWN);
      response.emit("end");
    });
    return new EventEmitter();
  });
});

afterEach(() => mock.restoreAll());
after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Retags a pre-created file, so nothing is searched on YouTube or downloaded */
async function coverAfterDownload(track, { playlist = {}, finder, yolo = true }) {
  const file = path.join(dir, folderName, `${track.fullTitle}.mp3`);
  fs.writeFileSync(file, Buffer.concat([HEADER, AUDIO]));
  await downloadTrack({
    playlist: { name: "My List", folderName, tracks: [track], ...playlist },
    track,
    tagOptions: { ordinal: 1, album: "My List" },
    downloadOptions: { yolo, findArtwork: finder },
  });
  const picture = parseTag(fs.readFileSync(file)).frames.find(({ id }) => id === "APIC");
  if (!picture) return "none";
  return picture.raw.subarray(-APPLE.length).equals(APPLE) ? "apple" : "own";
}

const spotifyImages = [{ url: "https://spotify/cover" }];
const spotify = (album) => ({
  name: "Song",
  artists: [{ name: "Alpha" }],
  fullTitle: "Alpha - Song",
  ...(album && { album: { name: album, artists: [{ name: "Alpha" }], images: spotifyImages } }),
});

const youtube = (extra = {}) => ({
  videoId: "vid",
  fullTitle: "Alpha - Song",
  artist: "Alpha",
  title: "Song",
  thumbnails: { high: { url: "https://youtube/thumb" } },
  ...extra,
});

const terms = (requests) => requests.map(({ entity, term }) => `${entity} ${term}`);

describe("Spotify covers", () => {
  for (const [kind, track, playlist] of [
    ["playlist", spotify("Record"), { name: "My List" }],
    ["single track", spotify("Record"), { name: "Song", album: { name: "Record" } }],
    ["album", spotify(), { name: "Record", album_type: "album", artists: [{ name: "Alpha" }] }],
    ["single", spotify(), { name: "Record", album_type: "single", artists: [{ name: "Alpha" }] }],
  ]) {
    it(`looks up the real album of a ${kind} URL`, async () => {
      const { finder, requests } = apple();

      const cover = await coverAfterDownload(track, { finder, playlist });

      assert.deepStrictEqual(
        { cover, terms: terms(requests), fetched },
        { cover: "apple", terms: ["album Alpha Record"], fetched: [] }
      );
    });
  }

  for (const [why, results] of [
    ["nothing matches", []],
    ["Apple errors", new Error("boom")],
  ]) {
    it(`uses Spotify's image when ${why}`, async () => {
      const { finder } = apple(results);

      const cover = await coverAfterDownload(spotify("Record"), { finder });

      assert.deepStrictEqual(
        { cover, fetched },
        { cover: "own", fetched: ["https://spotify/cover"] }
      );
    });
  }
});

describe("YouTube covers", () => {
  it("matches on artist and title, never the playlist name", async () => {
    const { finder, requests } = apple();

    const cover = await coverAfterDownload(youtube(), { finder });

    assert.deepStrictEqual(
      { cover, terms: terms(requests) },
      { cover: "apple", terms: ["song Alpha Song"] }
    );
  });

  for (const [why, results] of [
    ["nothing matches", []],
    ["Apple errors", new Error("boom")],
  ]) {
    it(`embeds the video thumbnail when ${why}`, async () => {
      const { finder } = apple(results);

      const cover = await coverAfterDownload(youtube(), { finder });

      assert.deepStrictEqual(
        { cover, fetched },
        { cover: "own", fetched: ["https://youtube/thumb"] }
      );
    });
  }
});

describe("interactive YouTube covers", () => {
  const metadata = { artist: "Alfa", title: "Tragoudi", tagSource: "youtube" };
  const track = youtube({ artist: "Άλφα", title: "Τραγούδι" });

  function ask(answers = {}) {
    const messages = [];
    const lookups = [];
    mock.method(logger, "prompt", async (message, options) => {
      messages.push(message);
      return answers[options?.initial ?? (message?.split(" ")[0] || "Thumbnail")];
    });
    const run = () =>
      promptForTrackMetadata(track, metadata, async (edited) => {
        lookups.push(edited);
        return { artBytes: APPLE, source: "apple" };
      });
    return { run, messages, lookups };
  }

  it("leaves unchanged fields to the raw names, and says the image is Apple's", async () => {
    const { run, messages, lookups } = ask();

    await run();

    assert.deepStrictEqual(
      { lookups, last: messages.at(-1) },
      { lookups: [{ artist: undefined, title: undefined }], last: "Thumbnail · from Apple" }
    );
  });

  it("looks up the edited artist and title", async () => {
    const { run, lookups } = ask({ Artist: "edit", Alfa: "Beta", Tragoudi: "Other" });

    await run();

    assert.deepStrictEqual(lookups, [{ artist: "Beta", title: "Other" }]);
  });

  it("looks up a remembered artist", async () => {
    remembered.artist = "Gamma";
    const { run, lookups } = ask();

    await run();

    assert.deepStrictEqual(lookups, [{ artist: "Gamma", title: undefined }]);
  });

  for (const [choice, state, expected, calls] of [
    ["remembered skip", { thumbnail: false }, null, 0],
    ["remembered custom image", { thumbnailBytes: OWN }, OWN, 0],
    ["remembered accept", { thumbnail: true }, APPLE, 1],
  ]) {
    it(`honours a ${choice}`, async () => {
      Object.assign(remembered, state);
      const { run, lookups } = ask();

      const { artBytes } = await run();

      assert.deepStrictEqual(
        { artBytes, lookups: { count: lookups.length } },
        { artBytes: expected, lookups: { count: calls } }
      );
    });
  }

  it("drops the Apple cover on skip", async () => {
    const { run } = ask({ Thumbnail: "skip" });

    assert.strictEqual((await run()).artBytes, null);
  });

  it("takes a custom URL over the Apple cover", async () => {
    const { run } = ask({ Thumbnail: "custom", "": "https://custom/img" });

    const { artBytes } = await run();

    assert.deepStrictEqual(
      { custom: Buffer.from(artBytes).equals(OWN), fetched },
      { custom: true, fetched: ["https://custom/img"] }
    );
  });
});

describe("album tag of a Spotify download", () => {
  async function albumAfterRun(options) {
    const file = path.join(dir, folderName, "Alpha - Song.mp3");
    fs.writeFileSync(file, Buffer.concat([HEADER, AUDIO]));
    mock.method(axios, "get", async (url) => ({
      data: url.endsWith("/tracks")
        ? { items: [{ track: spotify("Record") }] }
        : { name: folderName },
    }));
    mock.method(process, "exit", () => {});
    await run({
      url: "https://open.spotify.com/playlist/abc",
      options: { yolo: true, findArtwork: apple().finder, ...options },
    });
    const tag = new MP3Tag(fs.readFileSync(file));
    tag.read();
    return tag.tags.album;
  }

  it("is the playlist name by default", async () => {
    // #when
    const album = await albumAfterRun();

    // #then
    assert.strictEqual(album, folderName);
  });

  it("is overridden by albumTag", async () => {
    // #when
    const album = await albumAfterRun({ albumTag: "Custom" });

    // #then
    assert.strictEqual(album, "Custom");
  });
});
