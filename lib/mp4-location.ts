// MP4 / MOV の位置情報を、ファイルの長さを変えずに消す処理（ブラウザとサーバーで共用する）。
// ファイル全体は区切って読み、一度にメモリへ読まない。

export type ReadRange = (start: number, end: number) => Promise<Uint8Array>;

export type Patch = { offset: number; bytes: Uint8Array };

export type LocationStripFailure = "unreadable" | "remaining" | "referenced";

export class LocationStripError extends Error {
  readonly reason: LocationStripFailure;

  constructor(message: string, reason: LocationStripFailure = "unreadable") {
    super(message);
    this.name = "LocationStripError";
    this.reason = reason;
  }
}

type Box = { type: string; start: number; size: number; headerSize: number };
type Range = [start: number, end: number];

const MAX_MOOV_BYTES = 64 * 1024 * 1024;
const MAX_TOP_LEVEL_STRIP_BYTES = 16 * 1024 * 1024;
const MAX_EMBEDDED_META_BYTES = 1024 * 1024;
const META_SEARCH_WINDOW = 64 * 1024;
export const SCAN_CHUNK_BYTES = 4 * 1024 * 1024;
// 区切りの境目で目印が欠けないように、区切りの端を重ねて読む
export const SCAN_OVERLAP_BYTES = 64;
const CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "edts", "mvex"]);
const STRIP_TYPES = new Set(["udta", "meta"]);
const TOP_LEVEL_STRIP_TYPES = new Set(["udta", "meta", "uuid"]);
const META_CHILDREN = new Set(["hdlr", "keys", "ilst"]);
const FREE = [0x66, 0x72, 0x65, 0x65];
const ascii = (text: string) => [...text].map(char => char.charCodeAt(0));
// 位置情報の目印: ©xyz（udta）、ISO6709 と location（meta の keys）、loci（3GPP）
const MOOV_MARKERS = [[0xa9, 0x78, 0x79, 0x7a], ascii("ISO6709"), ascii("location"), ascii("loci")];
// 映像・音声の本体では、偶然に一致しにくい長い目印だけを使う
const BODY_MARKERS = [ascii("ISO6709"), ascii("location")];

