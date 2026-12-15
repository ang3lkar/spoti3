#!/usr/bin/env node
import "../config/env.js";
import fs from "fs";
import { Command } from "commander";
import { run } from "../domain/index.js";
import { latinizeDirectory } from "../domain/latinize/index.js";
import { saveToFile } from "../store/file.js";
import { fetchPlaylist } from "../services/index.js";
import { logger } from "../utils/logger.js";
import { validateUrl } from "../utils/validation.js";

const { version } = JSON.parse(
  fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8")
);

const program = new Command();

program
  .name("spoti3")
  .description("CLI to download music from YouTube")
  .version(version);

program
  .command("import")
  .description("Imports a playlist from Spotify")
  .argument("<playlist>", "the Spotify playlist URL")
  .action(async (playlistUrl) => {
    try {
      const { value, source } = validateUrl(playlistUrl);

      const playlist = await fetchPlaylist(value, {
        source,
        options: {
          logger,
        },
      });

      await saveToFile({ playlist, options: {} });
    } catch (err) {
      logger.error(err.message || err);
      if (err.stack) {
        logger.error(err.stack);
      }
      process.exit(1);
    }
  });

program
  .command("mp3", { isDefault: true })
  .description("Downloads a tracklist into mp3 files from YouTube (default)")
  .argument("<url>", "the Spotify playlist/track URL")
  .option(
    "-a, --album-tag",
    "set album name in mp3 files, will override default album name"
  )
  .option("-f, --force", "force download of all tracks")
  .option("-y, --yolo", "skip interactive prompts and accept calculated tags")
  .option("-v, --verbose", "show debug logs and raw yt-dlp output")
  .action(async (url, options) => {
    if (options.verbose) {
      logger.setVerbose();
    }
    try {
      await run({ url, options });
    } catch (err) {
      logger.error(err.message || err);
      if (err.stack) {
        logger.error(err.stack);
      }
      process.exit(1);
    }
  });

program
  .command("latinize")
  .description(
    "Replaces Greek characters with Latin counterparts in file/folder names and MP3 tags"
  )
  .argument("<dir>", "the directory to scan recursively")
  .option("-d, --dry-run", "print the plan without making any changes")
  .action(async (dir, options) => {
    try {
      latinizeDirectory({ dir, options: { dryRun: options.dryRun } });
    } catch (err) {
      logger.error(err.message || err);
      if (err.stack) {
        logger.error(err.stack);
      }
      process.exit(1);
    }
  });

program.parse();
