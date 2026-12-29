import { spawn } from "child_process";
import { hintIfStale } from "../../domain/convert/staleness.js";
import { pickCandidate } from "./pick.js";

function parseCandidates(stdout) {
  return stdout
    .split("\n")
    .filter((line) => line.trim().startsWith("{"))
    .map((line) => JSON.parse(line));
}

function failure(message, extra = {}) {
  return Object.assign(new Error(message), extra);
}

export function searchCandidates(query, { spawnFn = spawn, onFailure = hintIfStale } = {}) {
  const args = [`ytsearch10:${query}`, "--flat-playlist", "--dump-json", "--no-warnings"];

  return new Promise((resolve, reject) => {
    const child = spawnFn("yt-dlp", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));

    child.on("error", (err) => reject(failure(`Could not run yt-dlp: ${err.message}`)));

    child.on("close", (code, signal) => {
      if (signal === "SIGINT" || code === 130) {
        return reject(failure("Download interrupted", { signal: "SIGINT" }));
      }
      if (code !== 0) {
        onFailure();
        const lastLine = stderr.trim().split("\n").at(-1).replace(/^ERROR:\s*/, "");
        return reject(failure(`yt-dlp search failed: ${lastLine || `exit code ${code}`}`));
      }
      try {
        resolve(parseCandidates(stdout));
      } catch (err) {
        reject(failure(`yt-dlp search returned invalid output: ${err.message}`));
      }
    });
  });
}

export async function findVideo(track, options) {
  return pickCandidate(track, await searchCandidates(track.searchTitle, options));
}
