import assert from "node:assert/strict";
import test from "node:test";
import { reusableRequestId } from "../lib/media-compose.ts";

const saved = { requestId: "r1", content: "メモ", mediaIds: ["a", "b"], sessionId: 3 };

test("no saved send means a new request id", () => {
  assert.equal(reusableRequestId(null, { content: "メモ", mediaIds: ["a", "b"], sessionId: 3 }), null);
});

test("resending the same text, attachments and session reuses the id", () => {
  assert.equal(reusableRequestId(saved, { content: "メモ", mediaIds: ["a", "b"], sessionId: 3 }), "r1");
  assert.equal(reusableRequestId(saved, { content: "メモ", mediaIds: ["b", "a"], sessionId: 3 }), "r1");
  assert.equal(reusableRequestId({ ...saved, sessionId: null }, { content: "メモ", mediaIds: ["a", "b"], sessionId: null }), "r1");
});

test("changed text means a new request id", () => {
  assert.equal(reusableRequestId(saved, { content: "別のメモ", mediaIds: ["a", "b"], sessionId: 3 }), null);
  assert.equal(reusableRequestId(saved, { content: "", mediaIds: ["a", "b"], sessionId: 3 }), null);
});

test("changed attachments mean a new request id", () => {
  assert.equal(reusableRequestId(saved, { content: "メモ", mediaIds: ["a"], sessionId: 3 }), null);
  assert.equal(reusableRequestId(saved, { content: "メモ", mediaIds: ["a", "b", "c"], sessionId: 3 }), null);
  assert.equal(reusableRequestId(saved, { content: "メモ", mediaIds: ["a", "c"], sessionId: 3 }), null);
  assert.equal(reusableRequestId(saved, { content: "メモ", mediaIds: ["a", "a"], sessionId: 3 }), null);
});

test("another session means a new request id", () => {
  assert.equal(reusableRequestId(saved, { content: "メモ", mediaIds: ["a", "b"], sessionId: 4 }), null);
  assert.equal(reusableRequestId(saved, { content: "メモ", mediaIds: ["a", "b"], sessionId: null }), null);
});
