import { isAuthorizedCronRequest } from "@/lib/instagram-token";
import { cleanupStaleUploads, logMediaFailure } from "@/lib/media-store";

export const runtime = "nodejs";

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
