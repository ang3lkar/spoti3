const TEMPLATE_PREFIX = "dl";
const TEMPLATE_LINE = /^dl\|\s*([\d.]+)%\s*\|\s*([^|]*?)\s*\|\s*(.*?)\s*$/;
const DEFAULT_LINE = /^\[download\]\s+([\d.]+)%\s+of\s+~?\s*(\S+)(?:\s+at\s+(\S+))?/;
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

const SPINNER_INTERVAL_MS = 80;

export const PROGRESS_TEMPLATE = `download:${TEMPLATE_PREFIX}|%(progress._percent_str)s|%(progress._total_bytes_str)s|%(progress._speed_str)s`;

function usable(value) {
  return value && value !== "N/A" && !value.startsWith("Unknown") ? value : null;
}

/**
 * Parse one line of yt-dlp output into a progress event, or null if it is not progress.
 *
 * @param {string} line
 * @returns {{ phase: "download", percent: number, size: string|null, speed: string|null } | { phase: "convert" } | null}
 */
export function parseProgressLine(line) {
  const trimmed = line.trim();
  if (trimmed.startsWith("[ExtractAudio]")) {
    return { phase: "convert" };
  }
  const match = TEMPLATE_LINE.exec(trimmed) || DEFAULT_LINE.exec(trimmed);
  if (!match) return null;
  return {
    phase: "download",
    percent: Number(match[1]),
    size: usable(match[2]),
    speed: usable(match[3] ?? ""),
  };
}

export function formatProgress(event) {
  if (event.phase === "starting") return "Starting download…";
  if (event.phase === "convert") return "Converting";
  const parts = [`Downloading ${Math.round(event.percent)}%`];
  if (event.size) parts.push(`of ${event.size}`);
  if (event.speed) parts.push(`at ${event.speed}`);
  return parts.join(" ");
}

/**
 * Renders a single in-place progress line. Renders nothing when the stream is not a TTY.
 */
export function createProgressRenderer(stream = process.stdout, indent = "  ") {
  let frame = 0;
  let visible = false;
  let current = null;
  let timer = null;

  function render() {
    const spinner = SPINNER_FRAMES[frame++ % SPINNER_FRAMES.length];
    stream.write(`\r\x1b[2K${indent}${spinner} ${formatProgress(current)}`);
    visible = true;
  }

  return {
    start() {
      if (!stream.isTTY) return;
      current = { phase: "starting" };
      render();
      timer = setInterval(render, SPINNER_INTERVAL_MS);
      timer.unref();
    },
    update(event) {
      if (!stream.isTTY) return;
      current = event;
      render();
    },
    clear() {
      clearInterval(timer);
      timer = null;
      if (!visible) return;
      stream.write("\r\x1b[2K");
      visible = false;
    },
  };
}
