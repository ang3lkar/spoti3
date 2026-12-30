import { describe, it, beforeEach, afterEach, after, mock } from "node:test";
import assert from "node:assert";
import fs from "fs";
import os from "os";
import path from "path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apple-resume-"));

Object.assign(process.env, {
  NODE_ENV: "test",
  SPOTIFY_CLIENT_ID: "",
  SPOTIFY_CLIENT_SECRET: "",
  XDG_CONFIG_HOME: dir,
  DOWNLOADS_DIR: dir,
});

const { downloadTrackList } = await import("../download/playlist.js");
const { getTempName } = await import("../download/apple.js");
const { OUTCOME, downloadTrack } = await import("../download/track.js");

const track = (name, album = "Record") => ({
  source: "apple",
  name,
  artists: [{ name: "Alpha" }],
  album: { name: album },
  fullTitle: `Alpha - ${name}`,
  searchTitle: `Alpha ${name}`,
});

const MP3 = Buffer.concat([
  Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0xff, 0xfb, 0x90, 0x00]),
  Buffer.alloc(8192),
]);

const interrupt = () => Object.assign(new Error("Download interrupted"), { signal: "SIGINT" });

let folderName;
let folder;
let count = 0;

const at = (name) => path.join(folder, name);
const files = () => fs.readdirSync(folder).sort();
const failedLines = () => fs.readFileSync(at("failed.txt"), "utf8").trimEnd().split("\n");

const writes = (content) => async (name, _videoId, { cwd }) =>
  fs.writeFileSync(path.join(cwd, `${name}.mp3`), content);

const fakes = (overrides = {}) => ({
  yolo: true,
  findVideo: async () => ({ videoId: "vid" }),
  findArtwork: async () => null,
  download: writes(MP3),
  ...overrides,
});

const download = (song, overrides) =>
  downloadTrack({
    playlist: { folderName, tracks: [song] },
    track: song,
    tagOptions: { ordinal: 1 },
    downloadOptions: fakes(overrides),
  });

const downloadList = (tracks, overrides) =>
  downloadTrackList({
    playlist: { name: "Mix", folderName, tracks },
    options: fakes(overrides),
  });

const noMatch = async () => ({ videoId: null, reason: "nothing found" });

beforeEach(() => {
  folderName = `mix-${(count += 1)}`;
  folder = path.join(dir, folderName);
  fs.mkdirSync(folder);
  mock.method(process, "exit", (code) => {
    if (code === 130) throw new Error("exit 130");
  });
});

