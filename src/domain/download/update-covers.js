import fs from "fs";
import path from "path";
import { logger } from "../../utils/logger.js";
import { createItunesClient } from "../../services/apple/itunes.js";
import { fetchImage, itunesImageUrls } from "../../services/apple/artwork.js";
import { hasCover, hasSameCover, parseTag, readText } from "../tag/frames.js";
import { replaceCover } from "./covers.js";

const isHidden = (name) => name.startsWith(".");
const isMp3 = (name) => /\.mp3$/i.test(name) && !isHidden(name);

function walk(folder) {
  return fs
    .readdirSync(folder, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) return isHidden(entry.name) ? [] : walk(full);
      return entry.isFile() && isMp3(entry.name) ? [full] : [];
    });
}

export function collectMp3Files(paths) {
  const missing = paths.filter((p) => !fs.existsSync(p));
  if (missing.length > 0) throw new Error(`Path not found: ${missing.join(", ")}`);

  const files = paths.flatMap((p) => {
    const real = fs.realpathSync(p);
    if (fs.statSync(real).isDirectory()) return walk(real);
    return isMp3(path.basename(real)) ? [real] : [];
  });
  if (files.length === 0) throw new Error(`No MP3 files found in: ${paths.join(", ")}`);
  return [...new Set(files)];
}

/** @returns {{ track?: object, skipped?: string }} The shape the iTunes client expects */
function toTrack(tag) {
  const [artist, albumArtist, album, title] = ["TPE1", "TPE2", "TALB", "TIT2"].map((id) =>
    readText(tag, id)
  );
  if (!artist) return { skipped: "no artist tag" };
  if (!title && (!album || album.toLowerCase() === "misc")) {
    return { skipped: "no album or title tag" };
  }
  return {
    track: { name: title, artists: [{ name: artist }], albumArtist, album: { name: album } },
  };
}

async function updateFile(file, { lookup, getImage, dryRun }) {
  let tag;
  try {
    tag = parseTag(fs.readFileSync(file));
  } catch (err) {
    if (err.code === "NO_TAG") return { status: "skipped", detail: err.message };
    throw err;
  }
  const { track, skipped } = toTrack(tag);
  if (skipped) return { status: "skipped", detail: skipped };

  const match = await lookup(track, { retryMisses: true });
  if (match.status === "rate-limited") return { status: "rateLimited" };
  if (match.status === "none") return { status: "noMatch" };
  if (match.status === "unavailable") {
    return { status: "failed", detail: `Apple search unavailable: ${match.error}` };
  }

  // A smaller image is better than none, but must not replace an existing cover
  const urls = itunesImageUrls(match.url);
  const artBytes = await getImage(hasCover(tag) ? urls.slice(0, 1) : urls);
  if (!artBytes) return { status: "failed", detail: "could not download the cover" };

  const detail = `${match.artist} — ${match.album}`;
  if (hasSameCover(tag, artBytes)) return { status: "unchanged", detail };
  if (!dryRun) replaceCover(file, artBytes);
  return { status: "updated", detail };
}

function describe({ status, detail }, dryRun) {
  switch (status) {
    case "updated":
      return `${dryRun ? "would update" : "updated"} (${detail})`;
    case "unchanged":
      return `unchanged (${detail})`;
    case "noMatch":
      return "no Apple match";
    default:
      return `${status}: ${detail}`;
  }
}

function printSummary(stats, total, dryRun) {
  const { updated, unchanged, noMatch, skipped, failed } = stats;
  const unprocessed = total - updated - unchanged - noMatch - skipped - failed;
  logger.newLine();
  logger.success(
    `${dryRun ? "[dry-run] " : ""}Covers: ${updated} ${dryRun ? "would be updated" : "updated"}, ${unchanged} unchanged, ${noMatch} no Apple match, ${skipped} skipped, ${failed} failed`
  );
  if (unprocessed > 0) {
    logger.warn(`${unprocessed} of ${total} files were not processed`);
  }
}

/**
 * Replaces or adds the covers of tagged MP3 files using Apple's artwork only.
 *
 * @returns {Promise<{ stats: object, rateLimited: boolean }>}
 */
export async function updateCovers({ paths, options = {} }) {
  const files = collectMp3Files(paths);
  const {
    dryRun = false,
    lookup = createItunesClient({ rateLimitWarning: null }).lookup,
    getImage = fetchImage,
  } = options;
  const stats = { updated: 0, unchanged: 0, noMatch: 0, skipped: 0, failed: 0 };
  let rateLimited = false;

  const exitInterrupted = () => {
    printSummary(stats, files.length, dryRun);
    process.exit(130);
  };
  process.once("SIGINT", exitInterrupted);

  for (const file of files) {
    let result;
    try {
      result = await updateFile(file, { lookup, getImage, dryRun });
    } catch (err) {
      result = { status: "failed", detail: err.message };
    }
    if (result.status === "rateLimited") {
      rateLimited = true;
      logger.warn("Apple is rate limiting the iTunes Search API, stopping. Try again later.");
      break;
    }
    stats[result.status] += 1;
    logger.info(`${file} — ${describe(result, dryRun)}`);
  }

  process.removeListener("SIGINT", exitInterrupted);
  printSummary(stats, files.length, dryRun);
  return { stats, rateLimited };
}
