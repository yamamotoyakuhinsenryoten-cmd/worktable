import { test } from "node:test";
import assert from "node:assert/strict";
import { doneProblems } from "../scripts/design/lib/planned.mjs";

function design() {
  return {
    tables: [
      { name: "log_drafts", status: "planned", planned_for: "worktable-media-publish" },
      { name: "sessions", status: "current", columns: [{ name: "memo", status: "planned", planned_for: "worktable-x" }] },
    ],
    apis: [{ path: "/api/sessions", method: "GET", status: "current", planned_change: "並びを変える", planned_for: "worktable-x" }],
    screens: [],
    interfaces: [{ id: "openai", planned_env: ["OPENAI_ORG"], planned_for: "worktable-x" }],
    otherEnv: [],
    architecture: '<section id="auth"><h2>認証</h2><p><ins class="planned" data-planned-for="worktable-x">予定</ins></p></section>',
  };
}

test("done flag fails when items for the slug remain", () => {
  const lines = doneProblems(design(), "worktable-x");
  assert.equal(lines.length, 4, lines.join("\n"));
  for (const where of ["sessions.memo", "GET /api/sessions", "OPENAI_ORG", "section#auth"]) {
    assert.ok(lines.some((l) => l.includes(where) && l.includes("worktable-x")), `${where}\n${lines.join("\n")}`);
  }
  assert.ok(lines.some((l) => l.includes("変更予定") && l.includes("並びを変える")), lines.join("\n"));
  assert.equal(doneProblems(design(), "worktable-media-publish").length, 1);
  assert.deepEqual(doneProblems(design(), "worktable-other"), []);
});

// 予定が残っている場合の一覧は、上の doneProblems のテストで確かめる（実際の設計書に予定がない時期もあるため）
test("check --done exits 0 when nothing remains, and 1 without a slug", async () => {
  const { spawnSync } = await import("node:child_process");
  const run = (...args) => spawnSync(process.execPath, ["scripts/design/check.mjs", ...args], { encoding: "utf8" });
  const done = run("--done", "worktable-media-publish-stage2");
  assert.equal(done.status, 0, done.stdout + done.stderr);
  const clean = run("--done", "worktable-nothing-left");
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /worktable-nothing-left の予定と変更予定は残っていません/);
  const missing = run("--done");
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /--done の後に要件定義書の slug/);
});
