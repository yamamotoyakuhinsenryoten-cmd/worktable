import { NextResponse } from "next/server";
import { deleteMedia, logMediaFailure, MediaError } from "@/lib/media-store";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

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
