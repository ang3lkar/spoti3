import { getArtists } from "../../services/spotify/utils.js";
import { isYouTubeTrack } from "./prompt.js";

/**
 * What to ask iTunes about a Spotify or YouTube track, or null when there is
 * too little to go on.
 *
 * @param {object} edited Artist and title the user changed, for YouTube tracks
 */
export function coverQuery(track, playlist, edited = {}) {
  // A video has no real album: the album tag is only the playlist name or "Misc"
  if (isYouTubeTrack(track)) {
    const name = edited.title ?? track.title;
    const artist = edited.artist ?? track.artist;
    return name && artist ? { name, artists: [{ name: artist }] } : null;
  }

  // Album listings carry no album of their own: the listing itself is the album
  const album = track.album ?? (playlist.album_type ? playlist : undefined);
  if (!track.artists?.length) return null;
  return {
    name: track.name,
    artists: track.artists,
    albumArtist: getArtists(album),
    album: { name: album?.name },
  };
}
