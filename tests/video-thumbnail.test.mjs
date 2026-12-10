import assert from "node:assert/strict";
import test from "node:test";
import { BLACK_LUMA, THUMB_TIMEOUTS, captureThumbnail, isMostlyBlack, thumbnailTime, thumbnailWithRetry, thumbReport, waitForFrame } from "../lib/video-thumbnail.ts";
import { parseFailureReport } from "../lib/media-failure-report.ts";

/**
 * 動画の要素の作り物。位置を移すと、seek が true なら seeked を出す。
 * play: なし（play がない）、"plays"（始まって playing を出す）、"loadeddata"（loadeddata だけ出す）、
 *       "rejects"（NotAllowedError で拒否）、"throws"（呼んだ時点で例外）、"hangs"（何も起きない）
 */
function fakeVideo({ duration = 2, width = 1920, height = 1080, seek = true, frame, play, readyState = 1 } = {}) {
  const video = {
    duration, videoWidth: width, videoHeight: height, readyState,
    onloadedmetadata: null, onseeked: null, onerror: null, onplaying: null, onloadeddata: null,
    seekedTo: [],
    calls: [],
    set currentTime(value) {
      this.calls.push("seek");
      this.seekedTo.push(value);
      if (seek) queueMicrotask(() => this.onseeked?.());
    },
    get currentTime() { return this.seekedTo.at(-1) ?? 0; },
  };
  if (play) {
    video.pause = () => video.calls.push("pause");
    video.play = () => {
      video.calls.push("play");
      if (play === "throws") throw new TypeError("x");
      if (play === "plays") { setTimeout(() => video.onplaying?.(), 1); return Promise.resolve(); }
      if (play === "loadeddata") { setTimeout(() => video.onloadeddata?.(), 1); return new Promise(() => {}); }
      if (play === "rejects") return Promise.reject(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
      return new Promise(() => {});
    };
  }
  // frame: "fires" は1コマ出たことを知らせ、"never" は知らせない（どちらもなければ requestVideoFrameCallback がない）
  if (frame) {
    video.frameRequests = 0;
    video.cancelled = [];
    video.requestVideoFrameCallback = (callback) => {
      video.calls.push("frame");
      video.frameRequests += 1;
      if (frame === "fires") setTimeout(() => callback(0, {}), 1);
      return video.frameRequests;
    };
    video.cancelVideoFrameCallback = (handle) => video.cancelled.push(handle);
  }
  return video;
}

const jpeg = new Blob(["x"], { type: "image/jpeg" });
const bright = async () => ({ thumb: jpeg, black: false });
const clock = () => { let t = 0; return () => (t += 50); };
const timeouts = (ms) => ({ metadataMs: ms, playMs: ms, seekMs: ms });
const run = (video, draw = bright, timeoutMs = 30, extra = {}) => captureThumbnail(video, { timeouts: timeouts(timeoutMs), now: clock(), draw, ...extra });

test("the frame is taken at 10% of the length, kept between 0.05s and length - 0.05s", () => {
  assert.equal(thumbnailTime(2), 0.2);
  assert.equal(thumbnailTime(1), 0.1);
  assert.equal(thumbnailTime(0.3), 0.05);
  assert.equal(thumbnailTime(0.08), 0.04);
  assert.equal(thumbnailTime(100), 10);
  assert.equal(thumbnailTime(NaN), 0);
  assert.equal(thumbnailTime(Infinity), 0);
});

/** 平均の明るさが luma になる、RGBA の画素（4画素） */
const pixels = (rgb) => new Uint8ClampedArray(Array.from({ length: 4 }, () => [...rgb, 255]).flat());

test("a nearly black frame is black, a bright one is not, and the boundary is BLACK_LUMA", () => {
  assert.equal(isMostlyBlack(pixels([0, 0, 0])), true);
  assert.equal(isMostlyBlack(pixels([4, 6, 3])), true);
  assert.equal(isMostlyBlack(pixels([200, 180, 160])), false);
  assert.equal(BLACK_LUMA, 16);
  assert.equal(isMostlyBlack(pixels([16, 16, 16])), false);
  assert.equal(isMostlyBlack(pixels([15, 15, 15])), true);
  // 一部だけ明るくても、平均で見る（暗い3画素＋白1画素 → 平均約64 → 黒くない）
  assert.equal(isMostlyBlack(new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255])), false);
  assert.equal(isMostlyBlack(new Uint8ClampedArray()), false);
});

