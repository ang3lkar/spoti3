import fs from "fs";
import path from "path";
import { app } from "../config/index.js";
import { greekToLatin } from "./basic.js";

/**
 * Create a folder with the given name in the playlists folder
 *
 * @param {*} name The name of the folder to create
 */
export function createDownloadFolder(name) {
  fs.mkdirSync(path.join(app.getDownloadsDir(), name), { recursive: true });
}

export function getFileName(filePath) {
  return path.basename(filePath);
}

/**
 * Transliterates Greek characters to Latin, then replaces characters that the
 * filesystem treats as path separators so a track title like "AC/DC" produces
 * a single file instead of a nested folder.
 */
export function sanitizeFilename(name) {
  return greekToLatin(name).replace(/\//g, "|");
}
