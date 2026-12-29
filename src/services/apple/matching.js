/** Picks the iTunes search result whose artwork belongs to a track. */
import { artistsMatch, getWords } from "./text.js";

const BRACKETED = /[([][^()[\]]*[)\]]/g;
const EDITION = /\s*[([][^()[\]]*\b(deluxe|remaster(ed)?|edition|expanded|anniversary)\b[^()[\]]*[)\]]/gi;
const RELEASE_TYPE = /\s*-\s*(single|ep)\s*$/i;
const DASH_LABEL = /\s[-–]\s[^-–]*$/;
// An unbracketed credit ends at a bracket or a dash, where a version label may start
const FEATURING = /\s*[([](feat\b|ft\.|featuring\b)[^)\]]*[)\]]|\s+(feat\b\.?|ft\.|featuring\b)(?:(?!\s[-–]\s)[^()[\]])*/gi;
// Labels that name the same recording
const NOISE = "remaster(ed)?|remastering|edition|mono|stereo|official|lyrics?|audio|video|visuali[sz]er";
const NOISE_BRACKET = new RegExp(`\\s*[([][^()[\\]]*\\b(${NOISE})\\b[^()[\\]]*[)\\]]`, "gi");
const NOISE_DASH = new RegExp(`\\s[-–]\\s[^-–]*\\b(${NOISE})\\b[^-–]*$`, "i");
const VERSION = /\b(remix|live|acoustic|instrumental|cover|karaoke|unplugged)/g;
const VERSION_ANYWHERE = /\b(karaoke|tribute|unplugged|remixes|live (at|from|in))\b/gi;

const normalize = (text) => getWords(text).join(" ") || (text ?? "").trim().toLowerCase();
const stripSuffixes = (text) => (text ?? "").replace(EDITION, "").replace(RELEASE_TYPE, "");

const sameName = (a, b) => normalize(a) !== "" && normalize(a) === normalize(b);
const sameBaseName = (a, b) => sameName(stripSuffixes(a), stripSuffixes(b));
const sameArtist = (a, b) => artistsMatch(a, b) || sameName(a, b);

const HAS_VERSION = new RegExp(VERSION.source, "i"); // no lastIndex between calls
const dropNoise = (label) => (HAS_VERSION.test(label) ? label : "");

/** What is left must be equal, so live, remix or part labels always count */
const titleName = (title) =>
  (title ?? "").replace(FEATURING, "").replace(NOISE_BRACKET, dropNoise).replace(NOISE_DASH, dropNoise);

/** Whether a release is a live, remix, ... one while the wanted title is not */
function isOtherVersion(collection = "", title) {
  const labels = [
    ...(collection.match(BRACKETED) ?? []),
    collection.match(DASH_LABEL)?.[0],
    ...(collection.match(VERSION_ANYWHERE) ?? []),
  ].join(" ");
  const wanted = title.toLowerCase();
  return [...labels.toLowerCase().matchAll(VERSION)].some(([word]) => !wanted.includes(word));
}

const isOwnRelease = ({ artistName, collectionArtistName }) =>
  !collectionArtistName || sameArtist(artistName, collectionArtistName);

function pickByAlbum(wanted, results) {
  const candidates = results.filter((result) =>
    [wanted.albumArtist, wanted.artist].some((artist) => sameArtist(artist, result.artistName))
  );
  return (
    candidates.find((result) => sameName(result.collectionName, wanted.album)) ??
    candidates.find((result) => sameBaseName(result.collectionName, wanted.album))
  );
}

// One song is on many releases: the artist's own come before compilations
function pickByTitle(wanted, results) {
  const candidates = results.filter(
    (result) =>
      sameArtist(wanted.artist, result.artistName) &&
      sameName(titleName(result.trackName), titleName(wanted.title)) &&
      !isOtherVersion(result.collectionName, wanted.title)
  );
  return candidates.find(isOwnRelease) ?? candidates[0];
}

/**
 * @param {{ artist: string, albumArtist: string, title: string, album: string|null }} wanted
 * @param {object[]} results iTunes search results, in Apple's order
 */
export function pickResult(wanted, results) {
  const withArtwork = results.filter((result) => result.artworkUrl100);
  return (wanted.album ? pickByAlbum : pickByTitle)(wanted, withArtwork);
}
