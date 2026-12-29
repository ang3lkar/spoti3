import { greekToLatin } from "../../utils/basic.js";

const ARTIST_SEPARATOR = /,|&|;|\/|\bfeat\b\.?|\bft\.|\bfeaturing\b|\bwith\b|\band\b|\sx\s/i;

export function getWords(text) {
  return (
    greekToLatin(text ?? "")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/['’]/g, "")
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

export function splitArtists(text) {
  return (text ?? "")
    .split(ARTIST_SEPARATOR)
    .map((name) => name.trim())
    .filter(Boolean);
}

export function artistNames(text) {
  return splitArtists(text)
    .map((name) => getWords(name).join(" "))
    .filter(Boolean);
}

export function artistsMatch(expected, actual) {
  const names = new Set(artistNames(actual ?? ""));
  return artistNames(expected ?? "").some((name) => names.has(name));
}
