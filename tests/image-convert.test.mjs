import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { convertToJpeg, createThumbnail, IMAGE_QUALITY, isHeif, MAX_IMAGE_SIZE } from "../lib/image-convert.ts";

const makeImage = (width, height, format = "jpeg") => {
  const image = sharp({ create: { width, height, channels: 3, background: "#888" } })
    // 位置情報（GPS）つきの元画像にする
    .withExif({ IFD0: { Make: "TestCam" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "12/1 20/1 44/1" } });
  return (format === "png" ? image.png() : image.jpeg()).toBuffer();
};

test("source images really carry GPS before conversion", async () => {
  const { exif } = await sharp(await makeImage(100, 80)).metadata();
  // GPS IFD へのポインタ（タグ 0x8825）があること
  assert.ok(exif.includes(Buffer.from([0x88, 0x25])) || exif.includes(Buffer.from([0x25, 0x88])));
});

test("shrinks the long side to 2400px and drops metadata", async () => {
  const output = await convertToJpeg(await makeImage(3600, 2400));
  const meta = await sharp(output).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, 2400);
  assert.equal(meta.height, 1600);
  assert.equal(meta.exif, undefined);
});

test("does not enlarge images at or under 2400px", async () => {
  const exact = await sharp(await convertToJpeg(await makeImage(2400, 1000))).metadata();
  assert.deepEqual([exact.width, exact.height], [2400, 1000]);
  const small = await sharp(await convertToJpeg(await makeImage(1200, 900, "png"))).metadata();
  assert.deepEqual([small.format, small.width, small.height], ["jpeg", 1200, 900]);
});

test("uses the same size and quality settings as the Drive flow", () => {
  assert.equal(MAX_IMAGE_SIZE, 2400);
  assert.equal(IMAGE_QUALITY, 85);
});

test("thumbnails are small JPEGs without metadata", async () => {
  const thumb = await sharp(await createThumbnail(await convertToJpeg(await makeImage(3000, 2000)))).metadata();
  assert.deepEqual([thumb.format, thumb.width, thumb.exif], ["jpeg", 480, undefined]);
});

test("detects HEIC/HEIF by the ftyp brand", () => {
  const header = brand => new Uint8Array([0, 0, 0, 24, ...Buffer.from("ftyp"), ...Buffer.from(brand)]);
  assert.equal(isHeif(header("heic")), true);
  assert.equal(isHeif(header("mif1")), true);
  assert.equal(isHeif(header("qt  ")), false);
  assert.equal(isHeif(new Uint8Array([0xff, 0xd8, 0xff])), false);
});
