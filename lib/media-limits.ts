export type MediaKind = "image" | "video";

export const MAX_ITEMS_PER_SEND = 20;
export const MAX_IMAGE_BYTES = 52_428_800;
export const MAX_VIDEO_BYTES = 209_715_200;

const IMAGE_EXTENSIONS = /\.(jpe?g|png|heic|heif|webp|gif|avif|tiff?)$/i;
const VIDEO_EXTENSIONS = /\.(mov|mp4|m4v)$/i;

export type FileInfo = { name: string; type: string; size: number };

/**
 * ファイルが写真か動画かを決める（どちらでもなければ null）。
 *
 * 1. MIME の種類で判定する
 * 2. 種類が空なら、拡張子で判定する
 *
 * @example
 * mediaKindOf({ name: "IMG_1.HEIC", type: "" }); // => "image"
 */
export function mediaKindOf(file: Pick<FileInfo, "name" | "type">): MediaKind | null {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (IMAGE_EXTENSIONS.test(file.name)) return "image";
  if (VIDEO_EXTENSIONS.test(file.name)) return "video";
  return null;
}

/**
 * 動画を保存するときの MIME の種類を決める。
 *
 * 1. 種類があればそれを使う
 * 2. なければ拡張子から quicktime か mp4 にする
 *
 * @example
 * videoContentType({ name: "IMG_1.MOV", type: "" }); // => "video/quicktime"
 */
export function videoContentType(file: Pick<FileInfo, "name" | "type">) {
  if (file.type.startsWith("video/")) return file.type;
  return /\.mov$/i.test(file.name) ? "video/quicktime" : "video/mp4";
}

/**
 * 写真・動画の大きさが上限を超えていれば、表示する理由を返す。
 *
 * 1. 写真は52,428,800バイト、動画は209,715,200バイトまでとする
 * 2. 超えていれば理由、空なら空の理由、範囲内なら null を返す
 *
 * @example
 * sizeLimitError("image", 52_428_801); // => "写真は1枚50MBまでです"
 */
export function sizeLimitError(kind: MediaKind, size: number) {
  if (kind === "image" && size > MAX_IMAGE_BYTES) return "写真は1枚50MBまでです";
  if (kind === "video" && size > MAX_VIDEO_BYTES) return "動画は1本200MBまでです";
  if (size <= 0) return "空のファイルです";
  return null;
}

/**
 * 選んだファイルのうち、添付できるものと、添付しないもの（理由つき）に分ける。
 *
 * 1. 写真・動画でないものを外す
 * 2. 大きさの上限を超えるものを外す
 * 3. 1回の送信で20個を超える分を外す
 *
 * @example
 * selectAttachments(19, [a, b]); // => { accepted: [a], rejected: [{ name: "b", reason: "1回に送れるのは20個までです" }] }
 */
export function selectAttachments<T extends FileInfo>(currentCount: number, files: T[]) {
  const accepted: { file: T; kind: MediaKind }[] = [];
  const rejected: { name: string; reason: string }[] = [];

  for (const file of files) {
    const kind = mediaKindOf(file);
    const reason = !kind
      ? "写真・動画ではありません"
      : sizeLimitError(kind, file.size) ??
        (currentCount + accepted.length >= MAX_ITEMS_PER_SEND ? `1回に送れるのは${MAX_ITEMS_PER_SEND}個までです` : null);
    if (reason || !kind) rejected.push({ name: file.name, reason: reason ?? "" });
    else accepted.push({ file, kind });
  }

  return { accepted, rejected };
}
