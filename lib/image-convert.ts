import sharp from "sharp";
import convert from "heic-convert";

export const MAX_IMAGE_SIZE = 2400;
export const IMAGE_QUALITY = 85;
export const THUMB_SIZE = 480;
export const THUMB_QUALITY = 80;

// HEIC / HEIF の目印（ftyp の銘柄）
const HEIF_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]);

/**
 * ファイルの先頭を見て、HEIC / HEIF の写真かどうかを判定する。
 *
 * 1. 4〜8バイト目が ftyp かを見る
 * 2. 続く銘柄が HEIC / HEIF のものかを見る
 *
 * @example
 * isHeif(heicBytes); // => true
 */
export function isHeif(input: Uint8Array) {
  if (input.length < 12) return false;
  const text = (start: number) => String.fromCharCode(...input.subarray(start, start + 4));
  return text(4) === "ftyp" && HEIF_BRANDS.has(text(8));
}

/**
 * 写真を、長辺2400px以内・品質85の JPEG に変換する（位置情報などのメタデータは付けない）。
 *
 * 1. HEIC / HEIF なら、いったん JPEG にする
 * 2. 向きを直し、長辺2400pxに収める（拡大はしない）
 * 3. 品質85の JPEG にする
 *
 * @example
 * await convertToJpeg(heicBuffer); // => 1800×2400 の JPEG の Buffer
 */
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

/**
 * 一覧に出す小さいサムネイル（長辺480px）を作る。
 *
 * 1. 長辺480pxに収める（拡大はしない）
 * 2. 品質80の JPEG にする
 *
 * @example
 * await createThumbnail(jpeg); // => 360×480 の JPEG の Buffer
 */
export async function createThumbnail(jpeg: Buffer) {
  return sharp(jpeg)
    .resize({ width: THUMB_SIZE, height: THUMB_SIZE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: THUMB_QUALITY, mozjpeg: true })
    .toBuffer();
}
