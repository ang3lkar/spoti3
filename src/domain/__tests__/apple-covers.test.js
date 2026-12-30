import { describe, it, beforeEach, afterEach, after, mock } from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import MP3Tag from "mp3tag.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apple-covers-"));
Object.assign(process.env, { NODE_ENV: "test", XDG_CACHE_HOME: dir, DOWNLOADS_DIR: dir });

const { run } = await import("../index.js");
const { setTags, addCover, hasPicture } = await import("../tag/index.js");
const { createArtworkFinder } = await import("../../services/apple/artwork.js");

const HEADER = Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]);
const FRAMES = Buffer.concat([
  Buffer.from([0xff, 0xfb, 0x90, 0x00]),
  Buffer.from(Array.from({ length: 8000 }, (_, i) => i % 251)),
]);
const ID3V1 = Buffer.from("TAG".padEnd(128, "x"));
const AUDIO = Buffer.concat([FRAMES, ID3V1]);
const COVER = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

const library = path.join(dir, "Mine.xml");
const entry = (id, name) =>
  `<key>${id}</key><dict><key>Name</key><string>${name}</string><key>Artist</key><string>Alpha</string></dict>`;
fs.writeFileSync(
  library,
  `<plist version="1.0"><dict><key>Tracks</key><dict>${["Bare", "Pictured", "Uncovered", "Absent"]
    .map((name, i) => entry(i + 1, name))
    .join("")}</dict></dict></plist>`
);

const folder = path.join(dir, "Mine");
const file = (name) => path.join(folder, `Alpha - ${name}.mp3`);

function writeTagged(name, extra = {}) {
  fs.writeFileSync(file(name), Buffer.concat([HEADER, FRAMES]));
  setTags(file(name), {
    title: name,
    artist: "Alpha",
    genre: "Pop",
    year: "2001",
    compilation: true,
    ...extra,
  });
  fs.appendFileSync(file(name), ID3V1); // setTags would have stripped it
}

function readFrames(name) {
  const tag = new MP3Tag(fs.readFileSync(file(name)));
  tag.read({ unsupported: true });
  return tag.tags.v2;
}

function audioOf(name) {
  const bytes = fs.readFileSync(file(name));
  const size = bytes.subarray(6, 10).reduce((total, byte) => total * 128 + byte, 0);
  return bytes.subarray(10 + size);
}

const covers = (options = {}) =>
  run({
    url: library,
    options: {
      covers: true,
      yolo: true,
      findArtwork: async (track) => (track.name === "Uncovered" ? null : COVER),
      download: async () => assert.fail("must not download"),
      ...options,
    },
  });

beforeEach(() => {
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder);
  writeTagged("Bare");
  writeTagged("Pictured", { artBytes: new Uint8Array([9, 9, 9]) });
  writeTagged("Uncovered");
  mock.method(process, "exit", () => {});
});

afterEach(() => mock.restoreAll());
after(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("--covers", () => {
  it("adds a picture and keeps the other frames, TCMP included", async () => {
    // #given
    const before = readFrames("Bare");

    // #when
    await covers();

    // #then
    const { APIC, ...rest } = readFrames("Bare");
    assert.deepStrictEqual(
      { rest, picture: [...APIC[0].data] },
      { rest: before, picture: [...COVER] }
    );
  });

  it("leaves the audio bytes identical", async () => {
    await covers();

    assert.deepStrictEqual(audioOf("Bare"), AUDIO);
  });

  it("touches no other file and downloads nothing", async () => {
    // #given
    const untouched = ["Pictured", "Uncovered"].map((name) => fs.readFileSync(file(name)));

    // #when
    await covers();

    // #then
    assert.deepStrictEqual(
      {
        contents: ["Pictured", "Uncovered"].map((name) => fs.readFileSync(file(name))),
        files: fs.readdirSync(folder).sort(),
      },
      {
        contents: untouched,
        files: ["Alpha - Bare.mp3", "Alpha - Pictured.mp3", "Alpha - Uncovered.mp3"],
      }
    );
  });

  it("does not alter failed.txt", async () => {
    // #given
    const failed = path.join(folder, "failed.txt");
    const content = "note\nAlpha\tBare\t\told reason\n";
    fs.writeFileSync(failed, content);

    // #when
    await covers();

    // #then
    assert.strictEqual(fs.readFileSync(failed, "utf8"), content);
  });

  it("searches YouTube once, only for tracks iTunes cannot cover", async () => {
    // #given
    const searched = [];
    const findArtwork = createArtworkFinder({
      findCoverUrl: async (track) => (track.name === "Bare" ? "https://a/100x100bb.jpg" : null),
      get: async () => {
        throw new Error("offline");
      },
    });

    // #when
    await covers({
      findArtwork,
      findVideo: async (track) => {
        searched.push(track.name);
        throw new Error("yt-dlp search failed");
      },
    });

    // #then
    assert.deepStrictEqual(searched, ["Bare", "Uncovered"]);
  });

  it("is rejected for a Spotify URL", async () => {
    await assert.rejects(
      run({ url: "https://open.spotify.com/track/abc", options: { covers: true } }),
      /--covers only works with an Apple Music library/
    );
  });
});

describe("--covers exit code", () => {
  const exitCodes = () => process.exit.mock.calls.map((call) => call.arguments[0]);

  it("is 1 when a file cannot be updated", async () => {
    // #given: no ID3v2 tag to put the cover in
    fs.writeFileSync(file("Bare"), AUDIO);

    // #when
    await covers();

    // #then
    assert.deepStrictEqual(exitCodes(), [1]);
  });

  it("is 0 when covers are added, present, not found or not downloaded", async () => {
    await covers();

    assert.deepStrictEqual(exitCodes(), [0]);
  });
});

describe("covers command exit code", () => {
  const cli = fileURLToPath(new URL("../../cli/index.js", import.meta.url));

  // Neither file gets as far as an Apple lookup
  for (const [behaviour, bytes, expected] of [
    ["is 1 when a file fails", Buffer.from([0x49, 0x44, 0x33, 2, 0, 0, 0, 0, 0, 0]), 1],
    ["is 0 when a file is skipped", AUDIO, 0],
  ]) {
    it(behaviour, () => {
      // #given
      const target = path.join(folder, "case.mp3");
      fs.writeFileSync(target, bytes);

      // #when
      const { status } = spawnSync(process.execPath, [cli, "covers", target], {
        cwd: dir,
        env: { ...process.env, XDG_CONFIG_HOME: dir },
      });

      // #then
      assert.strictEqual(status, expected);
    });
  }
});

describe("addCover", () => {
  it("counts a picture of any type as existing", () => {
    // #given: a single APIC of type 4, the back cover
    const body = Buffer.from("\0image/jpeg\0\x04\0x", "latin1");
    const apic = Buffer.concat([
      Buffer.from("APIC"),
      Buffer.from([0, 0, 0, body.length, 0, 0]),
      body,
    ]);
    const header = Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, apic.length]);
    const source = path.join(folder, "back.mp3");
    fs.writeFileSync(source, Buffer.concat([header, apic, AUDIO]));

    // #when / #then
    assert.deepStrictEqual({ pictured: hasPicture(source) }, { pictured: true });
  });

  it("reports a file without an ID3v2 tag and writes nothing", () => {
    // #given
    const source = path.join(folder, "plain.mp3");
    const target = path.join(folder, "out.mp3");
    fs.writeFileSync(source, AUDIO);

    // #when / #then
    assert.throws(() => addCover(source, target, COVER), /no ID3v2 tag/);
    assert.deepStrictEqual({ written: fs.existsSync(target) }, { written: false });
  });
});
