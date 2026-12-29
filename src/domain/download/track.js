import fs from "fs";
import path from "path";
import { logger, callSilently } from "../../utils/logger.js";
import { app } from "../../config/index.js";
import { QuotaExceededError } from "../errors.js";
import { searchYouTube } from "../../api/youtube/index.js";
import {
  downloadImageToMemory,
  getOrdinalString,
  greekToLatin,
} from "../../utils/basic.js";
import { mp3 } from "../convert/index.js";
import { setTags } from "../tag/index.js";
import { getFileName, sanitizeFilename } from "../../utils/file.js";
import {
  getTrackImageUrl,
  getSearchTerm,
} from "../../services/spotify/utils.js";
import { getYouTubeTrackImageUrl } from "../../services/youtube/utils.js";
import { cropToSquare } from "../../utils/image.js";
import { isAppleTrack } from "../../services/apple/index.js";
import { findArtwork } from "../../services/apple/artwork.js";
import { coverQuery } from "./cover-query.js";
import { TAG_SOURCE, isYouTubeTrack, promptForTrackMetadata } from "./prompt.js";
import { downloadAppleTrack } from "./apple.js";
import { OUTCOME } from "./outcome.js";

export { OUTCOME };

// Helpers

/**
 * Get the full file path for a track
 */
function getTrackFilePath(playlist, track) {
  const playlistFolder = path.join(app.getDownloadsDir(), playlist.folderName);
  return path.join(playlistFolder, `${sanitizeFilename(track.fullTitle)}.mp3`);
}

/**
 * Get the playlist folder path
 */
function getPlaylistFolder(playlist) {
  return path.join(app.getDownloadsDir(), playlist.folderName);
}

/**
 * Extract title, artist and tag source from a track (handles both YouTube and Spotify)
 */
function getTrackMetadata(track) {
  if (isYouTubeTrack(track)) {
    return {
      title: greekToLatin(track.title),
      artist: greekToLatin(track.artist),
      tagSource: track.tagSource || TAG_SOURCE.YOUTUBE,
    };
  }
  return {
    title: greekToLatin(track.name),
    artist: greekToLatin(track.artists.map((a) => a.name).join(" & ")),
    tagSource: TAG_SOURCE.SPOTIFY,
  };
}

/**
 * Downloads the artwork for a track
 */
async function downloadArtwork(track, playlist, trackFilename) {
  try {
    logger.debug(`Downloading image for ${getFileName(trackFilename)}...`);

    const imageUrl = isYouTubeTrack(track)
      ? getYouTubeTrackImageUrl(track, playlist)
      : getTrackImageUrl(track, playlist);

    if (!imageUrl) {
      logger.debug(`No image URL available for ${getFileName(trackFilename)}`);
      return null;
    }

    const artBuffer = await downloadImageToMemory(imageUrl);
    const cropped = isYouTubeTrack(track)
      ? await cropToSquare(artBuffer)
      : artBuffer;
    return new Uint8Array(cropped);
  } catch (err) {
    logger.error(`Failed to download image for ${getFileName(trackFilename)}`);
    logger.error(err.message);
    return null;
  }
}

/**
 * Derive the final file title from the (possibly user-confirmed) metadata.
 * YouTube tracks use the confirmed artist/title, ordinal-prefixed when there is
 * more than one track; Spotify fullTitle already carries any prefix.
 */
export function getFinalFullTitle(track, confirmed, { ordinal, total }) {
  if (isYouTubeTrack(track)) {
    const prefix = total > 1 ? `${getOrdinalString(ordinal, total)}. ` : "";
    return `${prefix}${confirmed.artist} - ${confirmed.title}`;
  }
  return track.fullTitle;
}

async function resolveVideoId(track, playlist) {
  if (isYouTubeTrack(track)) {
    logger.debug(`Using existing video ID: ${track.videoId}`);
    return track.videoId;
  }
  const searchResult = await searchYouTube(getSearchTerm(track, playlist));
  return searchResult?.videoId ?? null;
}

export async function downloadTrack({ playlist, track, tagOptions, downloadOptions }) {
  if (!track) {
    return { outcome: OUTCOME.MISSING_TRACK, reason: "missing track" };
  }
  if (isAppleTrack(track)) {
    return downloadAppleTrack({ playlist, track, tagOptions, downloadOptions });
  }

  const playlistFolder = getPlaylistFolder(playlist);
  const provisionalFilename = getTrackFilePath(playlist, track);

  const finder = downloadOptions?.findArtwork ?? findArtwork;
  // Apple's cover first, then the source's own
  const loadArtwork = (edited) =>
    finder.withFallback(coverQuery(track, playlist, edited), () =>
      downloadArtwork(track, playlist, provisionalFilename)
    );
  const metadata = getTrackMetadata(track);
  const confirmed = await promptForTrackMetadata(
    track,
    metadata,
    loadArtwork,
    downloadOptions ?? {}
  );

  const finalFullTitle = getFinalFullTitle(track, confirmed, {
    ordinal: tagOptions.ordinal,
    total: playlist.tracks.length,
  });
  const finalFilename = path.join(
    playlistFolder,
    `${sanitizeFilename(finalFullTitle)}.mp3`
  );
  const alreadyExisted =
    fs.existsSync(finalFilename) && !downloadOptions?.force;

  if (!alreadyExisted) {
    try {
      const videoId = await resolveVideoId(track, playlist);
      if (!videoId) {
        logger.debug(`No video found for ${getSearchTerm(track, playlist)}`);
        return {
          outcome: OUTCOME.NO_VIDEO_FOUND,
          title: finalFullTitle,
          reason: "no YouTube match",
        };
      }
      await mp3(sanitizeFilename(finalFullTitle), videoId, { cwd: playlistFolder });
      logger.debug(`Downloaded ${getFileName(finalFilename)}`);
    } catch (err) {
      if (err instanceof QuotaExceededError || err.signal === "SIGINT") {
        throw err;
      }
      logger.debug(err.stack || err.message);
      return {
        outcome: OUTCOME.DOWNLOAD_ERROR,
        title: finalFullTitle,
        error: err,
        reason: err.message.split("\n")[0],
      };
    }
  }

  const finalTagOptions = {
    ordinal: tagOptions.ordinal,
    title: confirmed.title,
    album: greekToLatin(tagOptions.album || track.album?.name || playlist.name),
    artist: confirmed.artist,
    artBytes: confirmed.artBytes,
  };
  try {
    callSilently(setTags, finalFilename, finalTagOptions);
  } catch (err) {
    return {
      outcome: OUTCOME.DOWNLOAD_ERROR,
      title: finalFullTitle,
      error: err,
      reason: err.message.split("\n")[0],
    };
  }

  return {
    outcome: alreadyExisted ? OUTCOME.SKIPPED : OUTCOME.SUCCESS,
    title: finalFullTitle,
    mp3File: finalFilename,
  };
}
