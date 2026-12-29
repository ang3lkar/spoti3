import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import fs from "fs";
import os from "os";
import path from "path";
import { parsePlist } from "../apple/plist.js";
import { readLibrary } from "../apple/index.js";

function element(value) {
  if (value === true) return "<true/>";
  if (typeof value === "number") return `<integer>${value}</integer>`;
  if (Array.isArray(value)) return `<array>${value.map(element).join("")}</array>`;
  if (typeof value === "object") {
    const entries = Object.entries(value).map(([k, v]) => `<key>${k}</key>${element(v)}`);
    return `<dict>\n${entries.join("\n")}\n</dict>`;
  }
  return `<string>${value}</string>`;
}

const plist = (value) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple Computer//DTD PLIST 1.0//EN" "x">\n<plist version="1.0">\n${element(value)}\n</plist>`;

const song = (Artist, Name, Album, extra = {}) => ({ Artist, Name, Album, ...extra });

const LIBRARY = {
  Tracks: {
    1: song("Alpha", "One", "First", { "Total Time": 200000 }),
    2: song("Beta", "Two", "Studio"),
    3: song("Beta", "TWO", "Live"),
    4: song("Gamma", "Three", "Third"),
    5: song("gamma", "three", "Third"),
    6: song("Delta", "Local", "Disk", { Location: "file:///tmp/a.mp3" }),
    7: song("Delta", "Clip", "Films", { "Music Video": true }),
  },
  Playlists: [
    {
      Name: "My Mix",
      "Playlist Items": [5, 6, 7, 3, 4].map((id) => ({ "Track ID": id })),
    },
  ],
};

describe("parsePlist", () => {
  it("parses nested containers, scalars and self-closing elements", () => {
    // #given
    const xml = `<plist version="1.0"><dict><key>a</key><array><integer>1</integer><string/><false/></array><key>b</key><string>1979</string><key>c</key><dict/></dict></plist>`;

    // #when
    const result = parsePlist(xml);

    // #then
    assert.deepStrictEqual(result, { a: [1, "", false], b: "1979", c: {} });
  });

  it("decodes named, decimal and hex entities once", () => {
    // #given
    const xml = `<plist><dict><key>R &#38; B</key><string>&amp; &lt;&gt;&quot;&apos; &#x26; &#38;lt;</string></dict></plist>`;

    // #when
    const result = parsePlist(xml);

    // #then
    assert.deepStrictEqual(result, { "R & B": `& <>"' & &lt;` });
  });

  it("rejects content that is not a complete plist", () => {
    // #given
    const xml = "<plist><dict><key>a</key>";

    // #when / #then
    assert.throws(() => parsePlist(xml), /Invalid plist/);
  });
});

describe("readLibrary", () => {
  let dir;
  let file;

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "apple-"));
    file = path.join(dir, "Library.xml");
    fs.writeFileSync(file, plist(LIBRARY));
  });

  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("reads all downloadable tracks, telling same-named ones apart by album", () => {
    // #when
    const { tracks } = readLibrary(file);

    // #then
    assert.deepStrictEqual(
      tracks.map((t) => t.fullTitle),
      ["Alpha - One", "Beta - Two (Studio)", "Beta - TWO (Live)", "Gamma - Three"]
    );
  });

  it("builds tracks without a videoId", () => {
    // #when
    const [track] = readLibrary(file).tracks;

    // #then
    assert.deepStrictEqual(
      {
        source: track.source,
        searchTitle: track.searchTitle,
        durationMs: track.durationMs,
        album: track.album,
        hasVideoId: "videoId" in track,
      },
      {
        source: "apple",
        searchTitle: "Alpha One",
        durationMs: 200000,
        album: { name: "First" },
        hasVideoId: false,
      }
    );
  });

  it("counts skipped local files, music videos and duplicates", () => {
    // #when
    const { stats } = readLibrary(file);

    // #then
    assert.deepStrictEqual(stats, { total: 7, local: 1, video: 1, duplicates: 1 });
  });

  it("keeps playlist order and library-wide names for a case-insensitive playlist name", () => {
    // #when
    const result = readLibrary(file, { playlist: "my MIX" });

    // #then
    assert.deepStrictEqual(
      { folderName: result.folderName, titles: result.tracks.map((t) => t.fullTitle) },
      { folderName: "My Mix", titles: ["Gamma - Three", "Beta - TWO (Live)"] }
    );
  });

  it("lists the available names for an unknown playlist", () => {
    assert.throws(
      () => readLibrary(file, { playlist: "Nope" }),
      /Playlist "Nope" not found\. Available playlists: My Mix/
    );
  });

  it("reports a missing file", () => {
    assert.throws(() => readLibrary(path.join(dir, "none.xml")), /File not found/);
  });

  it("rejects XML that is not a library", () => {
    // #given
    const other = path.join(dir, "other.xml");
    fs.writeFileSync(other, "<rss><channel/></rss>");

    // #when / #then
    assert.throws(() => readLibrary(other), /Not an Apple Music\/iTunes library/);
  });
});
