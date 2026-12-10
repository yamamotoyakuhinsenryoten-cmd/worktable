import { videoContentType, type MediaKind } from "@/lib/media-limits";
import { applyPatches, LocationStripError, planLocationStrip } from "@/lib/mp4-location";
import { captureThumbnail, isMostlyBlack, thumbnailWithRetry, type ThumbAttempt, type ThumbMethod, type ThumbReport } from "@/lib/video-thumbnail";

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

/** 黒いかを見るために縮める大きさ（一辺の画素数） */
const PROBE_SIZE = 16;

/** 描いた canvas を小さく縮め、ほぼ真っ黒かを見る（画素を読めなければ、黒くないとする） */
function canvasIsBlack(source: HTMLCanvasElement): boolean {
  try {
    const probe = document.createElement("canvas");
    probe.width = PROBE_SIZE;
    probe.height = PROBE_SIZE;
    const context = probe.getContext("2d", { willReadFrequently: true });
    if (!context) return false;
    context.drawImage(source, 0, 0, PROBE_SIZE, PROBE_SIZE);
    return isMostlyBlack(context.getImageData(0, 0, PROBE_SIZE, PROBE_SIZE).data);
  } catch {
    return false;
  }
}

/**
 * サムネイルを作るための <video> を、見えない形でページに置く。
 * iPhone の Safari は、ページに置いていない <video> の映像のデータを読み込まないことがあるため
 * （画面の外、1px、操作できない、読み上げない。音は出さず、全画面にもしない）
 */
function hiddenVideo(): HTMLVideoElement {
  const video = document.createElement("video");
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.controls = false;
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  video.setAttribute("aria-hidden", "true");
  video.tabIndex = -1;
  Object.assign(video.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: "1px",
    height: "1px",
    pointerEvents: "none",
  });
  document.body.appendChild(video);
  return video;
}

/** 新しい <video> で、method のやり方でサムネイルを1回だけ試す（終わったら、失敗したときも、ページから外す） */
async function attemptVideoThumbnail(file: Blob, method: ThumbMethod): Promise<ThumbAttempt> {
  const url = URL.createObjectURL(file);
  const video = hiddenVideo();
  try {
    const result = captureThumbnail(video, {
      now: () => performance.now(),
      method,
      draw: async (width, height) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) return null;
        context.drawImage(video, 0, 0, width, height);
        // canvas から作る JPEG には位置情報などのメタデータが入らない
        const thumb = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.8));
        return thumb ? { thumb, black: canvasIsBlack(canvas) } : null;
      },
    });
    video.src = url;
    return await result;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.remove();
    URL.revokeObjectURL(url);
  }
}

/** サムネイル作成の結果を、決まった値と数値だけでサーバーのログに送る（届かなくても結果は変えない） */
function sendThumbReport(payload: ThumbReport) {
  void fetch("/api/media/failures", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => undefined);
}

/**
 * 動画の1コマから、サムネイルの JPEG を作る（2回とも作れなければ null）。
 *
 * 1. 見えない <video> をページに置き、長さがわかったら muted のまま少し再生して止め、映像のデータを読み込ませる
 *    そのあと長さの10%あたりに移り、絵が実際に出るのを待つ（上限2秒）
 * 2. 長辺480pxの canvas に描き、JPEG にする（位置情報などは入らない）
 * 3. 作れないか真っ黒なら、新しい <video> で、位置に移らず0.1秒ほど再生して止めたコマを取るやり方で1回だけやり直す
 * 4. 試しごとの結果（段階、かかった時間、長さ、サイズ、真っ黒だったか、使ったやり方、play() の結果）をサーバーのログに送る
 *
 * @example
 * await createVideoThumbnail(file); // => Blob（image/jpeg）
 */
export async function createVideoThumbnail(file: Blob): Promise<Blob | null> {
  return thumbnailWithRetry(method => attemptVideoThumbnail(file, method), file.size, sendThumbReport);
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
