#!/usr/bin/env node
import "../config/env.js";
import fs from "fs";
import { Command } from "commander";
import { run } from "../domain/index.js";
import { latinizeDirectory } from "../domain/latinize/index.js";
import { updateCovers } from "../domain/download/update-covers.js";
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
  .option("-f, --force", "overwrite the saved playlist file")
  .action(async (playlistUrl, { force }) => {
    try {
      const { value, source } = validateUrl(playlistUrl);
      if (source === "apple") {
        throw new Error(
          "import supports only Spotify and YouTube URLs - run `spoti3 <library.xml>` to download it"
        );
      }

      const playlist = await fetchPlaylist(value, {
        source,
        options: {
          logger,
        },
      });

      await saveToFile({ playlist, options: { force } });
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
  .argument("<url>", "a Spotify/YouTube URL or an Apple Music library .xml file")
  .option("-p, --playlist <name>", "download one playlist of the library .xml file")
  .option(
    "-a, --album-tag <name>",
    "set album name in mp3 files, will override default album name"
  )
  .option("-f, --force", "force download of all tracks")
  .option(
    "--covers",
    "add missing covers to downloaded files of a library .xml, without downloading audio"
  )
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
  .command("covers")
  .description("Replaces or adds the cover art of tagged MP3 files using Apple's artwork")
  .argument("<paths...>", "MP3 files and/or folders (scanned recursively)")
  .option("-d, --dry-run", "print what would change without writing")
  .option("-v, --verbose", "show debug logs")
  .action(async (paths, options) => {
    if (options.verbose) {
      logger.setVerbose();
    }
    try {
      const { stats, rateLimited } = await updateCovers({ paths, options: { dryRun: options.dryRun } });
      process.exit(rateLimited || stats.failed > 0 ? 1 : 0);
    } catch (err) {
      logger.error(err.message || err);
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
