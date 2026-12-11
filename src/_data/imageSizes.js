// Pixel dimensions of every image in src/assets/images, keyed by filename,
// e.g. imageSizes["3K7A1901.webp"] → { width: 1800, height: 1199 }.
// Read from the file headers at build time, so new photos need no extra data.
// The gallery uses these to show photos uncropped on phones.
const fs = require("fs");
const path = require("path");

const IMAGES_DIR = path.join(__dirname, "..", "assets", "images");

function readSize(file) {
  const buf = Buffer.alloc(32);
  const fd = fs.openSync(file, "r");
  fs.readSync(fd, buf, 0, buf.length, 0);
  fs.closeSync(fd);

  // PNG: width and height sit in the IHDR chunk, big-endian
  if (buf.toString("ascii", 1, 4) === "PNG") {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }

  const isWebp =
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP";
  if (!isWebp) return null;

  switch (buf.toString("ascii", 12, 16)) {
    case "VP8 ": // lossy
      return {
        width: buf.readUInt16LE(26) & 0x3fff,
        height: buf.readUInt16LE(28) & 0x3fff,
      };
    case "VP8L": {
      // lossless
      const bits = buf.readUInt32LE(21);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
    case "VP8X": // extended
      return {
        width: buf.readUIntLE(24, 3) + 1,
        height: buf.readUIntLE(27, 3) + 1,
      };
    default:
      return null;
  }
}

module.exports = () => {
  const sizes = {};
  for (const entry of fs.readdirSync(IMAGES_DIR, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const size = readSize(path.join(IMAGES_DIR, entry.name));
    if (size) sizes[entry.name] = size;
  }
  return sizes;
};
