import assert from "node:assert/strict";
import test from "node:test";
import { planSend, reusableRequestId, sendBlockReason } from "../lib/media-compose.ts";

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

test("attachments can be sent when every thumbnail is ready", () => {
  assert.equal(sendBlockReason([]), null);
  assert.equal(sendBlockReason([{ thumbStatus: "ready" }, { thumbStatus: "ready" }]), null);
});

test("a video whose thumbnail is still being made blocks the send", () => {
  assert.match(sendBlockReason([{ thumbStatus: "ready" }, { thumbStatus: "pending" }]), /作っています/);
});

test("a video without a thumbnail blocks the send until it is removed, even while others are pending", () => {
  assert.match(sendBlockReason([{ thumbStatus: "failed" }]), /外してから送って/);
  assert.match(sendBlockReason([{ thumbStatus: "pending" }, { thumbStatus: "failed" }]), /外してから送って/);
});

// 呼ぶたびに n1, n2, … を返す
const counter = () => { let n = 0; return () => `n${++n}`; };

test("resending unchanged keeps the request id and every clientMediaId", () => {
  const plan = planSend(saved, { content: "メモ", mediaIds: ["a", "b"], sessionId: 3 }, counter());
  assert.deepEqual(plan, { requestId: "r1", mediaIds: ["a", "b"], reused: true });
});

test("changing text, attachments or session makes a new request id and new clientMediaIds", () => {
  for (const current of [
    { content: "別のメモ", mediaIds: ["a", "b"], sessionId: 3 },
    { content: "メモ", mediaIds: ["b"], sessionId: 3 },
    { content: "メモ", mediaIds: ["a", "b", "c"], sessionId: 3 },
    { content: "メモ", mediaIds: ["a", "b"], sessionId: 4 },
  ]) {
    const plan = planSend(saved, current, counter());
    assert.equal(plan.reused, false);
    assert.equal(plan.requestId, "n1");
    assert.equal(plan.mediaIds.length, current.mediaIds.length);
    assert.ok(plan.mediaIds.every(id => !["a", "b", "c"].includes(id)), "前の clientMediaId を使わない");
    assert.equal(new Set([plan.requestId, ...plan.mediaIds]).size, 1 + current.mediaIds.length);
  }
});

test("after the saved send is forgotten (attachments removed or session switched), ids are made anew", () => {
  // 添付をなくしたとき・作業を切り替えたときは、覚えている送信を消す（saved が null）
  const plan = planSend(null, { content: "メモ", mediaIds: ["a", "b"], sessionId: 3 }, counter());
  assert.deepEqual(plan, { requestId: "n1", mediaIds: ["n2", "n3"], reused: false });
});
