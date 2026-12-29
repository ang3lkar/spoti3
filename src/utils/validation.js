/**
 * Validates the URL or library path and returns the source and value
 * @param {string} url A Spotify/YouTube URL or an Apple Music library .xml path
 * @returns {object} { value: url, source: "spotify" | "youtube" | "apple" }
 * @throws {Error} If the input is none of the above
 */
export function validateUrl(url) {
  if (/\.xml$/i.test(url) && !url.includes("://")) {
    return { value: url, source: "apple" };
  } else if (url.includes("spotify.com")) {
    return { value: url, source: "spotify" };
  } else if (url.includes("youtube.com") || url.includes("youtu.be")) {
    return { value: url, source: "youtube" };
  }

  throw new Error(
    "Invalid URL - must be a Spotify or YouTube URL, or a path to an Apple Music library .xml file"
  );
}
