import { logger, isPromptCancelled } from "../../utils/logger.js";
import { downloadImageToMemory, displayImageInTerminal, toSentenceCase, toTitleCase } from "../../utils/basic.js";

export const TAG_SOURCE = {
  YOUTUBE: "youtube",
  SPOTIFY: "spotify",
};

/**
 * Check if the track is from YouTube (has videoId)
 */
export function isYouTubeTrack(track) {
  return Boolean(track?.videoId);
}

function sourceHint(tagSource) {
  return tagSource === TAG_SOURCE.SPOTIFY ? " · from Spotify" : "";
}

export const remembered = { artist: null, thumbnail: null, thumbnailBytes: null };


async function prompt(message, options) {
  try {
    const result = await logger.prompt(message, options);
    if (isPromptCancelled(result)) {
      process.exit(130);
    }
    return result;
  } catch {
    process.exit(130);
  }
}

function selectOptions(all, singleTrack) {
  return all
    .filter(({ remember }) => !(singleTrack && remember))
    .map(({ label, value }) => ({ label, value }));
}

export async function promptForTrackMetadata(track, metadata, artBytes, options = {}) {
  let { artist, title } = metadata;
  const { tagSource } = metadata;
  const { singleTrack } = options;

  if (
    !isYouTubeTrack(track) ||
    !logger.prompt ||
    typeof logger.prompt !== "function" ||
    options.yolo
  ) {
    return { artist, title, artBytes };
  }

  artist = toTitleCase(artist);
  title = toSentenceCase(title);

  // Artist — skip prompt if already remembered from a previous track
  if (remembered.artist !== null) {
    artist = remembered.artist;
  } else {
    const choice = await prompt(
      `Artist "${artist}"${sourceHint(tagSource)}`,
      {
        type: "select",
        options: selectOptions(
          [
            { label: "Accept", value: "accept" },
            { label: "Accept and remember for next tracks", value: "remember", remember: true },
            { label: "Edit...", value: "edit" },
          ],
          singleTrack
        ),
      }
    );

    if (choice === "remember") {
      remembered.artist = artist;
    } else if (choice === "edit") {
      const edited = await prompt("Artist", { initial: artist });
      if (edited && edited.trim().length > 0) {
        artist = edited.trim();
      }
      if (
        !singleTrack &&
        (await prompt(`Remember "${artist}" for next tracks?`, {
          type: "confirm",
          initial: false,
        }))
      ) {
        remembered.artist = artist;
      }
    }
  }

  // Title
  const confirmedTitle = await prompt(`Title${sourceHint(tagSource)}`, {
    placeholder: "Not sure",
    initial: title,
  });
  if (confirmedTitle && confirmedTitle.trim().length > 0) {
    title = confirmedTitle.trim();
  }

  // Thumbnail
  if (artBytes && artBytes.length > 0) {
    if (remembered.thumbnailBytes !== null) {
      artBytes = remembered.thumbnailBytes;
    } else if (remembered.thumbnail !== null) {
      if (!remembered.thumbnail) {
        artBytes = null;
      }
    } else {
      logger.newLine();
      const imageDisplayed = await displayImageInTerminal(artBytes);
      if (!imageDisplayed) {
        logger.info("  Thumbnail preview not available (use iTerm2/Kitty/Ghostty/WezTerm)");
      }
      const thumbnailPromptText = track.thumbnails
        ? `Thumbnail${sourceHint(tagSource)}`
        : null;
      const choice = await prompt(thumbnailPromptText, {
        type: "select",
        options: selectOptions(
          [
            { label: "Accept", value: "accept" },
            { label: "Accept and remember for next tracks", value: "accept-remember", remember: true },
            { label: "Skip", value: "skip" },
            { label: "Skip and remember for next tracks", value: "skip-remember", remember: true },
            { label: "Custom URL...", value: "custom" },
          ],
          singleTrack
        ),
      });

      if (choice === "skip" || choice === "skip-remember") {
        artBytes = null;
        logger.info("  Thumbnail skipped");
      } else if (choice === "custom") {
        const customUrl = await prompt("Thumbnail URL", { initial: "" });
        if (customUrl && customUrl.trim().length > 0) {
          try {
            const buffer = await downloadImageToMemory(customUrl.trim());
            artBytes = new Uint8Array(buffer);
            if (!singleTrack) {
              const customChoice = await prompt("Use this thumbnail?", {
                type: "select",
                options: [
                  { label: "Accept", value: "accept" },
                  { label: "Accept and remember for next tracks", value: "remember" },
                ],
              });
              if (customChoice === "remember") {
                remembered.thumbnailBytes = artBytes;
              }
            }
          } catch (err) {
            logger.error(`Failed to download thumbnail: ${err.message}`);
            artBytes = null;
          }
        }
      }

      if (choice === "accept-remember") {
        remembered.thumbnail = true;
      } else if (choice === "skip-remember") {
        remembered.thumbnail = false;
      }
    }
  }

  return { artist, title, artBytes };
}
