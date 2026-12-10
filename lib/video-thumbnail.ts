/** サムネイルを作れなかった段階 */
export type ThumbFailStage = "timeout_metadata" | "timeout_seek" | "media_error" | "empty_frame" | "to_blob";

/** 1回の試しの結果（どちらでも、かかった時間と動画の長さを持つ） */
export type ThumbAttempt =
  | { ok: true; thumb: Blob; elapsedMs: number; duration: number }
  | { ok: false; stage: ThumbFailStage; elapsedMs: number; duration: number };

/** サムネイル作成の記録として送る中身（動画の本体、位置情報、ファイル名は入れない） */
export type ThumbReport = {
  stage: "video_thumb";
  reason: ThumbFailStage | "ok";
  kind: "video";
  attempt: number;
  elapsedMs: number;
  durationSec?: number;
  sizeMb?: number;
};

/** canvas に描けるだけの、動画の要素の性質（テストでは作り物を渡す） */
export type VideoLike = {
  readonly duration: number;
  readonly videoWidth: number;
  readonly videoHeight: number;
  currentTime: number;
  onloadedmetadata: ((event: Event) => unknown) | null;
  onseeked: ((event: Event) => unknown) | null;
  onerror: OnErrorEventHandler | ((event: Event) => unknown);
};

const THUMB_SIZE = 480;
const EDGE = 0.05;

/**
 * サムネイルを取り出す位置（秒）を決める。
 *
 * 1. 長さの10%にする
 * 2. ただし 0.05秒以上、長さ − 0.05秒以下にする
 * 3. 長さが 0.1秒未満なら真ん中、長さが取れなければ 0秒にする
 *
 * @example
 * thumbnailTime(2); // => 0.2
 * thumbnailTime(0.3); // => 0.05
 */
export function thumbnailTime(duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  if (duration < EDGE * 2) return duration / 2;
  return Math.min(duration - EDGE, Math.max(EDGE, duration * 0.1));
}

/**
 * 動画の要素から1コマを取り出し、サムネイルにする（1回分の試し）。
 *
 * 1. loadedmetadata を待ち、すぐに thumbnailTime の位置に移る
 * 2. seeked を待つ（全体で timeoutMs を超えたら、どこで止まったかを返す）
 * 3. 幅と高さが0なら失敗にし、そうでなければ長辺480pxで描いてもらう
 *
 * @example
 * await captureThumbnail(video, { timeoutMs: 10_000, now: () => performance.now(), draw }); // => { ok: true, thumb, ... }
 */
export function captureThumbnail(
  video: VideoLike,
  options: { timeoutMs: number; now: () => number; draw: (width: number, height: number) => Promise<Blob | null> },
): Promise<ThumbAttempt> {
  const started = options.now();
  const elapsed = () => options.now() - started;
  return new Promise<ThumbAttempt>((resolve) => {
    let settled = false;
    let gotMetadata = false;
    const finish = (result: ThumbAttempt) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      resolve(result);
    };
    const fail = (stage: ThumbFailStage) => finish({ ok: false, stage, elapsedMs: elapsed(), duration: video.duration });
    const timer = setTimeout(() => fail(gotMetadata ? "timeout_seek" : "timeout_metadata"), options.timeoutMs);

    video.onerror = () => fail("media_error");
    video.onloadedmetadata = () => {
      if (gotMetadata) return;
      gotMetadata = true;
      video.onseeked = () => {
        if (settled) return;
        const { videoWidth: width, videoHeight: height } = video;
        // 幅と高さが取れないまま描くと、空の画像が「成功」になってしまう
        if (!(width > 0 && height > 0)) return fail("empty_frame");
        video.onseeked = null;
        const scale = Math.min(1, THUMB_SIZE / Math.max(width, height));
        options.draw(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)))
          .then(thumb => thumb ? finish({ ok: true, thumb, elapsedMs: elapsed(), duration: video.duration }) : fail("to_blob"))
          .catch(() => fail("to_blob"));
      };
      video.currentTime = thumbnailTime(video.duration);
    };
  });
}

/**
 * サムネイルを作る。作れなければ、新しい試しで1回だけやり直す。
 *
 * 1. 1回目を試す
 * 2. 失敗したら、もう1回だけ試す
 * 3. 試しごとの結果を report に渡す（本体やファイル名は渡さない）
 *
 * @example
 * await thumbnailWithRetry(() => attempt(), file.size, report); // => Blob か null
 */
export async function thumbnailWithRetry(
  attempt: () => Promise<ThumbAttempt>,
  sizeBytes: number,
  report: (payload: ThumbReport) => void,
): Promise<Blob | null> {
  for (let index = 1; index <= 2; index += 1) {
    const result = await attempt();
    report(thumbReport(result, index, sizeBytes));
    if (result.ok) return result.thumb;
  }
  return null;
}

const roundTo = (value: number, step: number) => Math.round(value / step) * step;
const fixed = (value: number, digits: number) => Number(value.toFixed(digits));

/**
 * 1回の試しの結果を、記録として送る形にする。
 *
 * 1. 成功は、段階 "ok"、何回目か、かかった時間（100ms単位）だけにする
 * 2. 失敗は、さらに動画の長さ（0.1秒単位）とサイズ（0.1MB単位）を足す
 *
 * @example
 * thumbReport({ ok: false, stage: "timeout_metadata", elapsedMs: 10012, duration: NaN }, 1, 20_971_520);
 * // => { stage: "video_thumb", reason: "timeout_metadata", kind: "video", attempt: 1, elapsedMs: 10000, sizeMb: 20 }
 */
export function thumbReport(result: ThumbAttempt, attempt: number, sizeBytes: number): ThumbReport {
  const base = { stage: "video_thumb" as const, kind: "video" as const, attempt, elapsedMs: roundTo(Math.max(0, result.elapsedMs), 100) };
  if (result.ok) return { ...base, reason: "ok" };
  const report: ThumbReport = { ...base, reason: result.stage, sizeMb: fixed(sizeBytes / (1024 * 1024), 1) };
  if (Number.isFinite(result.duration)) report.durationSec = fixed(result.duration, 1);
  return report;
}
