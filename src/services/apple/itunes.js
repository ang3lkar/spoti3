import crypto from "crypto";
import axios from "axios";
import { logger } from "../../utils/logger.js";
import { delay } from "../../utils/basic.js";
import { getCachePath, readCache, writeCache } from "../../utils/cache.js";
import { artistsMatch, getWords } from "./text.js";

const SEARCH_URL = "https://itunes.apple.com/search";
const COUNTRIES = ["US", "GR"];
const MIN_GAP_MS = 3000; // the API allows about 20 requests a minute
const BACKOFF_MS = 10000;
const TIMEOUT_MS = 10000;
const EDITION = /\s*[([][^()[\]]*\b(deluxe|remaster(ed)?|edition|expanded|anniversary)\b[^()[\]]*[)\]]/gi;
const RELEASE_TYPE = /\s*-\s*(single|ep)\s*$/i;

const normalize = (text) => getWords(text).join(" ") || (text ?? "").trim().toLowerCase();
const stripSuffixes = (text) => (text ?? "").replace(EDITION, "").replace(RELEASE_TYPE, "");

const sameName = (a, b) => normalize(a) !== "" && normalize(a) === normalize(b);
const sameBaseName = (a, b) => sameName(stripSuffixes(a), stripSuffixes(b));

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

function artistAccepted({ artist, albumArtist }, found) {
  return [albumArtist, artist].some(
    (expected) => artistsMatch(expected, found) || sameName(expected, found)
  );
}

function pickResult(wanted, results) {
  const candidates = results.filter(
    (result) => result.artworkUrl100 && artistAccepted(wanted, result.artistName)
  );
  if (!wanted.album) {
    return candidates.find((result) => sameBaseName(result.trackName, wanted.title));
  }
  return (
    candidates.find((result) => sameName(result.collectionName, wanted.album)) ??
    candidates.find((result) => sameBaseName(result.collectionName, wanted.album))
  );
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
} = {}) {
  const memory = new Map();
  let queue = Promise.resolve();
  let lastRequest = -Infinity;
  let disabled = false;

  async function send(params) {
    if (disabled) throw new Error("iTunes search is disabled for this run");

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
    logger.warn("iTunes is rate limiting, using video thumbnails as covers for the rest of this run");
    throw new Error("iTunes rate limit");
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
        if (match) return match.artworkUrl100;
      }
    }
    return null;
  }

  function remember(key, entry) {
    memory.set(key, entry);
    try {
      cache.write(key, entry);
    } catch (err) {
      logger.debug(`Could not cache the iTunes result: ${err.message}`);
    }
  }

  /** @returns {Promise<string|null>} The 100x100 artwork URL of the track's album */
  return async function findCoverUrl(track) {
    const wanted = describeTrack(track);
    const parts = [wanted.albumArtist, wanted.album ?? `title:${wanted.title}`];
    const key = crypto.createHash("md5").update(JSON.stringify(parts).toLowerCase()).digest("hex");

    const cached = memory.get(key) ?? cache.read(key);
    if (cached) {
      memory.set(key, cached);
      return cached.url;
    }

    try {
      const url = await search(wanted);
      remember(key, { url });
      return url;
    } catch (err) {
      logger.debug(`iTunes search failed: ${err.message}`);
      return null;
    }
  };
}
