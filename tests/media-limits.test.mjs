import assert from "node:assert/strict";
import test from "node:test";
import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, mediaKindOf, selectAttachments, videoContentType } from "../lib/media-limits.ts";

const image = (size = 1000, name = "a.jpg") => ({ name, type: "image/jpeg", size });
const video = (size = 1000, name = "v.mov") => ({ name, type: "video/quicktime", size });

test("limits are counted in bytes with 1MB = 1,048,576", () => {
  assert.equal(MAX_IMAGE_BYTES, 50 * 1_048_576);
  assert.equal(MAX_VIDEO_BYTES, 200 * 1_048_576);
});

test("accepts exactly 50MB photos and 200MB videos, rejects one byte more", () => {
  const { accepted, rejected } = selectAttachments(0, [image(52_428_800), image(52_428_801), video(209_715_200), video(209_715_201)]);
  assert.deepEqual(accepted.map(item => item.file.size), [52_428_800, 209_715_200]);
  assert.deepEqual(rejected.map(item => item.reason), ["写真は1枚50MBまでです", "動画は1本200MBまでです"]);
});

test("keeps at most 20 items per send, counting what is already attached", () => {
  const files = Array.from({ length: 21 }, (_, index) => image(10, `${index}.jpg`));
  const first = selectAttachments(0, files);
  assert.equal(first.accepted.length, 20);
  assert.equal(first.rejected.length, 1);
  assert.match(first.rejected[0].reason, /20個まで/);
  assert.equal(selectAttachments(19, [image(), image()]).accepted.length, 1);
});

test("an oversized file does not use up a slot", () => {
  const { accepted } = selectAttachments(19, [video(MAX_VIDEO_BYTES + 1), image()]);
  assert.equal(accepted.length, 1);
});

test("detects the kind from the type or the extension", () => {
  assert.equal(mediaKindOf({ name: "IMG_1.HEIC", type: "" }), "image");
  assert.equal(mediaKindOf({ name: "IMG_1.MOV", type: "" }), "video");
  assert.equal(mediaKindOf({ name: "memo.pdf", type: "application/pdf" }), null);
  assert.equal(videoContentType({ name: "IMG_1.MOV", type: "" }), "video/quicktime");
  assert.equal(videoContentType({ name: "a.mp4", type: "" }), "video/mp4");
});
