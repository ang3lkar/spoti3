import fs from "fs";
import path from "path";
import { app } from "../../config/index.js";
import { logger } from "../../utils/logger.js";
import { sanitizeFilename } from "../../utils/file.js";
import { findVideo } from "../../services/apple/match.js";
import { findArtwork } from "../../services/apple/artwork.js";
import { addCover, hasPicture } from "../tag/index.js";
import { getTempName } from "./apple.js";

function printSummary({ added, present, notFound, missing, unreadable }) {
  logger.newLine();
  const problems = unreadable > 0 ? `, ${unreadable} could not be updated` : "";
  logger.success(
    `Covers: ${added} added, ${present} already had one, ${notFound} no cover found, ${missing} not downloaded yet${problems}`
  );
}

async function searchVideo(track, find) {
  try {
    const video = await find(track);
    return video.videoId ? video : null;
  } catch (err) {
    if (err.signal === "SIGINT") throw err;
    logger.debug(`No video thumbnail for ${track.fullTitle}: ${err.message}`);
    return null;
  }
}

async function addTrackCover(folder, track, { find, artwork }) {
  const name = sanitizeFilename(track.fullTitle);
  const file = path.join(folder, `${name}.mp3`);
  if (!fs.existsSync(file)) return "missing";
  if (hasPicture(file)) return "present";

  const artBytes = await artwork(track, () => searchVideo(track, find));
  if (!artBytes) return "notFound";

  replaceCover(file, artBytes);
  return "added";
}

/** Adds or replaces the file's cover through a temporary file and a rename */
export function replaceCover(file, artBytes) {
  const name = path.basename(file, path.extname(file));
  const temp = path.join(path.dirname(file), `${getTempName(name)}.mp3`);
  try {
    addCover(file, temp, artBytes);
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

/**
 * Embeds covers in the downloaded files that have none. Never downloads audio
 * and leaves failed.txt alone.
 */
export async function addCovers({ playlist, options = {} }) {
  const { findVideo: find = findVideo, findArtwork: artwork = findArtwork } = options;
  const folder = path.join(app.getDownloadsDir(), playlist.folderName);
  const stats = { added: 0, present: 0, notFound: 0, missing: 0, unreadable: 0 };
  const exitInterrupted = () => {
    printSummary(stats);
    process.exit(130);
  };
  process.once("SIGINT", exitInterrupted);

  logger.start(`Adding covers → ${folder}`);
  for (const [i, track] of playlist.tracks.entries()) {
    try {
      const result = await addTrackCover(folder, track, { find, artwork });
      stats[result] += 1;
      if (result === "added") {
        logger.info(`[${i + 1}/${playlist.tracks.length}] ${track.fullTitle} — cover added`);
      }
    } catch (err) {
      if (err.signal === "SIGINT") {
        exitInterrupted();
      }
      stats.unreadable += 1;
      logger.warn(`Could not add a cover to ${track.fullTitle}: ${err.message}`);
    }
  }

  process.removeListener("SIGINT", exitInterrupted);
  printSummary(stats);
  return stats;
}
