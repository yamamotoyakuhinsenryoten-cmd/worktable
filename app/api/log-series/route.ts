import { NextResponse } from "next/server";
import { isValidSeriesName, listSeriesCandidates, resolveSeries, toSiteLogEntries } from "@/lib/log-series";
import type { LogType } from "@/lib/log-schema";
import { siteRepoFromEnv, SiteRepoError } from "@/lib/site-repo";

export const runtime = "nodejs";

const LOG_TYPES = ["work", "experience", "development"];

/**
 * 系統の候補を、次の番号つきで返す API。
 *
 * 1. ログ種別とカテゴリ（と、あれば系統名）を確かめる
 * 2. 登録先ブランチの data/logs を読み、同じログ種別の系統を、同じカテゴリから先に並べる
 * 3. 系統名があれば、既存の系統か新しい系統かと、使う slug も返す
 *
 * @example
 * GET /api/log-series?logType=work&category=縫物&series=aroha // => { candidates: [{ series: "aroha", nextSlug: "aroha-003", … }], resolved: { slug: "aroha-003", kind: "existing", … } }
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const logType = params.get("logType") ?? "";
  const category = params.get("category") ?? "";
  const series = params.get("series");
  if (!LOG_TYPES.includes(logType)) return NextResponse.json({ error: "不正なログタイプです" }, { status: 400 });
  if (series !== null && !isValidSeriesName(series)) {
    return NextResponse.json({ error: "系統名は半角英小文字・数字とハイフンで入力してください（末尾の番号は付けません）" }, { status: 400 });
  }
  try {
    const snapshot = await siteRepoFromEnv().readLogs();
    const entries = toSiteLogEntries(snapshot.files);
    return NextResponse.json({
      candidates: listSeriesCandidates(entries, logType as LogType, category),
      resolved: series === null ? null : resolveSeries(series, entries),
    });
  } catch (error) {
    const stage = error instanceof SiteRepoError ? error.stage : "unknown";
    console.error("Log series failed:", { stage, status: error instanceof SiteRepoError ? error.status : undefined });
    const message = error instanceof SiteRepoError ? error.message : "系統の候補を読めませんでした";
    return NextResponse.json({ error: `系統の候補を読めませんでした：${message}` }, { status: 502 });
  }
}
