import { describe, it, after, mock } from "node:test";
import assert from "node:assert";
import fs from "fs";
import os from "os";
import path from "path";
import sharp from "sharp";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apple-art-"));
Object.assign(process.env, { NODE_ENV: "test", XDG_CACHE_HOME: dir });

const { createItunesClient } = await import("../apple/itunes.js");
const { createArtworkFinder } = await import("../apple/artwork.js");
const { logger } = await import("../../utils/logger.js");

after(() => fs.rmSync(dir, { recursive: true, force: true }));

const track = (overrides = {}) => ({
  name: "Song",
  artists: [{ name: "Alpha" }],
  album: { name: "Record" },
  ...overrides,
});

const release = (collectionName, extra = {}) => ({
  artistName: "Alpha",
  collectionName,
  artworkUrl100: `https://img/${encodeURIComponent(collectionName)}/100x100bb.jpg`,
  ...extra,
});

const artworkOf = (name) => release(name).artworkUrl100;

function memoryCache(entries = new Map()) {
  return { entries, read: (key) => entries.get(key), write: (key, value) => entries.set(key, value) };
}

/** A client on a fake clock; `reply` receives each request's params */
function itunes(reply, { cache = memoryCache() } = {}) {
  const requests = [];
  const waits = [];
  let clock = 0;
  const find = createItunesClient({
    cache,
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
    get: async (_url, { params }) => {
      requests.push(params);
      return { data: await reply(params) };
    },
  });
  return { find, requests, waits, cache };
}

const results = (...items) => () => ({ results: items });
const httpError = (status) => () => {
  throw Object.assign(new Error(`HTTP ${status}`), { response: { status } });
};

describe("iTunes album matching", () => {
  for (const [album, found] of [
    ["Record", "Record - Single"],
    ["Record", "Record - EP"],
    ["Record", "Record (Deluxe Edition)"],
    ["Record (2011 Remaster)", "Record"],
    ["÷", "÷"],
  ]) {
    it(`accepts "${found}" for "${album}"`, async () => {
      const { find } = itunes(results(release(found)));

      assert.strictEqual(await find(track({ album: { name: album } })), artworkOf(found));
    });
  }

  for (const [why, album, item] of [
    ["another album", "Record", release("Other Record")],
    ["another artist", "Record", release("Record", { artistName: "Beta" })],
    ["a live edition", "Record", release("Record (Live)")],
    ["another symbol album", "÷", release("+")],
  ]) {
    it(`rejects ${why}`, async () => {
      const { find } = itunes(results(item));

      assert.strictEqual(await find(track({ album: { name: album } })), null);
    });
  }

  it("prefers the exact album name over a suffix-stripped one", async () => {
    const { find } = itunes(results(release("Record (Deluxe)"), release("Record")));
    assert.strictEqual(await find(track()), artworkOf("Record"));
  });

  it("tries album then title, in the US then in Greece", async () => {
    const { find, requests } = itunes(results());

    await find(track({ albumArtist: "Various" }));

    assert.deepStrictEqual(
      requests.map(({ term, entity, country }) => `${country} ${entity} ${term}`),
      [
        "US album Various Record",
        "US song Alpha Song",
        "GR album Various Record",
        "GR song Alpha Song",
      ]
    );
  });

  it("matches on title when the album is Misc", async () => {
    const items = [release("Hits", { trackName: "Other" }), release("Some Album", { trackName: "Song" })];
    const { find } = itunes(results(...items));

    assert.strictEqual(await find(track({ album: { name: "Misc" } })), artworkOf("Some Album"));
  });
});

