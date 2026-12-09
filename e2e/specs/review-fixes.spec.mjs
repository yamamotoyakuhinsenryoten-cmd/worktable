// レビューの指摘を直した後の確認（ST の番号は要件書に足すまで RV-n とし、xlsx には書き戻さない）
import { test, expect, openSession, attach, tray, input, sendAndWait, sendButton, dbMessages, dbMediaByRequest, collectRequestIds } from "../support/fixtures.mjs";

const THUMB_FAILED = "動画のサムネイルを作れなかったため送れません。外してください";

test("RV-1 サムネイルを作れない .mov は赤枠と理由が出て送信が止まり、×で外すと送れる", async ({ page, createSession }) => {
  const session = await createSession("RV-1");
  await openSession(page, session);
  const requestIds = collectRequestIds(page);
  await attach(page, ["photo-17.jpg", "corrupt.mov"]);

  const movie = tray(page).filter({ has: page.getByRole("button", { name: "corrupt.movを外す" }) });
  await expect(page.getByRole("alert").filter({ hasText: `corrupt.mov: ${THUMB_FAILED}` })).toBeVisible({ timeout: 30_000 });
  await expect(movie).toHaveClass(/border-red-500/);
  await expect(page.getByText("サムネイルを作れなかった動画があります。外してから送ってください")).toBeVisible();
  await expect(sendButton(page)).toBeDisabled();
  // Enter（幅768px以上は送信）でも送られない
  await input(page).press("Enter");
  await page.waitForTimeout(1_000);
  expect(requestIds.size).toBe(0);
  expect(await dbMessages(session.id)).toHaveLength(0);

  await page.getByRole("button", { name: "corrupt.movを外す" }).click();
  await expect(tray(page)).toHaveCount(1);
  await expect(sendButton(page)).toBeEnabled();
  await sendAndWait(page);
  await expect(tray(page)).toHaveCount(0);
  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].media.map(m => m.kind)).toEqual(["image"]);
});

test("RV-2 全部失敗の後、本文を変えると新しいID、何も変えない再送は同じID、添付を外して付け直すと新しいID", async ({ page, createSession }) => {
  const session = await createSession("RV-2");
  await openSession(page, session);

  // アップロードの開始を遮り、送られた clientRequestId を順に記録する
  const ids = [];
  let block = true;
  await page.route("**/api/media/uploads", async route => {
    ids.push(route.request().postDataJSON()?.clientRequestId);
    if (block) await route.abort("failed");
    else await route.continue();
  });
  const failedOnce = async count => {
    await sendButton(page).click();
    await expect.poll(() => ids.length).toBe(count);
    await expect(sendButton(page)).toHaveText("送信");
    await expect(page.getByRole("alert").filter({ hasText: "photo-18.jpg:" })).toBeVisible();
  };

  await input(page).fill("RV-2 本文A");
  await attach(page, ["photo-18.jpg"]);
  await failedOnce(1);
  // 全部失敗: 本文と添付は残り、投稿はできない
  await expect(input(page)).toHaveValue("RV-2 本文A");
  await expect(tray(page)).toHaveCount(1);

  // 1. 本文を変えて送ると、新しいID
  await input(page).fill("RV-2 本文B");
  await failedOnce(2);
  expect(ids[1]).not.toBe(ids[0]);

  // 2. 何も変えずに再送すると、同じID
  await failedOnce(3);
  expect(ids[2]).toBe(ids[1]);

  // 3. 添付を全部外して付け直すと、新しいID
  await page.getByRole("button", { name: "photo-18.jpgを外す" }).click();
  await expect(tray(page)).toHaveCount(0);
  await attach(page, ["photo-18.jpg"]);
  await failedOnce(4);
  expect(ids[3]).not.toBe(ids[2]);

  // 遮断を解いて、何も変えずに送ると、同じIDで1件だけ保存される
  block = false;
  await sendAndWait(page);
  await expect(tray(page)).toHaveCount(0);
  expect(ids[4]).toBe(ids[3]);
  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].content).toBe("RV-2 本文B");
  expect(messages[0].client_request_id).toBe(ids[3]);
  expect(messages[0].media).toHaveLength(1);
  // 遮った送信の分は、DB に行がない
  for (const id of new Set(ids.slice(0, 3))) expect(await dbMediaByRequest(id)).toHaveLength(0);
});

test("RV-3 送信中は表示画面の「削除」が押せず理由が出て、送信が終わると押せる", async ({ page, createSession }) => {
  const session = await createSession("RV-3");
  await openSession(page, session);
  await attach(page, ["photo-19.jpg"]);
  await sendAndWait(page);

  // 2枚目の R2 への PUT を、確認が終わるまで止める
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(url => /r2\.cloudflarestorage\.com/.test(url.href), async route => {
    if (route.request().method() === "PUT") await gate;
    await route.continue();
  });
  await attach(page, ["photo-20.jpg"]);
  await sendButton(page).click();
  await expect(sendButton(page)).toHaveText("送信中…");

  // 送信中に、1枚目の表示画面を開く
  await page.getByRole("button", { name: "写真を拡大" }).first().click();
  const viewer = page.getByRole("dialog", { name: "写真" });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole("button", { name: "削除" })).toBeDisabled();
  await expect(viewer.getByText("送信が終わってから削除できます")).toBeVisible();

  // 送信が終わると押せる
  release();
  await expect(sendButton(page)).toHaveText("送信", { timeout: 120_000 });
  await expect(viewer.getByRole("button", { name: "削除" })).toBeEnabled();
  await expect(viewer.getByText("送信が終わってから削除できます")).toBeHidden();
  await viewer.getByRole("button", { name: "閉じる" }).click();

  const messages = await dbMessages(session.id);
  expect(messages.flatMap(m => m.media)).toHaveLength(2);
});
