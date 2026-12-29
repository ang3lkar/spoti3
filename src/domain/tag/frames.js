/**
 * Raw ID3v2.3/2.4 frame access. mp3tag.js re-encodes every frame it writes, so
 * changing a cover without disturbing other tags has to copy them as bytes.
 */

const HEADER_LENGTH = 10;
const FLAG_UNSYNCHRONISED = 0x80;
const FLAG_EXTENDED = 0x40;
const FLAG_FOOTER = 0x10;
// "Other" and "front cover", the picture types players show as the cover
const COVER_TYPES = [0, 3];
const ENCODINGS = ["latin1", "utf-16", "utf-16be", "utf-8"];

const synchsafe = (bytes) => bytes.reduce((total, byte) => total * 128 + byte, 0);
const toSynchsafe = (size) => [21, 14, 7, 0].map((shift) => (size >> shift) & 0x7f);

function frameSize(buffer, offset, version) {
  const bytes = buffer.subarray(offset + 4, offset + 8);
  if (version === 3) return buffer.readUInt32BE(offset + 4);
  if (bytes.some((byte) => byte & 0x80)) throw new Error("malformed ID3v2 tag");
  return synchsafe(bytes);
}

/**
 * @returns {{ version: number, frames: { id: string, raw: Buffer }[], audio: Buffer }}
 * @throws {Error} with code "NO_TAG" when there is no ID3v2 tag
 */
export function parseTag(buffer) {
  if (buffer.toString("latin1", 0, 3) !== "ID3") {
    throw Object.assign(new Error("no ID3v2 tag"), { code: "NO_TAG" });
  }
  const version = buffer[3];
  const flags = buffer[5];
  if (version !== 3 && version !== 4) throw new Error(`ID3v2.${version} is not supported`);
  if (flags & (FLAG_UNSYNCHRONISED | FLAG_EXTENDED)) {
    throw new Error("unsynchronised or extended ID3v2 tags are not supported");
  }

  const end = HEADER_LENGTH + synchsafe(buffer.subarray(6, 10));
  if (end > buffer.length) throw new Error("malformed ID3v2 tag");

  const frames = [];
  let offset = HEADER_LENGTH;
  while (offset + HEADER_LENGTH <= end && buffer[offset] !== 0) {
    const id = buffer.toString("latin1", offset, offset + 4);
    const next = offset + HEADER_LENGTH + frameSize(buffer, offset, version);
    if (!/^[A-Z0-9]{4}$/.test(id) || next > end) throw new Error("malformed ID3v2 tag");
    frames.push({ id, raw: buffer.subarray(offset, next) });
    offset = next;
  }
  if (buffer.subarray(offset, end).some((byte) => byte !== 0)) {
    throw new Error("malformed ID3v2 tag");
  }

  let audioStart = end + (flags & FLAG_FOOTER ? HEADER_LENGTH : 0);
  while (buffer[audioStart] === 0) audioStart += 1; // undeclared padding

  return { version, frames, audio: buffer.subarray(audioStart) };
}

export function readText({ frames }, id) {
  const body = frames.find((frame) => frame.id === id)?.raw.subarray(HEADER_LENGTH);
  const encoding = ENCODINGS[body?.[0]];
  if (!encoding) return "";
  let bytes = body.subarray(1);
  const bigEndian = encoding === "utf-16be" || (bytes[0] === 0xfe && bytes[1] === 0xff);
  if (bigEndian) bytes = Buffer.from(bytes).swap16();
  const text = new TextDecoder(bigEndian ? "utf-16" : encoding).decode(bytes);
  return text.split("\0").map((value) => value.trim()).filter(Boolean).join(" & ");
}

function isCover({ id, raw }) {
  if (id !== "APIC") return false;
  const body = raw.subarray(HEADER_LENGTH);
  return COVER_TYPES.includes(body[body.indexOf(0, 1) + 1]);
}

/** Whether the tag's only cover is exactly this image */
export function hasSameCover({ frames }, artBytes) {
  const covers = frames.filter(isCover);
  return covers.length === 1 && covers[0].raw.subarray(-artBytes.length).equals(artBytes);
}

export function hasCover({ frames }) {
  return frames.some(isCover);
}

function pictureFrame(artBytes, version) {
  const body = Buffer.concat([
    Buffer.from("\0image/jpeg\0\x03Album image\0", "latin1"),
    artBytes,
  ]);
  const header = Buffer.alloc(HEADER_LENGTH);
  header.write("APIC", "latin1");
  if (version === 3) header.writeUInt32BE(body.length, 4);
  else header.set(toSynchsafe(body.length), 4);
  return { id: "APIC", raw: Buffer.concat([header, body]) };
}

/**
 * The file with its cover replaced or added. Every other frame, pictures of
 * other types included, and the audio are copied byte for byte. No padding is
 * written.
 */
export function withCover({ version, frames, audio }, artBytes) {
  const others = frames.filter((frame) => !isCover(frame));
  // Before other pictures, and before TCMP, where mp3tag.js stops reading
  const at = others.findIndex(({ id }) => id === "APIC" || id === "TCMP");
  others.splice(at < 0 ? others.length : at, 0, pictureFrame(artBytes, version));

  const body = Buffer.concat(others.map(({ raw }) => raw));
  const header = Buffer.from([0x49, 0x44, 0x33, version, 0, 0, ...toSynchsafe(body.length)]);
  return Buffer.concat([header, body, audio]);
}
