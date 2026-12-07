import { NextResponse } from "next/server";
import { completeUpload, isClientId, logMediaFailure, MediaError } from "@/lib/media-store";

export const runtime = "nodejs";
// 大きい HEIC の変換に時間がかかるため、関数の実行時間を延ばす
export const maxDuration = 300;

type RouteContext = { params: Promise<{ id: string }> };

/**
 * 置き終わった写真・動画を仕上げて、投稿に加える API。
 *
 * 1. ID、作業、本文を確かめる
 * 2. 変換や位置情報の確認をして、投稿に加える
 * 3. 断った場合も、操作と理由をログに残す
 *
 * @example
 * POST /api/media/uploads/5/complete { clientRequestId, sessionId: null, content: "" } // => { message, session }
 */
export async function POST(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const mediaId = Number(id);
    const body = await request.json();
    const sessionId = body.sessionId === null || body.sessionId === undefined ? null : Number(body.sessionId);

    if (!Number.isSafeInteger(mediaId) || !isClientId(body.clientRequestId)) {
      return NextResponse.json({ error: "不正なIDです" }, { status: 400 });
    }
    if (sessionId !== null && !Number.isSafeInteger(sessionId)) {
      return NextResponse.json({ error: "不正なsessionIdです" }, { status: 400 });
    }
    const content = String(body.content ?? "").trim();
    if (content.length > 20_000) {
      return NextResponse.json({ error: "本文が長すぎます" }, { status: 400 });
    }

    const result = await completeUpload({
      id: mediaId,
      clientRequestId: body.clientRequestId,
      sessionId,
      sessionTitle: String(body.sessionTitle ?? "").trim().slice(0, 200) || "新しい作業",
      content,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof MediaError) {
      // 断った理由（位置情報が残っていた動画など）も、操作と一緒にログに残す
      logMediaFailure("save", "complete", error);
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    logMediaFailure("save", "complete", error);
    return NextResponse.json({ error: "写真・動画の保存に失敗しました" }, { status: 500 });
  }
}
