import { NextResponse } from "next/server";
import { parseFailureReport } from "@/lib/media-failure-report";

export const runtime = "nodejs";

/**
 * ブラウザで起きた保存の失敗と、動画のサムネイル作成の結果を、サーバーのログに残す API。
 *
 * 1. 段階・理由・種類を決まった値の中から、時間・長さ・サイズを範囲内の数値だけ受け取る（本文・URL・ファイル名は受け取らない）
 * 2. サムネイルを作れたときは情報として、作れたが真っ黒だったとき（black_retry、black_frame）は注意として、それ以外は失敗としてログに書く
 *
 * @example
 * POST /api/media/failures { stage: "strip_video", reason: "remaining", kind: "video" } // => { logged: true }
 * POST /api/media/failures { stage: "video_thumb", reason: "timeout_metadata", kind: "video", attempt: 1, elapsedMs: 10000, durationSec: 1.5, sizeMb: 20.1 } // => { logged: true }
 */
export async function POST(request: Request) {
  const report = parseFailureReport(await request.json().catch(() => null));

  if (report.stage === "video_thumb" && report.reason === "ok") {
    console.info("Media thumbnail created", { operation: "save", ...report, source: "browser" });
  } else if (report.stage === "video_thumb" && (report.reason === "black_frame" || report.reason === "black_retry")) {
    console.warn("Media thumbnail was black", { operation: "save", ...report, source: "browser" });
  } else {
    console.error("Media operation failed", { operation: "save", ...report, source: "browser" });
  }
  return NextResponse.json({ logged: true });
}
