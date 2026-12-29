import { greekToLatin } from "../../utils/basic.js";

function position(number, count) {
  if (!number) return undefined;
  return count ? `${number}/${count}` : `${number}`;
}

/**
 * The tag values that come from the library export. `ordinal` is the track's
 * position on its album, not in the downloaded list.
 */
export function getAppleTags(track) {
  return {
    ordinal: position(track.trackNumber, track.trackCount),
    albumArtist: greekToLatin(track.albumArtist),
    genre: greekToLatin(track.genre),
    year: track.year ? String(track.year) : undefined,
    disc: position(track.discNumber, track.discCount),
    composer: greekToLatin(track.composer),
    compilation: track.compilation,
  };
}
