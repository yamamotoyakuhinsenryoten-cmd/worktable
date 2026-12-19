// 下書きの保存と開き直し、選択、キャンセル、空の下書き（ST-03、ST-04、ST-13、ST-27、ST-28、ST-29）
import { test, expect, openSession, note } from "../support/fixtures.mjs";
import {
  cancelDraft, forwardTo,
  chooseNewSeries, draftDialog, draftOf, generate, generateButton, headerSlug, newSession, openDraft, openDraftButton,
  freshOpen, pickerButtons, pickerOrders, postText, register, requireCommit, selectedSlug, sendMedia, seriesName, sessionRow, tapMedia, titleInput, waitCandidates,
} from "../support/stage2.mjs";
import { BAD_OPENAI_URL, GOOD_URL } from "../support/env.mjs";

const SEWING_MEMO = "[E2E-PW] テスト用のメモ。アロハシャツを縫った。生地は綿、ミシンで2日かけて仕上げた。襟の形が難しかった。";

test("ST-03 「登録」を押した時点の直しと選択・順番が、セッションごとに再読み込み後も残り、押さずに再読み込みした直しは残らない", async ({ page, request }) => {
  requireCommit(test);
  const x = await newSession(request, "ST-03-X");
  const y = await newSession(request, "ST-03-Y");
  await sendMedia(page, x, ["photo-01.jpg", "photo-02.jpg", "photo-03.jpg"]);
  await generate(page);
  let dialog = draftDialog(page);
  await titleInput(dialog).fill("[E2E-PW] ST-03 X のタイトル");
  await chooseNewSeries(dialog, seriesName("ST-03", "x"));
  await tapMedia(dialog, [2, 0]);
  expect(await pickerOrders(dialog)).toEqual([2, null, 1]);
  let r = await register(page);
  expect(r.closed, r.message).toBe(true);

  await page.goto("/");
  await sendMedia(page, y, ["photo-04.jpg", "photo-05.jpg"]);
  await generate(page);
  dialog = draftDialog(page);
  await titleInput(dialog).fill("[E2E-PW] ST-03 Y のタイトル");
  await chooseNewSeries(dialog, seriesName("ST-03", "y"));
  await tapMedia(dialog, [1]);
  r = await register(page);
  expect(r.closed, r.message).toBe(true);

  // 3. 再読み込みして、それぞれ「下書きを開く」
  await page.goto("/");
  await openSession(page, x);
  await openDraft(page);
  dialog = draftDialog(page);
  await expect(titleInput(dialog)).toHaveValue("[E2E-PW] ST-03 X のタイトル");
  expect(await pickerOrders(dialog)).toEqual([2, null, 1]);
  await dialog.getByRole("button", { name: "キャンセル" }).click();
  await expect(dialog).toBeHidden();
  await openSession(page, y);
  await openDraft(page);
  dialog = draftDialog(page);
  await expect(titleInput(dialog)).toHaveValue("[E2E-PW] ST-03 Y のタイトル");
  expect(await pickerOrders(dialog)).toEqual([null, 1]);
  await dialog.getByRole("button", { name: "キャンセル" }).click();

  // 4. X をさらに直し、「登録」を押さずに再読み込み
  await openSession(page, x);
  await openDraft(page);
  dialog = draftDialog(page);
  await titleInput(dialog).fill("[E2E-PW] ST-03 X 保存しない直し");
  await tapMedia(dialog, [1]);
  await page.reload();
  await openSession(page, x);
  await openDraft(page);
  dialog = draftDialog(page);
  await expect(titleInput(dialog)).toHaveValue("[E2E-PW] ST-03 X のタイトル");
  expect(await pickerOrders(dialog)).toEqual([2, null, 1]);
});

