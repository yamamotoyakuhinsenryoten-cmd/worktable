import assert from "node:assert/strict";
import test from "node:test";
import { confirmationMessage, draftFingerprint, toggleSelection } from "../lib/log-draft-ui.ts";

test("AC-28: tapping adds in order, and removing one closes the gap", () => {
  let selected = [];
  for (const id of [5, 2, 9]) selected = toggleSelection(selected, id);
  assert.deepEqual(selected, [5, 2, 9]);
  selected = toggleSelection(selected, 2);
  assert.deepEqual(selected, [5, 9]);
  assert.equal(selected.indexOf(9) + 1, 2); // 9 は3番目から2番目になる
});

test("R-38: the fingerprint changes when text, media selection or series kind changes", () => {
  const base = { draft: { title: "a" }, mediaIds: [1], seriesKind: "new" };
  const same = draftFingerprint(base);
  assert.equal(draftFingerprint({ ...base }), same);
  assert.notEqual(draftFingerprint({ ...base, draft: { title: "b" } }), same);
  assert.notEqual(draftFingerprint({ ...base, mediaIds: [1, 2] }), same);
  assert.notEqual(draftFingerprint({ ...base, mediaIds: [] }), same);
  assert.notEqual(draftFingerprint({ ...base, seriesKind: "existing" }), same);
});

test("R-33: the manual-edit confirmation tells that the edit will be lost", () => {
  const message = confirmationMessage(["manual_edit", "overwrite"], "aroha-003");
  assert.match(message, /aroha-003 の記事は登録先ブランチにすでにあります/);
  assert.match(message, /手で直されています。上書きすると、その直しは消えます/);
  assert.ok(message.indexOf("上書きします") < message.indexOf("手で直されています"));
  assert.doesNotMatch(confirmationMessage(["overwrite"], "aroha-003"), /手で直されて/);
});
