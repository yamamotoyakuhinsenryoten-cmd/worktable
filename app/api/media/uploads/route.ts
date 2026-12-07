import { NextResponse } from "next/server";
import { cleanupStaleUploads, isClientId, logMediaFailure, MediaError, startUpload } from "@/lib/media-store";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const kind = body.kind;
    const size = Number(body.size);
    const thumbSize = body.thumbSize === null || body.thumbSize === undefined ? null : Number(body.thumbSize);

    if (!isClientId(body.clientRequestId) || !isClientId(body.clientMediaId)) {
      return NextResponse.json({ error: "不正なIDです" }, { status: 400 });
    }
    if (kind !== "image" && kind !== "video") {
      return NextResponse.json({ error: "写真・動画ではありません" }, { status: 400 });
    }
    if (!Number.isSafeInteger(size) || (thumbSize !== null && (!Number.isSafeInteger(thumbSize) || thumbSize <= 0 || thumbSize > 5_000_000))) {
      return NextResponse.json({ error: "ファイルの大きさが不正です" }, { status: 400 });
    }

    // 送信の途中で止まった古いアップロードを片づける（失敗しても今回の送信は続ける）
    await cleanupStaleUploads().catch(error => logMediaFailure("cleanup", "start", error));

    const result = await startUpload({
      clientRequestId: body.clientRequestId,
      clientMediaId: body.clientMediaId,
      kind,
      contentType: typeof body.contentType === "string" ? body.contentType.slice(0, 100) : "",
      size,
      thumbSize,
      position: Number(body.position),
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof MediaError) {
      // 断った理由も、操作と一緒にログに残す
      logMediaFailure("save", "start_upload", error);
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    logMediaFailure("save", "start_upload", error);
    return NextResponse.json({ error: "アップロードの準備に失敗しました" }, { status: 500 });
  }
}