describe("iTunes caching and rate limit", () => {
  it("waits between real requests but not for cache hits", async () => {
    // #given
    const { find, requests, waits } = itunes(results());

    // #when
    await find(track());
    await find(track({ name: "Another Song" }));

    // #then
    assert.deepStrictEqual(
      { requests: requests.length, waits },
      { requests: 4, waits: [3000, 3000, 3000] }
    );
  });

  it("caches 'no match' on disk for later runs", async () => {
    // #given
    const first = createItunesClient({ get: async () => ({ data: { results: [] } }), sleep: async () => {} });
    await first(track());
    let calls = 0;
    const second = createItunesClient({
      get: async () => {
        calls += 1;
      },
    });

    // #when
    const url = await second(track());

    // #then
    assert.deepStrictEqual({ url, calls }, { url: null, calls: 0 });
  });

  for (const [why, reply] of [
    ["a server error", httpError(500)],
    ["a reply that is not JSON", () => "<html>"],
  ]) {
    it(`does not cache ${why}`, async () => {
      const { find, cache } = itunes(reply);

      await find(track());

      assert.deepStrictEqual({ cached: cache.entries.size }, { cached: 0 });
    });
  }

  for (const status of [403, 429]) {
    it(`backs off once on ${status}, then stops with a single warning`, async () => {
      // #given
      const warn = mock.method(logger, "warn", () => {});
      const { find, requests, waits, cache } = itunes(httpError(status));

      // #when
      await find(track());
      await find(track({ album: { name: "Second" } }));

      // #then
      const seen = { requests: requests.length, waits, warnings: warn.mock.callCount() };
      assert.deepStrictEqual(
        { ...seen, cached: cache.entries.size },
        { requests: 2, waits: [10000], warnings: 1, cached: 0 }
      );
      mock.restoreAll();
    });
  }

  it("still serves cached covers after being rate limited", async () => {
    // #given
    mock.method(logger, "warn", () => {});
    const { find } = itunes(({ term }) =>
      term.includes("Record") ? { results: [release("Record")] } : httpError(429)()
    );
    await find(track());
    await find(track({ album: { name: "Second" } }));

    // #then
    assert.strictEqual(await find(track()), artworkOf("Record"));
    mock.restoreAll();
  });
});

const image = (width, height, background = "#ffffff") =>
  sharp({ create: { width, height, channels: 3, background } });

/** A 16:9 white picture between black bars, like hqdefault */
async function letterboxed() {
  const picture = await image(480, 270).png().toBuffer();
  return image(480, 360, "#000000")
    .composite([{ input: picture, top: 45, left: 0 }])
    .jpeg()
    .toBuffer();
}

function finder(files, { cover = null } = {}) {
  const fetched = [];
  const find = createArtworkFinder({
    findCoverUrl: async () => cover,
    get: async (url) => {
      fetched.push(url);
      if (!(url in files)) throw new Error("404");
      return { data: files[url] };
    },
  });
  return { find, fetched };
}

const HQ = "https://i.ytimg.com/vi/vid/hqdefault.jpg";
const video = (thumbnails) => async () => ({ videoId: "vid", thumbnails });

async function describeImage(bytes) {
  const { format, width, height } = await sharp(Buffer.from(bytes)).metadata();
  return { format, width, height };
}

describe("cover images", () => {
  it("uses the large iTunes image as JPEG without searching for a video", async () => {
    // #given
    const png = await image(600, 600).png().toBuffer();
    const { find } = finder({ "https://a/600x600bb.jpg": png }, { cover: "https://a/100x100bb.jpg" });

    // #when
    const bytes = await find(track(), async () => assert.fail("no video needed"));

    // #then
    assert.deepStrictEqual(await describeImage(bytes), { format: "jpeg", width: 600, height: 600 });
  });

  it("falls back to the original iTunes URL", async () => {
    const small = await image(100, 100).jpeg().toBuffer();
    const { find } = finder({ "https://a/100x100bb.jpg": small }, { cover: "https://a/100x100bb.jpg" });

    const bytes = await find(track());

    assert.deepStrictEqual(await describeImage(bytes), { format: "jpeg", width: 100, height: 100 });
  });

  it("takes the largest thumbnail and crops it square", async () => {
    // #given
    const large = await image(720, 404).webp().toBuffer();
    const { find, fetched } = finder({ large });

    // #when
    const bytes = await find(
      track(),
      video([{ url: "small", width: 360, height: 202 }, { url: "large", width: 720, height: 404 }])
    );

    // #then
    assert.deepStrictEqual(
      { ...(await describeImage(bytes)), fetched },
      { format: "jpeg", width: 404, height: 404, fetched: ["large"] }
    );
  });

  it("cuts the black bars off hqdefault when there are no thumbnails", async () => {
    // #given
    const { find } = finder({ [HQ]: await letterboxed() });

    // #when
    const bytes = await find(track(), video([]));

    // #then
    const { data } = await sharp(Buffer.from(bytes)).raw().toBuffer({ resolveWithObject: true });
    assert.deepStrictEqual(
      { ...(await describeImage(bytes)), darkest: data.every((v) => v > 200) ? "light" : "dark" },
      { format: "jpeg", width: 270, height: 270, darkest: "light" }
    );
  });

  it("returns nothing for an error page served as an image", async () => {
    const { find } = finder({ [HQ]: Buffer.from("<html>Not found</html>") });

    assert.strictEqual(await find(track(), video([])), null);
  });
});
