// ブラウザから届く保存の記録を、決まった値と範囲内の数値だけに絞る（本文・URL・ファイル名は受け取らない）
const STAGES = new Set(["strip_video", "upload", "upload_thumb", "video_thumb"]);
const REASONS = new Set([
  "unreadable", "remaining", "referenced", "network", "rejected",
  "ok", "timeout_metadata", "timeout_play", "timeout_seek", "media_error", "empty_frame", "to_blob",
  "black_retry", "black_frame",
]);
const PLAY_RESULTS = new Set(["played", "rejected", "skipped"]);
const PLAY_ERRORS = new Set(["NotAllowedError", "AbortError", "NotSupportedError", "other"]);
const METHODS = new Set(["seek", "play"]);

export type FailureReport = {
  stage: string;
  reason: string;
  kind: "image" | "video" | "unknown";
  attempt?: number;
  elapsedMs?: number;
  durationSec?: number;
  sizeMb?: number;
  play?: string;
  playError?: string;
  method?: string;
};

/** 範囲内の数値だけを、決まった刻みに丸めて返す（それ以外は undefined） */
function bounded(value: unknown, max: number, step: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max) return undefined;
  return Number((Math.round(value / step) * step).toFixed(step < 1 ? 1 : 0));
}

/**
 * ブラウザから届いた記録を、ログに書いてよい値だけにする。
 *
 * 1. 段階・理由・種類は、決まった値の中だけを受け取る（ほかは "unknown"）
 * 2. 何回目か（1か2）、かかった時間、動画の長さ、サイズは、範囲内の数値だけを受け取る
 * 3. play() の結果と拒否の理由、使ったやり方（seek、play）は、決まった値の中だけを受け取る
 * 4. それ以外の項目は捨てる
 *
 * @example
 * parseFailureReport({ stage: "video_thumb", reason: "timeout_seek", kind: "video", attempt: 2, elapsedMs: 10000, name: "a.mov" });
 * // => { stage: "video_thumb", reason: "timeout_seek", kind: "video", attempt: 2, elapsedMs: 10000 }
 */
export function parseFailureReport(body: unknown): FailureReport {
  const value = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const report: FailureReport = {
    stage: typeof value.stage === "string" && STAGES.has(value.stage) ? value.stage : "unknown",
    reason: typeof value.reason === "string" && REASONS.has(value.reason) ? value.reason : "unknown",
    kind: value.kind === "image" || value.kind === "video" ? value.kind : "unknown",
  };
  if (value.attempt === 1 || value.attempt === 2) report.attempt = value.attempt;
  const elapsedMs = bounded(value.elapsedMs, 600_000, 100);
  if (elapsedMs !== undefined) report.elapsedMs = elapsedMs;
  const durationSec = bounded(value.durationSec, 36_000, 0.1);
  if (durationSec !== undefined) report.durationSec = durationSec;
  const sizeMb = bounded(value.sizeMb, 1_024, 0.1);
  if (sizeMb !== undefined) report.sizeMb = sizeMb;
  if (typeof value.play === "string" && PLAY_RESULTS.has(value.play)) report.play = value.play;
  if (typeof value.playError === "string" && PLAY_ERRORS.has(value.playError)) report.playError = value.playError;
  if (typeof value.method === "string" && METHODS.has(value.method)) report.method = value.method;
  return report;
}
