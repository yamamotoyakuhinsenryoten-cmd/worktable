// 写真・動画の削除
import { test, expect, reopen, openSession, attach, input, sendAndWait, dbMessages, mediaCountButton } from "../support/fixtures.mjs";
import { openPanel, openFromPanel, deleteFromViewer } from "../support/media-helpers.mjs";
import { head, removeExact } from "../support/r2.mjs";

test("ST-33 削除で確認が出て、キャンセルでは残り、実行すると対象だけが会話と一覧と保存先から消える", async ({ page, createSession }, testInfo) => {
  testInfo.annotations.push({ type: "note", description: "下書きで選ぶ機能は第2段のため、下書きで選んでいない写真・動画で確認" });
  const session = await createSession("ST-33");
  await openSession(page, session);
  await attach(page, ["photo-09.jpg", "photo-10.jpg", "video-4.mp4"]);
  await sendAndWait(page);
  const [message] = await dbMessages(session.id);
  const [photoA, photoB, video] = message.media;
  await reopen(page, session, testInfo);

  // 1. キャンセル
  let viewer = await openFromPanel(page, 0);
  await deleteFromViewer(page, viewer, false);
  await expect(viewer).toBeVisible();
  await viewer.getByRole("button", { name: "閉じる" }).click();
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（3件）");
  expect(await head("public", photoA.object_key)).not.toBeNull();

  // 2. 写真の削除を実行
  viewer = await openFromPanel(page, 0);
  await deleteFromViewer(page, viewer, true);
  await expect(viewer).toBeHidden();
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（2件）");
  // 3. 動画も削除（一覧の2番目）
  viewer = await openFromPanel(page, 1);
  await expect(viewer).toHaveAccessibleName("動画");
  await deleteFromViewer(page, viewer, true);
  await expect(viewer).toBeHidden();
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（1件）");

  // 会話にも、残りの1枚だけ
  const panel = await openPanel(page);
  await expect(panel.getByRole("button", { name: /写真を拡大|動画を再生/ })).toHaveCount(1);
  await expect(page.locator("main").getByRole("button", { name: "動画を再生" })).toHaveCount(0);

  // 4. 保存先
  for (const m of [photoA, video]) {
    expect(await head("public", m.object_key)).toBeNull();
    if (m.thumb_key) expect(await head("public", m.thumb_key)).toBeNull();
  }
  expect(await head("public", photoB.object_key)).not.toBeNull();
  const [after] = await dbMessages(session.id);
  expect(after.media.map(m => m.id)).toEqual([photoB.id]);
});

test("ST-35 本文のない投稿は写真をすべて消すと消え、本文のある投稿は本文が残る", async ({ page, createSession }, testInfo) => {
  const session = await createSession("ST-35");
  await openSession(page, session);
  await attach(page, ["photo-11.jpg", "photo-12.jpg"]);
  await sendAndWait(page);
  await input(page).fill("ST-35 本文");
  await attach(page, ["photo-13.jpg"]);
  await sendAndWait(page);
  let messages = await dbMessages(session.id);
  expect(messages.map(m => m.media.length)).toEqual([2, 1]);
  await reopen(page, session, testInfo);

  // 1. 写真だけの投稿の1枚を削除
  let viewer = await openFromPanel(page, 0);
  await deleteFromViewer(page, viewer, true);
  await expect(viewer).toBeHidden();
  messages = await dbMessages(session.id);
  expect(messages.map(m => m.media.length)).toEqual([1, 1]);
  // 2. 残りの1枚も削除すると投稿が消える
  viewer = await openFromPanel(page, 0);
  await deleteFromViewer(page, viewer, true);
  await expect(viewer).toBeHidden();
  messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].content).toBe("ST-35 本文");
  // 3. 本文つき投稿の写真を削除しても本文は残る
  viewer = await openFromPanel(page, 0);
  await deleteFromViewer(page, viewer, true);
  await expect(viewer).toBeHidden();
  messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].content).toBe("ST-35 本文");
  expect(messages[0].media).toHaveLength(0);
  await page.reload();
  await openSession(page, session);
  await expect(page.locator("main").getByText("ST-35 本文")).toBeVisible();
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（0件）");
});

test("ST-89 保存先のファイルが先に消えていても、画面から削除が完了する", async ({ page, createSession }, testInfo) => {
  const session = await createSession("ST-89");
  await openSession(page, session);
  await attach(page, ["photo-14.jpg"]);
  await sendAndWait(page);
  const [message] = await dbMessages(session.id);
  const [m] = message.media;
  // テストが作ったキーだけを、完全一致で先に消す
  await removeExact("public", m.object_key);
  await removeExact("public", m.thumb_key);
  expect(await head("public", m.object_key)).toBeNull();
  await reopen(page, session, testInfo);

  const viewer = await openFromPanel(page, 0);
  await deleteFromViewer(page, viewer, true);
  await expect(viewer).toBeHidden();
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（0件）");
  expect(await dbMessages(session.id)).toHaveLength(0);
});
