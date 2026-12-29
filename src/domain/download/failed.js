import fs from "fs";
import path from "path";
import { logger } from "../../utils/logger.js";

const FILE_NAME = "failed.txt";
const TEMP_NAME = ".spoti3-failed.tmp";

const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

const keyOf = (artist, title, album) =>
  [artist, title, album].map(clean).join("\t").normalize("NFC").toLowerCase();

const trackFields = (track) => [
  track.artists.map((a) => a.name).join(" & "),
  track.name,
  track.album?.name,
];

/**
 * The tracks still missing from a download folder, one per line:
 * artist, title, album and reason, separated by tabs.
 */
export function createFailedList(folder) {
  const file = path.join(folder, FILE_NAME);
  const entries = new Map();
  let writable = true;
  let warned = false;

  try {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const fields = line.split("\t");
      if (fields.length >= 4) entries.set(keyOf(...fields.slice(0, 3)), line);
    }
  } catch (err) {
    if (err.code !== "ENOENT") {
      writable = false;
      logger.warn(`Could not read ${file}, leaving it untouched: ${err.message}`);
    }
  }

  function save() {
    if (!writable) return;
    try {
      if (entries.size === 0) {
        fs.rmSync(file, { force: true });
        return;
      }
      const temp = path.join(folder, TEMP_NAME);
      fs.writeFileSync(temp, `${[...entries.values()].join("\n")}\n`);
      fs.renameSync(temp, file);
    } catch (err) {
      if (!warned) logger.warn(`Could not update ${file}: ${err.message}`);
      warned = true;
    }
  }

  return {
    file,
    hasEntries: () => writable && entries.size > 0,
    record(track, reason) {
      const fields = trackFields(track);
      const key = keyOf(...fields);
      const line = [...fields, reason].map(clean).join("\t");
      if (entries.get(key) === line) return;
      entries.set(key, line);
      save();
    },
    resolve(track) {
      if (entries.delete(keyOf(...trackFields(track)))) save();
    },
  };
}