function readType(bytes: Uint8Array, offset: number) {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

function view(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function readBoxHeader(bytes: Uint8Array, offset: number, limit: number, base: number): Box {
  if (offset + 8 > bytes.length) throw new LocationStripError("動画の構造を読めません");
  let size = view(bytes).getUint32(offset);
  let headerSize = 8;
  if (size === 1) {
    if (offset + 16 > bytes.length) throw new LocationStripError("動画の構造を読めません");
    size = Number(view(bytes).getBigUint64(offset + 8));
    headerSize = 16;
  } else if (size === 0) {
    size = limit - (base + offset);
  }
  if (size < headerSize || base + offset + size > limit) throw new LocationStripError("動画の構造を読めません");
  return { type: readType(bytes, offset + 4), start: base + offset, size, headerSize };
}

async function readTopLevelBoxes(read: ReadRange, fileSize: number) {
  const boxes: Box[] = [];
  let offset = 0;
  while (offset < fileSize) {
    const header = await read(offset, Math.min(offset + 16, fileSize));
    boxes.push(readBoxHeader(header, 0, fileSize, offset));
    offset += boxes[boxes.length - 1].size;
  }
  return boxes;
}

function childBoxes(bytes: Uint8Array, from: number, to: number) {
  const boxes: Box[] = [];
  let offset = from;
  while (offset < to) {
    const box = readBoxHeader(bytes, offset, to, 0);
    boxes.push(box);
    offset += box.size;
  }
  return boxes;
}

function neuter(bytes: Uint8Array, box: Box) {
  bytes.set(FREE, box.start + 4);
  bytes.fill(0, box.start + box.headerSize, box.start + box.size);
}

function stripMoov(moov: Uint8Array) {
  let stripped = 0;
  const walk = (from: number, to: number) => {
    for (const box of childBoxes(moov, from, to)) {
      if (STRIP_TYPES.has(box.type)) {
        neuter(moov, box);
        stripped++;
      } else if (CONTAINERS.has(box.type)) {
        walk(box.start + box.headerSize, box.start + box.size);
      }
    }
  };
  const root = readBoxHeader(moov, 0, moov.length, 0);
  walk(root.headerSize, root.size);
  return stripped;
}

function findMarkers(bytes: Uint8Array, markers: number[][]) {
  const found: number[] = [];
  for (const marker of markers) {
    outer: for (let i = 0; i <= bytes.length - marker.length; i++) {
      for (let j = 0; j < marker.length; j++) if (bytes[i + j] !== marker[j]) continue outer;
      found.push(i);
    }
  }
  return found;
}

function findMoov(boxes: Box[]) {
  if (boxes.some(box => box.type === "moof")) throw new LocationStripError("分割形式の動画は位置情報を消せません");
  const moovs = boxes.filter(box => box.type === "moov");
  if (moovs.length !== 1) throw new LocationStripError("動画の構造を読めません");
  if (moovs[0].size > MAX_MOOV_BYTES) throw new LocationStripError("動画の構造が大きすぎます");
  return moovs[0];
}

const inside = (position: number, ranges: Range[]) => ranges.some(([start, end]) => position >= start && position < end);
const overlaps = ([start, end]: Range, ranges: Range[]) => ranges.some(([s, e]) => s < end && e > start);

// moov の外（映像・音声の本体など）を区切って読み、目印の位置を返す
async function scanOutside(read: ReadRange, fileSize: number, skip: Range[]) {
  const hits = new Set<number>();
  for (let offset = 0; offset < fileSize; offset += SCAN_CHUNK_BYTES) {
    const bytes = await read(offset, Math.min(offset + SCAN_CHUNK_BYTES + SCAN_OVERLAP_BYTES, fileSize));
    for (const position of findMarkers(bytes, BODY_MARKERS)) {
      if (!inside(offset + position, skip)) hits.add(offset + position);
    }
  }
  return [...hits].sort((a, b) => a - b);
}

// 各トラックのサンプル（再生に使う部分）が置かれている範囲を、moov の表から求める
/**
 * 動画の各トラックが再生に使う部分（サンプル）の置き場所を、moov の表から求める。
 *
 * 1. moov の中のトラックを順に見る
 * 2. チャンクの位置、サンプルの大きさ、チャンクごとのサンプル数を読む
 * 3. チャンクごとに、始まりと終わりの位置を並べて返す
 *
 * @example
 * sampleRanges(moovBytes); // => [[28, 1028], [1028, 2028]]
 */
export function sampleRanges(moov: Uint8Array): Range[] {
  const ranges: Range[] = [];
  const find = (from: number, to: number, type: string) => childBoxes(moov, from, to).find(box => box.type === type);
  const body = (box: Box) => [box.start + box.headerSize, box.start + box.size] as const;
  const root = readBoxHeader(moov, 0, moov.length, 0);
  const data = view(moov);

  for (const trak of childBoxes(moov, root.headerSize, root.size).filter(box => box.type === "trak")) {
    const mdia = find(...body(trak), "mdia");
    const minf = mdia && find(...body(mdia), "minf");
    const stbl = minf && find(...body(minf), "stbl");
    if (!stbl) continue;
    const stco = find(...body(stbl), "stco");
    const co64 = find(...body(stbl), "co64");
    const stsz = find(...body(stbl), "stsz");
    const stsc = find(...body(stbl), "stsc");
    if ((!stco && !co64) || !stsz || !stsc) throw new LocationStripError("動画のサンプルの位置を読めません");

    const offsets: number[] = [];
    const table = (stco ?? co64)!;
    const chunkCount = data.getUint32(table.start + 12);
    for (let i = 0; i < chunkCount; i++) {
      offsets.push(stco ? data.getUint32(stco.start + 16 + i * 4) : Number(data.getBigUint64(co64!.start + 16 + i * 8)));
    }
    const fixedSize = data.getUint32(stsz.start + 12);
    const sampleCount = data.getUint32(stsz.start + 16);
    const sampleSize = (index: number) => fixedSize || data.getUint32(stsz.start + 20 + index * 4);
    const entries = Array.from({ length: data.getUint32(stsc.start + 12) }, (_, i) => ({
      firstChunk: data.getUint32(stsc.start + 16 + i * 12),
      perChunk: data.getUint32(stsc.start + 20 + i * 12),
    }));

    let sample = 0;
    for (let chunk = 0; chunk < offsets.length && sample < sampleCount; chunk++) {
      const entry = entries.filter(item => item.firstChunk <= chunk + 1).at(-1);
      if (!entry) throw new LocationStripError("動画のサンプルの位置を読めません");
      let length = 0;
      for (let k = 0; k < entry.perChunk && sample < sampleCount; k++, sample++) length += sampleSize(sample);
      ranges.push([offsets[chunk], offsets[chunk] + length]);
    }
  }
  return ranges;
}

// 目印を含む、形の正しい meta の箱（いちばん内側）を探す
async function findEnclosingMeta(read: ReadRange, fileSize: number, position: number): Promise<Box | null> {
  const windowStart = Math.max(0, position - META_SEARCH_WINDOW);
  const windowEnd = Math.min(fileSize, position + MAX_EMBEDDED_META_BYTES);
  const bytes = await read(windowStart, windowEnd);
  const data = view(bytes);

  for (let p = position - windowStart - 4; p >= 0; p--) {
    if (readType(bytes, p + 4) !== "meta") continue;
    const size = data.getUint32(p);
    if (size < 16 || p + size > bytes.length || windowStart + p + size <= position) continue;
    // QuickTime の meta は中身がすぐ始まり、ISO の meta は4バイトの版・フラグの後に始まる
    for (const childStart of [p + 8, p + 12]) {
      try {
        const children = childBoxes(bytes, childStart, p + size);
        if (children.some(child => META_CHILDREN.has(child.type))) {
          return { type: "meta", start: windowStart + p, size, headerSize: 8 };
        }
      } catch {
        // この位置は meta の箱ではない
      }
    }
  }
  return null;
}

async function zeroedBox(read: ReadRange, box: Box): Promise<Patch> {
  const bytes = new Uint8Array(box.size);
  bytes.set(await read(box.start, box.start + box.headerSize));
  neuter(bytes, { ...box, start: 0 });
  return { offset: box.start, bytes };
}

/**
 * 動画の位置情報を、ファイルの長さを変えずに消すための書き換え（場所とバイト列）を作る。
 *
 * 1. moov の中の udta と meta を free に変えて0で埋める
 * 2. 先頭の階層の udta・meta・uuid も同じように埋める
 * 3. ファイル全体を区切って読み、残った位置情報の写し（meta）も埋める
 * 4. 再生に使う部分や meta の外に目印があれば、消さずに失敗にする
 *
 * @example
 * await planLocationStrip(read, file.size); // => [{ offset: 21277572, bytes: Uint8Array(14199) }, …]
 */
export async function planLocationStrip(read: ReadRange, fileSize: number): Promise<Patch[]> {
  const boxes = await readTopLevelBoxes(read, fileSize);
  const moovBox = findMoov(boxes);
  const original = await read(moovBox.start, moovBox.start + moovBox.size);
  const moov = new Uint8Array(original);
  stripMoov(moov);
  if (findMarkers(moov, MOOV_MARKERS).length > 0) throw new LocationStripError("動画の位置情報を消せませんでした", "remaining");

  const patches: Patch[] = [{ offset: moovBox.start, bytes: moov }];
  for (const box of boxes.filter(item => TOP_LEVEL_STRIP_TYPES.has(item.type))) {
    if (box.size > MAX_TOP_LEVEL_STRIP_BYTES) throw new LocationStripError("動画の位置情報を消せませんでした", "remaining");
    patches.push(await zeroedBox(read, box));
  }

  // moov の外に残った写し（iPhone は本体の中に meta の写しを残すことがある）
  const planned = (): Range[] => patches.map(patch => [patch.offset, patch.offset + patch.bytes.length]);
  const hits = await scanOutside(read, fileSize, planned());
  if (hits.length > 0) {
    const samples = sampleRanges(original);
    for (const position of hits) {
      if (inside(position, planned())) continue;
      const box = await findEnclosingMeta(read, fileSize, position);
      if (!box) throw new LocationStripError("動画の位置情報を消せませんでした", "remaining");
      // 再生に使う部分は消さずに失敗にする
      if (overlaps([box.start, box.start + box.size], samples)) {
        throw new LocationStripError("動画の再生に使う部分に位置情報があるため、保存しませんでした", "referenced");
      }
      if (overlaps([box.start, box.start + box.size], planned())) throw new LocationStripError("動画の構造を読めません");
      patches.push(await zeroedBox(read, box));
    }
  }
  return patches.sort((a, b) => a.offset - b.offset);
}

/**
 * 保存した動画に、位置情報が残っていないかを確かめる。
 *
 * 1. 先頭の階層に udta・meta・uuid がないことを確かめる
 * 2. moov に udta・meta の箱と目印がないことを確かめる
 * 3. ファイル全体を区切って読み、目印がないことを確かめる
 *
 * @example
 * await hasNoLocation(read, size); // => true
 */
export async function hasNoLocation(read: ReadRange, fileSize: number): Promise<boolean> {
  const boxes = await readTopLevelBoxes(read, fileSize);
  if (boxes.some(box => TOP_LEVEL_STRIP_TYPES.has(box.type))) return false;
  const moovBox = findMoov(boxes);
  const moov = new Uint8Array(await read(moovBox.start, moovBox.start + moovBox.size));
  if (stripMoov(moov) > 0 || findMarkers(moov, MOOV_MARKERS).length > 0) return false;
  return (await scanOutside(read, fileSize, [[moovBox.start, moovBox.start + moovBox.size]])).length === 0;
}

/**
 * 元のファイルと書き換えから、位置情報を消した動画を組み立てる（本体はメモリに読まない）。
 *
 * 1. 書き換えの前後を、元の Blob の slice でつなぐ
 * 2. 書き換えの部分だけ、新しいバイト列を差し込む
 *
 * @example
 * applyPatches(file, [{ offset: 8, bytes }]); // => 元と同じ長さの Blob
 */
export function applyPatches(source: Blob, patches: Patch[], type = source.type): Blob {
  const parts: BlobPart[] = [];
  let cursor = 0;
  for (const patch of patches) {
    parts.push(source.slice(cursor, patch.offset), patch.bytes as Uint8Array<ArrayBuffer>);
    cursor = patch.offset + patch.bytes.length;
  }
  parts.push(source.slice(cursor));
  return new Blob(parts, { type });
}
