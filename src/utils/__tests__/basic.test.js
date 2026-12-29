import { describe, it, mock } from "node:test";
import assert from "node:assert";
import https from "node:https";
import {
  titleToFriendlyName,
  delay,
  downloadImageToMemory,
  getOrdinalString,
  greekToLatin,
  detectImageProtocol,
  supportsInlineImages,
  buildKittyChunks,
  toSentenceCase,
  toTitleCase,
} from "../basic.js";
import { validateUrl } from "../validation.js";

describe("validateUrl", () => {
  for (const [input, source] of [
    ["./Library.xml", "apple"],
    ["/music/youtube.com mix/LIBRARY.XML", "apple"],
    ["https://open.spotify.com/track/abc", "spotify"],
    ["https://youtu.be/abc", "youtube"],
  ]) {
    it(`identifies ${input} as ${source}`, () => {
      assert.deepStrictEqual(validateUrl(input), { value: input, source });
    });
  }

  it("rejects anything else", () => {
    assert.throws(() => validateUrl("https://example.com/feed.xml"), /Invalid URL/);
  });
});

describe("basic.js utilities", () => {
  describe("titleToFriendlyName", () => {
    it("should convert a playlist name to a friendly filename", () => {
      const playlist = {
        id: "123abc",
        name: "My Awesome Playlist! 🎵",
      };

      const result = titleToFriendlyName(playlist);
      assert.strictEqual(result, "My-Awesome-Playlist-123abc");
    });

    it("should handle special characters and emojis", () => {
      const playlist = {
        id: "xyz789",
        name: "🎸 Rock & Roll 🤘 (2024)",
      };

      const result = titleToFriendlyName(playlist);
      assert.strictEqual(result, "-Rock-Roll-2024-xyz789");
    });

    it("should handle empty playlist name", () => {
      const playlist = {
        id: "empty123",
        name: "",
      };

      const result = titleToFriendlyName(playlist);
      assert.strictEqual(result, "-empty123");
    });
  });

  describe("delay", () => {
    it("should delay execution for the specified time", async () => {
      const startTime = Date.now();
      const delayTime = 100;

      await delay(delayTime);

      const endTime = Date.now();
      const elapsedTime = endTime - startTime;

      assert.ok(
        elapsedTime >= delayTime,
        `Expected delay of at least ${delayTime}ms, got ${elapsedTime}ms`
      );
    });
  });

  describe("downloadImageToMemory", () => {
    it("should download an image and return a buffer", async () => {
      // Mock data
      const mockImageData = Buffer.from("fake image data");
      const mockUrl = "https://example.com/image.jpg";

      // Mock the https.get function
      const mockGet = mock.method(https, "get", (url, callback) => {
        // Create a mock response object
        const mockResponse = {
          on: (event, handler) => {
            if (event === "data") {
              handler(mockImageData);
            } else if (event === "end") {
              handler();
            }
          },
        };

        // Call the callback with the mock response
        callback(mockResponse);

        // Return a mock request object
        return {
          on: (_event, _handler) => {
            // No error in this test case
          },
        };
      });

      const result = await downloadImageToMemory(mockUrl);

      // Verify the result
      assert.ok(Buffer.isBuffer(result), "Result should be a Buffer");
      assert.strictEqual(
        result.toString(),
        mockImageData.toString(),
        "Buffer content should match mock data"
      );

      // Verify the mock was called correctly
      assert.strictEqual(
        mockGet.mock.calls.length,
        1,
        "https.get should be called once"
      );
      assert.strictEqual(
        mockGet.mock.calls[0].arguments[0],
        mockUrl,
        "https.get should be called with the correct URL"
      );
    });

    it("should handle HTTP errors", async () => {
      const mockUrl = "https://example.com/error.jpg";
      const mockError = new Error("Network error");

      // Mock the https.get function to simulate an error
      mock.method(https, "get", () => {
        return {
          on: (event, handler) => {
            if (event === "error") {
              handler(mockError);
            }
          },
        };
      });

      // Verify that the function rejects with the error
      await assert.rejects(
        downloadImageToMemory(mockUrl),
        mockError,
        "Function should reject with the network error"
      );
    });
  });

  describe("getOrdinalString", () => {
    it("should return a zero-padded ordinal string", () => {
      assert.strictEqual(getOrdinalString(0, 1), "0");
      assert.strictEqual(getOrdinalString(1, 2), "1");
      assert.strictEqual(getOrdinalString(2, 3), "2");
      assert.strictEqual(getOrdinalString(9, 10), "09");
    });
  });

  describe("greekToLatin", () => {
    it("should transliterate a common word", () => {
      assert.strictEqual(greekToLatin("Ελλάδα"), "Ellada");
    });

    it("should map final sigma to s", () => {
      assert.strictEqual(greekToLatin("Νίκος"), "Nikos");
    });

    it("should keep multi-character mappings fully uppercase in all-caps text", () => {
      assert.strictEqual(greekToLatin("ΘΕΣΣΑΛΟΝΙΚΗ"), "THESSALONIKI");
    });

    it("should title-case multi-character mappings otherwise", () => {
      assert.strictEqual(greekToLatin("Θεσσαλονίκη"), "Thessaloniki");
    });

    it("should handle the ου digraph instead of mapping it letter by letter", () => {
      assert.strictEqual(greekToLatin("Πουλόπουλος"), "Poulopoulos");
    });

    it("should pass through Latin, digits and punctuation untouched", () => {
      assert.strictEqual(
        greekToLatin("Remix - Καλοκαίρι 2024"),
        "Remix - Kalokairi 2024"
      );
    });

    it("should be idempotent", () => {
      const once = greekToLatin("Θεσσαλονίκη - Πουλόπουλος 2024");
      assert.strictEqual(greekToLatin(once), once);
    });

    it("should return non-string input unchanged", () => {
      assert.strictEqual(greekToLatin(null), null);
      assert.strictEqual(greekToLatin(undefined), undefined);
    });

    it("should return empty input unchanged", () => {
      assert.strictEqual(greekToLatin(""), "");
    });

    it("should not leave any Greek codepoints behind", () => {
      const greekRange = /[Ͱ-Ͽἀ-῿]/;
      for (const sample of [
        "Ελλάδα",
        "ΘΕΣΣΑΛΟΝΙΚΗ",
        "Πουλόπουλος",
        "Remix - Καλοκαίρι 2024",
      ]) {
        assert.ok(!greekRange.test(greekToLatin(sample)));
      }
    });
  });

  describe("detectImageProtocol", () => {
    const cases = [
      [{ TERM_PROGRAM: "iTerm.app", TERM: "xterm-256color" }, "iterm"],
      [{ TERM_PROGRAM: "WezTerm", TERM: "xterm-256color" }, "iterm"],
      [{ TERM_PROGRAM: "ghostty", TERM: "xterm-256color" }, "kitty"],
      [{ TERM_PROGRAM: "herdr", TERM: "xterm-256color" }, "kitty"],
      [{ TERM_PROGRAM: "rex", TERM: "xterm-256color" }, "kitty"],
      [{ TERM_PROGRAM: "", TERM: "xterm-ghostty" }, "kitty"],
      [{ TERM_PROGRAM: "", TERM: "xterm-kitty" }, "kitty"],
      [{ TERM_PROGRAM: "Apple_Terminal", TERM: "xterm-256color" }, null],
      [{ TERM_PROGRAM: "", TERM: "" }, null],
    ];

    for (const [env, expected] of cases) {
      it(`returns ${expected} for ${JSON.stringify(env)}`, () => {
        const saved = { ...process.env };
        try {
          process.env.TERM_PROGRAM = env.TERM_PROGRAM;
          process.env.TERM = env.TERM;
          assert.strictEqual(detectImageProtocol(), expected);
          assert.strictEqual(supportsInlineImages(), expected !== null);
        } finally {
          process.env.TERM_PROGRAM = saved.TERM_PROGRAM;
          process.env.TERM = saved.TERM;
          if (saved.TERM_PROGRAM === undefined) delete process.env.TERM_PROGRAM;
          if (saved.TERM === undefined) delete process.env.TERM;
        }
      });
    }
  });

  describe("buildKittyChunks", () => {
    it("returns a single chunk with m=0", () => {
      const chunks = buildKittyChunks("abcd", 20);
      assert.deepStrictEqual(chunks, ["\x1b_Ga=T,f=100,c=20,m=0;abcd\x1b\\"]);
    });

    it("splits into ordered chunks of at most 4096 chars", () => {
      const data = "a".repeat(4096) + "b".repeat(4096) + "c".repeat(10);
      const chunks = buildKittyChunks(data, 30);
      assert.strictEqual(chunks.length, 3);
      assert.strictEqual(
        chunks[0],
        `\x1b_Ga=T,f=100,c=30,m=1;${"a".repeat(4096)}\x1b\\`
      );
      assert.strictEqual(chunks[1], `\x1b_Gm=1;${"b".repeat(4096)}\x1b\\`);
      assert.strictEqual(chunks[2], `\x1b_Gm=0;${"c".repeat(10)}\x1b\\`);
    });

    it("marks an exactly-4096-char payload as a single final chunk", () => {
      const chunks = buildKittyChunks("x".repeat(4096));
      assert.strictEqual(chunks.length, 1);
      assert.ok(chunks[0].startsWith("\x1b_Ga=T,f=100,c=20,m=0;"));
    });
  });

  describe("toSentenceCase", () => {
    it("lowercases the string and uppercases the first character", () => {
      assert.strictEqual(toSentenceCase("THE WEEKND"), "The weeknd");
      assert.strictEqual(
        toSentenceCase("Blinding LIGHTS (Official Video)"),
        "Blinding lights (official video)"
      );
    });

    it("returns empty, null, undefined and non-string values unchanged", () => {
      assert.strictEqual(toSentenceCase(""), "");
      assert.strictEqual(toSentenceCase(null), null);
      assert.strictEqual(toSentenceCase(undefined), undefined);
      assert.strictEqual(toSentenceCase(42), 42);
    });
  });

  describe("toTitleCase", () => {
    it("capitalizes the first letter of every word and lowercases the rest", () => {
      // #given
      const input = "THE WEEKND";
      // #when
      const result = toTitleCase(input);
      // #then
      assert.strictEqual(result, "The Weeknd");
    });

    it("does not start a new word after an apostrophe-separated single letter", () => {
      // #given
      const input = "guns n' roses";
      // #when
      const result = toTitleCase(input);
      // #then
      assert.strictEqual(result, "Guns N' Roses");
    });

    it("capitalizes after hyphens", () => {
      // #given
      const input = "jay-z";
      // #when
      const result = toTitleCase(input);
      // #then
      assert.strictEqual(result, "Jay-Z");
    });

    it("capitalizes after slashes", () => {
      // #given
      const input = "ac/dc";
      // #when
      const result = toTitleCase(input);
      // #then
      assert.strictEqual(result, "Ac/Dc");
    });

    it("handles Greek text", () => {
      // #given
      const input = "ΒΑΣΙΛΗΣ ΠΑΠΑΚΩΝΣΤΑΝΤΙΝΟΥ";
      // #when
      const result = toTitleCase(input);
      // #then
      assert.strictEqual(result, "Βασιλης Παπακωνσταντινου");
    });

    it("returns empty string unchanged", () => {
      // #given
      const input = "";
      // #when
      const result = toTitleCase(input);
      // #then
      assert.strictEqual(result, "");
    });

    it("returns null unchanged", () => {
      // #given
      const input = null;
      // #when
      const result = toTitleCase(input);
      // #then
      assert.strictEqual(result, null);
    });

    it("returns undefined unchanged", () => {
      // #given
      const input = undefined;
      // #when
      const result = toTitleCase(input);
      // #then
      assert.strictEqual(result, undefined);
    });

    it("returns non-string values unchanged", () => {
      // #given
      const input = 42;
      // #when
      const result = toTitleCase(input);
      // #then
      assert.strictEqual(result, 42);
    });
  });
});
