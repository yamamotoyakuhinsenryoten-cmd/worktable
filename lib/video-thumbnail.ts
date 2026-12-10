/** サムネイルを作れなかった段階（読み込み、再生の開始、位置の移動のどこで止まったか） */
export type ThumbFailStage = "timeout_metadata" | "timeout_play" | "timeout_seek" | "media_error" | "empty_frame" | "to_blob";

/** play() の結果（played: 始まったので止めた、rejected: 拒否された、skipped: 呼ばなかった） */
export type PlayResult = "played" | "rejected" | "skipped";

/** play() が拒否された理由（例外の名前のうち決まったものだけ。文言は残さない） */
export type PlayError = "NotAllowedError" | "AbortError" | "NotSupportedError" | "other";

/**
 * 1コマを取り出すやり方。
 * seek: 長さの10%の位置に移って seeked を待つ（1回目）
 * play: 位置に移らず、0.1秒ほど再生を進めて止め、その時点のコマを取る（2回目）
 */
export type ThumbMethod = "seek" | "play";

type PlayInfo = { play?: PlayResult; playError?: PlayError; method?: ThumbMethod };

/** 1回の試しの結果（どちらでも、かかった時間、動画の長さ、play() の結果を持つ） */
export type ThumbAttempt =
  | ({ ok: true; thumb: Blob; black: boolean; elapsedMs: number; duration: number } & PlayInfo)
  | ({ ok: false; stage: ThumbFailStage; elapsedMs: number; duration: number } & PlayInfo);

/**
 * サムネイル作成の記録として送る中身（動画の本体、位置情報、ファイル名は入れない）。
 * black_retry は、真っ黒だったのでやり方を変えてやり直したこと、black_frame は、やり直せずに真っ黒のまま使ったこと
 */
export type ThumbReport = {
  stage: "video_thumb";
  reason: ThumbFailStage | "ok" | "black_retry" | "black_frame";
  kind: "video";
  attempt: number;
  elapsedMs: number;
  durationSec?: number;
  sizeMb?: number;
  play?: PlayResult;
  playError?: PlayError;
  method?: ThumbMethod;
};

/** 段階ごとの待つ時間の上限（読み込み、再生の開始、位置の移動） */
export type ThumbTimeouts = { metadataMs: number; playMs: number; seekMs: number };

export const THUMB_TIMEOUTS: ThumbTimeouts = { metadataMs: 10_000, playMs: 3_000, seekMs: 10_000 };