test("waitForFrame waits for one requestVideoFrameCallback when the browser has it", async () => {
  const video = fakeVideo({ frame: "fires" });
  assert.equal(await waitForFrame(video, 1000), "frame");
  assert.equal(video.frameRequests, 1);
  assert.deepEqual(video.cancelled, []);
});

test("waitForFrame gives up after the limit and cancels the request", async () => {
  const video = fakeVideo({ frame: "never" });
  assert.equal(await waitForFrame(video, 20), "timeout");
  assert.deepEqual(video.cancelled, [1]);
});

test("waitForFrame draws right away without requestVideoFrameCallback", async () => {
  assert.equal(await waitForFrame(fakeVideo(), 1000), "none");
});

test("after seeked, the frame is drawn only once it is shown, or after the limit", async () => {
  for (const frame of ["fires", "never"]) {
    const video = fakeVideo({ frame });
    let drawn = 0;
    const pending = run(video, async () => { drawn += 1; return { thumb: jpeg, black: false }; }, 1000, { frameTimeoutMs: 20 });
    video.onloadedmetadata();
    const result = await pending;
    assert.equal(result.ok, true);
    assert.equal(drawn, 1);
    assert.equal(video.frameRequests, 1);
  }
});

test("a black frame is still a success, marked black", async () => {
  const video = fakeVideo();
  const pending = run(video, async () => ({ thumb: jpeg, black: true }));
  video.onloadedmetadata();
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(result.black, true);
});

test("the seek method is the default and is recorded", async () => {
  const video = fakeVideo({ duration: 4 });
  const pending = run(video, bright, 30);
  video.onloadedmetadata();
  const result = await pending;
  assert.equal(result.method, "seek");
  assert.deepEqual(video.seekedTo, [0.4]);
});

test("the play method does not seek: it plays about 0.1s, waits for a shown frame, pauses and takes that frame", async () => {
  const video = fakeVideo({ play: "plays", frame: "fires" });
  let drawnAt = null;
  const pending = run(video, async () => { drawnAt = [...video.calls]; return { thumb: jpeg, black: false }; }, 1000, { method: "play" });
  const started = Date.now();
  video.onloadedmetadata();
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(result.method, "play");
  assert.equal(result.play, "played");
  assert.deepEqual(video.seekedTo, []);
  assert.deepEqual(drawnAt, ["play", "frame", "pause"]);
  assert.ok(Date.now() - started >= 90);
});

test("the play method with a rejected play() still takes the current frame", async () => {
  const video = fakeVideo({ play: "rejects" });
  const pending = run(video, bright, 1000, { method: "play" });
  video.onloadedmetadata();
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(result.method, "play");
  assert.equal(result.play, "rejected");
  assert.equal(result.playError, "NotAllowedError");
  assert.deepEqual(video.calls, ["play"]);
});

test("the play method without play() takes the current frame (skipped)", async () => {
  const video = fakeVideo();
  const pending = run(video, bright, 1000, { method: "play" });
  video.onloadedmetadata();
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(result.play, "skipped");
  assert.deepEqual(video.calls, []);
});

test("the play method stops at timeout_play when playback never starts", async () => {
  const video = fakeVideo({ play: "hangs" });
  const pending = run(video, bright, 20, { method: "play" });
  video.onloadedmetadata();
  const result = await pending;
  assert.equal(result.stage, "timeout_play");
  assert.equal(result.method, "play");
});

test("seeks right after loadedmetadata (without waiting for loadeddata) and draws at most 480px", async () => {
  const video = fakeVideo({ duration: 1.5 });
  const sizes = [];
  const pending = run(video, async (w, h) => { sizes.push([w, h]); return { thumb: jpeg, black: false }; });
  video.onloadedmetadata();
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(result.thumb, jpeg);
  assert.equal(video.seekedTo.length, 1);
  assert.ok(Math.abs(video.seekedTo[0] - 0.15) < 1e-9);
  assert.deepEqual(sizes, [[480, 270]]);
  assert.equal(video.onseeked, null);
});

test("no loadedmetadata in time is timeout_metadata", async () => {
  const result = await run(fakeVideo());
  assert.equal(result.ok, false);
  assert.equal(result.stage, "timeout_metadata");
});

