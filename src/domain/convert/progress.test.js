import { describe, it } from "node:test";
import assert from "node:assert";
import { parseProgressLine, formatProgress, createProgressRenderer } from "./progress.js";

describe("parseProgressLine", () => {
  it("parses a template line", () => {
    assert.deepStrictEqual(parseProgressLine("dl| 45.3%|11.68MiB|9.69MiB/s"), {
      phase: "download",
      percent: 45.3,
      size: "11.68MiB",
      speed: "9.69MiB/s",
    });
  });

  it("parses a default yt-dlp line", () => {
    assert.deepStrictEqual(
      parseProgressLine("[download]  45.3% of 11.68MiB at 9.69MiB/s"),
      { phase: "download", percent: 45.3, size: "11.68MiB", speed: "9.69MiB/s" }
    );
  });

  it("handles estimated sizes", () => {
    const event = parseProgressLine("[download]  10.0% of ~ 5.00MiB at 1.00MiB/s");
    assert.strictEqual(event.size, "5.00MiB");
  });

  it("returns null for N/A or Unknown values", () => {
    assert.strictEqual(parseProgressLine("dl| 1.0%|N/A|Unknown B/s").size, null);
    assert.strictEqual(parseProgressLine("dl| 1.0%|1MiB|Unknown B/s").speed, null);
    assert.strictEqual(parseProgressLine("dl| 1.0%|1MiB|N/A").speed, null);
  });

  it("detects the convert phase", () => {
    assert.deepStrictEqual(
      parseProgressLine("[ExtractAudio] Destination: a.mp3"),
      { phase: "convert" }
    );
  });

  it("returns null for unrelated lines", () => {
    assert.strictEqual(parseProgressLine("[youtube] Extracting URL"), null);
  });
});

describe("formatProgress", () => {
  it("formats download progress", () => {
    assert.strictEqual(
      formatProgress({ phase: "download", percent: 45.3, size: "11.68MiB", speed: "9.69MiB/s" }),
      "Downloading 45% of 11.68MiB at 9.69MiB/s"
    );
  });

  it("omits missing size and speed", () => {
    assert.strictEqual(
      formatProgress({ phase: "download", percent: 5, size: null, speed: null }),
      "Downloading 5%"
    );
  });

  it("formats the convert phase", () => {
    assert.strictEqual(formatProgress({ phase: "convert" }), "Converting");
  });

  it("formats the starting phase", () => {
    assert.strictEqual(formatProgress({ phase: "starting" }), "Starting download…");
  });
});

function fakeStream(isTTY) {
  const writes = [];
  return { isTTY, writes, write: (text) => writes.push(text) };
}

describe("createProgressRenderer", () => {
  it("writes the starting line immediately on a TTY", () => {
    // #given
    const stream = fakeStream(true);
    const renderer = createProgressRenderer(stream);

    // #when
    renderer.start();
    renderer.clear();

    // #then
    assert.match(stream.writes[0], /Starting download…/);
  });

  it("stops redrawing after clear", (t) => {
    // #given
    t.mock.timers.enable({ apis: ["setInterval"] });
    const stream = fakeStream(true);
    const renderer = createProgressRenderer(stream);
    renderer.start();
    t.mock.timers.tick(80);
    renderer.clear();
    const writesAfterClear = stream.writes.length;

    // #when
    t.mock.timers.tick(500);

    // #then
    assert.strictEqual(stream.writes.length, writesAfterClear);
  });

  it("writes nothing on a non-TTY stream", (t) => {
    // #given
    t.mock.timers.enable({ apis: ["setInterval"] });
    const stream = fakeStream(false);
    const renderer = createProgressRenderer(stream);

    // #when
    renderer.start();
    t.mock.timers.tick(500);
    renderer.clear();

    // #then
    assert.deepStrictEqual(stream.writes, []);
  });
});
