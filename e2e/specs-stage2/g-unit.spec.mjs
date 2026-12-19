// 単体テストで確かめるケース（ST-08、ST-32、ST-33 の手順1・3、ST-41〜ST-43、ST-52）。node --test を流し、すべて通ることを確かめる。
// 画面は使わない。
import { spawnSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import { ROOT_DIR } from "../support/env.mjs";

// 単体テストを流す場所。E2E_UNIT_ROOT を渡すと、そこ（例: 特定のコミットの lib・tests と e2e/unit を展開したフォルダ）で流す
const UNIT_ROOT = process.env.E2E_UNIT_ROOT || ROOT_DIR;

function runNodeTest(files) {
  const result = spawnSync(process.execPath, ["--test", "--test-reporter=spec", ...files], { cwd: UNIT_ROOT, encoding: "utf8", env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" } });
  // eslint-disable-next-line no-control-regex
  const out = `${result.stdout}\n${result.stderr}`.replace(/\x1b\[[0-9;]*m/g, "");
  const num = name => Number(new RegExp(`ℹ ${name} (\\d+)`).exec(out)?.[1] ?? NaN);
  const names = [...out.matchAll(/✔ (.+?) \(\d/g)].map(m => m[1]);
  return { status: result.status, tests: num("tests"), pass: num("pass"), fail: num("fail"), names, out };
}

function note(testInfo, text) {
  testInfo.annotations.push({ type: "note", description: text });
  if (process.env.E2E_UNIT_LABEL) testInfo.annotations.push({ type: "note", description: `単体テストは ${process.env.E2E_UNIT_LABEL} の lib・tests で流した。` });
}

test("ST-08 slug の番号: 欠番、別のログ種別の同じ系統、ハイフンを含む系統名、新しい系統、PC にだけある記事の単体テストが通る", async ({}, testInfo) => {
  const files = ["e2e/unit/stage2-series.test.mjs", "tests/log-series.test.mjs"];
  const r = runNodeTest(files);
  note(testInfo, `node --test ${files.join(" ")}: ${r.pass}/${r.tests} 件が通った（STケースの記事一覧の形は e2e/unit/stage2-series.test.mjs で用意）。`);
  expect(r.status, r.out).toBe(0);
  expect(r.fail).toBe(0);
  for (const part of ["欠番があっても最大の番号＋1", "別のログ種別にも同じ系統", "ハイフンを含む系統名", "新しい系統は 001", "PC にだけある記事ファイルは数えない"]) {
    expect(r.names.some(n => n.includes(part)), part).toBe(true);
  }
});

import { execSync } from "node:child_process";
const appCommit = () => { try { return execSync("git rev-parse --short HEAD", { cwd: UNIT_ROOT, encoding: "utf8" }).trim(); } catch { return "（不明）"; } };

test("ST-32 書く予定の画像・動画の保存（登録履歴の保存）を失敗させると、失敗の文が出て、コミットはなく、登録履歴は登録前のまま、復旧後に登録できる（単体テスト）", async ({}, testInfo) => {
  const r = runNodeTest(["tests/log-registration.test.mjs"]);
  const name = r.names.find(n => n.startsWith("ST-32/AC-51:"));
  note(testInfo, `単体テスト tests/log-registration.test.mjs の「${name ?? "ST-32/AC-51"}」で確かめた（node --test、${r.pass}/${r.tests} 件が通った、コミット ${appCommit()}）。失敗の段階は begin_pending（登録履歴に書く予定の画像・動画を保存するところ）。アプリのコードを変えずに画面からは起こせないため、画面テストでは流していない。`);
  expect(r.status, r.out).toBe(0);
  expect(r.fail).toBe(0);
  expect(name).toBeTruthy();
});

test("ST-33 コミットの後の仕上げに失敗すると、途中の状態で slug とログ種別を変えられず、書いた画像・動画が pending_media_ids に残る（単体テスト。手順2は f-db.spec.mjs）", async ({}, testInfo) => {
  const r = runNodeTest(["tests/log-registration.test.mjs"]);
  const name = r.names.find(n => n.startsWith("ST-33/AC-51:"));
  note(testInfo, `単体テスト tests/log-registration.test.mjs の「${name ?? "ST-33/AC-51"}」で確かめた（node --test、${r.pass}/${r.tests} 件が通った、コミット ${appCommit()}）。`);
  expect(r.status, r.out).toBe(0);
  expect(r.fail).toBe(0);
  expect(name).toBeTruthy();
});

test("ST-41 登録のやり直し: 1回目でブランチが進んでいたら1回だけやり直し、2回目も失敗すると失敗を返し、3回目は試さない", async ({}, testInfo) => {
  const files = ["e2e/unit/stage2-registration.test.mjs", "tests/log-registration.test.mjs", "tests/site-repo.test.mjs"];
  const r = runNodeTest(files);
  note(testInfo, `node --test ${files.join(" ")}: ${r.pass}/${r.tests} 件が通った。`);
  expect(r.status, r.out).toBe(0);
  expect(r.fail).toBe(0);
  expect(r.names.some(n => n.startsWith("ST-41: 1回目のコミットで登録先ブランチが進んでいたら"))).toBe(true);
  expect(r.names.some(n => n.startsWith("ST-41/ST-42: 2回目も失敗すると失敗を返し（3回目は試さない）"))).toBe(true);
});

test("ST-42 登録の流れ: GitHub の API の応答を模して2回とも失敗させると、画面に出す文言つきの失敗を返してコミットはなく、その後の登録でコミットと登録履歴ができる", async ({}, testInfo) => {
  const r = runNodeTest(["e2e/unit/stage2-registration.test.mjs"]);
  note(testInfo, "registerLog と createSiteRepo を本物のまま使い、GitHub の API（fetch）と登録履歴（DB）を偽物にした単体テスト（e2e/unit/stage2-registration.test.mjs）。Next の route（app/api/register-log/route.ts）は通していない（route はこの失敗の message をそのまま error に入れて 409 で返す作り）。");
  expect(r.status, r.out).toBe(0);
  expect(r.names.some(n => n.startsWith("ST-41/ST-42:"))).toBe(true);
});

test("ST-43 登録の流れ: 読み直したブランチで記事ファイルが前回の登録と違う場合と、別のセッションの登録履歴が同じ slug で入った場合は、2回目のコミットをせずに失敗を返す", async ({}, testInfo) => {
  const r = runNodeTest(["e2e/unit/stage2-registration.test.mjs"]);
  note(testInfo, "registerLog と createSiteRepo を本物のまま使い、GitHub の API（fetch）と登録履歴（DB）を偽物にした単体テスト（e2e/unit/stage2-registration.test.mjs）。");
  expect(r.status, r.out).toBe(0);
  expect(r.names.filter(n => n.startsWith("ST-43:"))).toHaveLength(2);
});

test("ST-52 Instagram投稿の画像: 画像12枚は先頭10枚、混ざった記事は画像だけ掲載順、動画だけは0枚", async ({}, testInfo) => {
  const files = ["e2e/unit/stage2-instagram.test.mjs", "tests/instagram.test.mjs"];
  const r = runNodeTest(files);
  expect(r.status, r.out).toBe(0);
  expect(r.fail).toBe(0);
  if (process.env.E2E_UNIT_LABEL) testInfo.annotations.push({ type: "note", description: `単体テストは ${process.env.E2E_UNIT_LABEL} の lib・tests で流した。` });
  testInfo.annotations.push({ type: "partial", description: `node --test ${files.join(" ")}: ${r.pass}/${r.tests} 件が通った。画像の選び方（12枚→先頭10枚、混在→画像だけ掲載順、動画だけ→0枚）は確かめた。投稿が「追加する画像がありません」で断られることは、実際の投稿の API（Instagram に投稿しうる）を呼ばないため、テストでは確かめていない（app/api/post-instagram/route.ts で画像0枚のときにその文言で 400 を返す作りであることはコードで見た）。` });
});
