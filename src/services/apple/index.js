import fs from "fs";
import path from "path";
import { parsePlist } from "./plist.js";
import { logger } from "../../utils/logger.js";
import { sanitizeFilename } from "../../utils/file.js";

export const APPLE_SOURCE = "apple";

export function isAppleTrack(track) {
  return track?.source === APPLE_SOURCE;
}

function loadLibrary(file) {
  if (!fs.existsSync(file)) {
    throw new Error(`File not found: ${file}`);
  }
  let library;
  try {
    library = parsePlist(fs.readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`Not an Apple Music/iTunes library export: ${file} (${err.message})`);
  }
  if (!library?.Tracks || typeof library.Tracks !== "object") {
    throw new Error(`Not an Apple Music/iTunes library export: ${file} (no Tracks)`);
  }
  return library;
}

function toTrack(entry) {
  const artist = entry.Artist || "Unknown Artist";
  const name = entry.Name || "Unknown Title";

  return {
    source: APPLE_SOURCE,
    name,
    artists: [{ name: artist }],
    album: { name: entry.Album },
    fullTitle: `${artist} - ${name}`,
    searchTitle: `${artist} ${name}`,
    durationMs: entry["Total Time"],
    albumArtist: entry["Album Artist"],
    genre: entry.Genre,
    year: entry.Year,
    discNumber: entry["Disc Number"],
    discCount: entry["Disc Count"],
    trackNumber: entry["Track Number"],
    trackCount: entry["Track Count"],
    composer: entry.Composer,
    compilation: entry.Compilation === true,
  };
}

const nameKey = (name) => sanitizeFilename(name ?? "").normalize("NFC").toLowerCase();

/**
 * Maps every downloadable Track ID to its track. Tracks sharing artist and
 * title are told apart by album; true duplicates map to the same object.
 */
function nameTracks(library) {
  const entries = Object.entries(library.Tracks)
    .filter(([, entry]) => !entry.Location && !entry["Music Video"])
    .map(([id, entry]) => [id, toTrack(entry)]);

  const albums = new Map();
  for (const [, track] of entries) {
    const key = nameKey(track.fullTitle);
    albums.set(key, (albums.get(key) ?? new Set()).add(nameKey(track.album.name)));
  }

  const byName = new Map();
  const byId = new Map();
  for (const [id, track] of entries) {
    const ambiguous = albums.get(nameKey(track.fullTitle)).size > 1;
    if (ambiguous && track.album.name) {
      track.fullTitle = `${track.fullTitle} (${track.album.name})`;
    }
    const key = nameKey(track.fullTitle);
    if (!byName.has(key)) byName.set(key, track);
    byId.set(id, byName.get(key));
  }
  return byId;
}

function findPlaylist(library, playlistName) {
  const playlists = library.Playlists ?? [];
  const wanted = playlistName.toLowerCase();
  const match = playlists.find((p) => p.Name?.toLowerCase() === wanted);
  if (!match) {
    const names = playlists.map((p) => p.Name).join(", ") || "none";
    throw new Error(`Playlist "${playlistName}" not found. Available playlists: ${names}`);
  }
  return match;
}

function getFolderName(name) {
  const folderName = sanitizeFilename(name).replace(/[\\:]/g, "-").trim();
  return /^\.*$/.test(folderName) ? "Apple Music" : folderName;
}

/**
 * @param {string} file Path to the library XML
 * @param {{ playlist?: string }} options
 * @returns {{ name: string, folderName: string, tracks: object[], stats: object }}
 */
export function readLibrary(file, { playlist } = {}) {
  const library = loadLibrary(file);
  const byId = nameTracks(library);

  const selected = playlist ? findPlaylist(library, playlist) : null;
  const ids = selected
    ? (selected["Playlist Items"] ?? []).map((item) => String(item["Track ID"]))
    : Object.keys(library.Tracks);
  const entries = ids.map((id) => [id, library.Tracks[id]]).filter(([, e]) => e);

  const local = entries.filter(([, e]) => e.Location).length;
  const video = entries.filter(([, e]) => !e.Location && e["Music Video"]).length;
  const tracks = [...new Set(entries.map(([id]) => byId.get(id)).filter(Boolean))];
  const duplicates = entries.length - local - video - tracks.length;

  const name = selected?.Name ?? path.basename(file, path.extname(file));

  return {
    name,
    folderName: getFolderName(name),
    tracks,
    stats: { total: entries.length, local, video, duplicates },
  };
}

export async function fetchPlaylist(file, { options = {} } = {}) {
  const result = readLibrary(file, options);
  const { local, video, duplicates } = result.stats;

  if (local + video + duplicates > 0) {
    logger.info(
      `Skipped ${local} local file(s), ${video} music video(s), ${duplicates} duplicate(s)`
    );
  }
  return result;
}
