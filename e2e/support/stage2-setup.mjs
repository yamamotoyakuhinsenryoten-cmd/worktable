// 第2段の ST の前に、登録先ブランチがテスト用であることを確かめ、main と登録先ブランチの先頭を記録する。
// テスト用でなければ、何もせずに止める（サイトの main には書かない）。
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { STATE_DIR } from "./env.mjs";
import { canWriteContents, mainHead, testBranch, testHead } from "./site-branch.mjs";

export const HEADS_FILE = path.join(STATE_DIR, "stage2-heads-before.json");

export default async function setup() {
  const branch = testBranch(); // test/ で始まらなければ例外で止まる
  const before = { branch, main: await mainHead(), test: await testHead(), at: new Date().toISOString() };
  // トークンでサイトのリポジトリに書けるか（どのブランチも動かさずに確かめる）
  before.canCommit = await canWriteContents();
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(HEADS_FILE, JSON.stringify(before, null, 2));
  console.log(`登録先ブランチはテスト用です（${branch}）。main の先頭: ${before.main.slice(0, 7)}、登録先ブランチの先頭: ${before.test.slice(0, 7)}、トークンでの書き込み: ${before.canCommit.ok ? "できる" : `できない（${before.canCommit.reason}）`}`);
}
