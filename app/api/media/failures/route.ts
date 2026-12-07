import { NextResponse } from "next/server";

export const runtime = "nodejs";

// ブラウザで起きた保存の失敗を、決まった値だけ受け取ってサーバーのログに残す（本文・URL・ファイル名は受け取らない）
const STAGES = new Set(["strip_video", "upload", "upload_thumb"]);
const REASONS = new Set(["unreadable", "remaining", "referenced", "network", "rejected"]);

/**
 * ブラウザで起きた保存の失敗を、サーバーのログに残す API。
 *
 * 1. 段階・理由・種類を、決まった値の中から受け取る
 * 2. 操作・段階・理由だけをログに書く
 *
 * @example
 * POST /api/media/failures { stage: "strip_video", reason: "remaining", kind: "video" } // => { logged: true }
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const stage = typeof body?.stage === "string" && STAGES.has(body.stage) ? body.stage : "unknown";
  const reason = typeof body?.reason === "string" && REASONS.has(body.reason) ? body.reason : "unknown";
  const kind = body?.kind === "image" || body?.kind === "video" ? body.kind : "unknown";

  console.error("Media operation failed", { operation: "save", stage, reason, kind, source: "browser" });
  return NextResponse.json({ logged: true });
}
