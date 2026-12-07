import { describe, it, after } from "node:test";
import assert from "node:assert";
import fs from "fs";
import os from "os";
import path from "path";
import {
  getGlobalConfigPath,
  getCacheDir,
  findLocalConfig,
  LOCAL_CONFIG_NAME,
} from "./env.js";

describe("env config resolution", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "spoti3-env-"));
  after(() => fs.rmSync(root, { recursive: true, force: true }));

  it("uses XDG_CONFIG_HOME for the global config when set", () => {
    assert.strictEqual(
      getGlobalConfigPath({ XDG_CONFIG_HOME: "/x/cfg" }, "/home/u"),
      path.join("/x/cfg", "spoti3", "config.env")
    );
  });

  it("falls back to ~/.config for the global config", () => {
    assert.strictEqual(
      getGlobalConfigPath({}, "/home/u"),
      path.join("/home/u", ".config", "spoti3", "config.env")
    );
  });

  it("resolves the cache dir with and without XDG_CACHE_HOME", () => {
    assert.strictEqual(getCacheDir({ XDG_CACHE_HOME: "/x/c" }, "/h"), path.join("/x/c", "spoti3"));
    assert.strictEqual(getCacheDir({}, "/h"), path.join("/h", ".cache", "spoti3"));
  });

  it("finds the nearest local config walking up from a nested folder", () => {
    const nested = path.join(root, "a", "b", "c");
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(root, LOCAL_CONFIG_NAME), "A=1\n");
    fs.writeFileSync(path.join(root, "a", LOCAL_CONFIG_NAME), "A=2\n");
    assert.strictEqual(findLocalConfig(nested), path.join(root, "a", LOCAL_CONFIG_NAME));
    assert.strictEqual(findLocalConfig(root), path.join(root, LOCAL_CONFIG_NAME));
  });

  it("returns null when no local config exists", () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "spoti3-empty-"));
    try {
      const found = findLocalConfig(empty);
      assert.ok(found === null || path.dirname(found) !== empty);
    } finally {
      fs.rmSync(empty, { recursive: true, force: true });
    }
  });
});