test("ST-04 保存済みの下書きは「下書きを開く」で AI を使わずに開き、「AIで作り直す」はキャンセルで変わらず、実行するとテキストが作り直されて選択と順番は残る", async ({ page, request }, testInfo) => {
  requireCommit(test);
  const session = await newSession(request, "ST-04");
  await postText(request, session, SEWING_MEMO);
  await sendMedia(page, session, ["photo-06.jpg", "photo-07.jpg"]);
  await generate(page);
  let dialog = draftDialog(page);
  await waitCandidates(dialog);
  await chooseNewSeries(dialog, seriesName("ST-04"));
  await tapMedia(dialog, [1, 0]);
  const r = await register(page);
  expect(r.closed, r.message).toBe(true);

  // 1. 開き直すと「下書きを開く」が出る（「ログを生成」は出ない）
  await page.goto("/");
  const logCalls = [];
  page.on("request", req => { if (new URL(req.url()).pathname === "/api/log") logCalls.push(req.url()); });
  await openSession(page, session);
  await expect(openDraftButton(page)).toBeVisible();
  await expect(generateButton(page)).toHaveCount(0);

  // 2. 開いても AI（/api/log）は呼ばれない
  await openDraft(page);
  dialog = draftDialog(page);
  await page.waitForTimeout(1000);
  expect(logCalls).toEqual([]);
  note(testInfo, "AI の呼び出しは、AI を呼ぶ API（/api/log）への通信がないことで確かめた（サーバーのログは見ていない）。");

  // 3. 「AIで作り直す」→ 確認でキャンセル
  const marker = "[E2E-PW] ST-04 作り直す前のタイトル";
  await titleInput(dialog).fill(marker);
  let confirmText = null;
  page.once("dialog", d => { confirmText = d.message(); void d.dismiss(); });
  await dialog.getByRole("button", { name: "AIで作り直す" }).click();
  await expect.poll(() => confirmText).toContain("作り直します");
  await page.waitForTimeout(500);
  expect(logCalls).toEqual([]);
  await expect(titleInput(dialog)).toHaveValue(marker);
  expect(await pickerOrders(dialog)).toEqual([2, 1]);

  // 4. 実行する
  page.once("dialog", d => void d.accept());
  const regen = page.waitForResponse(res => new URL(res.url()).pathname === "/api/log", { timeout: 170_000 });
  await dialog.getByRole("button", { name: "AIで作り直す" }).click();
  expect((await regen).status()).toBe(200);
  await expect(dialog.getByRole("button", { name: "AIで作り直す" })).toBeEnabled({ timeout: 30_000 });
  await expect(titleInput(dialog)).not.toHaveValue(marker);
  await expect(titleInput(dialog)).not.toHaveValue("");
  expect(await pickerOrders(dialog)).toEqual([2, 1]);
});

test("ST-13 最初は未選択で、タップした順に番号が付き、途中の1つを外すと後ろの番号が詰まる", async ({ page, request }) => {
  const session = await newSession(request, "ST-13");
  await sendMedia(page, session, ["photo-08.jpg", "photo-09.jpg", "video-1.mp4", "photo-10.jpg", "video-2.mp4"]);
  await generate(page);
  const dialog = draftDialog(page);
  await expect(pickerButtons(dialog)).toHaveCount(5);
  expect(await pickerOrders(dialog)).toEqual([null, null, null, null, null]);
  // 3、1、5、2 の順にタップ
  await tapMedia(dialog, [2, 0, 4, 1]);
  expect(await pickerOrders(dialog)).toEqual([2, 4, 1, null, 3]);
  // 1 をもう一度タップ
  await tapMedia(dialog, [0]);
  expect(await pickerOrders(dialog)).toEqual([null, 3, 1, null, 2]);
});

test("ST-27 下書き画面には「登録」「キャンセル」があり「破棄して閉じる」はなく、何も変えずにキャンセルすると確認なしに閉じる", async ({ page, request }) => {
  const session = await newSession(request, "ST-27");
  await freshOpen(page, session);
  await generate(page);
  const dialog = draftDialog(page);
  await expect(dialog.getByRole("button", { name: "登録", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "キャンセル" })).toBeVisible();
  await expect(page.getByRole("button", { name: "破棄して閉じる" })).toHaveCount(0);
  await expect(page.getByText("破棄して閉じる")).toHaveCount(0);
  let dialogs = 0;
  page.on("dialog", d => { dialogs++; void d.dismiss(); });
  await dialog.getByRole("button", { name: "キャンセル" }).click();
  await expect(dialog).toBeHidden();
  expect(dialogs).toBe(0);
});

