import path from "path";
import chalk from "chalk";
import { logger } from "../../utils/logger.js";
import { app } from "../../config/index.js";
import { downloadTrack, OUTCOME } from "./track.js";
import { createFailedList } from "./failed.js";
import { isAppleTrack } from "../../services/apple/index.js";
import { QuotaExceededError } from "../errors.js";

const INDENT = "  ";

function createStats() {
  return { downloaded: 0, skipped: 0, failed: [] };
}

function printSummary({ downloaded, skipped, failed, failedList }) {
  logger.newLine();
  logger.success(
    `Done: ${downloaded} downloaded, ${skipped} skipped, ${failed.length} failed`
  );
  for (const { title, reason } of failed) {
    logger.info(`${INDENT}${chalk.red("✖")} ${title} — ${reason}`);
  }
  if (failedList?.hasEntries()) {
    logger.info(`Missing tracks are listed in ${failedList.file}`);
  }
}

function exitInterrupted(stats) {
  logger.info("\nDownload interrupted by user (Ctrl+C)");
  printSummary(stats);
  process.exit(130);
}

function setupInterruptHandler(stats) {
  process.on("SIGINT", () => exitInterrupted(stats));
}

function recordResult(stats, result, track) {
  const title = result.title ?? track.fullTitle;

  switch (result.outcome) {
    case OUTCOME.SUCCESS:
      stats.downloaded += 1;
      stats.failedList?.resolve(track);
      return { symbol: chalk.green("✔"), title, text: "Downloaded · tagged" };
    case OUTCOME.SKIPPED: {
      stats.skipped += 1;
      stats.failedList?.resolve(track);
      const text = isAppleTrack(track) ? "Already exists" : "Already exists · tagged";
      return { symbol: chalk.yellow("↷"), title, text, suffix: "(exists)" };
    }
    default: {
      const reason = result.reason ?? result.outcome;
      stats.failed.push({ title, reason });
      stats.failedList?.record(track, reason);
      return { symbol: chalk.red("✖"), title, text: reason, suffix: `— ${reason}` };
    }
  }
}

function printTrackResult({ symbol, title, text, suffix }, { prefix, yolo }) {
  if (yolo) {
    logger.info(`${prefix} ${symbol} ${title}${suffix ? ` ${suffix}` : ""}`);
  } else {
    logger.info(`${INDENT}${symbol} ${text}`);
  }
}

export async function downloadTrackList({ playlist, options = {} }) {
  const stats = createStats();
  setupInterruptHandler(stats);

  const { tracks } = playlist;
  const total = tracks.length;
  const folder = path.join(app.getDownloadsDir(), playlist.folderName);
  if (tracks.some(isAppleTrack)) {
    stats.failedList = createFailedList(folder);
  }

  logger.newLine();
  logger.start(
    `${playlist.name || playlist.folderName} · ${total} ${total === 1 ? "track" : "tracks"} → ${folder}`
  );

  let count = 0;

  for (const track of tracks) {
    if (!track) {
      logger.debug("Track is undefined");
      continue;
    }

    count += 1;
    const prefix = `[${count}/${total}]`;
    if (!options.yolo) {
      logger.newLine();
      logger.info(chalk.bold(`${prefix} ${track.fullTitle}`));
    }

    const tagOptions = {
      title: track.fullTitle,
      ordinal: count,
      album: options.album,
    };

    try {
      const result = await downloadTrack({
        playlist,
        track,
        tagOptions,
        downloadOptions: { ...options, singleTrack: total === 1 },
      });
      printTrackResult(recordResult(stats, result, track), {
        prefix,
        yolo: options.yolo,
      });
    } catch (err) {
      if (err.signal === "SIGINT") {
        exitInterrupted(stats);
      }

      if (err instanceof QuotaExceededError) {
        printSummary(stats);
        logger.error("YouTube daily quota exceeded. Try again tomorrow!");
        process.exit(1);
      }

      logger.debug(err.stack || err.message);
      const reason = String(err.message || err).split("\n")[0];
      stats.failed.push({ title: track.fullTitle, reason });
      stats.failedList?.record(track, reason);
      printTrackResult(
        { symbol: chalk.red("✖"), title: track.fullTitle, text: reason, suffix: `— ${reason}` },
        { prefix, yolo: options.yolo }
      );
    }
  }

  printSummary(stats);
  process.exit(stats.failed.length > 0 ? 1 : 0);
}
