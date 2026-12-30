import { describe, it, before, after, mock } from "node:test";
import assert from "node:assert";
import fs from "fs";
import os from "os";
import path from "path";
import MP3Tag from "mp3tag.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apple-domain-"));

// Blank keys and an empty config home keep real credentials (and the network) out
Object.assign(process.env, {
  NODE_ENV: "test",
  SPOTIFY_CLIENT_ID: "",
  SPOTIFY_CLIENT_SECRET: "",
  XDG_CONFIG_HOME: dir,
  DOWNLOADS_DIR: path.join(dir, "downloads"),
});

const { setTags } = await import("../tag/index.js");
const { run } = await import("../index.js");
const { downloadTrack, OUTCOME } = await import("../download/track.js");
const { buildArgs } = await import("../convert/index.js");
const { getAppleTags } = await import("../../services/apple/tags.js");

function writeMp3(file, version = 4) {
  const header = Buffer.from([0x49, 0x44, 0x33, version, 0, 0, 0, 0, 0, 0]);
  const audio = Buffer.alloc(8192);
  audio.set([0xff, 0xfb, 0x90, 0x00]);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([header, audio]));
  return file;
}

function readTags(file) {
  const tag = new MP3Tag(fs.readFileSync(file));
  tag.read({ unsupported: true });
  return tag.tags.v2;
}

const appleTrack = {
  source: "apple",
  name: "Song",
  artists: [{ name: "Alpha" }],
  album: { name: "Record" },
  fullTitle: "Alpha - Song",
  searchTitle: "Alpha Song",
  albumArtist: "Various",
  genre: "Pop",
  year: 1999,
  discNumber: 1,
  discCount: 2,
  trackNumber: 7,
  trackCount: 12,
  composer: "Composer",
  compilation: true,
};

after(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("library tags", () => {
  for (const [version, yearFrame] of [[3, "TYER"], [4, "TDRC"]]) {
    it(`writes and reads back every field in ID3v2.${version}`, () => {
      // #given
      const file = writeMp3(path.join(dir, `v${version}.mp3`), version);
      const tags = {
        title: "Song",
        artist: "Alpha",
        album: "Record",
        artBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
        ...getAppleTags(appleTrack),
      };

      // #when
      setTags(file, tags);
      setTags(file, tags);

      // #then
      const v2 = readTags(file);
      assert.deepStrictEqual(
        {
          TRCK: v2.TRCK,
          TPOS: v2.TPOS,
          TPE2: v2.TPE2,
          TCON: v2.TCON,
          TCOM: v2.TCOM,
          year: v2[yearFrame],
          TCMP: v2.TCMP,
          pictures: v2.APIC.map((p) => p.type),
        },
        {
          TRCK: "7/12",
          TPOS: "1/2",
          TPE2: "Various",
          TCON: "Pop",
          TCOM: "Composer",
          year: "1999",
          TCMP: [[0, 0x31, 0]],
          pictures: [3],
        }
      );
    });
  }

  it("writes a track number without a count and omits absent fields", () => {
    // #given
    const file = writeMp3(path.join(dir, "bare.mp3"));

    // #when
    setTags(file, getAppleTags({ trackNumber: 3 }));

    // #then
    assert.deepStrictEqual(readTags(file), { TRCK: "3" });
  });

  it("puts the audio right after the declared end of the tag", () => {
    // #given
    const file = writeMp3(path.join(dir, "padding.mp3"));

    // #when
    setTags(file, { title: "Song" });

    // #then
    const bytes = fs.readFileSync(file);
    const size = bytes.subarray(6, 10).reduce((total, byte) => total * 128 + byte, 0);
    assert.deepStrictEqual([...bytes.subarray(10 + size, 12 + size)], [0xff, 0xfb]);
  });
});

describe("downloading a library", () => {
  let file;

  before(() => {
    file = path.join(dir, "Mine.xml");
    fs.writeFileSync(
      file,
      `<plist version="1.0"><dict><key>Tracks</key><dict><key>1</key><dict>
<key>Name</key><string>Song</string><key>Artist</key><string>Alpha</string>
<key>Album</key><string>Record</string><key>Track Number</key><integer>7</integer>
<key>Track Count</key><integer>12</integer></dict></dict></dict></plist>`
    );
  });

  it("keeps the album and track number from the XML", async () => {
    // #given
    const mp3 = path.join(dir, "downloads", "Mine", "Alpha - Song.mp3");
    const options = {
      yolo: true,
      findVideo: async () => ({ videoId: "vid" }),
      findArtwork: async () => null,
      download: async (name, _videoId, { cwd }) => writeMp3(path.join(cwd, `${name}.mp3`)),
    };
    mock.method(process, "exit", () => {});

    // #when
    await run({ url: file, options });
    mock.restoreAll();

    // #then
    const { TALB, TRCK } = readTags(mp3);
    assert.deepStrictEqual({ TALB, TRCK }, { TALB: "Record", TRCK: "7/12" });
  });

  it("overrides the XML album with albumTag", async () => {
    // #given
    const mp3 = path.join(dir, "downloads", "Mine", "Alpha - Song.mp3");
    const options = {
      yolo: true,
      force: true,
      albumTag: "Custom",
      findVideo: async () => ({ videoId: "vid" }),
      findArtwork: async () => null,
      download: async (name, _videoId, { cwd }) => writeMp3(path.join(cwd, `${name}.mp3`)),
    };
    mock.method(process, "exit", () => {});

    // #when
    await run({ url: file, options });
    mock.restoreAll();

    // #then
    assert.strictEqual(readTags(mp3).TALB, "Custom");
  });
});

describe("downloadTrack for a library track", () => {
  const playlist = { name: "Mine", folderName: "Missing", tracks: [appleTrack] };
  const download = (findVideo) =>
    downloadTrack({
      playlist,
      track: appleTrack,
      tagOptions: { ordinal: 1 },
      downloadOptions: { yolo: true, findVideo },
    });

  it("reports the reason when there is no confident match", async () => {
    // #when
    const result = await download(async () => ({ videoId: null, reason: "too long" }));

    // #then
    assert.deepStrictEqual(
      { outcome: result.outcome, reason: result.reason },
      { outcome: OUTCOME.NO_VIDEO_FOUND, reason: "too long" }
    );
  });

  it("reports a failed search as a download error", async () => {
    // #when
    const result = await download(async () => {
      throw new Error("yt-dlp search failed: boom");
    });

    // #then
    assert.deepStrictEqual(
      { outcome: result.outcome, reason: result.reason },
      { outcome: OUTCOME.DOWNLOAD_ERROR, reason: "yt-dlp search failed: boom" }
    );
  });

  it("lets an interrupted search propagate", async () => {
    // #given
    const interrupted = Object.assign(new Error("stop"), { signal: "SIGINT" });

    // #when / #then
    await assert.rejects(
      download(async () => {
        throw interrupted;
      }),
      { signal: "SIGINT" }
    );
  });
});

describe("yt-dlp output template", () => {
  it("escapes % in the filename", () => {
    // #when
    const args = buildArgs("100% Pure %(id)s", "vid", false);

    // #then
    assert.strictEqual(args[args.indexOf("-o") + 1], "100%% Pure %%(id)s.mp3");
  });
});
