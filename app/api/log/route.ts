import OpenAI from "openai";
import { NextResponse } from "next/server";
import { buildLogPrompt } from "@/lib/log-prompts";
import { CATEGORY_FIELDS, LOG_CATEGORIES, emptyLogDraft, validateLogDraft, type LogType } from "@/lib/log-schema";
import { isValidSeriesName, listSeriesCandidates, toSiteLogEntries } from "@/lib/log-series";
import { siteRepoFromEnv, SiteRepoError } from "@/lib/site-repo";

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

type Message = {
  role: "user" | "assistant";
  content: string;
};

const SOURCE = { title: "生成元チャット", service: "Worktable", url: "" };

/**
 * 同じログ種別の既存の系統名を、登録先ブランチから読む（読めなければ null）。
 *
 * 1. 登録先ブランチの data/logs を読む
 * 2. 同じログ種別の系統名を返す（テストの系統は外れる）
 *
 * @example
 * await existingSeriesNames("work"); // => ["aroha", "baisen", …]
 */
async function existingSeriesNames(logType: LogType): Promise<string[] | null> {
  try {
    const snapshot = await siteRepoFromEnv().readLogs();
    return listSeriesCandidates(toSiteLogEntries(snapshot.files), logType, "").map(candidate => candidate.series);
  } catch (error) {
    console.error("Log series for suggestion failed:", { stage: error instanceof SiteRepoError ? error.stage : "unknown", status: error instanceof SiteRepoError ? error.status : undefined });
    return null;
  }
}

/**
 * メッセージから記事の下書きを作る API（保存はしない）。
 *
 * 1. テキストのあるメッセージがなければ、AI を使わずに空の下書きを返す
 * 2. slug が手入力されていなければ、既存の系統名を読み、AI に系統を1つ提案させる
 * 3. AI の応答を確かめ、下書きと系統の提案（焙煎は baisen）を返す。提案に失敗しても下書きは返す
 *
 * @example
 * POST /api/log { messages, logType: "work", slug: "" } // => { draft: {…, slug: ""}, suggestion: { series: "aroha" } }
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();

    const messages = body.messages as Message[];
    const logType = body.logType as LogType;
    const slug = String(body.slug ?? "").trim();

    if (!Array.isArray(messages)) {
      return NextResponse.json({ error: "メッセージが不正です" }, { status: 400 });
    }

    if (!["work", "experience", "development"].includes(logType)) {
      return NextResponse.json({ error: "不正なログタイプです" }, { status: 400 });
    }

    // 本文のない投稿（写真・動画だけ）はAIに渡さない
    const conversation = messages
      .filter((message) => typeof message.content === "string" && message.content.trim() !== "")
      .map((message) => `${message.role}: ${message.content}`)
      .join("\n");

    // テキストがなければ AI を呼ばずに空の下書きを開く
    if (conversation === "") {
      return NextResponse.json({ draft: { ...emptyLogDraft(logType, LOG_CATEGORIES[logType][0], slug), source: SOURCE, media: [] }, suggestion: null, aiUsed: false });
    }

    const seriesNames = slug ? [] : await existingSeriesNames(logType);

    const prompt = buildLogPrompt({
      logType,
      slug,
      conversation,
      seriesNames: seriesNames ?? [],
    });

    const response = await openai.responses.create({
      model: "gpt-6-luna",
      input: prompt,
    });

    let parsed: unknown;
    try {
      parsed = JSON.parse(response.output_text);
    } catch {
      return NextResponse.json({ error: "AIの応答をログデータとして解析できませんでした。もう一度生成してください。" }, { status: 422 });
    }
    // 系統の提案は下書きから外して別に返す。slug は手入力の値（なければ空）にそろえる
    const { series, ...rest } = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
    const draft: unknown = { ...rest, slug };
    if (!validateLogDraft(draft) || draft.type !== logType) {
      return NextResponse.json({ error: "AIの応答に必須項目の欠落または型・カテゴリの不正があります。もう一度生成してください。" }, { status: 422 });
    }
    if (logType !== "development") {
      const requiredLabels = CATEGORY_FIELDS[logType][draft.category].map(({ label }) => label);
      const labels = draft.details!.map(({ label }) => label);
      if (labels.length !== requiredLabels.length || requiredLabels.some((label, index) => labels[index] !== label)) {
        return NextResponse.json({ error: "AIの応答にカテゴリ別項目の欠落または順序の不正があります。もう一度生成してください。" }, { status: 422 });
      }
    }
    if (!LOG_CATEGORIES[logType].includes(draft.category)) return NextResponse.json({ error: "AIの応答に不正なカテゴリがあります。" }, { status: 422 });

    let suggestion: { series: string } | null = null;
    if (!slug) {
      if (draft.category === "焙煎") suggestion = { series: "baisen" };
      else if (seriesNames !== null && typeof series === "string" && isValidSeriesName(series.trim())) suggestion = { series: series.trim() };
    }

    const normalized = emptyLogDraft(logType, draft.category, slug);
    return NextResponse.json({ draft: { ...normalized, ...draft, source: SOURCE, media: [] }, suggestion, aiUsed: true });
  } catch (error) {
    console.error("Log generation error:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "ログの生成に失敗しました",
      },
      { status: 500 },
    );
  }
}
