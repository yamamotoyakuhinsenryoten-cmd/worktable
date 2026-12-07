import { NextResponse } from "next/server";
import { deleteMedia, logMediaFailure, MediaError } from "@/lib/media-store";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * 写真・動画を1個消す API。
 *
 * 1. ID を確かめる
 * 2. 保存先のファイル、行、空になった投稿の順に消す
 *
 * @example
 * DELETE /api/media/5 // => { deleted: true, messageId: 1147, messageDeleted: true }
 */
export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const mediaId = Number(id);
    if (!Number.isSafeInteger(mediaId)) {
      return NextResponse.json({ error: "不正なIDです" }, { status: 400 });
    }
    return NextResponse.json(await deleteMedia(mediaId));
  } catch (error) {
    if (error instanceof MediaError) return NextResponse.json({ error: error.message }, { status: error.status });
    logMediaFailure("delete", "db", error);
    return NextResponse.json({ error: "写真・動画の削除に失敗しました" }, { status: 500 });
  }
}
