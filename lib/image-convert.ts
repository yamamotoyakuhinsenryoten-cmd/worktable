import sharp from "sharp";
import convert from "heic-convert";

export const MAX_IMAGE_SIZE = 2400;
export const IMAGE_QUALITY = 85;
export const THUMB_SIZE = 480;
export const THUMB_QUALITY = 80;

// HEIC / HEIF の目印（ftyp の銘柄）
const HEIF_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]);

export function isHeif(input: Uint8Array) {
  if (input.length < 12) return false;
  const text = (start: number) => String.fromCharCode(...input.subarray(start, start + 4));
  return text(4) === "ftyp" && HEIF_BRANDS.has(text(8));
}

export async function convertToJpeg(input: Buffer, heif = isHeif(input)) {
  let imageBuffer = input;

  if (heif) {
    const converted = await convert({ buffer: input, format: "JPEG", quality: 1 });
    imageBuffer = Buffer.from(converted);
  }

  // メタデータ（位置情報を含む）は付けずに書き出す
  return sharp(imageBuffer)
    .rotate()
    .resize({ width: MAX_IMAGE_SIZE, height: MAX_IMAGE_SIZE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: IMAGE_QUALITY, mozjpeg: true })
    .toBuffer();
}

export async function createThumbnail(jpeg: Buffer) {
  return sharp(jpeg)
    .resize({ width: THUMB_SIZE, height: THUMB_SIZE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: THUMB_QUALITY, mozjpeg: true })
    .toBuffer();
}