/** canvas に描けるだけの、動画の要素の性質（テストでは作り物を渡す） */
export type VideoLike = {
  readonly duration: number;
  readonly videoWidth: number;
  readonly videoHeight: number;
  readonly readyState: number;
  currentTime: number;
  onloadedmetadata: ((event: Event) => unknown) | null;
  onseeked: ((event: Event) => unknown) | null;
  onplaying: ((event: Event) => unknown) | null;
  onloadeddata: ((event: Event) => unknown) | null;
  onerror: OnErrorEventHandler | ((event: Event) => unknown);
  play?: () => Promise<void> | void;
  pause?: () => void;
  requestVideoFrameCallback?: (callback: (now: number, metadata: unknown) => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

/** 描いた結果（JPEG と、ほぼ真っ黒だったか） */
export type DrawnThumb = { thumb: Blob; black: boolean };

const THUMB_SIZE = 480;
const EDGE = 0.05;
/** seek のやり方で取り出す位置（長さの10%） */
const SEEK_RATIO = 0.1;
/** play のやり方で、再生を進める時間 */
const PLAY_ADVANCE_MS = 100;
/** 平均の明るさ（0〜255）がこれ未満なら、ほぼ真っ黒とみなす */
export const BLACK_LUMA = 16;
const FRAME_TIMEOUT_MS = 2_000;
/** HTMLMediaElement.HAVE_CURRENT_DATA（今の位置の絵のデータがある） */
const HAVE_CURRENT_DATA = 2;
/** 試しの回数の上限（作れなかったとき、真っ黒だったときのやり直しを合わせて） */
const MAX_ATTEMPTS = 2;
const PLAY_ERRORS = new Set<string>(["NotAllowedError", "AbortError", "NotSupportedError"]);

/** play() の例外から、決まった名前だけを取り出す（文言は捨てる） */
function playErrorName(error: unknown): PlayError {
  const name = typeof error === "object" && error !== null ? (error as { name?: unknown }).name : undefined;
  return typeof name === "string" && PLAY_ERRORS.has(name) ? (name as PlayError) : "other";
}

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
  return Math.min(duration - EDGE, Math.max(EDGE, duration * SEEK_RATIO));
}

/**
 * 縮めた絵の画素（RGBA）から、ほぼ真っ黒かどうかを見る。
 *
 * 1. 画素ごとの明るさ（0.299R + 0.587G + 0.114B）を平均する
 * 2. 平均が BLACK_LUMA（16）未満なら、真っ黒とみなす（画素がなければ、黒くないとする）
 *
 * @example
 * isMostlyBlack(context.getImageData(0, 0, 16, 16).data); // => true か false
 */
export function isMostlyBlack(data: ArrayLike<number>): boolean {
  const count = Math.floor(data.length / 4);
  if (count === 0) return false;
  let total = 0;
  for (let index = 0; index < count * 4; index += 4) {
    // 重みを整数（千分率）にして、境目で小数の誤差が出ないようにする
    total += 299 * data[index] + 587 * data[index + 1] + 114 * data[index + 2];
  }
  return total < BLACK_LUMA * 1000 * count;
}

/**
 * seeked のあと、絵が実際に画面に出せる状態になるのを待つ。
 *
 * 1. requestVideoFrameCallback があれば、それを1回待つ（"frame"）
 * 2. timeoutMs（ふだんは2秒）で来なければ、取り消して進む（"timeout"）
 * 3. なければ、待たずに進む（"none"）
 *
 * @example
 * await waitForFrame(video, 2_000); // => "frame" | "timeout" | "none"
 */
export function waitForFrame(video: VideoLike, timeoutMs = FRAME_TIMEOUT_MS): Promise<"frame" | "timeout" | "none"> {
  if (typeof video.requestVideoFrameCallback !== "function") return Promise.resolve("none");
  return new Promise((resolve) => {
    let done = false;
    const handle = video.requestVideoFrameCallback!(() => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve("frame");
    });
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      video.cancelVideoFrameCallback?.(handle);
      resolve("timeout");
    }, timeoutMs);
  });
}

/**
 * 動画の要素から1コマを取り出し、サムネイルにする（1回分の試し）。
 *
 * 1. loadedmetadata を待つ（上限 metadataMs、10秒）
 * 2. method が seek（1回目）のとき
 *    - muted のまま play() を呼び、再生が始まったら（playing か loadeddata）すぐ pause() する（上限 playMs、3秒）
 *    - 拒否されても失敗にせず、理由を持って次に進む。play() がないか、絵のデータがもうあれば呼ばない（skipped）
 *    - thumbnailTime(長さ) の位置に移り、seeked を待つ（上限 seekMs、10秒。描き終わるまでを含む）
 * 3. method が play（2回目）のとき
 *    - 位置に移らず、muted のまま play() を呼び、再生が始まるのを待つ（上限 playMs、3秒）
 *    - 始まったら0.1秒ほど進め、絵が出るのを待ってから pause() する（ここから描き終わるまでも、上限 playMs）
 *    - 拒否されたか play() がなければ、その時点のコマを取る
 * 4. 絵が実際に出るのを待つ（waitForFrame、上限2秒）
 * 5. 幅と高さが0なら失敗にし、そうでなければ長辺480pxで描いてもらう（ほぼ真っ黒だったかも受け取る）
 * 6. 結果に、使ったやり方と play() の結果を持たせる
 *
 * @example
 * await captureThumbnail(video, { now: () => performance.now(), draw, method: "seek" }); // => { ok: true, thumb, black, method, play, ... }
 */
