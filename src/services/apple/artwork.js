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

export function createArtworkFinder({ get = axios.get, findCoverUrl = createItunesClient() } = {}) {
  async function firstImage(urls, prepare = (buffer) => buffer) {
    for (const url of urls) {
      try {
        const { data } = await get(url, { responseType: "arraybuffer", timeout: TIMEOUT_MS });
        // Decoding rejects error pages, and setTags declares every cover a JPEG
        const image = await sharp(await prepare(Buffer.from(data))).jpeg().toBuffer();
        return new Uint8Array(image);
      } catch (err) {
        logger.debug(`No cover from ${url}: ${err.message}`);
      }
    }
    return null;
  }

  async function fromItunes(track) {
    const url = await findCoverUrl(track);
    return url ? firstImage([...new Set([url.replace("100x100bb", "600x600bb"), url])]) : null;
  }

  /**
   * @param {object} track
   * @param {() => Promise<{ videoId: string, thumbnails?: object[] }|null>} getVideo
   *   Only called when iTunes has no cover
   * @returns {Promise<Uint8Array|null>} JPEG bytes
   */
  return async function findArtwork(track, getVideo) {
    const cover = await fromItunes(track);
    if (cover) return cover;

    const video = await getVideo?.();
    return video ? firstImage(thumbnailUrls(video), squareThumbnail) : null;
  };
}

export const findArtwork = createArtworkFinder();
