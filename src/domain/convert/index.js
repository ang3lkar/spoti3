import { spawn } from "child_process";
import { logger } from "../../utils/logger.js";
import { hintIfStale } from "./staleness.js";
import {
  PROGRESS_TEMPLATE,
  parseProgressLine,
  createProgressRenderer,
} from "./progress.js";

const STDERR_TAIL_LINES = 10;

export function buildArgs(filename, videoId, verbose) {
  const args = [
    "--ffmpeg-location",
    "/opt/homebrew/bin/ffmpeg",
    "--extract-audio",
    "--audio-format",
    "mp3",
    "--audio-quality",
    "0",
    "--no-check-certificate",
  ];
  if (!verbose) {
    args.push("--newline", "--progress", "--no-warnings", "--no-color", "--progress-template", PROGRESS_TEMPLATE);
  }
  // -o is an output template, where a literal % must be doubled
  args.push("-o", `${filename.replace(/%/g, "%%")}.mp3`, `https://www.youtube.com/watch?v=${videoId}`);
  return args;
}

function forEachLine(stream, onLine) {
  let pending = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    const lines = (pending + chunk).split(/\r?\n|\r/);
    pending = lines.pop();
    lines.forEach(onLine);
  });
  stream.on("end", () => pending && onLine(pending));
}

function failure(message, extra = {}) {
  return Object.assign(new Error(message), extra);
}

/**
 * Download a track from YouTube as MP3 using yt-dlp
 *
 * @param {string} filename - Output filename (without extension)
 * @param {string} videoId - YouTube video ID
 * @param {object} options - Optional settings
 * @param {string} options.cwd - Working directory for the download
 * @returns {Promise<void>}
 */
export function mp3(filename, videoId, options = {}) {
  const verbose = logger.isVerbose?.() ?? false;
  logger.debug(`Downloading ${filename}...`);

  return new Promise((resolve, reject) => {
    const child = spawn("yt-dlp", buildArgs(filename, videoId, verbose), {
      cwd: options.cwd,
      stdio: verbose ? "inherit" : ["ignore", "pipe", "pipe"],
    });
    const renderer = createProgressRenderer();
    const stderrTail = [];

    if (!verbose) {
      renderer.start();
      forEachLine(child.stdout, (line) => {
        const event = parseProgressLine(line);
        if (event) renderer.update(event);
      });
      forEachLine(child.stderr, (line) => {
        if (!line.trim()) return;
        stderrTail.push(line);
        if (stderrTail.length > STDERR_TAIL_LINES) stderrTail.shift();
      });
    }

    child.on("error", (err) => {
      renderer.clear();
      hintIfStale();
      reject(failure(`Could not run yt-dlp: ${err.message}`));
    });

    child.on("close", (code, signal) => {
      renderer.clear();
      if (code === 0) return resolve();

      if (signal === "SIGINT" || code === 130) {
        return reject(failure("Download interrupted", { signal: "SIGINT" }));
      }

      if (stderrTail.length > 0) logger.error(stderrTail.join("\n"));
      hintIfStale();
      const lastLine = stderrTail.at(-1)?.replace(/^ERROR:\s*/, "");
      const exit = signal ? `signal ${signal}` : `exit code ${code}`;
      reject(failure(lastLine ? `yt-dlp failed: ${lastLine}` : `yt-dlp failed (${exit})`));
    });
  });
}
