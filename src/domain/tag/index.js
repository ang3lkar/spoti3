import fs from "fs";
import MP3Tag from "mp3tag.js";
import { logger } from "../../utils/logger.js";
import { parseTag, withCover } from "./frames.js";
/**
 * A function to set the tags of an mp3 file.
 *
 * @param {*} file
 * @param {*} tags
 * @param {*} options
 */
export function setTags(file, tags = {}) {
  try {
    const { title, artist, ordinal, album, artBytes } = tags;
    const { albumArtist, genre, year, disc, composer, compilation } = tags;

    logger.debug(
      `Setting tags: (title=${title}, artist=${artist}, ordinal=${ordinal}, album=${album})`
    );

    const buffer = fs.readFileSync(file);

    const mp3tag = new MP3Tag(buffer, true);

    // TCMP is unknown to mp3tag.js and is dropped unless unsupported frames are kept
    mp3tag.read(compilation ? { unsupported: true } : {});

    if (title) {
      mp3tag.tags.title = title;
      mp3tag.tags.v2.TIT2 = title;
    }

    if (artist) {
      mp3tag.tags.artist = artist;
      mp3tag.tags.v2.TPE1 = artist;
    }

    if (ordinal) {
      mp3tag.tags.track = ordinal;
      mp3tag.tags.v2.TRCK = ordinal.toString();
    }

    if (album) {
      mp3tag.tags.album = album;
      mp3tag.tags.v2.TALB = album;
    }

    if (artBytes) {
      mp3tag.tags.v2.APIC = [
        {
          format: "image/jpeg",
          type: 3,
          description: "Album image",
          data: artBytes,
        },
      ];
    }

    const textFrames = { TPE2: albumArtist, TCON: genre, TPOS: disc, TCOM: composer };
    for (const [frame, value] of Object.entries(textFrames)) {
      if (value) mp3tag.tags.v2[frame] = value;
    }

    // The accessor picks TYER or TDRC according to the ID3v2 version
    if (year) mp3tag.tags.year = year;

    if (compilation) {
      // Kept last: readers without unsupported frames stop at this one
      delete mp3tag.tags.v2.TCMP;
      mp3tag.tags.v2.TCMP = [[0x00, 0x31, 0x00]];
    }

    // mp3tag.js leaves its padding out of the tag size, which hides the VBR
    // header from players and makes them misreport the duration
    mp3tag.save({ id3v2: { padding: 0, unsupported: Boolean(compilation) } });

    // Handle error if there's any
    if (mp3tag.error !== "") throw new Error(mp3tag.error);

    fs.writeFileSync(file, mp3tag.buffer);
  } catch (err) {
    logger.debug(err.stack);
    throw new Error(`Failed to set tags for ${file}: ${err.message}`);
  }
}

export function hasPicture(file) {
  return parseTag(fs.readFileSync(file)).frames.some(({ id }) => id === "APIC");
}

/**
 * Writes a copy of an mp3 file with its cover added or replaced, leaving every
 * other tag and the audio byte for byte as they were.
 */
export function addCover(source, target, artBytes) {
  fs.writeFileSync(target, withCover(parseTag(fs.readFileSync(source)), artBytes));
}

const TITLE_FRAMES = { TIT2: "title", TPE1: "artist", TALB: "album" };

/**
 * Applies a text transform to every string frame in an mp3 file's ID3v2 tags.
 *
 * @param {string} file Path to the mp3 file
 * @param {(value: string) => string} transform Transform applied to each string frame value
 * @param {{ dryRun?: boolean }} [options]
 * @returns {{ changed: boolean, changedFrames: string[] }}
 */
export function latinizeTags(file, transform, { dryRun = false } = {}) {
  const buffer = fs.readFileSync(file);

  const mp3tag = new MP3Tag(buffer, true);

  mp3tag.read();

  const v2 = mp3tag.tags.v2;
  const changedFrames = [];

  for (const [frame, value] of Object.entries(v2)) {
    if (typeof value !== "string") continue;

    const transformed = transform(value);
    if (transformed === value) continue;

    v2[frame] = transformed;
    changedFrames.push(frame);
  }

  if (changedFrames.length === 0 || dryRun) {
    return { changed: changedFrames.length > 0, changedFrames };
  }

  for (const [frame, accessor] of Object.entries(TITLE_FRAMES)) {
    if (changedFrames.includes(frame)) {
      mp3tag.tags[accessor] = v2[frame];
    }
  }

  mp3tag.save();

  if (mp3tag.error !== "") throw new Error(mp3tag.error);

  fs.writeFileSync(file, mp3tag.buffer);

  return { changed: true, changedFrames };
}
