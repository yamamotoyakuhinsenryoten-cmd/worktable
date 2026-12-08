// 送信、保存、一覧、拡大・再生、読み込み
import sharp from "sharp";
import { test, expect, reopen, openSession, attach, tray, input, sendAndWait, dbMessages, mediaCountButton, UUID_KEY } from "../support/fixtures.mjs";
import { openPanel, closePanel, openFromPanel, expectImageShown, expectVideoPlays, deleteFromViewer } from "../support/media-helpers.mjs";
import { mediaUrl } from "../support/env.mjs";
import { head, read } from "../support/r2.mjs";

test("ST-06 本文＋写真2枚＋動画1本が1件、本文なしの写真が1件として保存され、再読み込み後も残る", async ({ page, createSession }) => {
  const session = await createSession("ST-06");
  await openSession(page, session);
  await input(page).fill("ST-06 本文");
  await attach(page, ["photo-01.jpg", "photo-02.jpg", "video-plain.mp4"]);
  await sendAndWait(page);
  await expect(tray(page)).toHaveCount(0);
  await attach(page, ["photo-03.jpg"]);
  await sendAndWait(page);

  await page.reload();
  await openSession(page, session);
  await expect(page.locator("main").getByText("ST-06 本文")).toBeVisible();
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（4件）");

  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(2);
  expect(messages[0].content).toBe("ST-06 本文");
  expect(messages[0].media.map(m => [m.kind, m.status])).toEqual([["image", "ready"], ["image", "ready"], ["video", "ready"]]);
  expect(messages[1].content).toBe("");
  expect(messages[1].media.map(m => m.kind)).toEqual(["image"]);
});

test("ST-21 同じ写真2回・同じ動画2回の保存先の名前がすべて異なり、元の名前も連番も含まない", async ({ page, createSession }) => {
  const session = await createSession("ST-21");
  await openSession(page, session);
  for (const name of ["photo-06.jpg", "photo-06.jpg", "video-1.mp4", "video-1.mp4"]) {
    await attach(page, [name]);
    await sendAndWait(page);
  }
  const media = (await dbMessages(session.id)).flatMap(m => m.media);
  expect(media).toHaveLength(4);
  const keys = media.flatMap(m => [m.object_key, m.thumb_key]).filter(Boolean);
  expect(keys.length).toBeGreaterThanOrEqual(6);
  expect(new Set(keys).size).toBe(keys.length);
  for (const key of keys) {
    expect(key).toMatch(UUID_KEY);
    expect(key).not.toMatch(/photo|video-1|\b0*[1-4]\.(jpg|mp4)$/);
  }
});

test("ST-29 同じ写真を二度送ると2つとも保存され、エラーは出ない", async ({ page, createSession }, testInfo) => {
  const session = await createSession("ST-29");
  await openSession(page, session);
  for (let i = 0; i < 2; i++) {
    await attach(page, ["photo-07.jpg"]);
    await sendAndWait(page);
  }
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(0);
  const media = (await dbMessages(session.id)).flatMap(m => m.media);
  expect(media.map(m => m.status)).toEqual(["ready", "ready"]);
  await reopen(page, session, testInfo);
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（2件）");
});

