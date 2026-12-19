import { NextResponse } from "next/server";
import { DraftError, getDraft, getRegistrationState, saveDraft } from "@/lib/log-store";
import { dbErrorCode } from "@/lib/log-registration";
import { checkDraft, type LogDraft } from "@/lib/log-schema";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

async function sessionIdOf(context: RouteContext) {
  const { id } = await context.params;
  const sessionId = Number(id);
  return Number.isSafeInteger(sessionId) ? sessionId : null;
}

/**
 * セッションの保存済みの下書きと、登録の状態を返す API。
 *
 * 1. セッションの番号を確かめる
 * 2. 下書き（なければ null）と、登録の状態（なし・途中・済み）を返す
 *
 * @example
 * GET /api/sessions/1/draft // => { draft: { draft: {…}, mediaIds: [7], seriesKind: "existing", savedAt: "…" }, registration: { status: "done", … } }
 */
export async function GET(_request: Request, context: RouteContext) {
  const sessionId = await sessionIdOf(context);
  if (sessionId === null) return NextResponse.json({ error: "不正なsession idです" }, { status: 400 });
  try {
    const [draft, registration] = await Promise.all([getDraft(sessionId), getRegistrationState(sessionId)]);
    return NextResponse.json({ draft, registration });
  } catch (error) {
    console.error("Draft read failed:", { sessionId, reason: error instanceof Error ? error.name : "unknown", dbCode: dbErrorCode(error) });
    return NextResponse.json({ error: "下書きを読めませんでした" }, { status: 500 });
  }
}

/**
 * 「登録」を押した時点の下書きを保存する API。
 *
 * 1. 下書きの形と、画像・動画の番号、系統の区別を確かめる
 * 2. 下書きと、セッションの slug・ログ種別を保存する（登録後の slug・ログ種別の変更は断る）
 *
 * @example
 * PUT /api/sessions/1/draft { draft, mediaIds: [7, 9], seriesKind: "new" } // => { savedAt: "…" }
 */
export async function PUT(request: Request, context: RouteContext) {
  const sessionId = await sessionIdOf(context);
  if (sessionId === null) return NextResponse.json({ error: "不正なsession idです" }, { status: 400 });
  const body = await request.json().catch(() => null) as { draft?: unknown; mediaIds?: unknown; seriesKind?: unknown } | null;
  const problem = checkDraft(body?.draft, { requireSlug: false });
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const mediaIds = body?.mediaIds;
  if (!Array.isArray(mediaIds) || !mediaIds.every(id => Number.isSafeInteger(id)) || new Set(mediaIds).size !== mediaIds.length) {
    return NextResponse.json({ error: "写真・動画の選択が不正です" }, { status: 400 });
  }
  const seriesKind = body?.seriesKind ?? null;
  if (seriesKind !== null && seriesKind !== "existing" && seriesKind !== "new") return NextResponse.json({ error: "系統の区別が不正です" }, { status: 400 });

  try {
    return NextResponse.json(await saveDraft(sessionId, { draft: body!.draft as LogDraft, mediaIds: mediaIds as number[], seriesKind }));
  } catch (error) {
    if (error instanceof DraftError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("Draft save failed:", { sessionId, reason: error instanceof Error ? error.name : "unknown", dbCode: dbErrorCode(error) });
    return NextResponse.json({ error: "下書きを保存できませんでした。もう一度「登録」を押してください" }, { status: 500 });
  }
}
