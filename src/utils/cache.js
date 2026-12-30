import fs from "fs";
import path from "path";
import crypto from "crypto";
import { getCacheDir } from "../config/env.js";

const CACHE_DIR = getCacheDir();

/**
 * Ensure the cache directory exists
 */
function ensureCacheDir() {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }
}

/** Playlists change, so they are never cached; tests never cache anything */
export function isCacheDisabled({ type }, { disableCache } = {}) {
  return type === "playlist" || process.env.NODE_ENV === "test" || Boolean(disableCache);
}

/**
 * Get the cache file path for an ID object (YouTube or Spotify)
 *
 * @param {object} id { type: string, value: string }
 * @param {string} suffix Optional suffix to differentiate cache types (e.g., 'details', 'tracks')
 * @returns {string} Cache file path
 */
export function getCachePath(id, suffix = "") {
  ensureCacheDir();
  const { type, value } = id;
  const filename = suffix
    ? `${type}_${value}_${suffix}.json`
    : `${type}_${value}.json`;
  return path.join(CACHE_DIR, filename);
}

/**
 * Read data from cache
 *
 * @param {string} cachePath Path to cache file
 * @returns {object|null} Cached data or null if not found
 */
export function readCache(cachePath) {
  try {
    if (fs.existsSync(cachePath)) {
      const data = fs.readFileSync(cachePath, "utf8");
      return JSON.parse(data);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Write data to cache as pretty-formatted JSON
 *
 * @param {string} cachePath Path to cache file
 * @param {*} data Data to cache
 */
export function writeCache(cachePath, data) {
  ensureCacheDir();
  const json = JSON.stringify(data, null, 2);
  fs.writeFileSync(cachePath, json, "utf8");
}

/**
 * Get the cache file path for a Spotify search query
 *
 * @param {string} normalizedQuery Normalized search query string
 * @returns {string} Cache file path
 */
export function getSpotifySearchCachePath(normalizedQuery) {
  ensureCacheDir();
  // Create a hash of the query for a unique, safe filename
  const hash = crypto
    .createHash("md5")
    .update(normalizedQuery.toLowerCase().trim())
    .digest("hex");
  const filename = `spotify_search_${hash}.json`;
  return path.join(CACHE_DIR, filename);
}