test("ST-31 一覧と会話にサムネイルが出て、写真は拡大し、動画は再生される", async ({ page, createSession }) => {
  const session = await createSession("ST-31");
  await openSession(page, session);
  await attach(page, ["photo-08.jpg", "video-plain.mp4"]);
  await sendAndWait(page);
  await page.reload();
  await openSession(page, session);

  // 会話のサムネイル
  const thumbs = page.getByRole("button", { name: /写真を拡大|動画を再生/ });
  await expect(thumbs).toHaveCount(2);
  for (let i = 0; i < 2; i++) {
    await expect.poll(() => thumbs.nth(i).locator("img").evaluate(img => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  }
  // 一覧のサムネイルと、拡大・再生
  const panel = await openPanel(page);
  await expect(panel.getByRole("button", { name: /写真を拡大|動画を再生/ })).toHaveCount(2);
  await closePanel(page);
  let viewer = await openFromPanel(page, 0);
  await expectImageShown(viewer);
  await viewer.getByRole("button", { name: "閉じる" }).click();
  viewer = await openFromPanel(page, 1);
  await expectVideoPlays(viewer);
});

test("ST-32 1回の送信の写真A・動画・写真Bが一覧で添付順に並び、別の作業には出ない", async ({ page, createSession }) => {
  const x = await createSession("ST-32-X");
  const y = await createSession("ST-32-Y");
  await openSession(page, x);
  await attach(page, ["photo-09.jpg", "video-2.mp4", "photo-10.jpg"]);
  await sendAndWait(page);
  await page.reload();
  await openSession(page, x);

  const [message] = await dbMessages(x.id);
  expect(message.media.map(m => m.kind)).toEqual(["image", "video", "image"]);
  const panel = await openPanel(page);
  const buttons = panel.getByRole("button", { name: /写真を拡大|動画を再生/ });
  await expect(buttons).toHaveCount(3);
  expect(await buttons.evaluateAll(els => els.map(el => el.getAttribute("aria-label")))).toEqual(["写真を拡大", "動画を再生", "写真を拡大"]);
  const srcs = await buttons.locator("img").evaluateAll(els => els.map(el => el.getAttribute("src")));
  expect(srcs).toEqual(message.media.map(m => mediaUrl(m.thumb_key)));
  await closePanel(page);

  await openSession(page, y);
  const yPanel = await openPanel(page);
  await expect(yPanel.getByText("まだ写真・動画はありません。")).toBeVisible();
});

test("ST-98 開いただけではサムネイルだけが読まれ、拡大と再生で本体が読まれる", async ({ page, createSession }) => {
  const session = await createSession("ST-98");
  await openSession(page, session);
  await attach(page, ["photo-11.jpg", "video-3.mp4"]);
  await sendAndWait(page);
  const [message] = await dbMessages(session.id);
  const [photo, video] = message.media;

  // 新しく開き直して、保存先への読み込みを記録する
  const loaded = [];
  page.on("request", request => { if (request.url().startsWith(mediaUrl(""))) loaded.push(request.url()); });
  await page.goto("/");
  await openSession(page, session);
  const panel = await openPanel(page);
  await expect.poll(() => panel.locator("img").evaluateAll(els => els.every(el => el.complete && el.naturalWidth > 0))).toBe(true);
  await page.waitForTimeout(1000);
  expect(loaded).toContain(mediaUrl(photo.thumb_key));
  expect(loaded).toContain(mediaUrl(video.thumb_key));
  expect(loaded).not.toContain(mediaUrl(photo.object_key));
  expect(loaded).not.toContain(mediaUrl(video.object_key));
  await closePanel(page);

  let viewer = await openFromPanel(page, 0);
  await expectImageShown(viewer);
  expect(loaded).toContain(mediaUrl(photo.object_key));
  expect(loaded).not.toContain(mediaUrl(video.object_key));
  await viewer.getByRole("button", { name: "閉じる" }).click();
  viewer = await openFromPanel(page, 1);
  await expectVideoPlays(viewer);
  expect(loaded).toContain(mediaUrl(video.object_key));
});

test("ST-99 サムネイルの名前は推測されにくく位置情報がなく、削除すると本体もサムネイルも消える", async ({ page, createSession }, testInfo) => {
  const session = await createSession("ST-99");
  await openSession(page, session);
  await attach(page, ["over-2400-gps.jpg", "video-gps.mp4"]);
  await sendAndWait(page);
  const [message] = await dbMessages(session.id);
  expect(message.media).toHaveLength(2);
  for (const m of message.media) {
    expect(m.thumb_key).toMatch(UUID_KEY);
    expect(m.thumb_key).not.toBe(m.object_key);
    const thumb = await read("public", m.thumb_key);
    const meta = await sharp(thumb).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.exif).toBeUndefined();
    expect(Math.max(meta.width, meta.height)).toBeLessThanOrEqual(480);
  }
  await reopen(page, session, testInfo);
  for (let i = 0; i < 2; i++) {
    const viewer = await openFromPanel(page, 0);
    await deleteFromViewer(page, viewer, true);
    await expect(viewer).toBeHidden();
  }
  for (const m of message.media) {
    expect(await head("public", m.object_key)).toBeNull();
    expect(await head("public", m.thumb_key)).toBeNull();
  }
  expect(await dbMessages(session.id)).toHaveLength(0);
});