test("loadedmetadata without seeked is timeout_seek", async () => {
  const video = fakeVideo({ seek: false });
  const pending = run(video);
  video.onloadedmetadata();
  assert.equal((await pending).stage, "timeout_seek");
});

test("an error event is media_error", async () => {
  const video = fakeVideo();
  const pending = run(video);
  video.onerror();
  assert.equal((await pending).stage, "media_error");
});

test("zero width or height is a failure (empty_frame), not an empty image", async () => {
  for (const size of [{ width: 0, height: 0 }, { width: 640, height: 0 }]) {
    const video = fakeVideo(size);
    let drawn = false;
    const pending = run(video, async () => { drawn = true; return { thumb: jpeg, black: false }; });
    video.onloadedmetadata();
    assert.equal((await pending).stage, "empty_frame");
    assert.equal(drawn, false);
  }
});

test("toBlob returning null or throwing is to_blob", async () => {
  for (const draw of [async () => null, async () => { throw new Error("x"); }]) {
    const video = fakeVideo();
    const pending = run(video, draw);
    video.onloadedmetadata();
    assert.equal((await pending).stage, "to_blob");
  }
});

const ok = { ok: true, thumb: jpeg, black: false, elapsedMs: 1234, duration: 1.5 };
const black = { ...ok, black: true };
const failed = { ok: false, stage: "timeout_metadata", elapsedMs: 10012, duration: NaN };

test("success on the first try does not retry", async () => {
  let calls = 0;
  const reports = [];
  const methods = [];
  const thumb = await thumbnailWithRetry(async (method) => { calls += 1; methods.push(method); return ok; }, 20_000_000, r => reports.push(r));
  assert.equal(thumb, jpeg);
  assert.equal(calls, 1);
  assert.deepEqual(methods, ["seek"]);
  assert.deepEqual(reports, [{ stage: "video_thumb", kind: "video", attempt: 1, elapsedMs: 1200, reason: "ok" }]);
});

test("a failure is retried once with the other method (play), and both results are reported", async () => {
  const results = [failed, ok];
  const reports = [];
  const methods = [];
  const thumb = await thumbnailWithRetry(async (method) => { methods.push(method); return results.shift(); }, 20_971_520, r => reports.push(r));
  assert.equal(thumb, jpeg);
  assert.deepEqual(methods, ["seek", "play"]);
  assert.deepEqual(reports.map(r => [r.attempt, r.reason]), [[1, "timeout_metadata"], [2, "ok"]]);
});

test("a black frame is retried once with the play method, and a bright one there is used", async () => {
  const brightThumb = new Blob(["y"], { type: "image/jpeg" });
  const results = [black, { ...ok, thumb: brightThumb }];
  const methods = [];
  const reports = [];
  const thumb = await thumbnailWithRetry(async (method) => { methods.push(method); return results.shift(); }, 20_971_520, r => reports.push(r));
  assert.equal(thumb, brightThumb);
  assert.deepEqual(methods, ["seek", "play"]);
  assert.deepEqual(reports.map(r => [r.attempt, r.reason]), [[1, "black_retry"], [2, "ok"]]);
});

test("black twice is still a success (the video may really be black), with no third try", async () => {
  const secondBlack = new Blob(["z"], { type: "image/jpeg" });
  const results = [black, { ...black, thumb: secondBlack }];
  let calls = 0;
  const reports = [];
  const thumb = await thumbnailWithRetry(async () => { calls += 1; return results.shift(); }, 1, r => reports.push(r));
  assert.equal(thumb, secondBlack);
  assert.equal(calls, 2);
  assert.deepEqual(reports.map(r => [r.attempt, r.reason]), [[1, "black_retry"], [2, "black_frame"]]);
});

test("if the retry after a black frame fails, the black thumbnail is used", async () => {
  const results = [black, failed];
  const thumb = await thumbnailWithRetry(async () => results.shift(), 1, () => undefined);
  assert.equal(thumb, jpeg);
});

test("black on the last try is black_frame, black before a retry is black_retry; both keep video_thumb, the length and size", () => {
  assert.deepEqual(
    thumbReport({ ...black, elapsedMs: 2049, duration: 3.04 }, 2, 2_097_152),
    { stage: "video_thumb", kind: "video", attempt: 2, elapsedMs: 2000, reason: "black_frame", sizeMb: 2, durationSec: 3 },
  );
  assert.equal(thumbReport(black, 1, 1).reason, "black_retry");
});

