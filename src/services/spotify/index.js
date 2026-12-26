import * as spotifyApi from "../../api/spotify/index.js";
import { getArtists } from "./utils.js";
import { getOrdinalString, greekToLatin } from "../../utils/basic.js";
import { extractSpotifyId } from "./utils.js";

function enrichTrack({ item, ordinal, totalLength }) {
  // spotify returns different structure for playlist and album tracks
  const track = item.track || item;

  const artists = getArtists(track);

  const prefix =
    totalLength > 1 ? `${getOrdinalString(ordinal + 1, totalLength)}. ` : "";
  const fullTitle = `${prefix}${artists} - ${track.name}`;
  const searchTitle = `${artists} ${track.name}`; // used for searching on YouTube

  return { ...track, fullTitle, searchTitle };
}

function getFolderName({ spotifyId, playlistDetails }) {
  switch (spotifyId.type) {
    case "playlist":
      return greekToLatin(playlistDetails.name);
    case "album":
      return greekToLatin(`${getArtists(playlistDetails)} - ${playlistDetails.name}`);
    case "track":
      return `Misc`;
    default:
      throw new Error(`Unknown Spotify ID type: ${spotifyId.type}`);
  }
}

/**
 * Construct the playlist details and tracks using the Spotify API
 *
 * @param {*} spotifyId
 * @returns {Playlist} { name: string, tracks: string[] }
 */
export async function fetchPlaylist(url, options = {}) {
  const { spotifyApi: api = spotifyApi } = options;
  const accessToken = await api.fetchAccessToken();

  const spotifyId = extractSpotifyId(url);

  const playlistDetails = await api.fetchPlaylistDetails({
    accessToken,
    spotifyId,
  });

  const items = await api.fetchTracks({
    accessToken,
    spotifyId,
  });

  const tracks = [];
  for (let i = 0; i < items.length; i++) {
    tracks.push(
      enrichTrack({
        item: items[i],
        ordinal: i,
        totalLength: items.length,
      })
    );
  }

  const folderName = getFolderName({ spotifyId, playlistDetails });
  return { ...playlistDetails, folderName, tracks };
}
