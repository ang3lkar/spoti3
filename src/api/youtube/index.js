import axios from "axios";
import { QuotaExceededError } from "../../domain/errors.js";
import { logger } from "../../utils/logger.js";
import { api } from "../../config/index.js";
import { missingCredentialsHint } from "../../config/env.js";
import { getCachePath, readCache, writeCache, isCacheDisabled } from "../../utils/cache.js";

const url = "https://www.googleapis.com/youtube/v3/search";
const playlistUrl = "https://www.googleapis.com/youtube/v3/playlists";
const playlistItemsUrl = "https://www.googleapis.com/youtube/v3/playlistItems";

const searchParams = {
  part: "snippet",
  type: "video",
  videoCategoryId: "10", // Category ID for Music
  maxResults: 1,
};

const QUOTA_REASONS = ["quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded"];

function isQuotaError({ response }) {
  const errors = response?.data?.error?.errors ?? [];
  return response?.status === 429 || errors.some((e) => QUOTA_REASONS.includes(e.reason));
}

function requireApiKey() {
  if (!api.YOUTUBE.API_KEY) {
    throw new Error(
      `YouTube API key not configured (YOUTUBE_API_KEY). ${missingCredentialsHint()}`
    );
  }
  return api.YOUTUBE.API_KEY;
}

// Function to search for a video on YouTube
export async function searchYouTube(query) {
  logger.debug(`Searching YouTube for ${query}`);
  const key = requireApiKey();

  try {
    const response = await axios.get(url, {
      params: {
        ...searchParams,
        key,
        q: query,
      },
    });

    const items = response.data.items;

    if (items.length > 0) {
      const video = items[0];

      return {
        videoId: video.id.videoId,
        title: video.snippet.title,
        channelTitle: video.snippet.channelTitle,
      };
    } else {
      return null;
    }
  } catch (error) {
    if (isQuotaError(error)) {
      throw new QuotaExceededError(error.message);
    }
    throw error;
  }
}

/**
 * Fetch the tracks of a YouTube playlist
 *
 * @param {object} param0 { youtubeId }
 * @returns {Array} Array of playlist items
 */
export async function fetchTracks({ youtubeId, options = {} }) {
  const { type, value } = youtubeId;

  logger.debug(`Fetching YouTube ${type} tracks`);

  // Check cache first (skip in test environment)
  const disableCache = isCacheDisabled(youtubeId, options);
  if (!disableCache) {
    const cachePath = getCachePath(youtubeId, "tracks");
    const cached = readCache(cachePath);
    if (cached) {
      logger.debug(`Using cached tracks for ${type} ${value}`);
      return cached;
    }
  }

  const key = requireApiKey();

  if (type === "playlist") {
    try {
      const response = await axios.get(playlistItemsUrl, {
        params: {
          part: "snippet,contentDetails",
          playlistId: value,
          key,
          maxResults: 50, // YouTube API max per request
        },
      });

      let items = response.data.items;
      let nextPageToken = response.data.nextPageToken;

      // Track seen page tokens to detect infinite loops (e.g., YouTube Music Radio playlists)
      const seenPageTokens = new Set();

      // Handle pagination for large playlists
      while (nextPageToken) {
        // Detect cyclic page tokens (Radio playlists loop forever)
        if (seenPageTokens.has(nextPageToken)) {
          logger.debug(`Detected cyclic page token, stopping pagination at ${items.length} items`);
          break;
        }
        seenPageTokens.add(nextPageToken);

        const nextResponse = await axios.get(playlistItemsUrl, {
          params: {
            part: "snippet,contentDetails",
            playlistId: value,
            key,
            maxResults: 50,
            pageToken: nextPageToken,
          },
        });

        items = items.concat(nextResponse.data.items);
        nextPageToken = nextResponse.data.nextPageToken;
      }

      logger.debug(`Fetched ${items.length} playlist items`);

      // Write to cache (skip in test environment)
      if (!disableCache) {
        const cachePath = getCachePath(youtubeId, "tracks");
        writeCache(cachePath, items);
      }

      return items;
    } catch (err) {
      logger.error(`Error fetching playlist tracks: ${err.message}`);
      throw err;
    }
  } else if (type === "video") {
    // For single videos, return the video as a single item
    try {
      const response = await axios.get(
        "https://www.googleapis.com/youtube/v3/videos",
        {
          params: {
            part: "snippet,contentDetails",
            id: value,
            key,
          },
        }
      );

      const video = response.data.items[0];
      if (!video) {
        throw new Error("Video not found");
      }

      // Convert video to playlist item format
      const playlistItem = {
        snippet: video.snippet,
        contentDetails: video.contentDetails,
        id: { videoId: video.id },
      };

      logger.debug(`Fetched 1 video item`);

      // Write to cache (skip in test environment)
      if (!disableCache) {
        const cachePath = getCachePath(youtubeId, "tracks");
        writeCache(cachePath, [playlistItem]);
      }

      return [playlistItem];
    } catch (err) {
      logger.error(`Error fetching video: ${err.message}`);
      throw err;
    }
  } else {
    throw new Error(`Unsupported YouTube ID type: ${type}`);
  }
}