test("ST-28 キャンセル: 未保存の下書きは残らず slug は生成前（空）に戻り、手入力して生成に使った slug も残らず、保存済みの下書きは最後の保存の内容のまま", async ({ page, request }, testInfo) => {
  requireCommit(test);
  // 1. 一度も保存していない、slug が空のセッションで生成し、タイトルを直してキャンセル→実行
  const s1 = await newSession(request, "ST-28-1");
  await postText(request, s1, SEWING_MEMO);
  await freshOpen(page, s1);
  const gen = await generate(page);
  let dialog = draftDialog(page);
  await waitCandidates(dialog);
  note(testInfo, `1の生成で AI の提案: ${gen.data?.suggestion?.series ?? "なし"}、画面で選ばれていた slug: ${await selectedSlug(dialog).innerText()}`);
  await titleInput(dialog).fill("[E2E-PW] ST-28 直したタイトル");
  let confirmText = null;
  page.once("dialog", d => { confirmText = d.message(); void d.accept(); });
  await dialog.getByRole("button", { name: "キャンセル" }).click();
  await expect.poll(() => confirmText).toContain("捨てて閉じますか");
  await expect(dialog).toBeHidden();
  // 2. 下書きは残らず、slug は空のまま
  expect(await draftOf(s1.id)).toBeNull();
  expect((await sessionRow(s1.id)).slug).toBe("");
  await expect(headerSlug(page)).toHaveValue("");
  await expect(generateButton(page)).toBeVisible();
  await page.reload();
  await openSession(page, s1);
  await expect(headerSlug(page)).toHaveValue("");
  await expect(generateButton(page)).toBeVisible();

  // 3. slug が空のセッションで、画面上部の slug 欄に入れて生成し、キャンセル
  const s3 = await newSession(request, "ST-28-3");
  await freshOpen(page, s3);
  const typed = `${seriesName("ST-28")}-001`;
  await headerSlug(page).fill(typed);
  await generate(page);
  dialog = draftDialog(page);
  await expect(selectedSlug(dialog)).toHaveText(typed);
  // 確認が出なかったときに受け手が残らないよう、閉じた後に外す cancelDraft を使う
  const asked = await cancelDraft(page);
  await expect(dialog).toBeHidden();
  // 何も変えていないので確認は出ない（STケースの手順3）
  expect(asked).toBeNull();
  await expect(headerSlug(page)).toHaveValue("");
  expect((await sessionRow(s3.id)).slug).toBe("");
  expect(await draftOf(s3.id)).toBeNull();

  // 4. 保存済みの下書きを開いて直し、キャンセル→実行し、もう一度開く
  const s4 = await newSession(request, "ST-28-4");
  await freshOpen(page, s4);
  await generate(page);
  dialog = draftDialog(page);
  await titleInput(dialog).fill("[E2E-PW] ST-28 保存したタイトル");
  await chooseNewSeries(dialog, seriesName("ST-28", "s"));
  // 既存の記事と同じ slug ではないので、登録まで進む
  const r = await register(page);
  expect(r.closed, r.message).toBe(true);
  await openDraft(page);
  dialog = draftDialog(page);
  await titleInput(dialog).fill("[E2E-PW] ST-28 保存しない直し");
  let asked4 = null;
  page.once("dialog", d => { asked4 = d.message(); void d.accept(); });
  await dialog.getByRole("button", { name: "キャンセル" }).click();
  await expect.poll(() => asked4).toContain("捨てて閉じますか");
  await expect(dialog).toBeHidden();
  await openDraft(page);
  await expect(titleInput(draftDialog(page))).toHaveValue("[E2E-PW] ST-28 保存したタイトル");
});

test("ST-29 画像だけのセッションで「ログを生成」すると、AI を使わずに空の下書きが開き、候補の一覧は何も選ばれていない", async ({ page, request }, testInfo) => {
  const session = await newSession(request, "ST-29");
  await sendMedia(page, session, ["photo-11.jpg"]);
  // AI を呼ばないことの確かめ: 「ログを生成」（/api/log）を OpenAI の鍵が無効なサーバー（3103）に送る。
  // AI を呼べばそこで失敗するので、200 で空の下書きが返れば AI を呼んでいない。
  const unroute = await forwardTo(page, /^\/api\/log$/, BAD_OPENAI_URL);
  const gen = await generate(page);
  await unroute();
  expect(gen.status).toBe(200);
  expect(gen.data.aiUsed).toBe(false);
  expect(gen.data.suggestion).toBeNull();
  note(testInfo, "/api/log を OpenAI の鍵が無効なサーバー（3103）に送っても 200 で空の下書きが返った（aiUsed: false）ことで、AI を呼んでいないことを確かめた。");
  const dialog = draftDialog(page);
  await waitCandidates(dialog);
  await expect(titleInput(dialog)).toHaveValue("");
  await expect(selectedSlug(dialog)).toHaveText("未選択");
  await expect(dialog.getByRole("radio", { checked: true }).and(dialog.locator('input[name="series-candidate"]'))).toHaveCount(0);
  expect(await dialog.locator('input[name="series-candidate"]').count()).toBeGreaterThan(0);
});
