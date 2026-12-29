import { describe, it, beforeEach, afterEach, after, mock } from "node:test";
import assert from "node:assert";
import fs from "fs";
import os from "os";
import path from "path";
import sharp from "sharp";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apple-update-"));
Object.assign(process.env, { NODE_ENV: "test", XDG_CACHE_HOME: dir });

const { updateCovers } = await import("../download/update-covers.js");
const { createItunesClient } = await import("../../services/apple/itunes.js");
const { fetchImage } = await import("../../services/apple/artwork.js");
const { parseTag } = await import("../tag/frames.js");
const { logger } = await import("../../utils/logger.js");

const NEW = await sharp({ create: { width: 60, height: 60, channels: 3, background: "#c33" } })
  .jpeg()
  .toBuffer();
const OLD = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const AUDIO = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(8000, 7)]);

const synchsafe = (size) => [21, 14, 7, 0].map((shift) => (size >> shift) & 0x7f);

function frame(version, id, body) {
  const header = Buffer.alloc(10);
  header.write(id, "latin1");
  if (version === 3) header.writeUInt32BE(body.length, 4);
  else header.set(synchsafe(body.length), 4);
  return Buffer.concat([header, body]);
}

const text = (value) => Buffer.from(`\0${value}`, "latin1");
const picture = (type, data) =>
  Buffer.concat([Buffer.from(`\0image/jpeg\0${String.fromCharCode(type)}d\0`, "latin1"), data]);

const TAGS = { TPE1: text("Alpha"), TALB: text("Record"), TIT2: text("Song") };
// Frames mp3tag.js would alter or refuse in one version or the other
const EXTRAS = { TSOP: text("Sort"), PRIV: Buffer.from("owner\0\x00\x01", "latin1") };

function mp3(name, { version = 3, tags = TAGS, pictures = [] } = {}) {
  const frames = [
    ...Object.entries({ ...tags, ...EXTRAS }).map(([id, body]) => frame(version, id, body)),
    ...pictures.map(([type, data]) => frame(version, "APIC", picture(type, data))),
  ];
  const body = Buffer.concat(frames);
  const header = Buffer.from([0x49, 0x44, 0x33, version, 0, 0, ...synchsafe(body.length)]);
  const file = path.join(folder, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([header, body, AUDIO]));
  return file;
}

function describeFile(file) {
  const { frames, audio } = parseTag(fs.readFileSync(file));
  const pictures = frames.filter(({ id }) => id === "APIC");
  return {
    others: frames.filter(({ id }) => id !== "APIC").map(({ raw }) => raw.toString("hex")),
    covers: pictures.map(({ raw }) =>
      raw.subarray(-NEW.length).equals(NEW) ? "new" : raw.subarray(-OLD.length).toString("hex")
    ),
    audioIntact: audio.equals(AUDIO),
  };
}

const release = {
  artistName: "Alpha",
  collectionName: "Record",
  artworkUrl100: "https://a/100x100bb.jpg",
};

function fakes({ reply = () => ({ results: [release] }), images = { large: NEW }, cache } = {}) {
  const requests = [];
  const entries = cache ?? new Map();
  const { lookup } = createItunesClient({
    rateLimitWarning: null,
    sleep: async () => {},
    cache: { read: (k) => entries.get(k), write: (k, v) => entries.set(k, v) },
    get: async (_url, { params }) => {
      requests.push(params);
      return { data: reply(params) };
    },
  });
  const files = {
    "https://a/600x600bb.jpg": images.large,
    "https://a/100x100bb.jpg": images.small,
  };
  const get = async (url) => {
    if (!files[url]) throw new Error("404");
    return { data: files[url] };
  };
  return { requests, cache: entries, lookup, getImage: (urls) => fetchImage(urls, { get }) };
}

const update = (paths, { dryRun, ...options } = {}) =>
  updateCovers({ paths, options: { dryRun, ...fakes(), ...options } });

const noResults = () => ({ results: [] });

let folder;
let count = 0;