afterEach(() => mock.restoreAll());
after(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("library download files", () => {
  it("leaves only the tagged final file after success", async () => {
    // #when
    await download(track("One"));

    // #then
    assert.deepStrictEqual(files(), ["Alpha - One.mp3"]);
  });

  it("leaves nothing when interrupted during conversion", async () => {
    // #given
    const partial = async (name, id, options) => {
      await writes("partial")(name, id, options);
      throw interrupt();
    };

    // #when
    await assert.rejects(download(track("One"), { download: partial }), { signal: "SIGINT" });

    // #then
    assert.deepStrictEqual(files(), []);
  });

  it("counts a tagging failure as a failure with no file", async () => {
    // #when
    const { outcome } = await download(track("One"), { download: writes("not an mp3") });

    // #then
    assert.deepStrictEqual(
      { outcome, files: files() },
      { outcome: OUTCOME.DOWNLOAD_ERROR, files: [] }
    );
  });

  it("removes stale temporary files of the track and nothing else", async () => {
    // #given
    const temp = getTempName("Alpha - One");
    for (const name of [`${temp}.webm.part`, `${temp}.mp3`, `${temp}.ytdl`]) {
      fs.writeFileSync(at(name), "stale");
    }
    const kept = [".spoti3-part-mine.mp3", `${temp}-notes.txt`, "Alpha - One.webm.part"];
    kept.forEach((name) => fs.writeFileSync(at(name), "user"));

    // #when
    await download(track("One"), { findVideo: noMatch });

    // #then
    assert.deepStrictEqual(files(), [...kept].sort());
  });

  it("skips an existing file without any lookup or retagging", async () => {
    // #given
    fs.writeFileSync(at("Alpha - One.mp3"), "as it was");
    const untouched = async () => assert.fail("should not be called");

    // #when
    const { outcome } = await download(track("One"), {
      findVideo: untouched,
      findArtwork: untouched,
      download: untouched,
    });

    // #then
    assert.deepStrictEqual(
      { outcome, content: fs.readFileSync(at("Alpha - One.mp3"), "utf8") },
      { outcome: OUTCOME.SKIPPED, content: "as it was" }
    );
  });

  it("keeps the old file when a forced download fails", async () => {
    // #given
    fs.writeFileSync(at("Alpha - One.mp3"), "old");

    // #when
    await download(track("One"), { force: true, download: writes("broken") });

    // #then
    assert.strictEqual(fs.readFileSync(at("Alpha - One.mp3"), "utf8"), "old");
  });
});

describe("failed.txt", () => {
  it("lists artist, title, album and reason of each missing track", async () => {
    // #when
    await downloadList([track("One"), track("Two")], {
      findVideo: async (song) => (song.name === "Two" ? noMatch() : { videoId: "vid" }),
    });

    // #then
    assert.deepStrictEqual(failedLines(), ["Alpha\tTwo\tRecord\tnothing found"]);
  });

  it("records errors thrown while searching", async () => {
    // #when
    await downloadList([track("One")], {
      findVideo: async () => {
        throw new Error("search broke\nstack");
      },
    });

    // #then
    assert.deepStrictEqual(failedLines(), ["Alpha\tOne\tRecord\tsearch broke"]);
  });

  it("keeps entries for tracks an interrupted run did not reach", async () => {
    // #given
    fs.writeFileSync(at("failed.txt"), "Alpha\tThree\tRecord\tearlier\n");
    const findVideo = async (song) => {
      if (song.name === "Two") throw interrupt();
      return noMatch();
    };

    // #when
    await assert.rejects(
      downloadList([track("One"), track("Two"), track("Three")], { findVideo }),
      /exit 130/
    );

    // #then
    assert.deepStrictEqual(failedLines(), [
      "Alpha\tThree\tRecord\tearlier",
      "Alpha\tOne\tRecord\tnothing found",
    ]);
  });

  it("removes entries on success and on existing files, then deletes itself", async () => {
    // #given
    fs.writeFileSync(at("failed.txt"), "Alpha\tOne\tRecord\told\r\nalpha\t two \trecord\told\r\n");
    fs.writeFileSync(at("Alpha - Two.mp3"), MP3);

    // #when
    await downloadList([track("One"), track("Two")]);

    // #then
    assert.deepStrictEqual(files(), ["Alpha - One.mp3", "Alpha - Two.mp3"]);
  });

  it("replaces an entry and drops malformed lines", async () => {
    // #given
    fs.writeFileSync(at("failed.txt"), "my notes\n\nAlpha\tOne\tRecord\told\n");

    // #when
    await downloadList([track("One")], { findVideo: noMatch });

    // #then
    assert.deepStrictEqual(failedLines(), ["Alpha\tOne\tRecord\tnothing found"]);
  });

  it("does not abort the run when it cannot be read or written", async () => {
    // #given
    fs.mkdirSync(at("failed.txt"));

    // #when
    await downloadList([track("One"), track("Two")], {
      findVideo: async (song) => (song.name === "One" ? noMatch() : { videoId: "vid" }),
    });

    // #then
    assert.deepStrictEqual(files(), ["Alpha - Two.mp3", "failed.txt"]);
  });
});

describe("exit code of a list download", () => {
  const exitCodes = () => process.exit.mock.calls.map((call) => call.arguments[0]);

  it("is 1 when one track fails among successes", async () => {
    // #when
    await downloadList([track("One"), track("Two"), track("Three")], {
      findVideo: async (song) => (song.name === "Two" ? noMatch() : { videoId: "vid" }),
    });

    // #then
    assert.deepStrictEqual(exitCodes(), [1]);
  });

  it("is 0 when every track is downloaded or skipped", async () => {
    // #given
    fs.writeFileSync(at("Alpha - Two.mp3"), MP3);

    // #when
    await downloadList([track("One"), track("Two")]);

    // #then
    assert.deepStrictEqual(exitCodes(), [0]);
  });
});
