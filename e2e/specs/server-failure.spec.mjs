// サーバー側の失敗: R2 のシークレットアクセスキーを間違えた値にした2つ目のサーバー（3101）で確かめる
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, openSession, attach, input, sendAndWait, dbMessages, mediaCountButton, markPartial, note } from "../support/fixtures.mjs";
import { openFromPanel, deleteFromViewer } from "../support/media-helpers.mjs";
import { BAD_R2_URL, GOOD_URL, STATE_DIR, WRONG_R2_SECRET, env } from "../support/env.mjs";
import { head } from "../support/r2.mjs";

const LOG = path.join(STATE_DIR, "server-3101.log");
// 色づけの制御文字を外して読む
const readLog = () => readFileSync(LOG, "utf8").replace(/\u001b\[[0-9;]*m/g, "");
const SIGNED_URL = /X-Amz-Signature|X-Amz-Credential|r2\.cloudflarestorage\.com/;

/** 文字列に、本物と間違いのシークレットアクセスキー、署名付きURLが含まれないか（値は出力しない） */
function expectNoSecrets(text, { allowSignedUrl = false } = {}) {
  expect(text.includes(env().R2_SECRET_ACCESS_KEY), "本物のシークレットアクセスキーが含まれる").toBe(false);
  expect(text.includes(WRONG_R2_SECRET), "間違いのシークレットアクセスキーが含まれる").toBe(false);
  if (!allowSignedUrl) expect(SIGNED_URL.test(text), "署名付きURLが含まれる").toBe(false);
}

/** ブラウザへの応答（自分の API）を全部集める */
function collectApiResponses(page) {
  const bodies = [];
  page.on("response", async response => {
    if (!response.url().startsWith(BAD_R2_URL) || !new URL(response.url()).pathname.startsWith("/api/")) return;
    bodies.push({ path: new URL(response.url()).pathname, text: await response.text().catch(() => "") });
  });
  return bodies;
}

test("ST-73 アップロードに失敗しても、画面・ログ・応答にシークレットアクセスキーが出ず、画面とログに署名付きURLが出ない。署名付きURLの有効期限は10分", async ({ page, createSession }, testInfo) => {
  note(testInfo, "R2 のシークレットアクセスキーを間違えた値にした2つ目のサーバー（next start、ポート3101）で実施");
  const session = await createSession("ST-73", BAD_R2_URL);
  const bodies = collectApiResponses(page);
  // R2 の応答の状態（CORS で断られた応答も含めて見るため、Chrome の開発者ツールの通信の記録を使う）
  const puts = [];
  const cdp = await page.context().newCDPSession(page);
  const putIds = new Set();
  cdp.on("Network.requestWillBeSent", e => { if (e.request.method === "PUT" && /r2\.cloudflarestorage\.com/.test(e.request.url)) putIds.add(e.requestId); });
  // CORS で断られた応答は responseReceived が来ないので、届いたヘッダーの記録（ExtraInfo）から状態を読む
  cdp.on("Network.responseReceivedExtraInfo", e => { if (putIds.has(e.requestId)) puts.push(e.statusCode); });
  await cdp.send("Network.enable");
  await openSession(page, session, BAD_R2_URL);
  await input(page).fill("ST-73 本文マーカー");
  await attach(page, ["photo-16.jpg"]);
  await sendAndWait(page);
  await expect(page.getByRole("alert").filter({ hasText: /photo-16\.jpg: アップロード(の通信)?に失敗しました/ })).toBeVisible();
  // 署名の誤りで R2 に断られている（403。R2 はこの応答に CORS の許可をつけないので、ブラウザ側では通信の失敗として扱われる）
  expect(puts).toEqual([403]);
  note(testInfo, `R2 は署名の誤りに 403 を返した（ブラウザ側の表示は「${await page.getByRole("alert").filter({ hasText: "photo-16.jpg" }).innerText()}」）`);
  await page.waitForTimeout(2000);

  // 画面
  expectNoSecrets(await page.locator("body").innerText());
  // ブラウザへの応答: シークレットアクセスキーは出ない。アップロード準備の応答にだけ署名付きURL（10分）
  const start = bodies.find(b => b.path === "/api/media/uploads");
  expect(start).toBeTruthy();
  for (const b of bodies) expectNoSecrets(b.text, { allowSignedUrl: b.path === "/api/media/uploads" });
  const uploadUrl = new URL(JSON.parse(start.text).uploadUrl);
  expect(uploadUrl.searchParams.get("X-Amz-Expires")).toBe("600");
  expect(uploadUrl.searchParams.get("X-Amz-Credential")).toContain(env().R2_ACCESS_KEY_ID);
  // サーバーのログ
  const log = readLog();
  expect(log).toContain("Media operation failed");
  expectNoSecrets(log);
  expect(log).not.toContain("ST-73 本文マーカー");
  expect(await dbMessages(session.id)).toHaveLength(0);
});

test("ST-88 保存先のファイル削除に失敗すると写真が一覧に残って失敗が表示され、戻すと削除できる", async ({ page, createSession }, testInfo) => {
  note(testInfo, "写真は通常のサーバー（3100）で保存し、削除の1回目は R2 のシークレットアクセスキーを間違えたサーバー（3101）、2回目は 3100 で実施");
  const session = await createSession("ST-88");
  await openSession(page, session, GOOD_URL);
  await attach(page, ["photo-17.jpg"]);
  await sendAndWait(page);
  const [message] = await dbMessages(session.id);
  const [m] = message.media;

  await page.goto(`${BAD_R2_URL}/`);
  await openSession(page, session, BAD_R2_URL);
  let viewer = await openFromPanel(page, 0);
  await deleteFromViewer(page, viewer, true);
  await expect(viewer.getByRole("alert")).toHaveText("保存先のファイルを削除できませんでした。もう一度削除してください");
  await viewer.getByRole("button", { name: "閉じる" }).click();
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（1件）");
  expect(await head("public", m.object_key)).not.toBeNull();
  expect((await dbMessages(session.id))[0].media).toHaveLength(1);

  await page.goto(`${GOOD_URL}/`);
  await openSession(page, session, GOOD_URL);
  viewer = await openFromPanel(page, 0);
  await deleteFromViewer(page, viewer, true);
  await expect(viewer).toBeHidden();
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（0件）");
  expect(await head("public", m.object_key)).toBeNull();
  expect(await head("public", m.thumb_key)).toBeNull();
});

test("ST-100 保存と削除の失敗で、操作と理由がログに残り、本文・鍵・署名付きURLは出ない", async ({ page, createSession }, testInfo) => {
  markPartial(testInfo, "Playwright で保存の失敗と削除の失敗のログを確認し合格（3101 のサーバー）。登録の失敗は第2段");
  const marker = "ST-100 本文マーカー";
  const session = await createSession("ST-100");
  // 削除の対象を、通常のサーバーで保存しておく
  await openSession(page, session, GOOD_URL);
  await input(page).fill(marker);
  await attach(page, ["photo-18.jpg"]);
  await sendAndWait(page);

  const offset = readLog().length;
  await page.goto(`${BAD_R2_URL}/`);
  await openSession(page, session, BAD_R2_URL);
  // 保存の失敗
  await input(page).fill(`${marker} 2`);
  await attach(page, ["photo-19.jpg"]);
  await sendAndWait(page);
  await expect(page.getByRole("alert").filter({ hasText: /photo-19\.jpg: アップロード(の通信)?に失敗しました/ })).toBeVisible();
  // 削除の失敗
  const viewer = await openFromPanel(page, 0);
  await deleteFromViewer(page, viewer, true);
  await expect(viewer.getByRole("alert")).toBeVisible();
  await page.waitForTimeout(2000);

  const log = readLog().slice(offset);
  expect(log).toMatch(/Media operation failed[\s\S]*operation: 'save'[\s\S]*stage: 'upload'[\s\S]*reason: '(rejected|network)'/);
  expect(log).toMatch(/Media operation failed[\s\S]*operation: 'delete'[\s\S]*stage: 'r2'[\s\S]*reason: '\w+'/);
  expectNoSecrets(log);
  expect(log).not.toContain(marker);
  expect(log.includes(env().R2_ACCESS_KEY_ID)).toBe(false);
});
