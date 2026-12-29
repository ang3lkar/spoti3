import crypto from "crypto";
import fs from "fs";
import path from "path";
import { app } from "../../config/index.js";
import { logger, callSilently } from "../../utils/logger.js";
import { greekToLatin } from "../../utils/basic.js";
import { sanitizeFilename } from "../../utils/file.js";
import { findVideo } from "../../services/apple/match.js";
import { findArtwork as findCover } from "../../services/apple/artwork.js";
import { getAppleTags } from "../../services/apple/tags.js";
import { mp3 } from "../convert/index.js";
import { setTags } from "../tag/index.js";
import { OUTCOME } from "./outcome.js";

const TEMP_PREFIX = ".spoti3-part-";

/** Stable across runs, and free of anything yt-dlp would treat as a template. */
export function getTempName(name) {
  const hash = crypto.createHash("sha1").update(name.toLowerCase()).digest("hex");
  return `${TEMP_PREFIX}${hash.slice(0, 12)}`;
}

function removeTempFiles(folder, tempName) {
  try {
    for (const file of fs.readdirSync(folder)) {
      if (file.startsWith(`${tempName}.`)) {
        fs.rmSync(path.join(folder, file), { force: true });
      }
    }
  } catch (err) {
    if (err.code !== "ENOENT") {
      logger.warn(`Could not remove temporary files in ${folder}: ${err.message}`);
    }
  }
}

async function getArtwork(track, video, findArtwork) {
  try {
    return await findArtwork(track, async () => video);
  } catch (err) {
    logger.debug(`No artwork for ${track.fullTitle}: ${err.message}`);
    return null;
  }
}

/**
 * The final file only ever appears complete and tagged: the download happens
 * under a temporary name and is renamed last.
 */
export async function downloadAppleTrack({ playlist, track, tagOptions, downloadOptions = {} }) {
  const {
    force,
    findVideo: find = findVideo,
    download = mp3,
    findArtwork = findCover,
  } = downloadOptions;

  const folder = path.join(app.getDownloadsDir(), playlist.folderName);
  const name = sanitizeFilename(track.fullTitle);
  const finalFile = path.join(folder, `${name}.mp3`);
  const title = track.fullTitle;

  if (!force && fs.existsSync(finalFile)) {
    return { outcome: OUTCOME.SKIPPED, title, mp3File: finalFile };
  }

  const tempName = getTempName(name);
  const tempFile = path.join(folder, `${tempName}.mp3`);
  removeTempFiles(folder, tempName);

  try {
    const { videoId, thumbnails, reason } = await find(track);
    if (!videoId) {
      return { outcome: OUTCOME.NO_VIDEO_FOUND, title, reason: reason ?? "no YouTube match" };
    }

    const artBytes = await getArtwork(track, { videoId, thumbnails }, findArtwork);
    await download(tempName, videoId, { cwd: folder });
    callSilently(setTags, tempFile, {
      title: greekToLatin(track.name),
      artist: greekToLatin(track.artists.map((a) => a.name).join(" & ")),
      album: greekToLatin(tagOptions.album || track.album?.name || playlist.name),
      artBytes,
      ...getAppleTags(track),
    });
    fs.renameSync(tempFile, finalFile);
    return { outcome: OUTCOME.SUCCESS, title, mp3File: finalFile };
  } catch (err) {
    if (err.signal === "SIGINT") throw err;
    logger.debug(err.stack || err.message);
    return {
      outcome: OUTCOME.DOWNLOAD_ERROR,
      title,
      error: err,
      reason: err.message.split("\n")[0],
    };
  } finally {
    removeTempFiles(folder, tempName);
  }
}
