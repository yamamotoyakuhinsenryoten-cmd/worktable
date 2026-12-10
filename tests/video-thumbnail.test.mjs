import assert from "node:assert/strict";
import test from "node:test";
import { captureThumbnail, thumbnailTime, thumbnailWithRetry, thumbReport } from "../lib/video-thumbnail.ts";
import { parseFailureReport } from "../lib/media-failure-report.ts";

/** 動画の要素の作り物。位置を移すと、seek が true なら seeked を出す */
function fakeVideo({ duration = 2, width = 1920, height = 1080, seek = true } = {}) {
  const video = {
    duration, videoWidth: width, videoHeight: height,
    onloadedmetadata: null, onseeked: null, onerror: null,
    seekedTo: [],
    set currentTime(value) {
      this.seekedTo.push(value);
      if (seek) queueMicrotask(() => this.onseeked?.());
    },
    get currentTime() { return this.seekedTo.at(-1) ?? 0; },
  };
  return video;
}

const jpeg = new Blob(["x"], { type: "image/jpeg" });
const clock = () => { let t = 0; return () => (t += 50); };
const run = (video, draw = async () => jpeg, timeoutMs = 30) => captureThumbnail(video, { timeoutMs, now: clock(), draw });

test("the frame is taken at 10% of the length, kept between 0.05s and length - 0.05s", () => {
  assert.equal(thumbnailTime(2), 0.2);
  assert.equal(thumbnailTime(1), 0.1);
  assert.equal(thumbnailTime(0.3), 0.05);
  assert.equal(thumbnailTime(0.08), 0.04);
  assert.equal(thumbnailTime(100), 10);
  assert.equal(thumbnailTime(NaN), 0);
  assert.equal(thumbnailTime(Infinity), 0);
});

test("seeks right after loadedmetadata (without waiting for loadeddata) and draws at most 480px", async () => {
  const video = fakeVideo({ duration: 1.5 });
  const sizes = [];
  const pending = run(video, async (w, h) => { sizes.push([w, h]); return jpeg; });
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
    const pending = run(video, async () => { drawn = true; return jpeg; });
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

const ok = { ok: true, thumb: jpeg, elapsedMs: 1234, duration: 1.5 };
const failed = { ok: false, stage: "timeout_metadata", elapsedMs: 10012, duration: NaN };

test("success on the first try does not retry", async () => {
  let calls = 0;
  const reports = [];
  const thumb = await thumbnailWithRetry(async () => { calls += 1; return ok; }, 20_000_000, r => reports.push(r));
  assert.equal(thumb, jpeg);
  assert.equal(calls, 1);
  assert.deepEqual(reports, [{ stage: "video_thumb", kind: "video", attempt: 1, elapsedMs: 1200, reason: "ok" }]);
});

test("a failure is retried once with a new attempt, and both results are reported", async () => {
  const results = [failed, ok];
  const reports = [];
  const thumb = await thumbnailWithRetry(async () => results.shift(), 20_971_520, r => reports.push(r));
  assert.equal(thumb, jpeg);
  assert.deepEqual(reports.map(r => [r.attempt, r.reason]), [[1, "timeout_metadata"], [2, "ok"]]);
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
  await thumbnailWithRetry(async () => failed, file.size, r => reports.push(r));
  const text = JSON.stringify(reports);
  assert.equal(text.includes("IMG_0001"), false);
  assert.equal(text.includes("+35.0"), false);
  for (const report of reports) {
    assert.deepEqual(Object.keys(report).sort(), ["attempt", "elapsedMs", "kind", "reason", "sizeMb", "stage"]);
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
});
