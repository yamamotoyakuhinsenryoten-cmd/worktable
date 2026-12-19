// 画面幅（ST-22、ST-23、ST-53、ST-54）と、第1段の機能がそのまま使えること（ST-50）
import { test, expect, attach, input, sendAndWait, dbMessages, mediaCountButton, note } from "../support/fixtures.mjs";
import { openPanel, openFromPanel, expectImageShown, expectVideoPlays, deleteFromViewer } from "../support/media-helpers.mjs";
import {
  chooseNewSeries, draftDialog, freshOpen, generate, generateButton, headerSlug, headerType, newSession, openDraftButton,
  register, requireCommit, seriesName, sendMedia, tapMedia, waitCandidates,
} from "../support/stage2.mjs";
import { articleJson, readFile } from "../support/site-branch.mjs";
import { GOOD_URL } from "../support/env.mjs";

/** 幅767px（メニューから作業を開く） */
async function openNarrow(page, session) {
  await page.goto("/");
  await page.getByRole("button", { name: "メニューを開く" }).click();
  await page.getByRole("button", { name: session.title, exact: true }).click();
  await expect(page.getByRole("button", { name: /写真・動画の一覧/ })).toBeVisible();
}

test("ST-22 幅768pxで「ログを生成」が出て、下書きの確認、画像の選択、登録ができる", async ({ page, request }) => {
  requireCommit(test);
  const session = await newSession(request, "ST-22");
  const rows = await sendMedia(page, session, ["photo-03.jpg"]);
  await page.setViewportSize({ width: 768, height: 900 });
  await freshOpen(page, session);
  await expect(headerSlug(page)).toBeHidden();
  await expect(generateButton(page)).toBeVisible();
  await generate(page);
  const dialog = draftDialog(page);
  await waitCandidates(dialog);
  const name = seriesName("ST-22");
  await chooseNewSeries(dialog, name);
  await tapMedia(dialog, [0]);
  const r = await register(page);
  expect(r.closed, r.message).toBe(true);
  expect(articleJson(await readFile(`data/logs/work/${name}-001.ts`)).media).toEqual([{ type: "image", src: `/${rows[0].object_key}`, caption: "" }]);
  // 保存済みの下書きがあるので「下書きを開く」が出る
  await expect(openDraftButton(page)).toBeVisible();
});

test("ST-23 幅767pxでは、下書きのないセッションでも保存済みの下書きがあるセッションでも「ログを生成」「下書きを開く」が出ない", async ({ page, request }) => {
  const plain = await newSession(request, "ST-23-下書きなし");
  const drafted = await newSession(request, "ST-23-下書きあり");
  // 保存済みの下書きを API で用意する（AI を使わない空の下書き）
  const empty = await (await request.post(`${GOOD_URL}/api/log`, { data: { messages: [], logType: "work", slug: "" } })).json();
  const { source, media, ...draft } = empty.draft;
  const put = await request.put(`${GOOD_URL}/api/sessions/${drafted.id}/draft`, { data: { draft: { ...draft, title: "[E2E-PW] ST-23" }, mediaIds: [], seriesKind: null } });
  expect(put.ok()).toBe(true);

  // 768px では出ることを先に確かめる（ボタンが作られていることの確かめ）
  await freshOpen(page, drafted);
  await expect(openDraftButton(page)).toBeVisible();
  await page.setViewportSize({ width: 767, height: 800 });
  for (const [session, name] of [[plain, /^(ログを生成|生成中…)$/], [drafted, /^(下書きを開く|開いています…)$/]]) {
    await openNarrow(page, session);
    // 下書きの有無を読み終えると、そのセッションのボタン（「ログを生成」か「下書きを開く」）が作られる。どちらも見えない
    const made = page.getByRole("button", { name, includeHidden: true });
    await expect(made).toHaveCount(1);
    await expect(made).toBeHidden();
    await expect(page.getByRole("button", { name: /^(ログを生成|生成中…|下書きを開く|開いています…)$/ })).toHaveCount(0);
  }
});

test("ST-53 幅1023pxでは、画面上部の slug 欄とログ種別の選択が出ない", async ({ page, request }) => {
  const session = await newSession(request, "ST-53");
  await page.setViewportSize({ width: 1023, height: 800 });
  await freshOpen(page, session);
  await expect(headerSlug(page)).toBeHidden();
  await expect(headerType(page)).toBeHidden();
});

test("ST-54 幅1024pxでは、画面上部の slug 欄とログ種別の選択が出る", async ({ page, request }) => {
  const session = await newSession(request, "ST-54");
  await page.setViewportSize({ width: 1024, height: 800 });
  await freshOpen(page, session);
  await expect(headerSlug(page)).toBeVisible();
  await expect(headerType(page)).toBeVisible();
});

test("ST-50 新しい版で、テキストだけの送信と、テキストと画像2つ・動画1つの送信ができ、一覧・拡大・再生ができ、記事に書いていない画像を削除できる", async ({ page, request }, testInfo) => {
  const session = await newSession(request, "ST-50");
  await freshOpen(page, session);
  await input(page).fill("[E2E-PW] ST-50 テキストだけ");
  await sendAndWait(page);
  await attach(page, ["photo-04.jpg", "photo-05.jpg", "video-5.mp4"]);
  await input(page).fill("[E2E-PW] ST-50 テキストと写真・動画");
  await sendAndWait(page);
  const messages = await dbMessages(session.id);
  expect(messages.map(m => [m.content, m.media.map(x => `${x.kind}:${x.status}`)])).toEqual([
    ["[E2E-PW] ST-50 テキストだけ", []],
    ["[E2E-PW] ST-50 テキストと写真・動画", ["image:ready", "image:ready", "video:ready"]],
  ]);
  await freshOpen(page, session);
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（3件）");
  const panel = await openPanel(page);
  const thumbs = panel.getByRole("button", { name: /写真を拡大|動画を再生/ });
  await expect(thumbs).toHaveCount(3);
  for (let i = 0; i < 3; i++) await expect.poll(() => thumbs.nth(i).locator("img").evaluate(img => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  let viewer = await openFromPanel(page, 0);
  await expectImageShown(viewer);
  await viewer.getByRole("button", { name: "閉じる" }).click();
  viewer = await openFromPanel(page, 2);
  await expectVideoPlays(viewer);
  await viewer.getByRole("button", { name: "閉じる" }).click();
  // 3. 記事に書いていない画像を削除
  viewer = await openFromPanel(page, 1);
  await deleteFromViewer(page, viewer, true);
  await expect(viewer).toBeHidden();
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（2件）");
  expect((await dbMessages(session.id))[1].media.map(x => x.kind)).toEqual(["image", "video"]);
  note(testInfo, "画面は再読み込みして作業を開き直してから確かめた。");
});
