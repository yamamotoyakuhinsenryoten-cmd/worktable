// コードレビューの指摘を直した後の確認（ST-103〜ST-105。ST-106 は実機のケースのため対象外）
import { test, expect, openSession, attach, tray, input, sendAndWait, sendButton, dbMessages, dbMediaByRequest, collectRequestIds, markPartial, note } from "../support/fixtures.mjs";

const THUMB_FAILED = "動画のサムネイルを作れなかったため送れません。外してください";

test("ST-103 動画として読めない .mov を写真2枚と添付すると赤枠と理由が出て送れず、×で外すと送れ、通常の動画はサムネイルができた後に送れる", async ({ page, createSession }, testInfo) => {
  note(testInfo, "読めない .mov は 20,000 バイトのでたらめなバイト列（e2e/.generated/corrupt.mov）で代用");
  const session = await createSession("ST-103");
  await openSession(page, session);
  const requestIds = collectRequestIds(page);

  // 1〜3. 写真2枚と読めない .mov を添付し、表示と送信ボタンを見る
  await attach(page, ["photo-17.jpg", "photo-18.jpg", "corrupt.mov"]);
  const movie = tray(page).filter({ has: page.getByRole("button", { name: "corrupt.movを外す" }) });
  await expect(page.getByRole("alert").filter({ hasText: `corrupt.mov: ${THUMB_FAILED}` })).toBeVisible({ timeout: 30_000 });
  await expect(movie).toHaveClass(/border-red-500/);
  await expect(page.getByText("サムネイルを作れなかった動画があります。外してから送ってください")).toBeVisible();
  await expect(sendButton(page)).toBeDisabled();
  // Enter（幅768px以上は送信）でも、写真2枚だけが送られることもない
  await input(page).press("Enter");
  await page.waitForTimeout(1_000);
  expect(requestIds.size).toBe(0);
  expect(await dbMessages(session.id)).toHaveLength(0);

  // 4. その .mov を×で外すと、送信できる
  await page.getByRole("button", { name: "corrupt.movを外す" }).click();
  await expect(tray(page)).toHaveCount(2);
  await expect(sendButton(page)).toBeEnabled();

  // 5. 通常の動画を1本添付して送る（添付はサムネイルが出るまで待つ）
  await attach(page, ["video-1.mp4"]);
  await expect(sendButton(page)).toBeEnabled();
  await sendAndWait(page);
  await expect(tray(page)).toHaveCount(0);
  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].media.map(m => m.kind)).toEqual(["image", "image", "video"]);
  expect(messages[0].media[2].thumb_key).toBeTruthy();
  // 動画のサムネイルが一覧（会話）に出る（送信直後の画面、再読み込みなし）
  await expect(page.getByRole("button", { name: "動画を再生" }).locator("img")).toBeVisible();
});

test("ST-104 全部失敗の後、本文を変えると新しいID、何も変えない再送は同じID、添付を外して付け直すと新しいID", async ({ page, createSession }, testInfo) => {
  markPartial(testInfo, "手順1（何も変えずに送り直すと同じ clientRequestId）、手順2（本文を変えると別の clientRequestId）、手順6（添付を全部外して付け直すと別の clientRequestId）を自動で確認。全部失敗は /api/media/uploads の遮断で再現し、各手順は前の手順の失敗の状態から続けて行い、写真は1枚で確認した。遮断を解いて送ると、最後の ID で投稿が1件だけでき、最後の本文が保存され、遮った送信の行は DB にない。手順3〜5（1枚外す・1枚足す・順番替え）と手順7（作業の切り替え）は未確認");
  const session = await createSession("ST-104");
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

  await input(page).fill("ST-104 本文A");
  await attach(page, ["photo-18.jpg"]);
  await failedOnce(1);
  // 全部失敗: 本文と添付は残り、投稿はできない
  await expect(input(page)).toHaveValue("ST-104 本文A");
  await expect(tray(page)).toHaveCount(1);

  // 手順2. 本文を変えて送ると、新しいID
  await input(page).fill("ST-104 本文B");
  await failedOnce(2);
  expect(ids[1]).not.toBe(ids[0]);

  // 手順1. 何も変えずに再送すると、同じID
  await failedOnce(3);
  expect(ids[2]).toBe(ids[1]);

  // 手順6. 添付を全部外して付け直すと、新しいID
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
  await expect(page.locator("main").getByText("ST-104 本文B")).toBeVisible();
  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].content).toBe("ST-104 本文B");
  expect(messages[0].client_request_id).toBe(ids[3]);
  expect(messages[0].media).toHaveLength(1);
  // 遮った送信の分は、DB に行がない
  for (const id of new Set(ids.slice(0, 3))) expect(await dbMediaByRequest(id)).toHaveLength(0);
});

test("ST-105 送信中は表示画面の「削除」が押せず理由が出て、送信が終わると押せる", async ({ page, createSession }, testInfo) => {
  markPartial(testInfo, "手順2（送信中に保存済みの写真の表示画面を開くと「削除」が押せず「送信が終わってから削除できます」が出る）と、送信が成功して終わった後に「削除」が押せるようになることを自動で確認（送信中は Slow 3G の代わりに R2 への PUT を止めて作った）。手順3（送信中の添付予定の×）、手順4・5の削除の実行、手順5（送信の失敗後）、写真一覧から開いた場合は未確認");
  const session = await createSession("ST-105");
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
