/**
 * Application Configuration
 */

import path from "path";

export const FOLDERS = {
  DOWNLOADS: "downloads",
  PLAYLISTS: "playlists",
};

function resolveFolder(envKey, defaultName) {
  return path.resolve(process.cwd(), process.env[envKey] || defaultName);
}

export const getDownloadsDir = () => resolveFolder("DOWNLOADS_DIR", FOLDERS.DOWNLOADS);
export const getPlaylistsDir = () => resolveFolder("PLAYLISTS_DIR", FOLDERS.PLAYLISTS);

export const SYMBOLS = {
  CHECK_MARK: "✔",
  FAIL_MARK: "✗",
};

export const LOGGING = {
  LEVELS: {
    error: 0,
    warn: 1,
    info: 3,
    debug: 4,
    trace: 5,
    silent: -999,
    verbose: 999,
  },
};
