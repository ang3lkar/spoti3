import axios from "axios";
import sharp from "sharp";
import { logger } from "../../utils/logger.js";
import { cropToSquare } from "../../utils/image.js";
import { createItunesClient } from "./itunes.js";

const TIMEOUT_MS = 10000;

/** 4:3 YouTube thumbnails hold a 16:9 picture between black bars. */
async function squareThumbnail(buffer) {
  const { width, height } = await sharp(buffer).metadata();
  if (Math.abs(width / height - 4 / 3) > 0.05) return cropToSquare(buffer);

  const pictureHeight = Math.round((width * 9) / 16);
  const picture = await sharp(buffer)
    .extract({ left: 0, top: Math.round((height - pictureHeight) / 2), width, height: pictureHeight })
    .toBuffer();
  return cropToSquare(picture);
}

function thumbnailUrls({ videoId, thumbnails = [] }) {
  const area = ({ width = 0, height = 0 }) => width * height;
  const [largest] = [...thumbnails].sort((a, b) => area(b) - area(a));
  return [largest?.url, `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`].filter(Boolean);
}

/** The 600x600 version of an iTunes artwork URL, then the URL as given */
export function itunesImageUrls(url) {
  return [...new Set([url.replace("100x100bb", "600x600bb"), url])];
}

/** @returns {Promise<Uint8Array|null>} The first of the images that loads, as JPEG */
export async function fetchImage(urls, { get = axios.get, prepare = (buffer) => buffer } = {}) {
  for (const url of urls) {
    try {
      const { data } = await get(url, { responseType: "arraybuffer", timeout: TIMEOUT_MS });
      // Decoding rejects error pages, and every cover is declared a JPEG
      const image = await sharp(await prepare(Buffer.from(data))).jpeg().toBuffer();
      return new Uint8Array(image);
    } catch (err) {
      logger.debug(`No cover from ${url}: ${err.message}`);
    }
  }
  return null;
}

export function createArtworkFinder({ get = axios.get, findCoverUrl = createItunesClient() } = {}) {
  const firstImage = (urls, prepare) => fetchImage(urls, { get, prepare });

  async function fromItunes(track) {
    const url = await findCoverUrl(track);
    return url ? firstImage(itunesImageUrls(url)) : null;
  }

  /**
   * @param {object|null} track Null when there is too little to look up
   * @param {() => Promise<Uint8Array|null>} fallback
   * @returns {Promise<{ artBytes: Uint8Array|null, source?: "apple" }>}
   */
  async function withFallback(track, fallback) {
    const cover = track ? await fromItunes(track) : null;
    return cover ? { artBytes: cover, source: "apple" } : { artBytes: await fallback() };
  }

  /**
   * @param {object} track
   * @param {() => Promise<{ videoId: string, thumbnails?: object[] }|null>} getVideo
   *   Only called when iTunes has no cover
   * @returns {Promise<Uint8Array|null>} JPEG bytes
   */
  async function findArtwork(track, getVideo) {
    const { artBytes } = await withFallback(track, async () => {
      const video = await getVideo?.();
      return video ? firstImage(thumbnailUrls(video), squareThumbnail) : null;
    });
    return artBytes;
  }

  return Object.assign(findArtwork, { withFallback });
}

export const findArtwork = createArtworkFinder();
