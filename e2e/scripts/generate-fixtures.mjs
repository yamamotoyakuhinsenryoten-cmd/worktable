// テスト用の写真・動画を作る（実在の写真・動画は使わない。位置情報は架空の座標）。
// 生成物は e2e/.generated/（gitignore 済み）。あるものは作り直さない。
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync, writeSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import ffmpegPath from "ffmpeg-static";
import { GENERATED_DIR } from "../support/env.mjs";

export const MAX_IMAGE_BYTES = 52_428_800;
export const MAX_VIDEO_BYTES = 209_715_200;
// 架空の座標（実在の場所を指さない）
const FAKE_ISO6709 = "+12.3456+123.4567+000.000/";

mkdirSync(GENERATED_DIR, { recursive: true });
const out = name => path.join(GENERATED_DIR, name);
const missing = name => !existsSync(out(name));

function color(i) {
  return { r: (i * 53) % 256, g: (i * 97) % 256, b: (i * 151) % 256 };
}

// GPS つきの EXIF（架空の座標）
const GPS_EXIF = {
  IFD0: { Make: "E2E", Model: "Synthetic" },
  IFD3: { GPSLatitudeRef: "N", GPSLatitude: "12/1 20/1 44/1", GPSLongitudeRef: "E", GPSLongitude: "123/1 27/1 24/1" },
};

async function noiseJpeg(name, width, height, { gps = false, quality = 92 } = {}) {
  if (!missing(name)) return;
  const raw = randomBytes(width * height * 3);
  let img = sharp(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality });
  if (gps) img = img.withExif(GPS_EXIF);
  await img.toFile(out(name));
}

async function plainImage(name, width, height, i, format = "jpeg", { gps = false } = {}) {
  if (!missing(name)) return;
  let img = sharp({ create: { width, height, channels: 3, background: color(i) } })
    .composite([{ input: Buffer.from(`<svg width="${width}" height="${height}"><text x="20" y="${Math.round(height / 2)}" font-size="${Math.round(height / 6)}" fill="white">E2E ${i}</text></svg>`) }]);
  img = format === "png" ? img.png() : img.jpeg({ quality: 90 });
  if (gps) img = img.withExif(GPS_EXIF);
  await img.toFile(out(name));
}

/** JPEG の末尾（EOI の後）に 0 を足して、ちょうどの大きさにする */
function padTo(source, name, size) {
  if (!missing(name)) return;
  const head = readFileSync(out(source));
  if (head.length > size) throw new Error(`${source} が大きすぎます`);
  const fd = openSync(out(name), "w");
  writeSync(fd, head);
  const zero = Buffer.alloc(1024 * 1024);
  let left = size - head.length;
  while (left > 0) { const n = Math.min(left, zero.length); writeSync(fd, zero, 0, n); left -= n; }
  closeSync(fd);
}

/** MP4 の末尾に free の箱を足して、ちょうどの大きさにする（再生には影響しない） */
function padMp4To(source, name, size) {
  if (!missing(name)) return;
  const body = readFileSync(out(source));
  const extra = size - body.length;
  if (extra < 8) throw new Error("動画の埋め草が足りません");
  const fd = openSync(out(name), "w");
  writeSync(fd, body);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(extra, 0);
  header.write("free", 4, "latin1");
  writeSync(fd, header);
  const zero = Buffer.alloc(1024 * 1024);
  let left = extra - 8;
  while (left > 0) { const n = Math.min(left, zero.length); writeSync(fd, zero, 0, n); left -= n; }
  closeSync(fd);
}

function ffmpeg(name, extra) {
  if (!missing(name)) return;
  const result = spawnSync(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", "testsrc=size=320x240:rate=30", "-f", "lavfi", "-i", "sine=frequency=440",
    "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", ...extra, out(name)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`ffmpeg に失敗しました: ${result.stderr}`);
}

