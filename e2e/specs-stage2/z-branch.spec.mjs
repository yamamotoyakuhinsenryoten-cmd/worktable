// ST-49（NF-17）: 登録先ブランチをテスト用にした登録は、そのブランチにだけコミットされ、main は変わらない。
// ほかの spec の登録が終わった後に流す（ファイル名の順）。
import { test, expect } from "../support/fixtures.mjs";
import { headsBefore, NO_COMMIT_REASON } from "../support/stage2.mjs";
import { commitsSince, mainHead, testBranch, testHead } from "../support/site-branch.mjs";

test("ST-49 登録先ブランチをテスト用のブランチにして登録すると、テスト用のブランチにだけコミットがあり、main は変わらない", async ({}, testInfo) => {
  const before = headsBefore();
  expect(before?.branch).toBe(testBranch());
  expect(testBranch()).toMatch(/^test\//);
  expect(await mainHead()).toBe(before.main);
  test.skip(!before.canCommit?.ok, NO_COMMIT_REASON);
  const commits = await commitsSince(before.test);
  expect(commits.length).toBeGreaterThan(0);
  expect(await testHead()).not.toBe(before.main);
  for (const c of commits) expect(c.message).toMatch(/^logs: .+ を登録（Worktable）$|^\[E2E-PW\] /);
  testInfo.annotations.push({ type: "partial", description: `手順1・2を確かめた（この実行で、${before.branch} にコミット ${commits.length} 件、main は ${before.main.slice(0, 7)} のまま）。手順3（Vercel の画面で本番の登録先ブランチが main であること）は人が実施。` });
});
