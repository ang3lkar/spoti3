import crypto from "crypto";
import axios from "axios";
import { logger } from "../../utils/logger.js";
import { delay } from "../../utils/basic.js";
import { getCachePath, readCache, writeCache } from "../../utils/cache.js";
import { pickResult } from "./matching.js";

const SEARCH_URL = "https://itunes.apple.com/search";
const COUNTRIES = ["US", "GR"];
const MIN_GAP_MS = 3000; // the API allows about 20 requests a minute
const BACKOFF_MS = 10000;
const TIMEOUT_MS = 10000;

const rateLimited = () =>
  Object.assign(new Error("iTunes rate limit"), { rateLimited: true });

const diskCache = {
  path: (key) => getCachePath({ type: "itunes", value: key }),
  read: (key) => readCache(diskCache.path(key)),
  write: (key, value) => writeCache(diskCache.path(key), value),
};

function describeTrack(track) {
  const artist = track.artists.map((a) => a.name).join(" & ");
  const albumArtist = track.albumArtist || artist;
  const album = track.album?.name;
  return {
    artist,
    albumArtist,
    title: track.name,
    album: album && album.toLowerCase() !== "misc" ? album : null,
  };
}

// The version keeps entries made under older matching rules from being served
function cacheKey({ artist, albumArtist, title, album }) {
  const parts = album ? ["v2", "album", albumArtist, album] : ["v2", "title", artist, title];
  return crypto.createHash("md5").update(JSON.stringify(parts).toLowerCase()).digest("hex");
}

function searches(wanted) {
  const byTitle = { term: `${wanted.artist} ${wanted.title}`, entity: "song" };
  if (!wanted.album) return [byTitle];
  return [{ term: `${wanted.albumArtist} ${wanted.album}`, entity: "album" }, byTitle];
}

export function createItunesClient({
  get = axios.get,
  sleep = delay,
  now = Date.now,
  cache = diskCache,
  rateLimitWarning = "iTunes is rate limiting, using fallback covers for the rest of this run",
} = {}) {
  const memory = new Map();
  let queue = Promise.resolve();
  let lastRequest = -Infinity;
  let disabled = false;

  async function send(params) {
    if (disabled) throw rateLimited();

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const wait = lastRequest + MIN_GAP_MS - now();
      if (wait > 0) await sleep(wait);
      lastRequest = now();

      try {
        const { data } = await get(SEARCH_URL, {
          params: { ...params, media: "music", limit: 25 },
          timeout: TIMEOUT_MS,
        });
        if (!Array.isArray(data?.results)) throw new Error("Unexpected iTunes response");
        return data.results;
      } catch (err) {
        if (![403, 429].includes(err.response?.status)) throw err;
        if (attempt === 0) await sleep(BACKOFF_MS);
      }
    }

    disabled = true;
    if (rateLimitWarning) logger.warn(rateLimitWarning);
    throw rateLimited();
  }

  function request(params) {
    const result = queue.then(() => send(params));
    queue = result.catch(() => {});
    return result;
  }

  async function search(wanted) {
    for (const country of COUNTRIES) {
      for (const params of searches(wanted)) {
        const match = pickResult(wanted, await request({ ...params, country }));
        if (match) {
          const { artworkUrl100: url, artistName: artist, collectionName: album } = match;
          return { url, artist, album };
        }
      }
    }
    return { url: null };
  }

  function remember(key, entry) {
    memory.set(key, entry);
    try {
      cache.write(key, entry);
    } catch (err) {
      logger.debug(`Could not cache the iTunes result: ${err.message}`);
    }
  }

  /**
   * @param {object} track
   * @param {{ retryMisses?: boolean }} [options] Ask again about albums that an
   *   earlier run cached as having no match
   * @returns {Promise<{ status: "found"|"none"|"unavailable"|"rate-limited",
   *   url?: string, artist?: string, album?: string, error?: string }>}
   */
  async function lookup(track, { retryMisses = false } = {}) {
    const wanted = describeTrack(track);
    const key = cacheKey(wanted);

    const stored = memory.has(key) ? null : cache.read(key);
    const cached = memory.get(key) ?? (retryMisses && !stored?.url ? null : stored);
    if (cached) {
      memory.set(key, cached);
      return { status: cached.url ? "found" : "none", ...cached };
    }

    try {
      const entry = await search(wanted);
      remember(key, entry);
      return { status: entry.url ? "found" : "none", ...entry };
    } catch (err) {
      logger.debug(`iTunes search failed: ${err.message}`);
      return { status: err.rateLimited ? "rate-limited" : "unavailable", error: err.message };
    }
  }

  /** @returns {Promise<string|null>} The 100x100 artwork URL of the track's album */
  async function findCoverUrl(track) {
    const { url } = await lookup(track);
    return url ?? null;
  }

  return Object.assign(findCoverUrl, { lookup });
}
