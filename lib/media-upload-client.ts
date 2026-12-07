import { videoContentType, type MediaKind } from "@/lib/media-limits";
import { applyPatches, LocationStripError, planLocationStrip } from "@/lib/mp4-location";

export type UploadedMedia = {
  id: number;
  kind: MediaKind;
  objectKey: string;
  thumbKey: string | null;
  contentType: string;
};

export type UploadResult = {
  message: { id: number; session_id: number; content: string; role: "user"; media: UploadedMedia[] };
  session: { id: number; title: string; log_type: "work" | "experience" | "development"; slug: string; log_generated: boolean };
};

export type UploadTask = {
  clientRequestId: string;
  clientMediaId: string;
  kind: MediaKind;
  file: File;
  thumb: Blob | null;
  position: number;
  sessionId: number | null;
  sessionTitle: string;
  content: string;
};

const THUMB_SIZE = 480;

/**
 * 動画の最初のほうの1コマから、サムネイルの JPEG を作る（作れなければ null）。
 *
 * 1. 動画を読み込み、0.1秒あたりに移る
 * 2. 長辺480pxの canvas に描く
 * 3. JPEG にして返す（位置情報などは入らない）
 *
 * @example
 * await createVideoThumbnail(file); // => Blob（image/jpeg）
 */
export async function createVideoThumbnail(file: Blob): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), 10_000);
      video.onloadeddata = () => {
        video.onseeked = () => { clearTimeout(timer); resolve(); };
        video.currentTime = Math.min(0.1, (video.duration || 0) / 2);
      };
      video.onerror = () => { clearTimeout(timer); reject(new Error("load")); };
    });
    const scale = Math.min(1, THUMB_SIZE / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    // canvas から作る JPEG には位置情報などのメタデータが入らない
    return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.8));
  } catch {
    return null;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

// ブラウザで起きた保存の失敗を、決まった値だけサーバーのログに送る（届かなくても送信の結果は変えない）
function reportFailure(stage: "strip_video" | "upload" | "upload_thumb", reason: string, kind: MediaKind) {
  void fetch("/api/media/failures", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stage, reason, kind }),
    keepalive: true,
  }).catch(() => undefined);
}

async function stripVideoLocation(file: File, contentType: string) {
  try {
    const patches = await planLocationStrip(async (start, end) => new Uint8Array(await file.slice(start, end).arrayBuffer()), file.size);
    return applyPatches(file, patches, contentType);
  } catch (error) {
    reportFailure("strip_video", error instanceof LocationStripError ? error.reason : "unreadable", "video");
    if (error instanceof LocationStripError) throw new Error(`${error.message}（保存しませんでした）`);
    throw new Error("動画の位置情報を消せなかったため保存しませんでした");
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "通信に失敗しました");
  return data as T;
}

async function put(url: string, body: Blob, contentType: string, stage: "upload" | "upload_thumb", kind: MediaKind) {
  let response: Response;
  try {
    response = await fetch(url, { method: "PUT", body, headers: { "Content-Type": contentType } });
  } catch {
    reportFailure(stage, "network", kind);
    throw new Error("アップロードの通信に失敗しました");
  }
  if (!response.ok) {
    reportFailure(stage, "rejected", kind);
    throw new Error("アップロードに失敗しました");
  }
}

/**
 * 写真・動画を1個送り、投稿に加わった結果を返す。
 *
 * 1. 動画なら、送る前に位置情報を消す
 * 2. アップロードを始め、署名付きURLへ本体（とサムネイル）を置く
 * 3. 仕上げを頼み、投稿と作業を受け取る
 *
 * @example
 * await uploadMedia({ kind: "image", file, … }); // => { message: {...}, session: {...} }
 */
export async function uploadMedia(task: UploadTask): Promise<UploadResult> {
  const contentType = task.kind === "video" ? videoContentType(task.file) : task.file.type || "application/octet-stream";
  // 動画は送る前に位置情報を消す（元の動画は保存先に置かない）
  const body = task.kind === "video" ? await stripVideoLocation(task.file, contentType) : task.file;

  const started = await postJson<
    | { status: "ready"; id: number }
    | { status: "pending"; id: number; uploadUrl: string; thumbUploadUrl: string | null; uploadContentType: string }
  >("/api/media/uploads", {
    clientRequestId: task.clientRequestId,
    clientMediaId: task.clientMediaId,
    kind: task.kind,
    contentType,
    size: body.size,
    thumbSize: task.kind === "video" && task.thumb ? task.thumb.size : null,
    position: task.position,
  });

  if (started.status === "pending") {
    await put(started.uploadUrl, body, started.uploadContentType, "upload", task.kind);
    // サムネイルが置けなくても本体の保存は続ける
    if (started.thumbUploadUrl && task.thumb) await put(started.thumbUploadUrl, task.thumb, "image/jpeg", "upload_thumb", task.kind).catch(() => undefined);
  }

  return postJson<UploadResult>(`/api/media/uploads/${started.id}/complete`, {
    clientRequestId: task.clientRequestId,
    sessionId: task.sessionId,
    sessionTitle: task.sessionTitle,
    content: task.content,
  });
}