export function captureThumbnail(
  video: VideoLike,
  options: {
    now: () => number;
    draw: (width: number, height: number) => Promise<DrawnThumb | null>;
    timeouts?: Partial<ThumbTimeouts>;
    method?: ThumbMethod;
    frameTimeoutMs?: number;
  },
): Promise<ThumbAttempt> {
  const limits = { ...THUMB_TIMEOUTS, ...options.timeouts };
  const method = options.method ?? "seek";
  const frameTimeoutMs = options.frameTimeoutMs ?? FRAME_TIMEOUT_MS;
  const started = options.now();
  const elapsed = () => options.now() - started;
  return new Promise<ThumbAttempt>((resolve) => {
    let settled = false;
    let gotMetadata = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const playInfo: PlayInfo = { method };
    const finish = (result: ThumbAttempt) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onplaying = null;
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      resolve({ ...result, ...playInfo });
    };
    const fail = (stage: ThumbFailStage) => finish({ ok: false, stage, elapsedMs: elapsed(), duration: video.duration });
    // 段階ごとに、待つ時間の上限をかけ直す（どこで止まったかが段階名で分かる）
    const limit = (ms: number, stage: ThumbFailStage) => {
      clearTimeout(timer);
      timer = setTimeout(() => fail(stage), ms);
    };

    /** muted のまま play() を呼び、始まるか拒否されるまで待つ（止めるのは呼んだ側） */
    const startPlayback = (skipIfLoaded: boolean) => new Promise<void>((next) => {
      if (typeof video.play !== "function" || (skipIfLoaded && video.readyState >= HAVE_CURRENT_DATA)) {
        playInfo.play = "skipped";
        return next();
      }
      limit(limits.playMs, "timeout_play");
      let done = false;
      const settle = (result: PlayResult, error?: unknown) => {
        if (done || settled) return;
        done = true;
        video.onplaying = null;
        video.onloadeddata = null;
        playInfo.play = result;
        if (result === "rejected") playInfo.playError = playErrorName(error);
        next();
      };
      // iPhone の Safari は、再生するまで映像のデータを読み込まないことがある
      video.onplaying = () => settle("played");
      video.onloadeddata = () => settle("played");
      try {
        Promise.resolve(video.play()).then(() => settle("played"), error => settle("rejected", error));
      } catch (error) {
        settle("rejected", error);
      }
    });

    /** 今のコマを、長辺480pxで描いてもらう */
    const capture = () => {
      if (settled) return;
      const { videoWidth: width, videoHeight: height } = video;
      // 幅と高さが取れないまま描くと、空の画像が「成功」になってしまう
      if (!(width > 0 && height > 0)) return fail("empty_frame");
      const scale = Math.min(1, THUMB_SIZE / Math.max(width, height));
      options.draw(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)))
        .then(drawn => drawn ? finish({ ok: true, thumb: drawn.thumb, black: drawn.black, elapsedMs: elapsed(), duration: video.duration }) : fail("to_blob"))
        .catch(() => fail("to_blob"));
    };

    const bySeek = async () => {
      await startPlayback(true);
      if (settled) return;
      if (playInfo.play === "played") video.pause?.();
      limit(limits.seekMs, "timeout_seek");
      video.onseeked = async () => {
        if (settled) return;
        video.onseeked = null;
        // seeked の時点では、iPhone で絵がまだ出せる状態でないことがある（そのまま描くと真っ黒になる）
        await waitForFrame(video, frameTimeoutMs);
        capture();
      };
      video.currentTime = thumbnailTime(video.duration);
    };

    const byPlay = async () => {
      await startPlayback(false);
      if (settled) return;
      limit(limits.playMs, "timeout_play");
      if (playInfo.play === "played") {
        await new Promise(next => setTimeout(next, PLAY_ADVANCE_MS));
        if (settled) return;
        // 再生している間に、絵が実際に出たのを確かめてから止める
        await waitForFrame(video, frameTimeoutMs);
        if (settled) return;
        video.pause?.();
      } else {
        await waitForFrame(video, frameTimeoutMs);
      }
      capture();
    };

    limit(limits.metadataMs, "timeout_metadata");
    video.onerror = () => fail("media_error");
    video.onloadedmetadata = () => {
      if (gotMetadata) return;
      gotMetadata = true;
      video.onloadedmetadata = null;
      void (method === "play" ? byPlay() : bySeek());
    };
  });
}

