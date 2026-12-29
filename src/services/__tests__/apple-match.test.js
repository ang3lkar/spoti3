import { describe, it } from "node:test";
import assert from "node:assert";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { searchCandidates } from "../apple/match.js";
import { artistsMatch } from "../apple/text.js";

function fakeSpawn({ stdout = "", stderr = "", code = 0, signal = null }) {
  const calls = [];
  const spawnFn = (command, args, options) => {
    calls.push({ command, args, options });
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stderr.end(stderr);
    child.stdout.end(stdout);
    setImmediate(() => child.emit("close", code, signal));
    return child;
  };
  return { spawnFn, calls };
}

describe("searchCandidates", () => {
  it("asks yt-dlp for ten results, the query being one argument without a shell", async () => {
    // #given
    const { spawnFn, calls } = fakeSpawn({ stdout: '{"id":"a"}\n{"id":"b"}\n' });

    // #when
    const result = await searchCandidates("A $(x); B", { spawnFn });

    // #then
    assert.deepStrictEqual(
      { result, args: calls[0].args, shell: calls[0].options.shell },
      {
        result: [{ id: "a" }, { id: "b" }],
        args: ["ytsearch10:A $(x); B", "--flat-playlist", "--dump-json", "--no-warnings"],
        shell: undefined,
      }
    );
  });

  it("rejects with the yt-dlp error", async () => {
    // #given
    const { spawnFn } = fakeSpawn({ stderr: "ERROR: network down\n", code: 1 });

    // #when / #then
    await assert.rejects(
      searchCandidates("q", { spawnFn, onFailure: () => {} }),
      /search failed: network down/
    );
  });

  it("marks an interrupted search", async () => {
    // #given
    const { spawnFn } = fakeSpawn({ code: null, signal: "SIGINT" });

    // #when / #then
    await assert.rejects(searchCandidates("q", { spawnFn }), { signal: "SIGINT" });
  });
});

describe("artistsMatch", () => {
  it("compares artist names ignoring case and diacritics", () => {
    assert.strictEqual(artistsMatch("Zoë feat. X", "ZOE"), true);
  });
});
