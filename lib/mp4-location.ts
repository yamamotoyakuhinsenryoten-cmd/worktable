// MP4 / MOV の位置情報を、ファイルの長さを変えずに消す処理（ブラウザとサーバーで共用する）。
// 本体（mdat）は読まずに、箱の見出しと moov だけを読む。

export type ReadRange = (start: number, end: number) => Promise<Uint8Array>;

export type Patch = { offset: number; bytes: Uint8Array };

export class LocationStripError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocationStripError";
  }
}

type Box = { type: string; start: number; size: number; headerSize: number };

const MAX_MOOV_BYTES = 64 * 1024 * 1024;
const MAX_TOP_LEVEL_STRIP_BYTES = 16 * 1024 * 1024;
const CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "edts", "mvex"]);
const STRIP_TYPES = new Set(["udta", "meta"]);
const TOP_LEVEL_STRIP_TYPES = new Set(["udta", "meta", "uuid"]);
const FREE = [0x66, 0x72, 0x65, 0x65];
// 位置情報の目印: ©xyz（udta）、ISO6709 と location（meta の keys）、loci（3GPP）
const MARKERS = [[0xa9, 0x78, 0x79, 0x7a], ...["ISO6709", "location", "loci"].map(text => [...text].map(char => char.charCodeAt(0)))];

function readType(bytes: Uint8Array, offset: number) {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

function readBoxHeader(bytes: Uint8Array, offset: number, limit: number, base: number): Box {
  if (offset + 8 > bytes.length) throw new LocationStripError("動画の構造を読めません");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let size = view.getUint32(offset);
  let headerSize = 8;
  if (size === 1) {
    if (offset + 16 > bytes.length) throw new LocationStripError("動画の構造を読めません");
    size = Number(view.getBigUint64(offset + 8));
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

function containsMarker(bytes: Uint8Array) {
  return MARKERS.some(marker => {
    outer: for (let i = 0; i <= bytes.length - marker.length; i++) {
      for (let j = 0; j < marker.length; j++) if (bytes[i + j] !== marker[j]) continue outer;
      return true;
    }
    return false;
  });
}

function findMoov(boxes: Box[]) {
  if (boxes.some(box => box.type === "moof")) throw new LocationStripError("分割形式の動画は位置情報を消せません");
  const moovs = boxes.filter(box => box.type === "moov");
  if (moovs.length !== 1) throw new LocationStripError("動画の構造を読めません");
  if (moovs[0].size > MAX_MOOV_BYTES) throw new LocationStripError("動画の構造が大きすぎます");
  return moovs[0];
}

export async function planLocationStrip(read: ReadRange, fileSize: number): Promise<Patch[]> {
  const boxes = await readTopLevelBoxes(read, fileSize);
  const moovBox = findMoov(boxes);
  const moov = new Uint8Array(await read(moovBox.start, moovBox.start + moovBox.size));
  stripMoov(moov);
  if (containsMarker(moov)) throw new LocationStripError("動画の位置情報を消せませんでした");

  const patches: Patch[] = [{ offset: moovBox.start, bytes: moov }];
  for (const box of boxes.filter(item => TOP_LEVEL_STRIP_TYPES.has(item.type))) {
    if (box.size > MAX_TOP_LEVEL_STRIP_BYTES) throw new LocationStripError("動画の位置情報を消せませんでした");
    const bytes = new Uint8Array(box.size);
    bytes.set(await read(box.start, box.start + box.headerSize));
    neuter(bytes, { ...box, start: 0 });
    patches.push({ offset: box.start, bytes });
  }
  return patches.sort((a, b) => a.offset - b.offset);
}

export async function hasNoLocation(read: ReadRange, fileSize: number): Promise<boolean> {
  const boxes = await readTopLevelBoxes(read, fileSize);
  if (boxes.some(box => TOP_LEVEL_STRIP_TYPES.has(box.type))) return false;
  const moovBox = findMoov(boxes);
  const moov = new Uint8Array(await read(moovBox.start, moovBox.start + moovBox.size));
  return stripMoov(moov) === 0 && !containsMarker(moov);
}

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