/**
 * サムネイルを作る。作れないか真っ黒なら、1回目と違うやり方で1回だけやり直す（試しは2回まで）。
 *
 * 1. 1回目を、seek のやり方（長さの10%の位置に移る）で試す
 * 2. 作れないか真っ黒なら、play のやり方（位置に移らず、0.1秒ほど再生して止める）でもう1回だけ試す
 * 3. 2回目も黒いか作れなければ、1回目の黒いものを成功として使う（両方作れなければ null）
 * 4. 試しごとの結果を report に渡す（本体やファイル名は渡さない）
 *
 * @example
 * await thumbnailWithRetry((method) => attempt(method), file.size, report); // => Blob か null
 */
export async function thumbnailWithRetry(
  attempt: (method: ThumbMethod) => Promise<ThumbAttempt>,
  sizeBytes: number,
  report: (payload: ThumbReport) => void,
): Promise<Blob | null> {
  const methods: ThumbMethod[] = ["seek", "play"];
  let blackThumb: Blob | null = null;
  for (let index = 1; index <= MAX_ATTEMPTS; index += 1) {
    const result = await attempt(methods[index - 1]);
    report(thumbReport(result, index, sizeBytes));
    if (result.ok && !result.black) return result.thumb;
    if (result.ok) blackThumb = result.thumb;
  }
  return blackThumb;
}

const roundTo = (value: number, step: number) => Math.round(value / step) * step;
const fixed = (value: number, digits: number) => Number(value.toFixed(digits));

/**
 * 1回の試しの結果を、記録として送る形にする。
 *
 * 1. 成功は、段階 "ok"、何回目か、かかった時間（100ms単位）、使ったやり方、play() の結果だけにする
 * 2. 失敗は、さらに動画の長さ（0.1秒単位）とサイズ（0.1MB単位）を足す
 * 3. 作れたが真っ黒だったときは、失敗と同じく長さとサイズを足し、理由を次にする
 *    - やり直す前（1回目）は "black_retry"、やり直しても黒かった（最後の試し）は "black_frame"
 * 4. play() が拒否されたときは、その理由（決まった名前だけ）を足す
 *
 * @example
 * thumbReport({ ok: false, stage: "timeout_metadata", elapsedMs: 10012, duration: NaN }, 1, 20_971_520);
 * // => { stage: "video_thumb", reason: "timeout_metadata", kind: "video", attempt: 1, elapsedMs: 10000, sizeMb: 20 }
 */
export function thumbReport(result: ThumbAttempt, attempt: number, sizeBytes: number): ThumbReport {
  const base: Omit<ThumbReport, "reason"> = { stage: "video_thumb", kind: "video", attempt, elapsedMs: roundTo(Math.max(0, result.elapsedMs), 100) };
  if (result.method) base.method = result.method;
  if (result.play) base.play = result.play;
  if (result.playError) base.playError = result.playError;
  if (result.ok && !result.black) return { ...base, reason: "ok" };
  const blackReason = attempt < MAX_ATTEMPTS ? "black_retry" : "black_frame";
  const report: ThumbReport = { ...base, reason: result.ok ? blackReason : result.stage, sizeMb: fixed(sizeBytes / (1024 * 1024), 1) };
  if (Number.isFinite(result.duration)) report.durationSec = fixed(result.duration, 1);
  return report;
}
