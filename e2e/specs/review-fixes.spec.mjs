// コードレビューの指摘を直した後の確認（ST-103〜ST-105。ST-106 は実機のケースのため対象外）
import { test, expect, openSession, attach, tray, input, sendAndWait, sendButton, dbMessages, dbMediaByRequest, collectRequestIds, mediaCountButton, note } from "../support/fixtures.mjs";
import { openFromPanel, closePanel, deleteFromViewer } from "../support/media-helpers.mjs";
import { head } from "../support/r2.mjs";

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

test("ST-104 全部失敗の後、そのままの再送だけ同じIDで、本文・添付・順番・作業を変えると新しいIDになり、送った本文が会話で読める", async ({ page, createSession }, testInfo) => {
  note(testInfo, "手順1〜7を確認（手順1は前と同じ clientRequestId と clientMediaId、手順2〜7は両方とも新しい）。各手順の前に、本文と写真2枚を添付し、/api/media/uploads を遮断して全部失敗させる状態を毎回作り直した（遮断はサーバーに届く前なので、失敗した送信の行は DB にない）。手順5は、添付の一覧に並べ替えの操作がないため、1枚目を×で外して付け直して順番を替え、並びは送った大きさと DB の size_bytes で確かめた。手順7は、別の作業に切り替えて元の作業に戻ってから送った");
  test.setTimeout(240_000);
  const session = await createSession("ST-104");
  const other = await createSession("ST-104 切り替え先");
  await openSession(page, session);

  // アップロードの開始を記録し、block のときだけ遮断する
  const sent = [];
  let block = false;
  await page.route("**/api/media/uploads", async route => {
    const body = route.request().postDataJSON();
    sent.push({ requestId: body?.clientRequestId, mediaId: body?.clientMediaId, size: body?.size });
    if (block) await route.abort("failed");
    else await route.continue();
  });
  const sendsSince = from => sent.slice(from);
  const removeButton = name => page.getByRole("button", { name: `${name}を外す` });

  /** 本文と写真を入れて、遮断して全部失敗させる（送った ID と、写真の ID を返す） */
  async function failAll(text, files) {
    await expect(tray(page)).toHaveCount(0);
    await input(page).fill(text);
    await attach(page, files);
    block = true;
    const from = sent.length;
    await sendButton(page).click();
    await expect.poll(() => sent.length - from).toBe(files.length);
    await expect(sendButton(page)).toHaveText("送信");
    for (const name of files) await expect(page.getByRole("alert").filter({ hasText: `${name}:` })).toBeVisible();
    await expect(input(page)).toHaveValue(text);
    block = false;
    const sends = sendsSince(from);
    expect(new Set(sends.map(s => s.requestId)).size).toBe(1);
    return { id: sends[0].requestId, mediaIds: sends.map(s => s.mediaId), sizes: sends.map(s => s.size) };
  }

  /** 送って、送った ID と写真の ID（送った順）を返す */
  async function sendNow() {
    const from = sent.length;
    await sendAndWait(page);
    await expect(tray(page)).toHaveCount(0);
    const sends = sendsSince(from);
    expect(new Set(sends.map(s => s.requestId)).size).toBe(1);
    return { id: sends[0].requestId, mediaIds: sends.map(s => s.mediaId), sizes: sends.map(s => s.size) };
  }

  /** 新しい送信では、写真の識別（clientMediaId）もすべて新しい（失敗時の ID を使わない） */
  function expectNewMediaIds(done, failed) {
    expect(done.mediaIds.filter(id => failed.mediaIds.includes(id))).toEqual([]);
    expect(new Set(done.mediaIds).size).toBe(done.mediaIds.length);
  }

  /** その ID の投稿が1件で、本文と写真（順番）が合い、会話で本文が読め、失敗した送信の行がない */
  async function expectPost(id, text, mediaIds, failedId) {
    const posts = (await dbMessages(session.id)).filter(m => m.client_request_id === id);
    expect(posts).toHaveLength(1);
    expect(posts[0].content).toBe(text);
    expect(posts[0].media.map(m => m.client_media_id)).toEqual(mediaIds);
    await expect(page.locator("main").getByText(text, { exact: true })).toBeVisible();
    if (failedId && failedId !== id) {
      expect(await dbMediaByRequest(failedId)).toHaveLength(0);
      expect((await dbMessages(session.id)).filter(m => m.client_request_id === failedId)).toHaveLength(0);
    }
  }

  // 手順1. 何も変えずに送り直すと、同じIDと同じ clientMediaId
  let failed = await failAll("ST-104 手順1", ["photo-05.jpg", "photo-06.jpg"]);
  let done = await sendNow();
  expect(done.id).toBe(failed.id);
  expect(done.mediaIds).toEqual(failed.mediaIds);
  await expectPost(done.id, "ST-104 手順1", failed.mediaIds);

  // 手順2. 本文を変えて送ると、新しいIDで、新しい本文が保存される
  failed = await failAll("ST-104 手順2 変える前", ["photo-05.jpg", "photo-06.jpg"]);
  await input(page).fill("ST-104 手順2 変えた後");
  done = await sendNow();
  expect(done.id).not.toBe(failed.id);
  expectNewMediaIds(done, failed);
  await expectPost(done.id, "ST-104 手順2 変えた後", done.mediaIds, failed.id);

  // 手順3. 写真を1枚外して送ると、新しいID
  failed = await failAll("ST-104 手順3", ["photo-05.jpg", "photo-06.jpg"]);
  await removeButton("photo-05.jpg").click();
  done = await sendNow();
  expect(done.id).not.toBe(failed.id);
  expectNewMediaIds(done, failed);
  expect(done.mediaIds).toHaveLength(1);
  await expectPost(done.id, "ST-104 手順3", done.mediaIds, failed.id);

  // 手順4. 写真を1枚足して送ると、新しいID
  failed = await failAll("ST-104 手順4", ["photo-05.jpg", "photo-06.jpg"]);
  await attach(page, ["photo-07.jpg"]);
  done = await sendNow();
  expect(done.id).not.toBe(failed.id);
  expectNewMediaIds(done, failed);
  expect(done.mediaIds).toHaveLength(3);
  await expectPost(done.id, "ST-104 手順4", done.mediaIds, failed.id);

  // 手順5. 写真の順番を替えて送ると、新しいID（1枚目を外して付け直し、2枚目が先頭になる。並びは大きさで確かめる）
  failed = await failAll("ST-104 手順5", ["photo-05.jpg", "photo-06.jpg"]);
  await removeButton("photo-05.jpg").click();
  await attach(page, ["photo-05.jpg"]);
  done = await sendNow();
  expect(done.id).not.toBe(failed.id);
  expectNewMediaIds(done, failed);
  expect(failed.sizes[0]).not.toBe(failed.sizes[1]);
  expect(done.sizes).toEqual([failed.sizes[1], failed.sizes[0]]);
  await expectPost(done.id, "ST-104 手順5", done.mediaIds, failed.id);
  const [step5] = (await dbMessages(session.id)).filter(m => m.client_request_id === done.id);
  expect(step5.media.map(m => Number(m.size_bytes))).toEqual([failed.sizes[1], failed.sizes[0]]);

  // 手順6. 添付を全部外し、同じ写真を付け直して送ると、新しいID
  failed = await failAll("ST-104 手順6", ["photo-05.jpg", "photo-06.jpg"]);
  await removeButton("photo-05.jpg").click();
  await removeButton("photo-06.jpg").click();
  await expect(tray(page)).toHaveCount(0);
  await attach(page, ["photo-05.jpg", "photo-06.jpg"]);
  done = await sendNow();
  expect(done.id).not.toBe(failed.id);
  expectNewMediaIds(done, failed);
  await expectPost(done.id, "ST-104 手順6", done.mediaIds, failed.id);

  // 手順7. 別の作業に切り替え、元の作業に戻って送ると、新しいIDで元の作業に入る
  failed = await failAll("ST-104 手順7", ["photo-05.jpg", "photo-06.jpg"]);
  await openSession(page, other);
  await openSession(page, session);
  await expect(tray(page)).toHaveCount(2);
  await expect(input(page)).toHaveValue("ST-104 手順7");
  done = await sendNow();
  expect(done.id).not.toBe(failed.id);
  expectNewMediaIds(done, failed);
  await expectPost(done.id, "ST-104 手順7", done.mediaIds, failed.id);
  expect(await dbMessages(other.id)).toHaveLength(0);

  // 全体: 7つの送信が、それぞれ別の投稿になっている
  expect(await dbMessages(session.id)).toHaveLength(7);
});

