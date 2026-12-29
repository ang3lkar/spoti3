import { getWords, splitArtists } from "./text.js";

const TOLERANCE_MS = 5000;
const UNQUALIFIED_TOLERANCE_MS = 2000;

// English words, then Greek articles and conjunctions as greekToLatin spells them
const STOPWORDS = new Set([
  ..."a an the of and or in on to for".split(" "),
  ..."o i oi ta ton tin ti tou tis tous kai ki".split(" "),
]);

const QUALIFIERS =
  /\b(remix(ed)?|live|acoustic|instrumental|cover|karaoke|sped up|slowed|nightcore|extended|demo)\b/g;
const EDITION = /\b(remaster(ed)?|mono|stereo)\b/;
const REMIX_GENERIC = new Set("remix remixed mix edit version radio extended".split(" "));
const BRACKETED = /[([{][^)\]}]*[)\]}]/g;
const FEATURING =
  /[([](?:feat\b|ft\.|featuring\b)[^)\]]*[)\]]|\b(?:feat\b\.?|ft\.|featuring\b).*?(?=\s[-–|]\s|[([]|$)/gi;

const qualifiersIn = (words) =>
  new Set([...words.join(" ").matchAll(QUALIFIERS)].map(([q]) => q.replace("remixed", "remix")));

const contains = (words, part) => ` ${words.join(" ")} `.includes(` ${part.join(" ")} `);

function removeSequence(words, part) {
  const at = words.findIndex((_, i) => part.every((word, j) => words[i + j] === word));
  return at < 0 ? words : [...words.slice(0, at), ...words.slice(at + part.length)];
}

/** Separates the title proper from its version labels. */
function parseTitle(title) {
  const segments = title.match(BRACKETED) ?? [];
  const parts = title
    .replace(BRACKETED, " ")
    .replace(/\b(feat\b|ft\.|featuring\b).*$/i, " ")
    .split(/\s[-–]\s/);

  while (parts.length > 1) {
    const words = getWords(parts.at(-1));
    if (qualifiersIn(words).size === 0 && !EDITION.test(words.join(" "))) break;
    segments.push(parts.pop());
  }

  let core = getWords(parts.join(" "));
  if (core.length === 0) core = getWords(title);
  // A closing "I" or "O" is a numeral or letter, never an article
  const significant = core.filter((word, i) => i === core.length - 1 || !STOPWORDS.has(word));
  const versions = segments.map(getWords);

  return {
    core,
    required: significant.length > 0 ? significant : core,
    qualifiers: qualifiersIn(versions.flat()),
    remixer: versions
      .filter((words) => qualifiersIn(words).has("remix"))
      .flat()
      .filter((word) => !REMIX_GENERIC.has(word)),
  };
}

const rawTokens = (text) => (text ?? "").toLowerCase().split(/\s+/).filter(Boolean);

/** Returns the word sequences of the credited artists found in the candidate. */
function findArtists(artist, candidate) {
  const fields = [candidate.title, candidate.channel, candidate.uploader];
  const found = [];

  for (const name of [artist, ...splitArtists(artist)]) {
    const words = getWords(name);
    const matched = fields.some((field) => {
      if (words.length === 0) return contains(rawTokens(field), rawTokens(name));
      const fieldWords = getWords(field);
      return contains(fieldWords, words) || fieldWords.join("") === `${words.join("")}vevo`;
    });
    if (matched) found.push(words);
  }
  return found.sort((a, b) => b.length - a.length);
}

/** Candidate title words without the artist, split at the brackets. */
function candidateWords(title, artists) {
  const bracketed = getWords((title.match(BRACKETED) ?? []).join(" "));
  let outside = getWords(title.replace(BRACKETED, " "));
  const original = outside;
  for (const artist of artists) {
    if (artist.length > 0) outside = removeSequence(outside, artist);
  }
  // A title made only of the artist's name is also the song title
  return [...(outside.length > 0 ? outside : original), ...bracketed];
}

function hasExactSegment(title, wanted) {
  const target = wanted.trim().toLowerCase();
  return title
    .toLowerCase()
    .split(/\s[-–|:]\s|[()[\]"“”]/)
    .some((segment) => segment.trim() === target);
}

function checkVersion(wanted, words, diff) {
  const leftover = wanted.core.reduce((rest, word) => removeSequence(rest, [word]), words);
  const found = qualifiersIn(leftover);
  const extra = [...found].some((q) => !wanted.qualifiers.has(q));
  const missing = [...wanted.qualifiers].some((q) => !found.has(q));
  const otherRemixer =
    found.has("remix") && !wanted.remixer.every((word) => words.includes(word));

  return {
    ok: !extra && !otherRemixer && !(missing && diff > UNQUALIFIED_TOLERANCE_MS),
    rank: missing ? 1 : 0,
  };
}

function assess(track, wanted, candidate, index) {
  const title = candidate.title ?? "";
  const diff =
    typeof candidate.duration === "number" && track.durationMs
      ? Math.abs(candidate.duration * 1000 - track.durationMs)
      : Infinity;

  const artists = findArtists(track.artists.map((a) => a.name).join(", "), candidate);
  // An artist named within a longer title ("Hey Paula") is part of that title
  const titleWords = getWords(track.name);
  const removable = artists.filter(
    (artist) =>
      !contains(titleWords, artist) || wanted.required.every((word) => artist.includes(word))
  );
  const words = candidateWords(title, removable);
  // Featured artists are not title words, and each word counts once
  const unused = candidateWords(title.replace(FEATURING, " "), removable);
  const matched = wanted.required.filter((word) => {
    const at = unused.indexOf(word);
    if (at >= 0) unused.splice(at, 1);
    return at >= 0;
  }).length;
  const count = wanted.required.length;
  const needed = count <= 3 ? count : Math.ceil(count * 0.75);
  const version = checkVersion(wanted, words, diff);

  const checks = {
    artist: artists.length > 0,
    title: count > 0 ? matched >= needed : hasExactSegment(title, track.name),
    version: version.ok,
    duration: diff <= TOLERANCE_MS,
  };
  const failed = Object.keys(checks).filter((check) => !checks[check]);

  return { candidate, index, diff, failed, rank: version.rank };
}

const compareDiff = (a, b) => (a.diff === b.diff ? a.index - b.index : a.diff < b.diff ? -1 : 1);

function describeRejection({ candidate, diff, failed }) {
  const offset = Number.isFinite(diff) ? `${Math.round(diff / 1000)}s off` : "unknown duration";
  const url = `https://www.youtube.com/watch?v=${candidate.id}`;
  return `no confident YouTube match, ${failed.join(" and ")} check failed (closest: "${candidate.title}" ${url}, ${offset})`;
}

/**
 * Chooses among the candidates that pass every check: matching version first,
 * then closest duration, then the earlier result.
 *
 * @returns {{ videoId: string|null, thumbnails?: object[], reason?: string }}
 */
export function pickCandidate(track, candidates) {
  const wanted = parseTitle(track.name);
  const assessed = candidates.map((candidate, i) => assess(track, wanted, candidate, i));

  const [best] = assessed
    .filter(({ failed }) => failed.length === 0)
    .sort((a, b) => a.rank - b.rank || compareDiff(a, b));
  if (best) {
    return { videoId: best.candidate.id, thumbnails: best.candidate.thumbnails ?? [] };
  }

  const [closest] = assessed.sort(compareDiff);
  return {
    videoId: null,
    reason: closest ? describeRejection(closest) : "no YouTube results",
  };
}
