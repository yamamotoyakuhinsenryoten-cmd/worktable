import { NextResponse } from "next/server";
import type { RegistrationConfirmation } from "@/lib/log-article";
import { dbErrorCode, registerLog, RegistrationError } from "@/lib/log-registration";
import { checkDraft, type LogDraft } from "@/lib/log-schema";
import { DraftError, registrationStore, selectSessionMedia } from "@/lib/log-store";
import { siteRepoFromEnv, SiteRepoError } from "@/lib/site-repo";

export const runtime = "nodejs";

const CONFIRMATIONS: RegistrationConfirmation[] = ["overwrite", "manual_edit", "media_replace", "media_clear"];

/**
 * 下書きを、GitHub のサイトのリポジトリの登録先ブランチに登録する API。
 *
 * 1. 下書き、セッション、選んだ画像・動画、確認済みのものを確かめる
 * 2. 登録の流れ（registerLog）を動かす
 * 3. 確認が要れば 409 で確認の種類を返し、済めば書いたファイルを返す
 *
 * @example
 * POST /api/register-log { sessionId: 1, draft, mediaIds: [7], confirmed: [] } // => { success: true, file: "data/logs/work/aroha-003.ts", committed: true }
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { sessionId?: unknown; draft?: unknown; mediaIds?: unknown; confirmed?: unknown } | null;
  const sessionId = Number(body?.sessionId);
  if (!Number.isSafeInteger(sessionId)) return NextResponse.json({ error: "不正なsession idです" }, { status: 400 });
  const problem = checkDraft(body?.draft, { requireSlug: true });
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const draft = body!.draft as LogDraft;
  const mediaIds = body?.mediaIds;
  if (!Array.isArray(mediaIds) || !mediaIds.every(id => Number.isSafeInteger(id)) || new Set(mediaIds).size !== mediaIds.length) {
    return NextResponse.json({ error: "写真・動画の選択が不正です" }, { status: 400 });
  }
  const confirmed = Array.isArray(body?.confirmed) ? body.confirmed.filter((item): item is RegistrationConfirmation => CONFIRMATIONS.includes(item)) : [];

  try {
    const selected = await selectSessionMedia(sessionId, mediaIds as number[]);
    const result = await registerLog({ sessionId, draft, selected, confirmed }, { repo: siteRepoFromEnv(), store: registrationStore });
    if (result.status === "needs_confirmation") {
      return NextResponse.json({ error: "確認が必要です", confirmations: result.confirmations }, { status: 409 });
    }
    return NextResponse.json({ success: true, file: result.file, committed: result.committed });
  } catch (error) {
    if (error instanceof DraftError) return NextResponse.json({ error: error.message }, { status: error.status });
    // 理由は段階、状態の番号、GitHub の HTTP 状態、DB のエラーの番号だけをログに残す（テキスト、トークンは出さない）
    const stage = error instanceof RegistrationError || error instanceof SiteRepoError ? error.stage : "unknown";
    const status = error instanceof RegistrationError ? error.status : error instanceof SiteRepoError ? 502 : 500;
    console.error("Log registration failed:", { sessionId, slug: draft.slug, stage, status, code: error instanceof RegistrationError ? error.code : undefined,
      githubStatus: error instanceof RegistrationError ? error.githubStatus : error instanceof SiteRepoError ? error.status : undefined,
      dbCode: error instanceof RegistrationError ? error.dbCode : dbErrorCode(error),
    });
    const message = error instanceof RegistrationError ? error.message : error instanceof SiteRepoError ? `サイトに登録できませんでした：${error.message}` : "サイトへの登録に失敗しました";
    return NextResponse.json({ error: message, code: error instanceof RegistrationError ? error.code : undefined }, { status });
  }
}