beforeEach(() => {
  folder = path.join(dir, `case-${(count += 1)}`);
  fs.mkdirSync(folder);
});
afterEach(() => mock.restoreAll());
after(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("covers command", () => {
  for (const version of [3, 4]) {
    it(`replaces the cover of an ID3v2.${version} file, keeping the rest`, async () => {
      // #given
      const file = mp3("a.mp3", { version, pictures: [[3, OLD]] });
      const before = describeFile(file);

      // #when
      await update([file]);

      // #then
      assert.deepStrictEqual(describeFile(file), { ...before, covers: ["new"] });
    });
  }

  it("adds a cover and keeps pictures of other types", async () => {
    const file = mp3("a.mp3", { pictures: [[4, OLD]] });

    await update([file]);

    assert.deepStrictEqual(describeFile(file).covers, ["new", OLD.toString("hex")]);
  });

  it("leaves a file with the identical cover untouched", async () => {
    // #given
    const file = mp3("a.mp3");
    await update([file]);
    const written = fs.statSync(file).ino;

    // #when
    const { stats } = await update([file]);

    // #then
    assert.deepStrictEqual(
      { unchanged: stats.unchanged, sameFile: fs.statSync(file).ino === written },
      { unchanged: 1, sameFile: true }
    );
  });

  for (const [why, options] of [
    ["there is no match", { reply: noResults }],
    ["Apple fails", { reply: () => "<html>" }],
    ["the image fails", { images: {} }],
    ["only the small image loads for a file with a cover", { images: { small: NEW } }],
  ]) {
    it(`leaves the file byte-identical when ${why}`, async () => {
      const file = mp3("a.mp3", { pictures: [[3, OLD]] });
      const before = fs.readFileSync(file);

      await updateCovers({ paths: [file], options: fakes(options) });

      assert.deepStrictEqual(fs.readFileSync(file), before);
    });
  }

  it("tells no match and unavailable apart", async () => {
    // #given
    const file = mp3("a.mp3");

    // #when
    const none = await updateCovers({ paths: [file], options: fakes({ reply: noResults }) });
    const down = await updateCovers({ paths: [file], options: fakes({ reply: () => "" }) });

    // #then
    assert.deepStrictEqual(
      [none.stats, down.stats].map(({ noMatch, failed }) => ({ noMatch, failed })),
      [{ noMatch: 1, failed: 0 }, { noMatch: 0, failed: 1 }]
    );
  });

  it("writes nothing on a dry run", async () => {
    // #given
    const file = mp3("a.mp3");
    const before = fs.readFileSync(file);

    // #when
    const { stats } = await update([file], { dryRun: true });

    // #then
    assert.deepStrictEqual(
      { updated: stats.updated, intact: fs.readFileSync(file).equals(before) },
      { updated: 1, intact: true }
    );
  });

  it("scans folders recursively, skipping hidden and non-MP3 files", async () => {
    // #given
    mp3("a.mp3");
    mp3("sub/deeper/B.MP3");
    const hidden = mp3(".spoti3-part-abc.mp3");
    mp3(".hidden/c.mp3");
    fs.writeFileSync(path.join(folder, "notes.txt"), "x");
    const before = fs.readFileSync(hidden);

    // #when
    const { stats } = await update([folder]);

    // #then
    assert.deepStrictEqual(
      { updated: stats.updated, hiddenIntact: fs.readFileSync(hidden).equals(before) },
      { updated: 2, hiddenIntact: true }
    );
  });

  it("asks again about an album cached as having no match, once per run", async () => {
    // #given
    const { cache } = await (async () => {
      const first = fakes({ reply: noResults });
      await updateCovers({ paths: [mp3("a.mp3")], options: first });
      return first;
    })();
    mp3("b.mp3");
    const second = fakes({ cache });

    // #when
    const { stats } = await updateCovers({ paths: [folder], options: second });

    // #then
    assert.deepStrictEqual(
      { updated: stats.updated, requests: second.requests.length },
      { updated: 2, requests: 1 }
    );
  });

  it("stops at the rate limit and reports the files left", async () => {
    // #given
    const warn = mock.method(logger, "warn", () => {});
    mp3("a.mp3");
    mp3("b.mp3");
    const limited = () => {
      throw Object.assign(new Error("429"), { response: { status: 429 } });
    };

    // #when
    const { rateLimited } = await updateCovers({
      paths: [folder],
      options: fakes({ reply: limited }),
    });

    // #then
    assert.deepStrictEqual(
      { rateLimited, warnings: warn.mock.calls.map((call) => call.arguments[0]) },
      {
        rateLimited: true,
        warnings: [
          "Apple is rate limiting the iTunes Search API, stopping. Try again later.",
          "2 of 2 files were not processed",
        ],
      }
    );
  });

  for (const [why, tags] of [
    ["no artist", { TALB: text("Record"), TIT2: text("Song") }],
    ["neither album nor title", { TPE1: text("Alpha") }],
  ]) {
    it(`skips a file with ${why} without a request`, async () => {
      const options = fakes();

      const { stats } = await updateCovers({ paths: [mp3("a.mp3", { tags })], options });

      assert.deepStrictEqual(
        { skipped: stats.skipped, requests: options.requests.length },
        { skipped: 1, requests: 0 }
      );
    });
  }

  it("reads UTF-16 tags of either byte order", async () => {
    const utf16 = (value) =>
      Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(`${value}\0`, "utf16le")]);
    const bigEndian = (value) =>
      Buffer.concat([Buffer.from([1, 0xfe, 0xff]), Buffer.from(`${value}\0`, "utf16le").swap16()]);
    const options = fakes();
    const tags = { TPE1: utf16("Alpha"), TALB: bigEndian("Record") };

    await updateCovers({ paths: [mp3("a.mp3", { tags })], options });

    assert.strictEqual(options.requests[0].term, "Alpha Record");
  });

  for (const [why, paths, message] of [
    ["a missing path", () => [path.join(folder, "nope")], /Path not found/],
    ["a folder without MP3s", () => [folder], /No MP3 files found/],
  ]) {
    it(`rejects ${why}`, async () => {
      await assert.rejects(update(paths()), message);
    });
  }
});