/**
 * Fetch the details of a YouTube playlist
 *
 * @param {object} param0 { youtubeId }
 * @returns {object} Playlist details
 */
export async function fetchPlaylistDetails({ youtubeId, options = {} } = {}) {
  const { type, value } = youtubeId;

  logger.debug(`Fetching YouTube ${type} details`);

  // Check cache first (skip in test environment)
  const disableCache = isCacheDisabled(youtubeId, options);
  if (!disableCache) {
    const cachePath = getCachePath(youtubeId, "details");
    const cached = readCache(cachePath);
    if (cached) {
      logger.debug(`Using cached details for ${type} ${value}`);
      return cached;
    }
  }

  const key = requireApiKey();

  if (type === "playlist") {
    try {
      const response = await axios.get(playlistUrl, {
        params: {
          part: "snippet,contentDetails",
          id: value,
          key,
        },
      });

      const items = response.data.items;
      const playlist = items[0];

      logger.debug(`Fetched playlist details: ${playlist.snippet.title}`);

      const result = {
        name: playlist.snippet.title,
        description: playlist.snippet.description,
        channelTitle: playlist.snippet.channelTitle,
        publishedAt: playlist.snippet.publishedAt,
        thumbnails: playlist.snippet.thumbnails,
        itemCount: playlist.contentDetails.itemCount,
        playlistId: playlist.id,
        items,
      };

      // Write to cache (skip in test environment)
      if (!disableCache) {
        const cachePath = getCachePath(youtubeId, "details");
        writeCache(cachePath, result);
      }

      return result;
    } catch (err) {
      throw err;
    }
  } else if (type === "video") {
    // For single videos, create a playlist-like structure
    try {
      const response = await axios.get(
        "https://www.googleapis.com/youtube/v3/videos",
        {
          params: {
            part: "snippet,contentDetails",
            id: value,
            key,
          },
        }
      );

      const items = response.data.items;

      const video = items[0];

      logger.debug(`Fetched video details: ${video.snippet.title}`);

      const result = {
        name: "Misc",
        description: video.snippet.description,
        channelTitle: video.snippet.channelTitle,
        publishedAt: video.snippet.publishedAt,
        thumbnails: video.snippet.thumbnails,
        itemCount: 1,
        videoId: video.id,
        tracks: items,
      };

      // Write to cache (skip in test environment)
      if (!disableCache) {
        const cachePath = getCachePath(youtubeId, "details");
        writeCache(cachePath, result);
      }

      return result;
    } catch (err) {
      throw err;
    }
  } else {
    throw new Error(`Unsupported YouTube ID type: ${type}`);
  }
}