test("ST-105 送信中は表示画面の「削除」と添付予定の×が押せず、送信が成功しても失敗しても、終わると削除できる", async ({ page, createSession }, testInfo) => {
  note(testInfo, "手順1〜5と、写真一覧から開いた表示画面を確認。送信中は Slow 3G の代わりに R2 への PUT を止めて作り、手順5の失敗は R2 への PUT の遮断で再現した。「送信が終わると外せる」は、手順5で失敗して残った添付の×で確認した");
  const session = await createSession("ST-105");
  await openSession(page, session);
  await attach(page, ["photo-19.jpg", "photo-20.jpg"]);
  await sendAndWait(page);
  const [saved] = await dbMessages(session.id);
  const [first, second] = saved.media;
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（2件）");

  // 手順1. 写真を添付して送り、R2 への PUT を止めて送信中のままにする
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(url => /r2\.cloudflarestorage\.com/.test(url.href), async route => {
    if (route.request().method() === "PUT") await gate;
    await route.continue();
  });
  await attach(page, ["photo-21.jpg", "photo-01.jpg"]);
  await sendButton(page).click();
  await expect(sendButton(page)).toHaveText("送信中…");
  await expect(page.getByText(/写真・動画を送信中：\d+／2/)).toBeVisible();

  // 手順3. 送信中は、添付予定の×が押せない
  await expect(page.getByRole("button", { name: "photo-21.jpgを外す" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "photo-01.jpgを外す" })).toBeDisabled();

  // 手順2. 会話から開いた表示画面で、「削除」が押せず理由が出る
  await page.locator("main").getByRole("button", { name: "写真を拡大" }).first().click();
  let viewer = page.getByRole("dialog", { name: "写真" });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole("button", { name: "削除" })).toBeDisabled();
  await expect(viewer.getByText("送信が終わってから削除できます")).toBeVisible();
  await viewer.getByRole("button", { name: "閉じる" }).click();
  await expect(viewer).toBeHidden();

  // 写真一覧から開いた表示画面でも、送信中は「削除」が押せない
  viewer = await openFromPanel(page, 0);
  await expect(viewer.getByRole("button", { name: "削除" })).toBeDisabled();
  await expect(viewer.getByText("送信が終わってから削除できます")).toBeVisible();
  await viewer.getByRole("button", { name: "閉じる" }).click();
  await closePanel(page);

  // 手順4. 送信が成功して終わった後、2の写真を削除できる
  release();
  await expect(sendButton(page)).toHaveText("送信", { timeout: 120_000 });
  await expect(tray(page)).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（4件）");
  await page.locator("main").getByRole("button", { name: "写真を拡大" }).first().click();
  viewer = page.getByRole("dialog", { name: "写真" });
  await expect(viewer.getByRole("button", { name: "削除" })).toBeEnabled();
  await expect(viewer.getByText("送信が終わってから削除できます")).toBeHidden();
  await deleteFromViewer(page, viewer, true);
  await expect(viewer).toBeHidden();
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（3件）");
  await expect(page.locator("main").getByRole("button", { name: "写真を拡大" })).toHaveCount(3);
  expect(await head("public", first.object_key)).toBeNull();
  expect(await head("public", first.thumb_key)).toBeNull();
  let ids = (await dbMessages(session.id)).flatMap(m => m.media.map(x => x.id));
  expect(ids).not.toContain(first.id);

  // 手順5. 通信を遮断して送信を失敗させ、終わった後に、別の保存済みの写真を削除できる
  await page.route(url => /r2\.cloudflarestorage\.com/.test(url.href), async route => {
    if (route.request().method() === "PUT") return route.abort("failed");
    return route.continue();
  });
  await attach(page, ["photo-02.jpg"]);
  await sendAndWait(page);
  await expect(page.getByRole("alert").filter({ hasText: "photo-02.jpg:" })).toBeVisible();
  // 送信が終わると、添付予定の×は押せる
  await expect(page.getByRole("button", { name: "photo-02.jpgを外す" })).toBeEnabled();
  viewer = await openFromPanel(page, 0);
  await expect(viewer.getByRole("button", { name: "削除" })).toBeEnabled();
  await deleteFromViewer(page, viewer, true);
  await expect(viewer).toBeHidden();
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（2件）");
  // 一覧から消えたことを見てから一覧を閉じ、会話の写真を数える（一覧も main の中にあるため）
  const panel = page.getByRole("dialog", { name: "写真・動画（2）" });
  await expect(panel.getByRole("button", { name: "写真を拡大" })).toHaveCount(2);
  await closePanel(page);
  await expect(page.locator("main").getByRole("button", { name: "写真を拡大" })).toHaveCount(2);
  expect(await head("public", second.object_key)).toBeNull();
  expect(await head("public", second.thumb_key)).toBeNull();
  ids = (await dbMessages(session.id)).flatMap(m => m.media.map(x => x.id));
  expect(ids).not.toContain(second.id);
  expect(ids).toHaveLength(2);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.getByRole("button", { name: "photo-02.jpgを外す" }).click();
  await expect(tray(page)).toHaveCount(0);
});