test("the method used is reported on both tries", () => {
  assert.equal(thumbReport({ ...ok, method: "seek" }, 1, 1).method, "seek");
  assert.equal(thumbReport({ ...failed, method: "play" }, 2, 1).method, "play");
});

test("the play() result and its reason are reported, and only known reasons", () => {
  assert.deepEqual(
    thumbReport({ ...ok, play: "played" }, 1, 1),
    { stage: "video_thumb", kind: "video", attempt: 1, elapsedMs: 1200, reason: "ok", play: "played" },
  );
  assert.deepEqual(
    thumbReport({ ...failed, stage: "timeout_seek", play: "rejected", playError: "NotAllowedError" }, 1, 1_048_576),
    { stage: "video_thumb", kind: "video", attempt: 1, elapsedMs: 10000, reason: "timeout_seek", sizeMb: 1, play: "rejected", playError: "NotAllowedError" },
  );
});

test("two failures give null (the attachment is then marked failed) and no third try", async () => {
  let calls = 0;
  const reports = [];
  const thumb = await thumbnailWithRetry(async () => { calls += 1; return { ...failed, stage: calls === 1 ? "timeout_seek" : "media_error" }; }, 1, r => reports.push(r));
  assert.equal(thumb, null);
  assert.equal(calls, 2);
  assert.deepEqual(reports.map(r => [r.attempt, r.reason]), [[1, "timeout_seek"], [2, "media_error"]]);
});

test("a failure report has only the stage, time (100ms), length (0.1s) and size (0.1MB)", () => {
  const report = thumbReport({ ok: false, stage: "timeout_seek", elapsedMs: 10049, duration: 1.4567 }, 2, 20_971_520 + 60_000);
  assert.deepEqual(report, { stage: "video_thumb", kind: "video", attempt: 2, elapsedMs: 10000, reason: "timeout_seek", sizeMb: 20.1, durationSec: 1.5 });
  assert.deepEqual(thumbReport(failed, 1, 1_048_576), { stage: "video_thumb", kind: "video", attempt: 1, elapsedMs: 10000, reason: "timeout_metadata", sizeMb: 1 });
});

test("reports never carry the video, its name or its location", async () => {
  const file = new File([new Uint8Array(64)], "IMG_0001 +35.0+139.0.MOV", { type: "video/quicktime" });
  const reports = [];
  // 動画をページに置いて再生しても、記録に入るのは決まった値と数値だけ
  const video = fakeVideo({ play: "rejects", seek: false });
  video.src = "blob:http://localhost/IMG_0001";
  await thumbnailWithRetry(async () => {
    const pending = run(video, bright, 20);
    video.onloadedmetadata();
    return pending;
  }, file.size, r => reports.push(r));
  const text = JSON.stringify(reports);
  assert.equal(text.includes("IMG_0001"), false);
  assert.equal(text.includes("+35.0"), false);
  assert.equal(text.includes("blob:"), false);
  assert.equal(text.includes("denied"), false);
  for (const report of reports) {
    assert.deepEqual(Object.keys(report).sort(), ["attempt", "durationSec", "elapsedMs", "kind", "method", "play", "playError", "reason", "sizeMb", "stage"]);
    for (const value of Object.values(report)) assert.ok(typeof value === "string" || typeof value === "number");
  }
});

