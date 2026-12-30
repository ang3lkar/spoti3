import { describe, it, beforeEach, after } from "node:test";
import assert from "node:assert";
import fs from "fs";
import os from "os";
import path from "path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "store-"));
process.env.PLAYLISTS_DIR = dir;

const { saveToFile, getPlaylistFileName } = await import("../file.js");

const playlist = { id: "abc", name: "My List", tracks: [{ id: "1", fullTitle: "Alpha - Song" }] };

after(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("saveToFile over an existing file", () => {
  let filename;

  beforeEach(() => {
    filename = getPlaylistFileName(playlist);
    fs.writeFileSync(filename, "old");
  });

  for (const [behaviour, options, expected] of [
    ["keeps it without force", {}, "old"],
    ["overwrites it with force", { force: true }, "1: Alpha - Song"],
  ]) {
    it(behaviour, async () => {
      // #when
      await saveToFile({ playlist, options });

      // #then
      assert.strictEqual(fs.readFileSync(filename, "utf8"), expected);
    });
  }
});
