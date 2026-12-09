import { isAuthorizedCronRequest } from "@/lib/instagram-token";
import { cleanupStaleUploads, logMediaFailure } from "@/lib/media-store";

export const runtime = "nodejs";

/**
 * 途中で止まったアップロードを、1日1回片づける cron の入口。
 *
 * 1. Cron の共有シークレットを確かめる
 * 2. 1時間以上前の未完了分を片づけ、件数を返す
 *
 * @example
 * GET /api/cron/cleanup-media（Authorization: Bearer …） // => { checked: 0, removed: 0 }
 */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return Response.json(await cleanupStaleUploads());
  } catch (error) {
    logMediaFailure("cleanup", "cron", error);
    return Response.json({ error: "片づけに失敗しました" }, { status: 500 });
  }
}