test("the server keeps only known values and numbers in range", () => {
  assert.deepEqual(
    parseFailureReport({ stage: "video_thumb", reason: "timeout_seek", kind: "video", attempt: 2, elapsedMs: 10049, durationSec: 1.46, sizeMb: 20.13, name: "a.mov", url: "blob:x" }),
    { stage: "video_thumb", reason: "timeout_seek", kind: "video", attempt: 2, elapsedMs: 10000, durationSec: 1.5, sizeMb: 20.1 },
  );
  assert.deepEqual(
    parseFailureReport({ stage: "secret", reason: "IMG_0001.MOV", kind: "x", attempt: 3, elapsedMs: -1, durationSec: "1", sizeMb: 5000 }),
    { stage: "unknown", reason: "unknown", kind: "unknown" },
  );
  assert.deepEqual(parseFailureReport(null), { stage: "unknown", reason: "unknown", kind: "unknown" });
  assert.deepEqual(parseFailureReport({ stage: "strip_video", reason: "remaining", kind: "video" }), { stage: "strip_video", reason: "remaining", kind: "video" });
  assert.deepEqual(
    parseFailureReport({ stage: "video_thumb", reason: "black_frame", kind: "video", attempt: 2, elapsedMs: 2000, play: "played", method: "play" }),
    { stage: "video_thumb", reason: "black_frame", kind: "video", attempt: 2, elapsedMs: 2000, play: "played", method: "play" },
  );
  assert.deepEqual(
    parseFailureReport({ stage: "video_thumb", reason: "timeout_play", kind: "video", play: "rejected", playError: "NotAllowedError" }),
    { stage: "video_thumb", reason: "timeout_play", kind: "video", play: "rejected", playError: "NotAllowedError" },
  );
  assert.equal(parseFailureReport({ stage: "video_thumb", reason: "black_retry", kind: "video" }).reason, "black_retry");
  // 決まっていない値は捨てる（例外の文言やファイル名が入らない）
  assert.deepEqual(
    parseFailureReport({ stage: "video_thumb", reason: "ok", kind: "video", play: "IMG_0001.MOV", playError: "denied by user", method: "blob:x" }),
    { stage: "video_thumb", reason: "ok", kind: "video" },
  );
});

test("after loadedmetadata, play() starts muted playback, is paused as soon as it plays, then seeks", async () => {
  const video = fakeVideo({ play: "plays" });
  const pending = run(video, bright, 1000);
  video.onloadedmetadata();
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(result.play, "played");
  assert.deepEqual(video.calls, ["play", "pause", "seek"]);
});

test("loadeddata also counts as started", async () => {
  const video = fakeVideo({ play: "loadeddata" });
  const pending = run(video, bright, 1000);
  video.onloadedmetadata();
  const result = await pending;
  assert.equal(result.play, "played");
  assert.deepEqual(video.calls, ["play", "pause", "seek"]);
});

test("a rejected play() is not a failure: it goes on to seek and keeps the reason", async () => {
  const video = fakeVideo({ play: "rejects" });
  const pending = run(video, bright, 1000);
  video.onloadedmetadata();
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(result.play, "rejected");
  assert.equal(result.playError, "NotAllowedError");
  assert.deepEqual(video.calls, ["play", "seek"]);
});

test("play() throwing right away is rejected with reason other", async () => {
  const video = fakeVideo({ play: "throws" });
  const pending = run(video, bright, 1000);
  video.onloadedmetadata();
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(result.play, "rejected");
  assert.equal(result.playError, "other");
});

test("play() is skipped when there is no play or the frame data is already there", async () => {
  for (const options of [{}, { play: "plays", readyState: 2 }]) {
    const video = fakeVideo(options);
    const pending = run(video, bright, 1000);
    video.onloadedmetadata();
    const result = await pending;
    assert.equal(result.play, "skipped");
    assert.deepEqual(video.calls, ["seek"]);
  }
});

test("each step has its own time limit: load, playback start and seek", async () => {
  const limits = (part) => ({ metadataMs: 2000, playMs: 2000, seekMs: 2000, ...part });
  const metadata = await captureThumbnail(fakeVideo(), { timeouts: limits({ metadataMs: 20 }), now: clock(), draw: bright });
  assert.equal(metadata.stage, "timeout_metadata");

  const hangs = fakeVideo({ play: "hangs" });
  const playing = captureThumbnail(hangs, { timeouts: limits({ playMs: 20 }), now: clock(), draw: bright });
  hangs.onloadedmetadata();
  const played = await playing;
  assert.equal(played.stage, "timeout_play");
  assert.deepEqual(hangs.calls, ["play"]);

  const stuck = fakeVideo({ play: "plays", seek: false });
  const seeking = captureThumbnail(stuck, { timeouts: limits({ seekMs: 20 }), now: clock(), draw: bright });
  stuck.onloadedmetadata();
  const seeked = await seeking;
  assert.equal(seeked.stage, "timeout_seek");
  assert.equal(seeked.play, "played");
});

test("the default limits are 10s to load, 3s to start playback and 10s to seek", () => {
  assert.deepEqual(THUMB_TIMEOUTS, { metadataMs: 10_000, playMs: 3_000, seekMs: 10_000 });
});