// meta の箱の外（mdat の中）に位置情報の目印がある MP4（位置情報を消せずに失敗する形。tests/mp4-location.test.mjs と同じ形）
function markerInMdat(name) {
  if (!missing(name)) return;
  const text = v => Buffer.from(v, "latin1");
  const box = (type, ...payload) => {
    const body = Buffer.concat(payload);
    const header = Buffer.alloc(8);
    header.writeUInt32BE(body.length + 8, 0);
    header.write(type, 4, "latin1");
    return Buffer.concat([header, body]);
  };
  const stsz = (sizes) => { const b = Buffer.alloc(12 + sizes.length * 4); b.writeUInt32BE(0, 4); b.writeUInt32BE(sizes.length, 8); sizes.forEach((s, i) => b.writeUInt32BE(s, 12 + i * 4)); return box("stsz", b); };
  const stco = (offsets) => { const b = Buffer.alloc(8 + offsets.length * 4); b.writeUInt32BE(offsets.length, 4); offsets.forEach((o, i) => b.writeUInt32BE(o, 8 + i * 4)); return box("stco", b); };
  const stsc = () => { const b = Buffer.alloc(20); b.writeUInt32BE(1, 4); b.writeUInt32BE(1, 8); b.writeUInt32BE(1, 12); b.writeUInt32BE(1, 16); return box("stsc", b); };
  const trak = box("trak", box("tkhd", Buffer.alloc(84)), box("mdia", box("mdhd", Buffer.alloc(24)), box("minf", box("stbl", stsc(), stsz([8]), stco([28])))));
  const moov = box("moov", box("mvhd", Buffer.alloc(100)), trak);
  const bytes = Buffer.concat([box("ftyp", text("qt  0000")), box("mdat", Buffer.alloc(8), text("raw com.apple.quicktime.location.ISO6709 +12.3+123.4/")), moov]);
  writeFileSync(out(name), bytes);
}

/** EXIF に GPS の IFD（タグ 0x8825）があるか */
export function hasGpsIfd(exif) {
  if (!exif) return false;
  return exif.includes(Buffer.from([0x88, 0x25])) || exif.includes(Buffer.from([0x25, 0x88]));
}

export async function generate() {
  // 小さい写真（添付・送信用）
  for (let i = 1; i <= 21; i++) await plainImage(`photo-${String(i).padStart(2, "0")}.jpg`, 640, 480, i);
  // 2400px を超える写真（GPS つき）、ちょうど 2400px、2400px 未満の PNG
  await plainImage("over-2400-gps.jpg", 3600, 2700, 31, "jpeg", { gps: true });
  await plainImage("exact-2400.jpg", 2400, 1600, 32);
  await plainImage("under-2400.png", 1200, 800, 33, "png");
  // 5MB 以上の写真（ノイズ）3枚
  for (let i = 1; i <= 3; i++) await noiseJpeg(`large-${i}.jpg`, 2600, 2000, { quality: 95 });
  // 50MB ちょうどと 1バイト超（添付の確認だけに使う）
  padTo("photo-01.jpg", "image-50mb.jpg", MAX_IMAGE_BYTES);
  padTo("photo-02.jpg", "image-50mb-plus1.jpg", MAX_IMAGE_BYTES + 1);
  // 変換に失敗する写真（中身が画像ではない）
  if (missing("corrupt.jpg")) writeFileSync(out("corrupt.jpg"), randomBytes(20_000));

  // 動画: 位置情報つき（iPhone と同じ meta の keys の形）、位置情報なし
  ffmpeg("video-gps.mp4", ["-metadata", `com.apple.quicktime.location.ISO6709=${FAKE_ISO6709}`, "-movflags", "+use_metadata_tags"]);
  ffmpeg("video-plain.mp4", []);
  for (let i = 1; i <= 5; i++) if (missing(`video-${i}.mp4`)) copyFileSync(out("video-plain.mp4"), out(`video-${i}.mp4`));
  padMp4To("video-plain.mp4", "video-200mb.mp4", MAX_VIDEO_BYTES);
  padMp4To("video-plain.mp4", "video-200mb-plus1.mp4", MAX_VIDEO_BYTES + 1);
  markerInMdat("video-marker-in-mdat.mp4");

  // 大きさの確認
  const expect = { "image-50mb.jpg": MAX_IMAGE_BYTES, "image-50mb-plus1.jpg": MAX_IMAGE_BYTES + 1, "video-200mb.mp4": MAX_VIDEO_BYTES, "video-200mb-plus1.mp4": MAX_VIDEO_BYTES + 1 };
  for (const [name, size] of Object.entries(expect)) {
    if (statSync(out(name)).size !== size) throw new Error(`${name} の大きさが ${size} ではありません`);
  }
  for (let i = 1; i <= 3; i++) if (statSync(out(`large-${i}.jpg`)).size < 5 * 1024 * 1024) throw new Error(`large-${i}.jpg が 5MB 未満です`);
  const meta = await sharp(out("over-2400-gps.jpg")).metadata();
  // GPS の IFD（タグ 0x8825）があることを確かめる
  if (!hasGpsIfd(meta.exif)) throw new Error("over-2400-gps.jpg に GPS が入っていません");
  if (!readFileSync(out("video-gps.mp4")).includes(Buffer.from("ISO6709", "latin1"))) throw new Error("video-gps.mp4 に位置情報が入っていません");
}

await generate();
console.log(`テストデータを用意しました: ${GENERATED_DIR}`);
