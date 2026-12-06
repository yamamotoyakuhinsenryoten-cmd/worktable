export type MediaKind = "image" | "video";

export const MAX_ITEMS_PER_SEND = 20;
export const MAX_IMAGE_BYTES = 52_428_800;
export const MAX_VIDEO_BYTES = 209_715_200;

const IMAGE_EXTENSIONS = /\.(jpe?g|png|heic|heif|webp|gif|avif|tiff?)$/i;
const VIDEO_EXTENSIONS = /\.(mov|mp4|m4v)$/i;

export type FileInfo = { name: string; type: string; size: number };

export function mediaKindOf(file: Pick<FileInfo, "name" | "type">): MediaKind | null {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (IMAGE_EXTENSIONS.test(file.name)) return "image";
  if (VIDEO_EXTENSIONS.test(file.name)) return "video";
  return null;
}

export function videoContentType(file: Pick<FileInfo, "name" | "type">) {
  if (file.type.startsWith("video/")) return file.type;
  return /\.mov$/i.test(file.name) ? "video/quicktime" : "video/mp4";
}

export function sizeLimitError(kind: MediaKind, size: number) {
  if (kind === "image" && size > MAX_IMAGE_BYTES) return "写真は1枚50MBまでです";
  if (kind === "video" && size > MAX_VIDEO_BYTES) return "動画は1本200MBまでです";
  if (size <= 0) return "空のファイルです";
  return null;
}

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
